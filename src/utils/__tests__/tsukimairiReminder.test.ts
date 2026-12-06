import type { VisitLogRow } from '@services/collection';
import type { VisitPlan } from '@/types/visitPlan';
import {
  MAX_SCHEDULED,
  REMINDER_HOUR,
  reminderDays,
  tsukimairiReminders,
} from '@utils/tsukimairiReminder';

const row = (spot_id: string, spotName: string, visited_at: string): VisitLogRow => ({
  spot_id,
  spotName,
  visited_at,
  spotType: 'shrine',
});

/** 先月まで n ヶ月続いている（今月まだ）。today は 2026-12 を想定 */
const streakUntilNov = (spotId: string, name: string, n: number): VisitLogRow[] =>
  Array.from({ length: n }, (_, i) => {
    // 2026-11 から遡る
    const d = new Date(2026, 10 - i, 10);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return row(spotId, name, `${ym}-10`);
  });

const plan = (plannedOn: string, spots: { id: string; name: string }[]): VisitPlan => ({
  id: `plan-${plannedOn}`,
  plannedOn,
  name: '予定',
  stops: spots.map((s, i) => ({
    spotId: s.id,
    position: i,
    spot: { id: s.id, name: s.name, type: 'shrine', lat: 0, lng: 0 },
  })),
});

describe('reminderDays（知らせる日。要件 §3）', () => {
  it('3〜5 ヶ月目は 1 日と月末の 7 日前', () => {
    expect(reminderDays('2026-10', 3)).toEqual([1, 24]);
    expect(reminderDays('2026-10', 5)).toEqual([1, 24]);
    // 28 日までの 2 月は 21 日
    expect(reminderDays('2027-02', 4)).toEqual([1, 21]);
  });

  it('6〜9 ヶ月目は 1 日・15 日・月末の 7 日前（2026-11-28 にオーナーが決めた）', () => {
    expect(reminderDays('2026-12', 6)).toEqual([1, 15, 24]);
    expect(reminderDays('2026-12', 9)).toEqual([1, 15, 24]);
  });

  it('10 ヶ月目からは毎週金曜', () => {
    // 2026-12 の金曜は 4・11・18・25
    expect(reminderDays('2026-12', 10)).toEqual([4, 11, 18, 25]);
    expect(reminderDays('2026-12', 15)).toEqual([4, 11, 18, 25]);
  });

  it('2 ヶ月目以下は知らせない', () => {
    expect(reminderDays('2026-12', 2)).toEqual([]);
  });
});

