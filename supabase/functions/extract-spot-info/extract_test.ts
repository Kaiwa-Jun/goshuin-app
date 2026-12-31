// Deno ユニットテスト（Jest からは *_test.ts 命名により不可視）
// 実行: deno test supabase/functions/extract-spot-info/extract_test.ts
import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import {
  DAILY_LIMIT,
  handleExtractRequest,
  MEMO_MAX_CHARS,
  type ExtractDeps,
  type StampForExtraction,
} from './extract.ts';

const ME = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-2222-3333-4444-555555555555';
const STAMP = 'aaaaaaaa-2222-3333-4444-555555555555';
const SPOT = 'bbbbbbbb-2222-3333-4444-555555555555';
const TOKEN = 'valid-token';
// 2026-12-31 08:30 JST（UTC ではまだ 12/30）
const NOW = Date.UTC(2026, 11, 30, 23, 30);

interface Opts {
  stamp?: Partial<StampForExtraction & { user_id: string }>;
  countToday?: number;
  extracted?: Record<string, unknown> | null;
  extractError?: boolean;
}

function makeDeps(opts: Opts = {}) {
  const row = { user_id: ME, memo: '駐車場は10台', spot_id: SPOT, ...opts.stamp };
  /** 呼ばれた順。認可と回数の前に費用のかかる処理へ進んでいないことを見る */
  const log: string[] = [];
  const memos: string[] = [];
  let since = '';
  const deps: ExtractDeps = {
    getUserId: async token => (token === TOKEN ? ME : null),
    getOwnStamp: async (stampId, userId) => {
      log.push('stamp');
      return stampId === STAMP && row.user_id === userId
        ? { memo: row.memo, spot_id: row.spot_id }
        : null;
    },
    // 本物は DB の関数 claim_spot_info_extraction
    claimRequest: async (userId, sinceIso, limit) => {
      assertEquals(userId, ME);
      since = sinceIso;
      if ((opts.countToday ?? 0) >= limit) return false;
      log.push('claim');
      return true;
    },
    extract: async memo => {
      log.push('extract');
      memos.push(memo);
      if (opts.extractError) throw new Error('claude 500');
      return opts.extracted === undefined
        ? { parking: { available: true, capacity: 10 } }
        : opts.extracted;
    },
    saveExtracted: async stampId => {
      assertEquals(stampId, STAMP);
      log.push('save');
    },
    aggregate: async spotId => {
      assertEquals(spotId, SPOT);
      log.push('aggregate');
    },
    now: () => NOW,
  };
  return { deps, log, memos, since: () => since };
}

const body = { stamp_id: STAMP };

Deno.test('トークンが無い・無効なら 401 で、何も読まず何も問い合わせない', async () => {
  for (const token of [null, 'bad']) {
    const { deps, log } = makeDeps();
    const res = await handleExtractRequest(deps, token, body);
    assertEquals(res.status, 401);
    assertEquals(log, []);
  }
});

Deno.test('本人の記録なら、1回数えてから取り出し、保存して寺社ごとにまとめる', async () => {
  const { deps, log } = makeDeps();
  const res = await handleExtractRequest(deps, TOKEN, body);
  assertEquals(res.status, 200);
  assertEquals(res.body, {
    success: true,
    extracted: { parking: { available: true, capacity: 10 } },
  });
  assertEquals(log, ['stamp', 'claim', 'extract', 'save', 'aggregate']);
});

Deno.test('ほかの人の記録は、無い記録と同じ 404 で、数えも取り出しもしない', async () => {
  const others = makeDeps({ stamp: { user_id: OTHER } });
  const res = await handleExtractRequest(others.deps, TOKEN, body);
  const missing = makeDeps();
  const none = await handleExtractRequest(missing.deps, TOKEN, { stamp_id: OTHER });
  assertEquals(res.status, 404);
  assertEquals(none, res);
  assertEquals(others.log, ['stamp']);
  assertEquals(missing.log, ['stamp']);
});

Deno.test('本文に user_id を入れても、本人の確かめには使わない', async () => {
  const { deps, log } = makeDeps({ stamp: { user_id: OTHER } });
  const res = await handleExtractRequest(deps, TOKEN, { ...body, user_id: OTHER });
  assertEquals(res.status, 404);
  assertEquals(log, ['stamp']);
});

Deno.test('stamp_id が無い・UUID でないなら 400', async () => {
  for (const stamp_id of [undefined, '', 'x', 1, { eq: STAMP }]) {
    const { deps, log } = makeDeps();
    const res = await handleExtractRequest(deps, TOKEN, { stamp_id });
    assertEquals(res.status, 400);
    assertEquals(log, []);
  }
});

Deno.test('メモが空なら 200 で終わり、回数に数えない', async () => {
  for (const memo of [null, '', ' \n']) {
    const { deps, log } = makeDeps({ stamp: { memo } });
    const res = await handleExtractRequest(deps, TOKEN, body);
    assertEquals(res.status, 200);
    assertEquals(log, ['stamp']);
  }
});

Deno.test('今日（日本時間）の上限に達していたら 429 で、取り出さない', async () => {
  const over = makeDeps({ countToday: DAILY_LIMIT });
  assertEquals((await handleExtractRequest(over.deps, TOKEN, body)).status, 429);
  assertEquals(over.log, ['stamp']);
  assertEquals(Date.parse(over.since()), Date.UTC(2026, 11, 30, 15, 0));

  const last = makeDeps({ countToday: DAILY_LIMIT - 1 });
  assertEquals((await handleExtractRequest(last.deps, TOKEN, body)).status, 200);
});

Deno.test('長いメモは頭から MEMO_MAX_CHARS 文字だけを渡す', async () => {
  const { deps, memos } = makeDeps({ stamp: { memo: 'あ'.repeat(MEMO_MAX_CHARS + 1) } });
  await handleExtractRequest(deps, TOKEN, body);
  assertEquals(memos, ['あ'.repeat(MEMO_MAX_CHARS)]);

  // 絵文字の途中で切らない（壊れた文字は API に断られる）
  const emoji = makeDeps({ stamp: { memo: 'あ' + '⛩🙏'.repeat(MEMO_MAX_CHARS) } });
  await handleExtractRequest(emoji.deps, TOKEN, body);
  assertEquals([...emoji.memos[0]].length, MEMO_MAX_CHARS);
  assertEquals(emoji.memos[0].isWellFormed(), true);
});

Deno.test('取り出せた情報が無ければ保存せず、まとめ直しだけする', async () => {
  for (const extracted of [{}, null]) {
    const { deps, log } = makeDeps({ extracted });
    const res = await handleExtractRequest(deps, TOKEN, body);
    assertEquals(res.body, { success: true, extracted });
    assertEquals(log, ['stamp', 'claim', 'extract', 'aggregate']);
  }
});

Deno.test('取り出しが失敗しても1回に数え、保存もまとめもしない', async () => {
  const { deps, log } = makeDeps({ extractError: true });
  await assertRejects(() => handleExtractRequest(deps, TOKEN, body));
  assertEquals(log, ['stamp', 'claim', 'extract']);
});
