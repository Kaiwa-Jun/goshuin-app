import { MaterialIcons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Alert,
  DevSettings,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card } from '@components/common/Card';
import { useAuth } from '@hooks/useAuth';
import { useOnboarding } from '@hooks/useOnboarding';
import { usePlus } from '@hooks/usePlus';
import { useTsukimairiReminderSetting } from '@hooks/useTsukimairiReminderSetting';
import { PlusSettingsCard } from '@components/plus/PlusSettingsCard';
import { PlusThanksToast } from '@components/plus/PlusThanksToast';
import { BILLING_ENABLED } from '@/constants/plus';
import { clearAutoPlayShown } from '@services/annualReport';
import { openAppStoreWriteReview } from '@services/storeReview';
import { DEV_AS_DECEMBER_KEY } from '@utils/annualReport';
import { annualReportNow } from '@utils/annualReportNow';
import { ANNUAL_SAMPLE_YEAR } from '@utils/annualReportSample';
import { jstYearMonth } from '@utils/jstDate';
import { colors } from '@theme/colors';
import { spacing } from '@theme/spacing';
import { typography } from '@theme/typography';
import type { MainTabScreenProps } from '@/navigation/types';

type Props = MainTabScreenProps<'Settings'>;

export function SettingsScreen({ navigation, route }: Props) {
  const { user, isAuthenticated, signOut } = useAuth();
  const { resetOnboarding } = useOnboarding();
  const appVersion = Constants.expoConfig?.version ?? '不明';
  // OS の権限はアプリから直接トグルできないため、状態の表示と設定アプリへの導線だけ持つ
  const [locationGranted, setLocationGranted] = useState<boolean | null>(null);
  const plus = usePlus();
  const reminder = useTsukimairiReminderSetting();
  // プラスの画面で買って戻ってきたら一言（Issue #270 D-12）。読んだら params から消す
  const purchased = route.params?.purchased;
  const [thanks, setThanks] = useState(false);
  useEffect(() => {
    if (!purchased) return;
    setThanks(true);
    navigation.setParams({ purchased: undefined });
  }, [navigation, purchased]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (!cancelled) setLocationGranted(status === Location.PermissionStatus.GRANTED);
      } catch (e) {
        // 取得に失敗しても行自体は出す。握り潰さずログには残す
        console.warn('[settings] failed to read location permission:', e);
        if (!cancelled) setLocationGranted(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const displayName = isAuthenticated
    ? (user?.user_metadata?.full_name as string) || 'ユーザー'
    : 'ゲスト';

  const displayEmail = isAuthenticated ? (user?.email ?? '未設定') : '未設定';

  const handleLogout = async () => {
    const result = await signOut();
    if (!result.success) {
      Alert.alert('エラー', result.error.message);
    }
  };

  const handleLogin = () => {
    const parent = navigation.getParent();
    if (parent) {
      parent.navigate('Login');
    }
  };

  const handleDeleteAccount = () => {
    const parent = navigation.getParent();
    if (parent) {
      parent.navigate('AccountDeletion');
    }
  };

  /** 開発用。印を消してオンボーディングへ戻る */
  const handleReplayOnboarding = async () => {
    await resetOnboarding();
    navigation.getParent()?.navigate('Onboarding');
  };

  /*
   * 開発用。年報（Issue #274 D-19）。ゲストは見本を開く（Expo Web はログインできないので、
   * Web で年報を見るにはこれが要る）
   */
  const handleOpenAnnualReport = () => {
    const year = jstYearMonth(annualReportNow()).year;
    navigation
      .getParent()
      ?.navigate(
        'AnnualReport',
        isAuthenticated ? { year } : { year: ANNUAL_SAMPLE_YEAR, sample: 'full' }
      );
  };

  /** 開発用。記録が2枚の見本で、データの足りないシーンを飛ばす形を見る */
  const handleOpenAnnualReportFew = () => {
    navigation.getParent()?.navigate('AnnualReport', { year: ANNUAL_SAMPLE_YEAR, sample: 'few' });
  };

  /**
   * 開発用。今の年の印を消し、読み込み直したアプリを12月として扱う。
   * スプラッシュ → メインのタブ → 判定 → 再生 の本物の起動の経路をそのまま通して確かめる
   */
  const handleTryAutoPlay = async () => {
    if (!user) {
      Alert.alert('ログインしてから試してください');
      return;
    }
    await clearAutoPlayShown(jstYearMonth(annualReportNow()).year, user.id);
    await AsyncStorage.setItem(DEV_AS_DECEMBER_KEY, '1');
    DevSettings.reload();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        testID="settings-scroll"
      >
        <Text style={styles.header}>設定</Text>

        {/* Account Section */}
        <View style={styles.section} testID="settings-section-account">
          <Text style={styles.sectionTitle}>アカウント</Text>
          <Card>
            <View style={styles.row}>
              <MaterialIcons name="person" size={24} color={colors.gray[500]} />
              <Text style={styles.rowLabel}>{displayName}</Text>
            </View>
            <View style={styles.row}>
              <MaterialIcons name="email" size={24} color={colors.gray[500]} />
              <Text style={styles.rowLabel}>{displayEmail}</Text>
            </View>
            {/* ログアウトと削除は画面の一番下（取り消せない操作は最後に置く / Issue #310） */}
            {!isAuthenticated && (
              <>
                <View style={styles.divider} />
                <TouchableOpacity
                  style={styles.row}
                  accessibilityRole="button"
                  onPress={handleLogin}
                >
                  <MaterialIcons name="login" size={24} color={colors.primary[500]} />
                  <Text style={styles.loginText}>ログイン</Text>
                </TouchableOpacity>
              </>
            )}
          </Card>
        </View>

        {/* 課金のスイッチが入るまでは出さない（買えても何も増えないため / Issue #270 D-13） */}
        {BILLING_ENABLED && (
          <View style={styles.section} testID="settings-section-plus">
            <Text style={styles.sectionTitle}>プラス</Text>
            <PlusSettingsCard
              plus={plus}
              isAuthenticated={isAuthenticated}
              onPress={() => {
                const parent = navigation.getParent();
                if (isAuthenticated) parent?.navigate('Plus');
                else parent?.navigate('Login');
              }}
            />
          </View>
        )}

        {/* Guideline 1.2（UGC）対応で「公開設定」セクションを外した（Issue #147）。
            v1.1 で通報・ブロック・EULA を実装したらここに戻す */}

        {/* 月参りのお知らせ（Issue #347）。アプリ全体で 1 つだけ。寺社ごとのスイッチは作らない */}
        {isAuthenticated && (
          <View style={styles.section} testID="settings-section-notification">
            <Text style={styles.sectionTitle}>お知らせ</Text>
            <Card>
              <View style={styles.publicRow}>
                <View style={styles.publicLabelContainer}>
                  <Text style={styles.rowLabel}>月参りのお知らせ</Text>
                  <Text style={styles.publicDescription}>
                    続いている月参りで、今月まだのときに19時にお知らせします
                  </Text>
                </View>
                <Switch
                  value={reminder.enabled === true}
                  disabled={reminder.enabled === null}
                  onValueChange={on => void reminder.setEnabled(on)}
                  trackColor={{ true: colors.primary[500] }}
                  testID="tsukimairi-reminder-switch"
                />
              </View>
            </Card>
          </View>
        )}

        <View style={styles.section} testID="settings-section-location">
          <Text style={styles.sectionTitle}>位置情報</Text>
          <Card>
            <TouchableOpacity
              style={styles.row}
              accessibilityRole="button"
              onPress={() => Linking.openSettings()}
              testID="location-settings-row"
            >
              <Text style={styles.rowLabel}>現在地の利用</Text>
              <View style={styles.rowRight}>
                {locationGranted !== null && (
                  <Text style={styles.rowValue}>{locationGranted ? '許可済み' : '未許可'}</Text>
                )}
                <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
              </View>
            </TouchableOpacity>
          </Card>
        </View>

        {/*
         * 開発中だけ出す。一度終えるとオンボーディングは二度と出ないので、
         * 実機で見るにはアプリを入れ直すしかなかった。
         * __DEV__ で囲ってあるので本番の束には入らない
         */}
        {__DEV__ && (
          <View style={styles.section} testID="settings-section-dev">
            <Text style={styles.sectionTitle}>開発用</Text>
            <Card>
              <TouchableOpacity
                style={styles.row}
                accessibilityRole="button"
                onPress={handleReplayOnboarding}
                testID="replay-onboarding-row"
              >
                <Text style={styles.rowLabel}>オンボーディングをもう一度見る</Text>
                <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.row}
                accessibilityRole="button"
                onPress={handleOpenAnnualReport}
                testID="dev-annual-report-row"
              >
                <Text style={styles.rowLabel}>年報を見る</Text>
                <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.row}
                accessibilityRole="button"
                onPress={handleOpenAnnualReportFew}
                testID="dev-annual-report-few-row"
              >
                <Text style={styles.rowLabel}>年報の見本を見る（記録が2枚）</Text>
                <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
              </TouchableOpacity>
              {/* Web はログインできず、react-native-web には DevSettings が無い */}
              {Platform.OS !== 'web' && (
                <TouchableOpacity
                  style={styles.row}
                  accessibilityRole="button"
                  onPress={handleTryAutoPlay}
                  testID="dev-annual-autoplay-row"
                >
                  <Text style={styles.rowLabel}>12月として自動再生を試す</Text>
                  <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
                </TouchableOpacity>
              )}
            </Card>
          </View>
        )}

        <View style={styles.section} testID="settings-section-app-info">
          <Text style={styles.sectionTitle}>アプリ情報</Text>
          <Card>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>バージョン</Text>
              <Text style={styles.rowValue}>{appVersion}</Text>
            </View>
            <TouchableOpacity
              style={styles.row}
              accessibilityRole="button"
              onPress={() => {
                const parent = navigation.getParent();
                if (parent) parent.navigate('TermsOfService');
              }}
            >
              <Text style={styles.rowLabel}>利用規約</Text>
              <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.row}
              accessibilityRole="button"
              onPress={() => {
                const parent = navigation.getParent();
                if (parent) parent.navigate('PrivacyPolicy');
              }}
            >
              <Text style={styles.rowLabel}>プライバシーポリシー</Text>
              <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
            </TouchableOpacity>
            {/*
             * 評価を書きたい人の入口（Issue #288 D-9）。アプリの外へ出る行なのでいちばん下に置く。
             * ここではシステムの依頼を呼ばない（ボタンを押した結果として呼ばない。D-8）。
             * Android は Google Play が未公開・Web は配らないので iOS だけ（D-10）
             */}
            {Platform.OS === 'ios' && (
              <TouchableOpacity
                style={styles.row}
                accessibilityRole="link"
                testID="store-review-row"
                onPress={() => {
                  openAppStoreWriteReview().catch(() =>
                    Alert.alert('App Store を開けませんでした')
                  );
                }}
              >
                <Text style={styles.rowLabel}>App Store でレビューを書く</Text>
                <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
              </TouchableOpacity>
            )}
          </Card>
        </View>

        {/* 取り消せない操作は画面の一番下に置き、削除を最後にする（Issue #310） */}
        {isAuthenticated && (
          <View style={styles.section} testID="settings-section-account-actions">
            <Card>
              <TouchableOpacity
                style={styles.row}
                accessibilityRole="button"
                onPress={handleLogout}
              >
                <MaterialIcons name="logout" size={24} color={colors.error} />
                <Text style={styles.logoutText}>ログアウト</Text>
              </TouchableOpacity>
              {/* App Store Guideline 5.1.1(v): アカウント作成があるアプリは
                アプリ内から削除を開始できなければならない（Issue #134） */}
              <TouchableOpacity
                style={styles.row}
                accessibilityRole="button"
                onPress={handleDeleteAccount}
                testID="delete-account-row"
              >
                <MaterialIcons name="delete-forever" size={24} color={colors.error} />
                <Text style={styles.logoutText}>アカウントを削除</Text>
                <MaterialIcons name="chevron-right" size={24} color={colors.gray[400]} />
              </TouchableOpacity>
            </Card>
          </View>
        )}
      </ScrollView>
      {thanks && <PlusThanksToast onDone={() => setThanks(false)} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.backgroundGrouped,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing['4xl'],
    // セクション同士の距離。見出しと中身の距離（section の gap）より大きくして、
    // 見出しがどちらの塊のものか読み取れるようにする
    gap: spacing['3xl'],
  },
  header: {
    ...typography.h2,
    color: colors.gray[900],
  },
  // 見出しと中身は1つの入れ物に入れる。個別の margin で組むと付け忘れる
  section: {
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.h3,
    color: colors.gray[800],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  rowLabel: {
    ...typography.body,
    color: colors.gray[700],
    flex: 1,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowValue: {
    ...typography.body,
    color: colors.gray[500],
  },
  divider: {
    height: 1,
    backgroundColor: colors.gray[200],
  },
  logoutText: {
    ...typography.body,
    color: colors.error,
    flex: 1,
  },
  loginText: {
    ...typography.body,
    color: colors.primary[500],
    flex: 1,
  },
  publicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  publicLabelContainer: {
    flex: 1,
  },
  publicDescription: {
    ...typography.caption,
    color: colors.gray[500],
    marginTop: spacing.xs,
  },
});
