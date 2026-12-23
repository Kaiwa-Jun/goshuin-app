import { toLocalDateString } from './localDate';

/**
 * 写真の EXIF から撮影した日を読む。読めない・壊れている・未来の日付なら null。
 *
 * EXIF の "YYYY:MM:DD HH:MM:SS" は、撮った場所の時計の値でタイムゾーンを持たない。
 * Date.parse や UTC を通すと日付がずれるので、年月日の数字だけを使う。
 *
 * DateTime は編集した日に変わるので見ない。位置などのほかの項目も見ない
 */
export function photoTakenDate(
  exif: Record<string, unknown> | null | undefined,
  now: Date = new Date()
): Date | null {
  return parseExifDate(exif?.DateTimeOriginal, now) ?? parseExifDate(exif?.DateTimeDigitized, now);
}

function parseExifDate(value: unknown, now: Date): Date | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}):(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;

  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  const dateString = toLocalDateString(date);
  // 2月30日のような無い日付は Date が別の日に直してしまうので、元の数字と見比べる
  if (dateString !== `${year}-${month}-${day}`) return null;
  if (dateString > toLocalDateString(now)) return null;
  return date;
}
