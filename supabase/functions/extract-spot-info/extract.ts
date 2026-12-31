// 記録のメモから寺社の情報を取り出す前の判定（本人か・本人の記録か・今日の回数）。
// Supabase・Claude・時計を注入し、判定だけを Deno テストで固定する（research-spot と同じ形）。
import { toJstDate } from '../_shared/instagram.ts';

/** 1人1日の上限。昔の参拝をまとめて記録する日でも届かない数にする（アプリは1回の保存で1回だけ呼ぶ） */
export const DAILY_LIMIT = 100;
/** Claude に渡すメモの長さの上限 */
export const MEMO_MAX_CHARS = 4000;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export interface StampForExtraction {
  memo: string | null;
  spot_id: string;
}

export interface ExtractDeps {
  /** トークンから本人の id を得る。無効なら null */
  getUserId(token: string): Promise<string | null>;
  /** 本人の記録だけを返す。無い・ほかの人のものなら null */
  getOwnStamp(stampId: string, userId: string): Promise<StampForExtraction | null>;
  /** sinceIso 以降の本人の回数が limit 未満なら1回数えて true、limit 以上なら false */
  claimRequest(userId: string, sinceIso: string, limit: number): Promise<boolean>;
  /** モデルの出力が JSON の null のこともある */
  extract(memo: string): Promise<object | null>;
  saveExtracted(stampId: string, extracted: object): Promise<void>;
  aggregate(spotId: string): Promise<void>;
  now(): number;
}

export type ExtractOutcome = { status: number; body: Record<string, unknown> };

const fail = (status: number, error: string): ExtractOutcome => ({ status, body: { error } });

export async function handleExtractRequest(
  deps: ExtractDeps,
  token: string | null,
  body: Record<string, unknown>
): Promise<ExtractOutcome> {
  const userId = token ? await deps.getUserId(token) : null;
  if (!userId) return fail(401, 'unauthorized');

  const stampId = body.stamp_id;
  if (typeof stampId !== 'string' || !UUID.test(stampId)) return fail(400, 'invalid stamp_id');

  const stamp = await deps.getOwnStamp(stampId, userId);
  if (!stamp) return fail(404, 'stamp not found');

  const memo = stamp.memo?.trim();
  if (!memo) return { status: 200, body: { message: 'No memo to extract' } };

  // 先に数える（Claude が失敗しても1回）。「今日」は日本時間の 0 時から
  const today = toJstDate(new Date(deps.now()).toISOString());
  if (!(await deps.claimRequest(userId, `${today}T00:00:00+09:00`, DAILY_LIMIT))) {
    return fail(429, 'daily limit');
  }

  const extracted = await deps.extract([...memo].slice(0, MEMO_MAX_CHARS).join(''));
  if (extracted && Object.keys(extracted).length > 0) {
    await deps.saveExtracted(stampId, extracted);
  }
  await deps.aggregate(stamp.spot_id);

  return { status: 200, body: { success: true, extracted } };
}
