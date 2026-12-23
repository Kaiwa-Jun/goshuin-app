import { photoTakenDate } from '../photoTakenDate';
import { toLocalDateString } from '../localDate';

const now = new Date(2026, 11, 23, 22, 0);
const read = (exif: Record<string, unknown> | null | undefined) => {
  const date = photoTakenDate(exif, now);
  return date && toLocalDateString(date);
};

describe('photoTakenDate', () => {
  it('撮影日時の日付をそのまま返す', () => {
    expect(read({ DateTimeOriginal: '2024:05:03 14:20:11' })).toBe('2024-05-03');
  });

  // UTC を経由すると、JST の深夜は前日・夜は翌日にずれる
  it.each(['2024:05:03 00:10:00', '2024:05:03 08:59:59', '2024:05:03 23:59:59'])(
    '時刻が %s でも日付がずれない',
    value => {
      expect(read({ DateTimeOriginal: value })).toBe('2024-05-03');
    }
  );

  it('撮影日時が無ければ、デジタル化した日時を使う', () => {
    expect(read({ DateTimeDigitized: '2023:01:02 09:00:00' })).toBe('2023-01-02');
  });

  // DateTime は編集した日に変わるので、撮影日としては使わない
  it('ファイルを変えた日時（DateTime）は使わない', () => {
    expect(read({ DateTime: '2025:01:02 09:00:00' })).toBeNull();
  });

  it.each([
    ['EXIF が無い', undefined],
    ['EXIF が null', null],
    ['日付の項目が無い', { Make: 'Apple' }],
    ['空の文字', { DateTimeOriginal: '' }],
    ['0 で埋めた値', { DateTimeOriginal: '0000:00:00 00:00:00' }],
    ['空白で埋めた値', { DateTimeOriginal: '    :  :     :  :  ' }],
    ['無い日付', { DateTimeOriginal: '2024:02:30 10:00:00' }],
    ['無い月', { DateTimeOriginal: '2024:13:01 10:00:00' }],
    ['文字でない値', { DateTimeOriginal: 20240503 }],
  ])('%sときは null', (_name, exif) => {
    expect(read(exif)).toBeNull();
  });

  it('今日は使い、明日より先は使わない', () => {
    expect(read({ DateTimeOriginal: '2026:12:23 23:30:00' })).toBe('2026-12-23');
    expect(read({ DateTimeOriginal: '2026:12:24 00:00:00' })).toBeNull();
  });
});
