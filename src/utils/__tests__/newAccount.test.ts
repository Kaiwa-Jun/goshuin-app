import { isNewAccount } from '@utils/newAccount';

const CREATED_AT = '2027-01-12T00:00:00.000000Z';

describe('isNewAccount（#396 AC-1）', () => {
  it.each([
    ['同じ時刻', '2027-01-12T00:00:00.000000Z', true],
    ['10 秒あと', '2027-01-12T00:00:10.000000Z', true],
    ['11 秒あと（入り直した人）', '2027-01-12T00:00:11.000000Z', false],
    ['登録より前', '2027-01-11T23:59:59.000000Z', false],
    ['無い', undefined, false],
    ['日付として読めない', 'unknown', false],
  ])('最後のログインが%s → %s', (_label, last_sign_in_at, expected) => {
    expect(isNewAccount({ created_at: CREATED_AT, last_sign_in_at })).toBe(expected);
  });
});
