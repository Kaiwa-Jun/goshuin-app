/**
 * 月参りのお知らせ（Issue #347）で、どの日に何を知らせるかを決める。
 *
 * 要件: docs/design/2026-10-tsukimairi-reminder-spec.md
 * - 先月までに 2 ヶ月以上続いていて、今月まだの寺社が対象（今月行けば N = 続いた月数 + 1 ヶ月目）
 * - 3〜5 ヶ月目は 1 日・月末の 7 日前、6〜9 ヶ月目は 1 日・15 日・月末の 7 日前、10 ヶ月目からは毎週金曜
 * - 同じ日に当たる寺社は 1 通にまとめる
 * - 予定にその寺社が入っていれば予定の日までは止め、予定の前日に予定の通知を出す
 *
 * 予約の範囲は、今月の残りと、今月の記録がもう付いている寺社の来月の分（要件 §7）。
 * 予約し直すたびに全部入れ直すので、ここは今日から先の全体を返すだけの純粋な関数にする。
 *
 * ⚠️ `visited_at` を Date にしない（端末の時差で月がずれる。#204）。暦の計算だけ Date を使う
 */
import type { VisitLogRow } from '@services/collection';
import type { VisitPlan } from '@/types/visitPlan';
import { MANGAN_MONTHS, monthsOf, tsukimairiOf } from '@utils/tsukimairi';

/** 届く時刻（2026-11-28 にオーナーが決めた） */
export const REMINDER_HOUR = 19;
/** iOS が予約できる通知は 64 件まで。余裕を残す */
export const MAX_SCHEDULED = 60;

const FIRST_TARGET_MONTH = 3;
const WEEKLY_FROM = 10;
const THRICE_FROM = 6;
const FRIDAY = 5;

export type ReminderTarget = { screen: 'spot'; spotId: string } | { screen: 'list' };

export interface ReminderNotification {
  /** YYYY-MM-DD（端末の暦） */
  date: string;
  kind: 'tsukimairi' | 'plan';
  title: string;
  body: string;
  /** 押したときに開く所 */
  target: ReminderTarget;
}

const pad = (n: number) => String(n).padStart(2, '0');

