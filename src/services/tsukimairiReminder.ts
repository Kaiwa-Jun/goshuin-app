/**
 * 月参りのお知らせ（Issue #347）の予約・許可・オンオフ。
 *
 * 端末の中で予約するローカル通知だけ（サーバーからの送信・端末のトークンは使わない。要件 §7）。
 * 予約し直すときは、いったん全部取り消してから入れ直す。続けて何度呼ばれても二重にならない。
 * このアプリの通知は月参りと予定の前日だけなので、全部取り消してよい
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

import { supabase } from '@services/supabase';
import { fetchVisitPlans } from '@services/visitPlans';
import type { VisitLogRow } from '@services/collection';
import type { VisitPlan } from '@/types/visitPlan';
import { toLocalDateString } from '@utils/localDate';
import { REMINDER_HOUR, tsukimairiReminders } from '@utils/tsukimairiReminder';

/** 'off' のときだけ止める（許可があれば既定はオン） */
export const REMINDER_PREF_KEY = 'tsukimairiReminder.pref';
/** アプリの中で許可を一度聞いたか。断られたらもう聞かない（要件 §6） */
export const REMINDER_ASKED_KEY = 'tsukimairiReminder.asked';

export type ReminderPermission = 'granted' | 'denied' | 'undetermined';

export async function getReminderPermission(): Promise<ReminderPermission> {
  const { status } = await Notifications.getPermissionsAsync();
  return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
}

export async function hasAskedReminderPermission(): Promise<boolean> {
  return (await AsyncStorage.getItem(REMINDER_ASKED_KEY)) === 'true';
}

/** アプリのスイッチがオンで、OS の許可もあるか */
export async function isReminderEnabled(): Promise<boolean> {
  const [pref, permission] = await Promise.all([
    AsyncStorage.getItem(REMINDER_PREF_KEY),
    getReminderPermission(),
  ]);
  return pref !== 'off' && permission === 'granted';
}

/** OS の許可を聞く。許されたらオンにして予約する */
export async function requestReminderPermission(): Promise<boolean> {
  await AsyncStorage.setItem(REMINDER_ASKED_KEY, 'true');
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== 'granted') return false;
  await AsyncStorage.setItem(REMINDER_PREF_KEY, 'on');
  await rescheduleTsukimairiReminders();
  return true;
}

export async function setReminderPref(on: boolean): Promise<void> {
  await AsyncStorage.setItem(REMINDER_PREF_KEY, on ? 'on' : 'off');
  await rescheduleTsukimairiReminders();
}

/** 記録の寺社と参拝日。読めなければ投げる（空と区別して、今の予約を消さない） */
async function fetchReminderVisitLog(userId: string): Promise<VisitLogRow[]> {
  const { data, error } = await supabase
    .from('stamps')
    .select('spot_id, visited_at, spots!inner(name, type)')
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
  return (
    (data ?? []) as unknown as {
      spot_id: string;
      visited_at: string;
      spots: { name: string; type: string };
    }[]
  ).map(r => ({
    spot_id: r.spot_id,
    visited_at: r.visited_at,
    spotName: r.spots.name,
    spotType: r.spots.type,
  }));
}

function atReminderHour(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d, REMINDER_HOUR, 0, 0, 0);
}

let queue: Promise<void> = Promise.resolve();

/**
 * 月参りと予定の前日の通知を入れ直す。呼ぶ所: アプリを開いたとき・記録の保存／削除・予定の保存／削除。
 * 前の呼び出しが終わってから順に動く（同時に動くと二重に予約される）。失敗は外に投げない
 */
export function rescheduleTsukimairiReminders(now: Date = new Date()): Promise<void> {
  queue = queue
    .then(() => reschedule(now))
    .catch(err => {
      console.warn('rescheduleTsukimairiReminders error:', err);
    });
  return queue;
}

async function reschedule(now: Date): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user || !(await isReminderEnabled())) {
    await Notifications.cancelAllScheduledNotificationsAsync();
    return;
  }

  const visitLog = await fetchReminderVisitLog(session.user.id);
  // 予定が読めなくても月参りは知らせる（予定で止める分が止まらないだけ）
  const plans: VisitPlan[] = await fetchVisitPlans().catch(() => []);
  const notifications = tsukimairiReminders(visitLog, plans, toLocalDateString(now));

  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const n of notifications) {
    const date = atReminderHour(n.date);
    if (date.getTime() <= now.getTime()) continue;
    await Notifications.scheduleNotificationAsync({
      content: { title: n.title, body: n.body, data: { target: n.target } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
    });
  }
}
