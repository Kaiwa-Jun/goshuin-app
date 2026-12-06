import type { Session, User } from '@supabase/supabase-js';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as AppleAuthentication from 'expo-apple-authentication';
import { supabase } from '@services/supabase';

type AuthSuccess = {
  success: true;
  user: User;
  session: Session;
};

type AuthError = {
  success: false;
  error: {
    code:
      | 'CANCELLED'
      | 'NO_ID_TOKEN'
      | 'SUPABASE_ERROR'
      | 'UNKNOWN_ERROR'
      | 'SIGN_OUT_ERROR'
      | 'APPLE_NOT_AVAILABLE';
    message: string;
  };
};

export type AuthResult = AuthSuccess | AuthError;

export type SignOutResult =
  | { success: true }
  | { success: false; error: { code: 'SIGN_OUT_ERROR'; message: string } };

/**
 * Apple での登録・ログインが失敗したときの文（キャンセルは除く）。
 * 2026-11-14 ごろから新しい人の Sign in with Apple が失敗しやすいという報告が Apple の開発者フォーラムにある
 * （公式の発表は無い）。英語の生のエラーは見せず、時間をおいて試すことと Google の道があることを伝える
 */
export const APPLE_SIGN_IN_FAILED_MESSAGE =
  'Apple での登録・ログインがうまくいきませんでした。時間をおいてもう一度お試しください。Google でも登録できます。';

export function configureGoogleSignIn(): void {
  // ドット記法必須。ブラケット記法では babel-preset-expo のインライン化が
  // 効かず、本番ビルドで clientId が undefined になる
  GoogleSignin.configure({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  });
}

export async function signInWithGoogle(): Promise<AuthResult> {
  try {
    const response = await GoogleSignin.signIn();

    if (response.type === 'cancelled') {
      return {
        success: false,
        error: { code: 'CANCELLED', message: 'ログインがキャンセルされました' },
      };
    }

    const idToken = response.data?.idToken;
    if (!idToken) {
      return {
        success: false,
        error: { code: 'NO_ID_TOKEN', message: 'トークンの取得に失敗しました' },
      };
    }

    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'google',
      token: idToken,
    });

    if (error || !data.user || !data.session) {
      return {
        success: false,
        error: { code: 'SUPABASE_ERROR', message: error?.message ?? 'セッション設定失敗' },
      };
    }

    return { success: true, user: data.user, session: data.session };
  } catch (err) {
    return {
      success: false,
      error: {
        code: 'UNKNOWN_ERROR',
        message: err instanceof Error ? err.message : '不明なエラー',
      },
    };
  }
}

export async function signOut(): Promise<SignOutResult> {
  const { error } = await supabase.auth.signOut();

  if (error) {
    return {
      success: false,
      error: { code: 'SIGN_OUT_ERROR', message: error.message },
    };
  }

  try {
    await GoogleSignin.signOut();
  } catch {
    // Apple ログイン等、Google未サインイン時は無視
  }

  return { success: true };
}

type AppleFailureCode = 'APPLE_NOT_AVAILABLE' | 'NO_ID_TOKEN' | 'SUPABASE_ERROR' | 'UNKNOWN_ERROR';

/** 利用者には決まった文を出し、元の原因は端末のログに残す（外へは送らない） */
function appleFailure(code: AppleFailureCode, cause?: unknown): AuthResult {
  const detail = cause instanceof Error ? cause.message : cause;
  console.warn('[auth] Apple sign-in failed:', code, detail);
  return { success: false, error: { code, message: APPLE_SIGN_IN_FAILED_MESSAGE } };
}

export async function signInWithApple(): Promise<AuthResult> {
  try {
    const isAvailable = await AppleAuthentication.isAvailableAsync();
    if (!isAvailable) {
      return appleFailure('APPLE_NOT_AVAILABLE');
    }

    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });

    const { identityToken } = credential;
    if (!identityToken) {
      return appleFailure('NO_ID_TOKEN');
    }

    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'apple',
      token: identityToken,
    });

    if (error || !data.user || !data.session) {
      return appleFailure('SUPABASE_ERROR', error?.message ?? 'no user or session');
    }

    return { success: true, user: data.user, session: data.session };
  } catch (err) {
    if (
      err !== null &&
      typeof err === 'object' &&
      'code' in err &&
      err.code === 'ERR_REQUEST_CANCELED'
    ) {
      return {
        success: false,
        error: { code: 'CANCELLED', message: 'ログインがキャンセルされました' },
      };
    }
    return appleFailure('UNKNOWN_ERROR', err);
  }
}