describe('tsukimairiReminders', () => {
  it('時刻は 19 時', () => {
    expect(REMINDER_HOUR).toBe(19);
  });

  it('先月まで 2 ヶ月続いて今月まだの寺社に、今月の残りの日だけ知らせる', () => {
    const log = streakUntilNov('s1', '金蛇水神社', 2);
    const result = tsukimairiReminders(log, [], '2026-12-02');
    expect(result).toEqual([
      {
        date: '2026-12-24',
        kind: 'tsukimairi',
        title: '月参り',
        body: '金蛇水神社の月参り、今月は残り7日です',
        target: { screen: 'spot', spotId: 's1' },
      },
    ]);
  });

  it('今日の分も入れる（19 時を過ぎたかは予約するときに見る）', () => {
    const log = streakUntilNov('s1', '金蛇水神社', 2);
    const result = tsukimairiReminders(log, [], '2026-12-01');
    expect(result.map(n => n.date)).toEqual(['2026-12-01', '2026-12-24']);
    expect(result[0].body).toBe('今月も金蛇水神社へ。月参りは2ヶ月続いています');
  });

  it('2 ヶ月以下（先月まで 1 ヶ月）の寺社には言わない', () => {
    const log = streakUntilNov('s1', '金蛇水神社', 1);
    expect(tsukimairiReminders(log, [], '2026-12-01')).toEqual([]);
  });

  it('途切れている寺社には言わない', () => {
    const log = [row('s1', 'A', '2026-08-01'), row('s1', 'A', '2026-09-01')];
    expect(tsukimairiReminders(log, [], '2026-12-01')).toEqual([]);
  });

  it('6〜9 ヶ月目の 15 日は「これから」の文', () => {
    const log = streakUntilNov('s1', '金蛇水神社', 5);
    const result = tsukimairiReminders(log, [], '2026-12-10');
    expect(result[0]).toEqual(
      expect.objectContaining({
        date: '2026-12-15',
        body: '金蛇水神社の月参り、今月の参拝はこれからです（5ヶ月続いています）',
      })
    );
  });

  it('今月行けば満願（12 ヶ月目）なら、満願の文', () => {
    const log = streakUntilNov('s1', '金蛇水神社', 11);
    const result = tsukimairiReminders(log, [], '2026-12-01');
    expect(result.every(n => n.body === '今月参れば、金蛇水神社の月参りは満願です')).toBe(true);
    expect(result.length).toBe(4);
  });

  it('同じ日に複数の寺社が当たる日は 1 通にまとめ、押すとあゆみの一覧', () => {
    const log = [
      ...streakUntilNov('s1', '金蛇水神社', 3),
      ...streakUntilNov('s2', '大崎八幡宮', 2),
      ...streakUntilNov('s3', '塩竈神社', 2),
    ];
    const result = tsukimairiReminders(log, [], '2026-12-20');
    expect(result).toEqual([
      {
        date: '2026-12-24',
        kind: 'tsukimairi',
        title: '月参り',
        body: '金蛇水神社ほか2社の月参り、今月の参拝はこれからです',
        target: { screen: 'list' },
      },
    ]);
  });

  it('今月もう参拝した寺社は、今月は何も言わず、来月の分を入れる', () => {
    const log = [...streakUntilNov('s1', '金蛇水神社', 2), row('s1', '金蛇水神社', '2026-12-03')];
    const result = tsukimairiReminders(log, [], '2026-12-05');
    // 来月（2027-01）は 4 ヶ月目 → 1 日と 24 日
    expect(result.map(n => n.date)).toEqual(['2027-01-01', '2027-01-24']);
    expect(result[0].body).toBe('今月も金蛇水神社へ。月参りは3ヶ月続いています');
  });

  it('今月 1 ヶ月目だけの寺社（来月で 2 ヶ月目）は、来月も言わない', () => {
    const log = [row('s1', 'A', '2026-12-03')];
    expect(tsukimairiReminders(log, [], '2026-12-05')).toEqual([]);
  });

  describe('予定との関係（要件 §4）', () => {
    it('今月の予定に入っている寺社は、予定の日までの月参りの通知を止め、前日に予定の通知を出す', () => {
      const log = streakUntilNov('s1', '金蛇水神社', 5);
      const result = tsukimairiReminders(
        log,
        [plan('2026-12-20', [{ id: 's1', name: '金蛇水神社' }])],
        '2026-12-02'
      );
      expect(result).toEqual([
        expect.objectContaining({ date: '2026-12-19', kind: 'plan', title: '参拝の予定' }),
        // 予定の日を過ぎても記録が無ければ戻る（記録すれば予約し直しで消える）
        expect.objectContaining({ date: '2026-12-24', kind: 'tsukimairi' }),
      ]);
      expect(result[0].body).toBe('明日は金蛇水神社を含む参拝の予定があります');
      expect(result[0].target).toEqual({ screen: 'spot', spotId: 's1' });
    });

    it('月参りの対象を含まない予定の前日には出さない', () => {
      const log = streakUntilNov('s1', '金蛇水神社', 5);
      const result = tsukimairiReminders(
        log,
        [plan('2026-12-20', [{ id: 'x', name: '別の寺' }])],
        '2026-12-02'
      );
      expect(result.some(n => n.kind === 'plan')).toBe(false);
      expect(result.map(n => n.date)).toEqual(['2026-12-15', '2026-12-24']);
    });

    it('過ぎた予定は関係しない', () => {
      const log = streakUntilNov('s1', '金蛇水神社', 5);
      const result = tsukimairiReminders(
        log,
        [plan('2026-12-01', [{ id: 's1', name: '金蛇水神社' }])],
        '2026-12-02'
      );
      expect(result.map(n => n.date)).toEqual(['2026-12-15', '2026-12-24']);
    });

    it('今日が予定の日なら、前日の通知はもう出さない', () => {
      const log = streakUntilNov('s1', '金蛇水神社', 5);
      const result = tsukimairiReminders(
        log,
        [plan('2026-12-15', [{ id: 's1', name: '金蛇水神社' }])],
        '2026-12-15'
      );
      expect(result.map(n => `${n.kind}:${n.date}`)).toEqual(['tsukimairi:2026-12-24']);
    });
  });

  it(`予約は日付の早い順に ${MAX_SCHEDULED} 件まで（iOS は 64 件まで）`, () => {
    expect(MAX_SCHEDULED).toBeLessThanOrEqual(64);
    const log = Array.from({ length: 80 }, (_, i) => streakUntilNov(`s${i}`, `寺${i}`, 2)).flat();
    const plans = Array.from({ length: 80 }, (_, i) =>
      plan(`2026-12-${String((i % 20) + 3).padStart(2, '0')}`, [{ id: `s${i}`, name: `寺${i}` }])
    );
    const result = tsukimairiReminders(log, plans, '2026-12-01');
    expect(result.length).toBeLessThanOrEqual(MAX_SCHEDULED);
    const dates = result.map(n => n.date);
    expect([...dates].sort()).toEqual(dates);
  });
});
