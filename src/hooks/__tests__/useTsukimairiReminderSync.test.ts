import { AppState } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import type { NavigationContainerRefWithCurrent } from '@react-navigation/native';

import { useTsukimairiReminderSync } from '@hooks/useTsukimairiReminderSync';
import type { RootStackParamList } from '@/navigation/types';

const mockReschedule = jest.fn();
jest.mock('@services/tsukimairiReminder', () => ({
  rescheduleTsukimairiReminders: () => mockReschedule(),
}));
let mockAuth = { user: { id: 'u1' } as { id: string } | null, isLoading: false };
jest.mock('@hooks/useAuth', () => ({ useAuth: () => mockAuth }));

const getLast = Notifications.getLastNotificationResponse as jest.Mock;
const clearLast = Notifications.clearLastNotificationResponse as jest.Mock;
const addListener = Notifications.addNotificationResponseReceivedListener as jest.Mock;

const response = (target: unknown) => ({
  notification: { request: { content: { data: { target } } } },
});

function navRef() {
  return {
    isReady: jest.fn(() => true),
    navigate: jest.fn(),
  } as unknown as NavigationContainerRefWithCurrent<RootStackParamList> & {
    navigate: jest.Mock;
  };
}

let appStateListeners: ((s: string) => void)[] = [];
beforeEach(() => {
  jest.clearAllMocks();
  mockAuth = { user: { id: 'u1' }, isLoading: false };
  appStateListeners = [];
  getLast.mockReturnValue(null);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
    appStateListeners.push(fn as (s: string) => void);
    return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('useTsukimairiReminderSync（月参りのお知らせ。#347）', () => {
  it('ログインの確かめが終わったら予約し直し、ログインが変われば入れ直す', () => {
    mockAuth = { user: null, isLoading: true };
    const nav = navRef();
    const r = renderHook(() => useTsukimairiReminderSync(nav, false));
    expect(mockReschedule).not.toHaveBeenCalled();

    mockAuth = { user: { id: 'u1' }, isLoading: false };
    r.rerender({});
    expect(mockReschedule).toHaveBeenCalledTimes(1);

    mockAuth = { user: null, isLoading: false };
    r.rerender({});
    expect(mockReschedule).toHaveBeenCalledTimes(2);
  });

  it('アプリが前に出たら予約し直す（別の端末の記録を反映）', () => {
    renderHook(() => useTsukimairiReminderSync(navRef(), false));
    mockReschedule.mockClear();

    appStateListeners.forEach(fn => fn('background'));
    expect(mockReschedule).not.toHaveBeenCalled();
    appStateListeners.forEach(fn => fn('active'));
    expect(mockReschedule).toHaveBeenCalledTimes(1);
  });

  it('通知を押したら、その寺社を地図で開く', () => {
    const nav = navRef();
    renderHook(() => useTsukimairiReminderSync(nav, true));
    const onResponse = addListener.mock.calls[0][0];
    onResponse(response({ screen: 'spot', spotId: 's1' }));
    expect(nav.navigate).toHaveBeenCalledWith('MainTabs', {
      screen: 'MapTab',
      params: { screen: 'Map', params: { focusSpotId: 's1' } },
    });
  });

  it('まとめた通知を押したら、あゆみを開く', () => {
    const nav = navRef();
    renderHook(() => useTsukimairiReminderSync(nav, true));
    addListener.mock.calls[0][0](response({ screen: 'list' }));
    expect(nav.navigate).toHaveBeenCalledWith('MainTabs', {
      screen: 'CollectionTab',
      params: { screen: 'CollectionList' },
    });
  });

  it('閉じていたアプリを通知で開いたら、画面の準備ができてから 1 度だけ開き、覚えを消す', () => {
    getLast.mockReturnValue(response({ screen: 'spot', spotId: 's2' }));
    const nav = navRef();
    const r = renderHook(({ ready }) => useTsukimairiReminderSync(nav, ready), {
      initialProps: { ready: false },
    });
    expect(nav.navigate).not.toHaveBeenCalled();

    r.rerender({ ready: true });
    expect(nav.navigate).toHaveBeenCalledTimes(1);
    expect(clearLast).toHaveBeenCalled();
    r.rerender({ ready: true });
    expect(nav.navigate).toHaveBeenCalledTimes(1);
  });

  it('知らない形の通知では何もしない', () => {
    const nav = navRef();
    renderHook(() => useTsukimairiReminderSync(nav, true));
    addListener.mock.calls[0][0](response({ screen: 'other' }));
    addListener.mock.calls[0][0](response(undefined));
    expect(nav.navigate).not.toHaveBeenCalled();
  });
});
