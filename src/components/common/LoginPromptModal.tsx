import React from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';

import { FirstRecordGuide } from '@components/common/FirstRecordGuide';
import { Modal } from '@components/common/Modal';
import { SigningInRow } from '@components/common/SigningInRow';
import { useAuth } from '@hooks/useAuth';
import type { AuthResult } from '@services/auth';
import { colors } from '@theme/colors';
import { typography } from '@theme/typography';
import { spacing, borderRadius } from '@theme/spacing';
import { shadows } from '@theme/shadows';

/** 「行きたい」から新しく登録した人の、ログインのあと。行きたいに入れている間 → 最初の記録への案内 */
export type AfterLogin = 'saving-wish' | 'guide';

interface LoginPromptModalProps {
  visible: boolean;
  onClose: () => void;
  onLoginSuccess: (user: User) => void;
  /**
   * ログインのあとも窓を開いたまま、中身を入れ替える（Issue #396 D-3）。
   * 閉じてから別の窓を開くと、iOS では閉じる動きと重なって開かないことがある
   */
  afterLogin?: AfterLogin | null;
  /** 案内の［御朱印を記録する］ */
  onRecord?: () => void;
}

export function LoginPromptModal({
  visible,
  onClose,
  onLoginSuccess,
  afterLogin = null,
  onRecord = () => {},
}: LoginPromptModalProps) {
  const { signInWithGoogle, signInWithApple, isSigningIn } = useAuth();

  const handleResult = (result: AuthResult) => {
    if (result.success) {
      onLoginSuccess(result.user);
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

  // ログイン中に閉じると、どこから来たかを忘れたままログインだけが済む
  const handleClose = () => {
    if (!isSigningIn) onClose();
  };

  if (afterLogin) {
    return (
      <Modal visible={visible} onClose={onClose} variant="center" closeOnBackdrop={false}>
        {afterLogin === 'guide' ? (
          <FirstRecordGuide onRecord={onRecord} onLater={onClose} />
        ) : (
          <View style={styles.content}>
            <SigningInRow label="「行きたい」に入れています…" testID="saving-wish-row" />
            <TouchableOpacity onPress={onClose} testID="modal-later-button">
              <Text style={styles.laterText}>あとにする</Text>
            </TouchableOpacity>
          </View>
        )}
      </Modal>
    );
  }

  return (
    <Modal visible={visible} onClose={handleClose} variant="center" closeOnBackdrop={false}>
      <View style={styles.content}>
        <View style={styles.iconContainer}>
          <MaterialIcons name="camera-alt" size={32} color={colors.primary[500]} />
        </View>

        <Text style={styles.title}>ログインが必要です</Text>
        <Text style={styles.description}>
          御朱印の写真と地図を保存するため、ログインをお願いしています
        </Text>

        {/* Guideline 4.8: 第三者ログインと同等の選択肢を必ず併置する。
            Google より上に置くこと（下や折りたたみだと「同等」に見えない） */}
        {Platform.OS === 'ios' && (
          <View
            style={[styles.appleButtonWrap, isSigningIn && styles.buttonDisabled]}
            pointerEvents={isSigningIn ? 'none' : 'auto'}
          >
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={borderRadius.lg}
              style={styles.appleButton}
              onPress={handleAppleLogin}
              testID="modal-apple-login-button"
            />
          </View>
        )}

        <TouchableOpacity
          style={[styles.googleButton, isSigningIn && styles.buttonDisabled]}
          onPress={handleGoogleLogin}
          disabled={isSigningIn}
          activeOpacity={0.7}
          testID="modal-google-login-button"
        >
          <Text style={styles.googleIcon}>G</Text>
          <Text style={styles.googleButtonText}>Google でログイン</Text>
        </TouchableOpacity>

        {isSigningIn ? (
          <View style={styles.signingIn}>
            <SigningInRow />
          </View>
        ) : (
          <TouchableOpacity onPress={onClose} testID="modal-later-button">
            <Text style={styles.laterText}>あとにする</Text>
          </TouchableOpacity>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  content: {
    alignItems: 'center',
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: borderRadius['2xl'],
    backgroundColor: colors.primary[50],
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.h3,
    color: colors.gray[800],
    marginBottom: spacing.sm,
  },
  description: {
    ...typography.body,
    color: colors.gray[500],
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  appleButtonWrap: {
    width: '100%',
    marginBottom: spacing.md,
  },
  appleButton: {
    width: '100%',
    height: 48,
  },
  buttonDisabled: {
    opacity: 0.6,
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
    marginTop: spacing.lg,
  },
  signingIn: {
    marginTop: spacing.lg,
  },
});
