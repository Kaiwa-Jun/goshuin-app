import React, { useEffect, useState } from 'react';
import {
  Alert,
  BackHandler,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import * as AppleAuthentication from 'expo-apple-authentication';

import { FirstRecordGuide } from '@components/common/FirstRecordGuide';
import { SigningInRow } from '@components/common/SigningInRow';
import { useAuth } from '@hooks/useAuth';
import type { AuthResult } from '@services/auth';
import type { RootStackScreenProps } from '@/navigation/types';
import { colors } from '@theme/colors';
import { typography } from '@theme/typography';
import { spacing, borderRadius } from '@theme/spacing';
import { shadows } from '@theme/shadows';
import { isNewAccount } from '@utils/newAccount';

type Props = RootStackScreenProps<'Login'>;

export function LoginScreen({ navigation }: Props) {
  const { signInWithGoogle, signInWithApple, isSigningIn } = useAuth();

  // 新しく登録した人には、元の画面に戻る前に最初の記録への案内を出す（Issue #396）
  const [showGuide, setShowGuide] = useState(false);

  // ログイン中に閉じると、登録は済むのに案内が出ない。下へのスワイプ（iOS）も
  // 戻る操作（Android）も、結果が返るまで止める（D-6）
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !isSigningIn });
    if (!isSigningIn) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [navigation, isSigningIn]);

  const handleResult = (result: AuthResult) => {
    if (result.success) {
      if (isNewAccount(result.user)) setShowGuide(true);
      else navigation.goBack();
      return;
    }

    if (result.error.code !== 'CANCELLED') {
      Alert.alert('ログインエラー', result.error.message);
    }
  };

  const handleGoogleLogin = async () => {
    handleResult(await signInWithGoogle());
  };

  const handleAppleLogin = async () => {
    handleResult(await signInWithApple());
  };

  const handleLater = () => {
    navigation.goBack();
  };

  if (showGuide) {
    return (
      <SafeAreaView style={styles.container} testID="login-screen">
        <View style={styles.content}>
          <View style={styles.guideCard}>
            <FirstRecordGuide
              onRecord={() => navigation.replace('Record')}
              onLater={() => navigation.goBack()}
            />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} testID="login-screen">
      <View style={styles.content}>
        <View style={styles.iconContainer}>
          <MaterialIcons name="menu-book" size={64} color={colors.primary[500]} />
        </View>

        <Text style={styles.appName}>御朱印さんぽ</Text>
        <Text style={styles.tagline}>集めるたび、地図があなたの旅になる。</Text>

        <View style={styles.loginSection}>
          <Text style={styles.loginPrompt}>旅の記録を保存しましょう</Text>

          {Platform.OS === 'ios' && (
            <View
              style={[{ width: '100%' }, isSigningIn && styles.appleButtonDisabled]}
              pointerEvents={isSigningIn ? 'none' : 'auto'}
            >
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={borderRadius.lg}
                style={{ width: '100%', height: 48 }}
                onPress={handleAppleLogin}
                testID="apple-login-button"
              />
            </View>
          )}

          <TouchableOpacity
            style={[styles.googleButton, isSigningIn && styles.googleButtonDisabled]}
            onPress={handleGoogleLogin}
            activeOpacity={0.7}
            testID="google-login-button"
            disabled={isSigningIn}
          >
            <Text style={styles.googleIcon}>G</Text>
            <Text style={styles.googleButtonText}>Google でログイン</Text>
          </TouchableOpacity>

          {isSigningIn ? (
            <View style={styles.signingIn}>
              <SigningInRow />
            </View>
          ) : (
            <TouchableOpacity onPress={handleLater} testID="later-button">
              <Text style={styles.laterText}>あとにする</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <View style={styles.footer}>
        <Text style={styles.termsText}>
          ログインすると
          <Text style={styles.termsLink} onPress={() => navigation.navigate('TermsOfService')}>
            {' '}
            利用規約{' '}
          </Text>
          と
          <Text style={styles.termsLink} onPress={() => navigation.navigate('PrivacyPolicy')}>
            {' '}
            プライバシーポリシー{' '}
          </Text>
          に同意したことになります
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.primary[50],
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing['3xl'],
  },
  iconContainer: {
    width: 120,
    height: 120,
    borderRadius: borderRadius['3xl'],
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.lg,
    marginBottom: spacing.xl,
  },
  appName: {
    ...typography.h1,
    color: colors.gray[900],
    textAlign: 'center',
  },
  tagline: {
    ...typography.body,
    color: colors.gray[500],
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  loginSection: {
    width: '100%',
    alignItems: 'center',
    marginTop: spacing['5xl'],
    gap: spacing.lg,
  },
  loginPrompt: {
    ...typography.bodySmall,
    color: colors.gray[500],
    marginBottom: spacing.sm,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.gray[300],
    borderRadius: borderRadius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing['2xl'],
    width: '100%',
    gap: spacing.sm,
    ...shadows.sm,
  },
  googleButtonDisabled: {
    opacity: 0.6,
  },
  appleButtonDisabled: {
    opacity: 0.6,
  },
  googleIcon: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.gray[700],
  },
  googleButtonText: {
    ...typography.button,
    color: colors.gray[700],
  },
  laterText: {
    ...typography.body,
    color: colors.gray[500],
    marginTop: spacing.sm,
  },
  signingIn: {
    marginTop: spacing.sm,
  },
  guideCard: {
    width: '100%',
    backgroundColor: colors.white,
    borderRadius: borderRadius.xl,
    padding: spacing['2xl'],
    ...shadows.lg,
  },
  footer: {
    paddingHorizontal: spacing['3xl'],
    paddingBottom: spacing.lg,
    alignItems: 'center',
  },
  termsText: {
    ...typography.caption,
    color: colors.gray[400],
    textAlign: 'center',
  },
  termsLink: {
    color: colors.primary[500],
  },
});
