import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { NavigationContainerRefWithCurrent } from '@react-navigation/native';

import { useAuth } from '@hooks/useAuth';
import { rescheduleTsukimairiReminders } from '@services/tsukimairiReminder';
import type { RootStackParamList } from '@/navigation/types';
import type { ReminderTarget } from '@utils/tsukimairiReminder';

/** Expo Web（UI の確かめ用）には端末の通知が無い */
const SUPPORTED = Platform.OS !== 'web';

// アプリを開いている間に届いても、端末の上に出す
if (SUPPORTED) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

function targetOf(response: Notifications.NotificationResponse | null): ReminderTarget | null {
  const target = response?.notification.request.content.data?.target as ReminderTarget | undefined;
  if (!target) return null;
  if (target.screen === 'spot' && typeof target.spotId === 'string') return target;
  if (target.screen === 'list') return target;
  return null;
}

/** 押した通知の行き先。寺社はあゆみの月参りの一覧と同じく地図でその寺社を開く */
export function openReminderTarget(
  navigation: NavigationContainerRefWithCurrent<RootStackParamList>,
  target: ReminderTarget
): void {
  if (!navigation.isReady()) return;
  if (target.screen === 'spot') {
    navigation.navigate('MainTabs', {
      screen: 'MapTab',
      params: { screen: 'Map', params: { focusSpotId: target.spotId } },
    });
  } else {
    navigation.navigate('MainTabs', {
      screen: 'CollectionTab',
      params: { screen: 'CollectionList' },
    });
  }
}

/**
 * 月参りのお知らせ（Issue #347）を、アプリ全体で 1 か所で面倒を見る。
 * - ログインが変わったとき・アプリが前に出たときに予約し直す（別の端末で記録した分もここで反映）
 * - 通知を押したら、その寺社かあゆみを開く
 */
export function useTsukimairiReminderSync(
  navigation: NavigationContainerRefWithCurrent<RootStackParamList>,
  ready: boolean
): void {
  const { user, isLoading } = useAuth();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!SUPPORTED || isLoading) return;
    void rescheduleTsukimairiReminders();
  }, [userId, isLoading]);

  useEffect(() => {
    if (!SUPPORTED) return;
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void rescheduleTsukimairiReminders();
    });
    return () => sub.remove();
  }, []);

  // 閉じていたアプリを通知で開いたとき、画面の準備ができてから 1 度だけ
  const handledColdStart = useRef(false);
  useEffect(() => {
    if (!SUPPORTED || !ready || handledColdStart.current) return;
    handledColdStart.current = true;
    const target = targetOf(Notifications.getLastNotificationResponse());
    if (!target) return;
    // 消さないと、次に普通に開いたときもまた同じ所へ飛ぶ
    Notifications.clearLastNotificationResponse();
    openReminderTarget(navigation, target);
  }, [ready, navigation]);

  useEffect(() => {
    if (!SUPPORTED) return;
    const sub = Notifications.addNotificationResponseReceivedListener(response => {
      const target = targetOf(response);
      if (target) openReminderTarget(navigation, target);
    });
    return () => sub.remove();
  }, [navigation]);
}
