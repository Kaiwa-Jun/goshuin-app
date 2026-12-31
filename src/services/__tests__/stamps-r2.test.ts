/**
 * 御朱印の写真を R2 だけに保存する（Issue #227 S4b）。
 *
 * 保存先が R2 の1か所になるので、失敗を警告で済ませると、写真の無い記録ができる。
 * 保存できなければ例外にして、記録の画面に選んだ写真と入力を残す（useRecordForm の側の作法）
 */
import { deleteStampImage, getStampImageUrl, uploadStampImage } from '@services/stamps';

const mockInvoke = jest.fn();
const mockUpload = jest.fn();
const mockRemove = jest.fn();

jest.mock('@services/supabase', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => mockInvoke(...args) },
    storage: {
      from: () => ({
        upload: (...args: unknown[]) => mockUpload(...args),
        remove: (...args: unknown[]) => mockRemove(...args),
      }),
    },
  },
}));

const USER = 'user-1';
const SIGNED_PATH = 'user-1/1790101744171-au09co.jpg';
const SIGNED_URL =
  'https://r2.example/goshuin-images/user-1/1790101744171-au09co.jpg?X-Amz-Signature=s';
const SIGNED = { data: { success: true, path: SIGNED_PATH, url: SIGNED_URL }, error: null };

const fetchMock = jest.fn();
const originalFetch = global.fetch;

beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = originalFetch;
});

beforeEach(() => {
  jest.resetAllMocks();
  mockInvoke.mockResolvedValue(SIGNED);
  mockRemove.mockResolvedValue({ error: null });
  fetchMock.mockResolvedValue({ ok: true, status: 200 });
});

afterEach(() => {
  // 新しい写真は Supabase の Storage に1つも増やさない（AC-17）
  expect(mockUpload).not.toHaveBeenCalled();
});

describe('uploadStampImage（R2 だけに保存する）', () => {
  it('署名でもらった URL にバイト列を PUT し、そのキーを返す', async () => {
    await expect(uploadStampImage(USER, 'file:///photo.jpg')).resolves.toBe(SIGNED_PATH);

    // jest.setup.js の File モックは 4 バイトを返す
    expect(mockInvoke).toHaveBeenCalledWith('sign-stamp-upload', {
      body: { action: 'upload', size: 4 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(SIGNED_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'image/jpeg' },
      body: expect.any(Uint8Array),
    });
  });

  it('一時の失敗なら、同じ URL にもう1回だけ送る', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network down'));

    await expect(uploadStampImage(USER, 'file:///photo.jpg')).resolves.toBe(SIGNED_PATH);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([SIGNED_URL, SIGNED_URL]);
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it('R2 が受け付けなければ、記録を失敗にする（写真の無い記録を作らない）', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });

    await expect(uploadStampImage(USER, 'file:///photo.jpg')).rejects.toThrow(
      /写真を保存できませんでした.*status=403/
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('通信が切れていても、記録を失敗にする', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));

    await expect(uploadStampImage(USER, 'file:///photo.jpg')).rejects.toThrow(
      /写真を保存できませんでした.*network down/
    );
  });

  it('署名が一度取れなくても、もう1回で取れれば保存する', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: new Error('function down') });

    await expect(uploadStampImage(USER, 'file:///photo.jpg')).resolves.toBe(SIGNED_PATH);
  });

  it('署名が取れなければ、記録を失敗にする', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('function down') });

    await expect(uploadStampImage(USER, 'file:///photo.jpg')).rejects.toThrow(
      /写真を保存できませんでした.*function down/
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('署名のキーが別のユーザーのフォルダなら使わず、記録を失敗にする', async () => {
    mockInvoke.mockResolvedValue({
      data: { success: true, path: 'user-2/1-a.jpg', url: 'https://r2.example/x' },
      error: null,
    });

    await expect(uploadStampImage(USER, 'file:///photo.jpg')).rejects.toThrow(
      '写真を保存できませんでした'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('getStampImageUrl（表示の控え）', () => {
  it('R2 の原本を指す（Supabase に無い新しい写真も出せる）', () => {
    expect(getStampImageUrl(SIGNED_PATH)).toBe(`https://img.goshuinsanpo.com/${SIGNED_PATH}`);
  });
});

/*
 * 前の版で記録した写真は両方にあり、古い版は今も Supabase に上げる。
 * 片方が消せなくても、もう片方は必ず消しにいき、消し残しは黙らずにエラーにする
 */
describe('deleteStampImage（Supabase と R2 の両方から消す）', () => {
  const expectBothAsked = () => {
    expect(mockRemove).toHaveBeenCalledWith([
      SIGNED_PATH,
      'user-1/thumb-400/1790101744171-au09co.jpg',
      'user-1/view-1200/1790101744171-au09co.jpg',
    ]);
    expect(mockInvoke).toHaveBeenCalledWith('sign-stamp-upload', {
      body: { action: 'delete', paths: [SIGNED_PATH] },
    });
  };

  it('Supabase の原本と縮小版を消し、R2 の原本も消す', async () => {
    await deleteStampImage(SIGNED_PATH);

    expectBothAsked();
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it('R2 の一時の失敗は、もう1回で消す', async () => {
    mockInvoke.mockResolvedValueOnce({ data: null, error: new Error('function down') });

    await expect(deleteStampImage(SIGNED_PATH)).resolves.toBeUndefined();
    expect(mockInvoke).toHaveBeenCalledTimes(2);
  });

  it('R2 から消せなければエラーにする（Supabase からは消しておく）', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('function down') });

    await expect(deleteStampImage(SIGNED_PATH)).rejects.toThrow('function down');
    expectBothAsked();
  });

  it('Supabase から消せなければエラーにする（R2 からは消しておく）', async () => {
    mockRemove.mockResolvedValue({ error: { message: 'storage error' } });

    await expect(deleteStampImage(SIGNED_PATH)).rejects.toThrow('storage error');
    expectBothAsked();
  });
});
