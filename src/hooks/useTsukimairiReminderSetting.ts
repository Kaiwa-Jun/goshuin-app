import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';

import {
  getReminderPermission,
  hasAskedReminderPermission,
  isReminderEnabled,
  requestReminderPermission,
  setReminderPref,
  type ReminderPermission,
} from '@services/tsukimairiReminder';

export interface TsukimairiReminderSetting {
  /** 読み終えるまで null */
  enabled: boolean | null;
  permission: ReminderPermission | null;
  /** あゆみで「知らせてもらう」を出すか（まだ OS に聞いておらず、アプリでも聞いていない） */
  shouldOffer: boolean;
  /** 「知らせてもらう」。OS の許可のダイアログを出す */
  enable: () => Promise<void>;
  /** 設定のスイッチ */
  setEnabled: (on: boolean) => Promise<void>;
}

/**
 * 月参りのお知らせ（Issue #347）のオンオフと許可。
 * iOS の設定で通知を切られたらスイッチも切れて見えるよう、前に出るたびに読み直す（要件 §6）
 */
export function useTsukimairiReminderSetting(): TsukimairiReminderSetting {
  const [enabled, setEnabledState] = useState<boolean | null>(null);
  const [permission, setPermission] = useState<ReminderPermission | null>(null);
  const [asked, setAsked] = useState<boolean | null>(null);

  const load = useCallback(async () => {
    try {
      const [e, p, a] = await Promise.all([
        isReminderEnabled(),
        getReminderPermission(),
        hasAskedReminderPermission(),
      ]);
      setEnabledState(e);
      setPermission(p);
      setAsked(a);
    } catch (err) {
      console.warn('[tsukimairi-reminder] failed to read setting:', err);
    }
  }, []);

  useEffect(() => {
    void load();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void load();
    });
    return () => sub.remove();
  }, [load]);

  const enable = useCallback(async () => {
    await requestReminderPermission();
    await load();
  }, [load]);

  const setEnabled = useCallback(
    async (on: boolean) => {
      if (!on) {
        await setReminderPref(false);
      } else if (permission === 'denied') {
        // 一度断られると、アプリからはもう聞けない。iOS の設定を開く
        await setReminderPref(true);
        await Linking.openSettings();
      } else if (permission !== 'granted') {
        await requestReminderPermission();
      } else {
        await setReminderPref(true);
      }
      await load();
    },
    [permission, load]
  );

  return {
    enabled,
    permission,
    shouldOffer: permission === 'undetermined' && asked === false,
    enable,
    setEnabled,
  };
}
