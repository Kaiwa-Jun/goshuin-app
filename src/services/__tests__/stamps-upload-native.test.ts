/**
 * 実機（React Native / Hermes）の環境を再現してアップロード経路を検証する。
 *
 * 背景: RN の FormData ポリフィルは append / getAll / getParts しか持たない。
 * 一方 supabase-js の Storage クライアントは FormData を渡されると
 * `body.has('cacheControl')` を呼ぶため、実機では通信が始まる前に
 * `TypeError: body.has is not a function` で落ちていた（記録が1件も保存できない）。
 *
 * jest の実行環境の FormData は Node 側の実装で has() を持っているため、
 * `@services/supabase` をモックする通常のテストではこの回帰を検出できない。
 * ここでは
 *   1. global.FormData を RN のポリフィルに差し替え
 *   2. supabase-js の実物のクライアント（fetch だけモック）を通す
 * ことで、実機と同じコードパスを踏ませている。
 */
import { uploadStampImage } from '@services/stamps';

// react-native の内部モジュールで型定義が無い。
// 実機の FormData（has() を持たない）を再現するためだけに読み込む
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
const RNFormData = require('react-native/Libraries/Network/FormData').default as new () => object;

type FetchMock = jest.Mock<Promise<unknown>, [string, Record<string, unknown>]>;

declare global {
  // eslint-disable-next-line no-var
  var __storageFetchMock: FetchMock;
}

jest.mock('@services/supabase', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
  const { createClient } = require('@supabase/supabase-js');
  return {
    supabase: createClient('https://example.supabase.co', 'anon-key', {
      global: {
        fetch: (...args: unknown[]) => global.__storageFetchMock(...(args as [never, never])),
      },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }),
  };
});

describe('uploadStampImage（実機の FormData 環境）', () => {
  const originalFormData = global.FormData;
  let fetchMock: FetchMock;

  beforeAll(() => {
    // 実機の FormData には has() が無い。これがこのテストの肝
    (global as unknown as { FormData: unknown }).FormData = RNFormData;
  });

  afterAll(() => {
    (global as unknown as { FormData: unknown }).FormData = originalFormData;
  });

  const SIGNED_URL =
    'https://r2.example/goshuin-images/user-1/1790101744171-au09co.jpg?X-Amz-Signature=s';

  /*
   * 署名は実物の supabase-js の functions.invoke を通し、R2 への PUT はアプリの fetch を通す
   * （Issue #227 S4b）
   */
  it('has() を持たない FormData 環境でも、署名をもらって R2 にバイト列を PUT する', async () => {
    fetchMock = jest.fn(async (url: string) =>
      String(url).includes('/functions/v1/sign-stamp-upload')
        ? new Response(
            JSON.stringify({
              success: true,
              path: 'user-1/1790101744171-au09co.jpg',
              url: SIGNED_URL,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        : new Response(null, { status: 200 })
    ) as unknown as FetchMock;
    global.__storageFetchMock = fetchMock;

    const originalFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      await expect(uploadStampImage('user-1', 'file:///photo.jpg')).resolves.toBe(
        'user-1/1790101744171-au09co.jpg'
      );
    } finally {
      global.fetch = originalFetch;
    }

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls).toEqual([expect.stringContaining('/functions/v1/sign-stamp-upload'), SIGNED_URL]);
    const init = fetchMock.mock.calls[1][1] as {
      method: string;
      headers: Record<string, string>;
      body: unknown;
    };
    expect(init.method).toBe('PUT');
    expect(init.headers['Content-Type']).toBe('image/jpeg');
    expect(init.body).toBeInstanceOf(Uint8Array);
  });
});