function addMonths(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function lastDayOf(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

function previousDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const prev = new Date(y, m - 1, d - 1);
  return `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}-${pad(prev.getDate())}`;
}

/** 今月行けば n ヶ月目のとき、その月に知らせる日（昇順） */
export function reminderDays(ym: string, n: number): number[] {
  if (n < FIRST_TARGET_MONTH) return [];
  const last = lastDayOf(ym);
  if (n >= WEEKLY_FROM) {
    const [y, m] = ym.split('-').map(Number);
    const days: number[] = [];
    for (let d = 1; d <= last; d += 1) {
      if (new Date(y, m - 1, d).getDay() === FRIDAY) days.push(d);
    }
    return days;
  }
  return n >= THRICE_FROM ? [1, 15, last - 7] : [1, last - 7];
}

type DayKind = 'first' | 'mid' | 'last';

interface Hit {
  date: string;
  spotId: string;
  spotName: string;
  /** 今月行けば何ヶ月目か */
  n: number;
  dayKind: DayKind;
}

function singleBody(hit: Hit): string {
  const name = hit.spotName;
  if (hit.n % MANGAN_MONTHS === 0) return `今月参れば、${name}の月参りは満願です`;
  const months = hit.n - 1;
  switch (hit.dayKind) {
    case 'first':
      return `今月も${name}へ。月参りは${months}ヶ月続いています`;
    case 'last':
      return `${name}の月参り、今月は残り7日です`;
    default:
      return `${name}の月参り、今月の参拝はこれからです（${months}ヶ月続いています）`;
  }
}

export function tsukimairiReminders(
  visitLog: VisitLogRow[],
  plans: VisitPlan[],
  today: string
): ReminderNotification[] {
  const thisMonth = today.slice(0, 7);
  const nextMonth = addMonths(thisMonth, 1);

  const bySpot = new Map<string, { name: string; dates: string[] }>();
  for (const r of visitLog) {
    const entry = bySpot.get(r.spot_id) ?? { name: r.spotName, dates: [] };
    entry.dates.push(r.visited_at);
    bySpot.set(r.spot_id, entry);
  }

  // 今日から先の予定（今日の予定も、その日までは月参りを止める）
  const upcoming = plans.filter(p => p.plannedOn >= today);
  /** その寺社を含む、その月の予定のうち最後の日。その日までは月参りを止める */
  const holdUntil = (spotId: string, ym: string): string | null => {
    const dates = upcoming
      .filter(p => p.plannedOn.startsWith(ym) && p.stops.some(s => s.spotId === spotId))
      .map(p => p.plannedOn)
      .sort();
    return dates.length > 0 ? dates[dates.length - 1] : null;
  };

  const hits: Hit[] = [];
  /** 月参りの対象の寺社と、その月（予定の前日の通知に使う） */
  const targets = new Map<string, { name: string; n: number; months: Set<string> }>();

  for (const [spotId, { name, dates }] of bySpot) {
    const { current } = tsukimairiOf(dates, today);
    if (current < FIRST_TARGET_MONTH - 1) continue;
    const visitedThisMonth = monthsOf(dates).includes(thisMonth);
    // 今月まだなら今月の分、今月もう参拝したなら来月の分
    const ym = visitedThisMonth ? nextMonth : thisMonth;
    const n = current + 1;
    const hold = holdUntil(spotId, ym);
    const last = lastDayOf(ym);
    const weekly = n >= WEEKLY_FROM;

    const target = targets.get(spotId) ?? { name, n, months: new Set<string>() };
    target.months.add(ym);
    targets.set(spotId, target);

    for (const day of reminderDays(ym, n)) {
      const date = `${ym}-${pad(day)}`;
      if (date < today) continue;
      if (hold && date <= hold) continue;
      const dayKind: DayKind = weekly
        ? 'mid'
        : day === 1
          ? 'first'
          : day === last - 7
            ? 'last'
            : 'mid';
      hits.push({ date, spotId, spotName: name, n, dayKind });
    }
  }

  const notifications: ReminderNotification[] = [];

  // 同じ日は 1 通に。長く続いている寺社を先に名指す
  const byDate = new Map<string, Hit[]>();
  for (const hit of hits) {
    byDate.set(hit.date, [...(byDate.get(hit.date) ?? []), hit]);
  }
  for (const [date, dayHits] of byDate) {
    const sorted = [...dayHits].sort((a, b) => b.n - a.n);
    const head = sorted[0];
    notifications.push(
      sorted.length === 1
        ? {
            date,
            kind: 'tsukimairi',
            title: '月参り',
            body: singleBody(head),
            target: { screen: 'spot', spotId: head.spotId },
          }
        : {
            date,
            kind: 'tsukimairi',
            title: '月参り',
            body: `${head.spotName}ほか${sorted.length - 1}社の月参り、今月の参拝はこれからです`,
            target: { screen: 'list' },
          }
    );
  }

  // 予定の前日。月参りの対象の寺社を含む予定だけ
  for (const p of upcoming) {
    const eve = previousDate(p.plannedOn);
    if (eve < today) continue;
    const ym = p.plannedOn.slice(0, 7);
    const hit = p.stops.find(s => targets.get(s.spotId)?.months.has(ym));
    if (!hit) continue;
    notifications.push({
      date: eve,
      kind: 'plan',
      title: '参拝の予定',
      body: `明日は${targets.get(hit.spotId)!.name}を含む参拝の予定があります`,
      target: { screen: 'spot', spotId: hit.spotId },
    });
  }

  return notifications
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1))
    .slice(0, MAX_SCHEDULED);
}
