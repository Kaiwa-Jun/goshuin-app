import React from 'react';
import { Alert, Modal, Platform } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

import { LoginPromptModal } from '../common/LoginPromptModal';

const mockSignInWithGoogle = jest.fn();
const mockSignInWithApple = jest.fn();
let mockIsSigningIn = false;
const USER = { id: 'user-1' };

jest.mock('@hooks/useAuth', () => ({
  useAuth: () => ({
    user: null,
    session: null,
    isLoading: false,
    isAuthenticated: false,
    isSigningIn: mockIsSigningIn,
    signInWithGoogle: mockSignInWithGoogle,
    signInWithApple: mockSignInWithApple,
    signOut: jest.fn(),
  }),
}));

jest.spyOn(Alert, 'alert').mockImplementation(() => {});

describe('LoginPromptModal', () => {
  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    onLoginSuccess: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockIsSigningIn = false;
  });

  it('renders modal with login prompt text', () => {
    const { getByText } = render(<LoginPromptModal {...defaultProps} />);
    expect(getByText('ログインが必要です')).toBeTruthy();
    // なぜログインが要るのかを書く（写真と地図を保存するため）
    expect(getByText('御朱印の写真と地図を保存するため、ログインをお願いしています')).toBeTruthy();
  });

  it('renders Google login button', () => {
    const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
    expect(getByTestId('modal-google-login-button')).toBeTruthy();
  });

  it('renders later button', () => {
    const { getByText } = render(<LoginPromptModal {...defaultProps} />);
    expect(getByText('あとにする')).toBeTruthy();
  });

  it('calls onClose when later button is pressed', () => {
    const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
    fireEvent.press(getByTestId('modal-later-button'));
    expect(defaultProps.onClose).toHaveBeenCalled();
  });

  it('calls signInWithGoogle on Google button press and onLoginSuccess on success', async () => {
    mockSignInWithGoogle.mockResolvedValue({ success: true, user: USER });

    const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
    fireEvent.press(getByTestId('modal-google-login-button'));

    await waitFor(() => {
      expect(mockSignInWithGoogle).toHaveBeenCalled();
      expect(defaultProps.onLoginSuccess).toHaveBeenCalledWith(USER);
    });
  });

  it('does not call onLoginSuccess on cancelled sign-in', async () => {
    mockSignInWithGoogle.mockResolvedValue({
      success: false,
      error: { code: 'CANCELLED', message: 'cancelled' },
    });

    const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
    fireEvent.press(getByTestId('modal-google-login-button'));

    await waitFor(() => {
      expect(mockSignInWithGoogle).toHaveBeenCalled();
    });
    expect(defaultProps.onLoginSuccess).not.toHaveBeenCalled();
  });

  it('does not render when visible is false', () => {
    const { queryByText } = render(<LoginPromptModal {...defaultProps} visible={false} />);
    expect(queryByText('ログインが必要です')).toBeNull();
  });

  it('失敗したら Alert を出し、窓は「あとにする」で閉じられるまま残る（#396 AC-3）', async () => {
    mockSignInWithGoogle.mockResolvedValue({
      success: false,
      error: { code: 'SUPABASE_ERROR', message: 'auth failed' },
    });
    const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
    fireEvent.press(getByTestId('modal-google-login-button'));

    await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith('ログインエラー', 'auth failed'));
    expect(defaultProps.onLoginSuccess).not.toHaveBeenCalled();
    fireEvent.press(getByTestId('modal-later-button'));
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  describe('ログイン中（#396 AC-2）', () => {
    beforeEach(() => {
      mockIsSigningIn = true;
    });

    it('「ログインしています…」を「あとにする」の代わりに出す', () => {
      const { getByText, queryByText } = render(<LoginPromptModal {...defaultProps} />);
      expect(getByText('ログインしています…')).toBeTruthy();
      expect(queryByText('あとにする')).toBeNull();
    });

    it('ログインのボタンをもう一度押せない', () => {
      const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
      fireEvent.press(getByTestId('modal-google-login-button'));
      expect(mockSignInWithGoogle).not.toHaveBeenCalled();
    });

    it('戻る操作で閉じない', () => {
      const r = render(<LoginPromptModal {...defaultProps} />);
      r.UNSAFE_getByType(Modal).props.onRequestClose();
      expect(defaultProps.onClose).not.toHaveBeenCalled();
    });
  });

  describe('「行きたい」からのログインのあと（#396 AC-5・6）', () => {
    it('入れている間はそう出し、「あとにする」で閉じられる', () => {
      const { getByText, queryByTestId, getByTestId } = render(
        <LoginPromptModal {...defaultProps} afterLogin="saving-wish" />
      );
      expect(getByText('「行きたい」に入れています…')).toBeTruthy();
      expect(queryByTestId('modal-google-login-button')).toBeNull();
      expect(queryByTestId('first-record-guide')).toBeNull();
      fireEvent.press(getByTestId('modal-later-button'));
      expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
    });

    it('案内から記録へ進める・「あとにする」で閉じられる', () => {
      const onRecord = jest.fn();
      const { getByTestId, queryByText } = render(
        <LoginPromptModal {...defaultProps} afterLogin="guide" onRecord={onRecord} />
      );
      expect(queryByText('ログインが必要です')).toBeNull();
      fireEvent.press(getByTestId('first-record-guide-record'));
      expect(onRecord).toHaveBeenCalledTimes(1);
      fireEvent.press(getByTestId('first-record-guide-later'));
      expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
    });
  });

  // Guideline 4.8: 第三者ログインを出す導線には、同等の選択肢（Sign in with Apple）を
  // 必ず併置する。build 13 はこのモーダルが Google のみだったため却下された。
  // 審査員の経路は「オンボーディング → 地図（未ログイン） → FAB → このモーダル」で、
  // LoginScreen に到達しないまま判定される
  describe('Apple ログインボタン（Guideline 4.8）', () => {
    const originalOS = Platform.OS;

    afterEach(() => {
      Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    });

    const setOS = (os: string) => {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    };

    it('iOS では Apple ログインボタンが表示される', () => {
      setOS('ios');
      const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
      expect(getByTestId('modal-apple-login-button')).toBeTruthy();
    });

    it('Android では Apple ログインボタンが表示されない', () => {
      setOS('android');
      const { queryByTestId } = render(<LoginPromptModal {...defaultProps} />);
      expect(queryByTestId('modal-apple-login-button')).toBeNull();
    });

    it('Apple ボタンタップで signInWithApple が呼ばれ、成功時に onLoginSuccess が呼ばれる', async () => {
      setOS('ios');
      mockSignInWithApple.mockResolvedValue({ success: true, user: USER });

      const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
      fireEvent.press(getByTestId('modal-apple-login-button'));

      await waitFor(() => {
        expect(mockSignInWithApple).toHaveBeenCalled();
        expect(defaultProps.onLoginSuccess).toHaveBeenCalledWith(USER);
      });
    });

    it('キャンセル時は Alert を出さず onLoginSuccess も呼ばない', async () => {
      setOS('ios');
      mockSignInWithApple.mockResolvedValue({
        success: false,
        error: { code: 'CANCELLED', message: 'cancelled' },
      });

      const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
      fireEvent.press(getByTestId('modal-apple-login-button'));

      await waitFor(() => {
        expect(mockSignInWithApple).toHaveBeenCalled();
      });
      expect(defaultProps.onLoginSuccess).not.toHaveBeenCalled();
      expect(Alert.alert).not.toHaveBeenCalled();
    });

    it('キャンセル以外のエラーでは Alert を出す', async () => {
      setOS('ios');
      mockSignInWithApple.mockResolvedValue({
        success: false,
        error: { code: 'UNKNOWN_ERROR', message: 'Apple ログインエラー' },
      });

      const { getByTestId } = render(<LoginPromptModal {...defaultProps} />);
      fireEvent.press(getByTestId('modal-apple-login-button'));

      await waitFor(() => {
        expect(Alert.alert).toHaveBeenCalledWith('ログインエラー', 'Apple ログインエラー');
      });
    });

    // 4.8 は「同等の選択肢」を求めている。Apple を Google より下や折りたたみに
    // 置くと同等に見えないため、並び順もテストで固定する
    it('Apple ボタンが Google ボタンより上にある', () => {
      setOS('ios');
      const { toJSON } = render(<LoginPromptModal {...defaultProps} />);

      // レンダリング結果の JSON は描画順を保つので、出現位置で上下を判定する
      const tree = JSON.stringify(toJSON());
      const appleAt = tree.indexOf('modal-apple-login-button');
      const googleAt = tree.indexOf('modal-google-login-button');

      expect(appleAt).toBeGreaterThan(-1);
      expect(googleAt).toBeGreaterThan(-1);
      expect(appleAt).toBeLessThan(googleAt);
    });
  });
});
