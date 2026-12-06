import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';

import {
  REMINDER_ASKED_KEY,
  REMINDER_PREF_KEY,
  isReminderEnabled,
  requestReminderPermission,
  rescheduleTsukimairiReminders,
  setReminderPref,
} from '@services/tsukimairiReminder';

const mockGetSession = jest.fn();
const mockFrom = jest.fn();
jest.mock('@services/supabase', () => ({
  supabase: {
    auth: { getSession: (...a: unknown[]) => mockGetSession(...a) },
    from: (...a: unknown[]) => mockFrom(...a),
  },
}));
const mockFetchVisitPlans = jest.fn();
jest.mock('@services/visitPlans', () => ({
  fetchVisitPlans: (...a: unknown[]) => mockFetchVisitPlans(...a),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const getPermissions = Notifications.getPermissionsAsync as jest.Mock;
const requestPermissions = Notifications.requestPermissionsAsync as jest.Mock;
const schedule = Notifications.scheduleNotificationAsync as jest.Mock;
const cancelAll = Notifications.cancelAllScheduledNotificationsAsync as jest.Mock;

function stampsResult(result: { data: unknown; error: unknown }) {
  const self: Record<string, unknown> = {};
  self.select = () => self;
  self.eq = () => self;
  self.then = (resolve: (v: unknown) => void) => resolve(result);
  return self;
}

/** 金蛇水神社に 10・11 月と参拝（12 月まだ）→ 12 月は 3 ヶ月目 → 12/1 と 12/24 */
const STAMPS = [
  { spot_id: 's1', visited_at: '2026-10-10', spots: { name: '金蛇水神社', type: 'shrine' } },
  { spot_id: 's1', visited_at: '2026-11-10', spots: { name: '金蛇水神社', type: 'shrine' } },
];

function setStorage(values: Record<string, string>) {
  getItem.mockImplementation((key: string) => Promise.resolve(values[key] ?? null));
}

beforeEach(() => {
  jest.clearAllMocks();
  setStorage({});
  getPermissions.mockResolvedValue({ status: 'granted' });
  mockGetSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } });
  mockFrom.mockReturnValue(stampsResult({ data: STAMPS, error: null }));
  mockFetchVisitPlans.mockResolvedValue([]);
});

describe('isReminderEnabled', () => {
  it('OS の許可があり、スイッチを切っていなければオン', async () => {
    expect(await isReminderEnabled()).toBe(true);
  });

  it('スイッチを切っていればオフ', async () => {
    setStorage({ [REMINDER_PREF_KEY]: 'off' });
    expect(await isReminderEnabled()).toBe(false);
  });

  it('iOS の設定で通知を切られていればオフ', async () => {
    getPermissions.mockResolvedValue({ status: 'denied' });
    expect(await isReminderEnabled()).toBe(false);
  });
});

describe('rescheduleTsukimairiReminders', () => {
  it('全部取り消してから、今日より後の分を 19 時に予約する', async () => {
    await rescheduleTsukimairiReminders(new Date(2026, 11, 1, 20, 0));

    expect(cancelAll).toHaveBeenCalledTimes(1);
    // 12/1 の 19 時はもう過ぎているので 12/24 だけ
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule).toHaveBeenCalledWith({
      content: {
        title: '月参り',
        body: '金蛇水神社の月参り、今月は残り7日です',
        data: { target: { screen: 'spot', spotId: 's1' } },
      },
      trigger: { type: 'date', date: new Date(2026, 11, 24, 19, 0, 0, 0) },
    });
    expect(cancelAll.mock.invocationCallOrder[0]).toBeLessThan(
      schedule.mock.invocationCallOrder[0]
    );
  });

  it('19 時より前なら今日の分も入れる', async () => {
    await rescheduleTsukimairiReminders(new Date(2026, 11, 1, 9, 0));
    expect(schedule).toHaveBeenCalledTimes(2);
  });

  it('続けて呼ばれても二重にならない（順に動き、毎回取り消してから入れる）', async () => {
    const now = new Date(2026, 11, 1, 9, 0);
    await Promise.all([rescheduleTsukimairiReminders(now), rescheduleTsukimairiReminders(now)]);
    expect(cancelAll).toHaveBeenCalledTimes(2);
    const order = [
      ...cancelAll.mock.invocationCallOrder.map(o => ({ o, k: 'c' })),
      ...schedule.mock.invocationCallOrder.map(o => ({ o, k: 's' })),
    ]
      .sort((a, b) => a.o - b.o)
      .map(x => x.k)
      .join('');
    expect(order).toBe('csscss');
  });

  it('ログインしていなければ取り消すだけ', async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    await rescheduleTsukimairiReminders(new Date(2026, 11, 1, 9, 0));
    expect(cancelAll).toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
  });

  it('オフなら取り消すだけ', async () => {
    setStorage({ [REMINDER_PREF_KEY]: 'off' });
    await rescheduleTsukimairiReminders(new Date(2026, 11, 1, 9, 0));
    expect(cancelAll).toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
  });

  it('記録が読めなければ、今の予約を消さない', async () => {
    mockFrom.mockReturnValue(stampsResult({ data: null, error: { message: 'offline' } }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await rescheduleTsukimairiReminders(new Date(2026, 11, 1, 9, 0));
    expect(cancelAll).not.toHaveBeenCalled();
    expect(schedule).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('予定が読めなくても月参りは予約する', async () => {
    mockFetchVisitPlans.mockRejectedValue(new Error('offline'));
    await rescheduleTsukimairiReminders(new Date(2026, 11, 1, 9, 0));
    expect(schedule).toHaveBeenCalledTimes(2);
  });
});

describe('requestReminderPermission', () => {
  it('聞いたことを覚え、許されたらオンにして予約する', async () => {
    getPermissions.mockResolvedValue({ status: 'granted' });
    requestPermissions.mockResolvedValue({ status: 'granted' });
    expect(await requestReminderPermission()).toBe(true);
    expect(setItem).toHaveBeenCalledWith(REMINDER_ASKED_KEY, 'true');
    expect(setItem).toHaveBeenCalledWith(REMINDER_PREF_KEY, 'on');
    expect(cancelAll).toHaveBeenCalled();
  });

  it('断られたら false（聞いたことは覚える）', async () => {
    requestPermissions.mockResolvedValue({ status: 'denied' });
    expect(await requestReminderPermission()).toBe(false);
    expect(setItem).toHaveBeenCalledWith(REMINDER_ASKED_KEY, 'true');
    expect(setItem).not.toHaveBeenCalledWith(REMINDER_PREF_KEY, 'on');
  });
});

describe('setReminderPref', () => {
  it('切ると覚えて、予約を取り消す', async () => {
    await setReminderPref(false);
    expect(setItem).toHaveBeenCalledWith(REMINDER_PREF_KEY, 'off');
    expect(cancelAll).toHaveBeenCalled();
  });
});
