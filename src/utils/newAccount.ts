import type { User } from '@supabase/supabase-js';

/** 登録と最初のログインは 1 つの処理の中で記録されるので、ほぼ同じ時刻になる */
const SAME_SIGN_UP_MS = 10_000;

/**
 * このログインで新しく登録した人か（Issue #396 D-1）。
 *
 * どちらもサーバーの時計なので、端末の時計がずれていても変わらない。
 * 読めないときは前からの人とみなす（入り直した人に登録の案内を出さない）
 */
export function isNewAccount(user: Pick<User, 'created_at' | 'last_sign_in_at'>): boolean {
  if (!user.last_sign_in_at) return false;
  const gap = Date.parse(user.last_sign_in_at) - Date.parse(user.created_at);
  return gap >= 0 && gap <= SAME_SIGN_UP_MS;
}
