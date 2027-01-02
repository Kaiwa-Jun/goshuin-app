import React from 'react';
import { act, render, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert, BackHandler, Platform } from 'react-native';
import { LoginScreen } from '@screens/LoginScreen';

jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) =>
      React.createElement(View, props, children),
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  };
});

const mockSignInWithGoogle = jest.fn();
const mockSignInWithApple = jest.fn();
let mockIsSigningIn = false;

const CREATED_AT = '2027-01-12T00:00:00.000000Z';
/** 前から登録していて入り直した人 */
const RETURNING_USER = {
  id: 'user-1',
  created_at: CREATED_AT,
  last_sign_in_at: '2027-02-01T00:00:00.000000Z',
};
/** このログインで登録した人（2 つの時刻はほぼ同じ） */
const NEW_USER = {
  id: 'user-2',
  created_at: CREATED_AT,
  last_sign_in_at: '2027-01-12T00:00:00.040000Z',
};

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

jest.spyOn(Alert, 'alert');

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  getParent: jest.fn(() => ({ navigate: jest.fn() })),
  dispatch: jest.fn(),
  reset: jest.fn(),
  isFocused: jest.fn(),
  canGoBack: jest.fn(),
  getId: jest.fn(),
  getState: jest.fn(),
  setParams: jest.fn(),
  setOptions: jest.fn(),
  addListener: jest.fn(),
  removeListener: jest.fn(),
  pop: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  popTo: jest.fn(),
  popToTop: jest.fn(),
};

const mockRoute = { key: 'test', name: 'Login' as const, params: undefined };

describe('LoginScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsSigningIn = false;
  });

  it('renders without crashing', () => {
    const { getByTestId } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    expect(getByTestId('login-screen')).toBeTruthy();
  });

  it('displays app name', () => {
    const { getByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    expect(getByText('御朱印さんぽ')).toBeTruthy();
  });

  it('displays tagline', () => {
    const { getByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    expect(getByText('集めるたび、地図があなたの旅になる。')).toBeTruthy();
  });

  it('displays Google login button', () => {
    const { getByTestId, getByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    expect(getByTestId('google-login-button')).toBeTruthy();
    expect(getByText('Google でログイン')).toBeTruthy();
  });

  it('displays later button', () => {
    const { getByTestId, getByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    expect(getByTestId('later-button')).toBeTruthy();
    expect(getByText('あとにする')).toBeTruthy();
  });

  it('navigates back when later is pressed', () => {
    const { getByTestId } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    fireEvent.press(getByTestId('later-button'));
    expect(mockNavigation.goBack).toHaveBeenCalled();
  });

  it('displays login prompt text', () => {
    const { getByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    expect(getByText('旅の記録を保存しましょう')).toBeTruthy();
  });

  it('calls signInWithGoogle and navigates back on success', async () => {
    mockSignInWithGoogle.mockResolvedValue({ success: true, user: RETURNING_USER });

    const { getByTestId } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );

    fireEvent.press(getByTestId('google-login-button'));

    await waitFor(() => {
      expect(mockSignInWithGoogle).toHaveBeenCalled();
      expect(mockNavigation.goBack).toHaveBeenCalled();
    });
  });

  it('shows Alert on non-CANCELLED error', async () => {
    mockSignInWithGoogle.mockResolvedValue({
      success: false,
      error: { code: 'SUPABASE_ERROR', message: 'auth failed' },
    });

    const { getByTestId } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );

    fireEvent.press(getByTestId('google-login-button'));

    await waitFor(() => {
      expect(Alert.alert).toHaveBeenCalledWith('ログインエラー', 'auth failed');
    });
  });

  it('navigates to TermsOfService when terms link is pressed', () => {
    const { getByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    fireEvent.press(getByText(' 利用規約 '));
    expect(mockNavigation.navigate).toHaveBeenCalledWith('TermsOfService');
  });

  it('navigates to PrivacyPolicy when privacy policy link is pressed', () => {
    const { getByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    fireEvent.press(getByText(' プライバシーポリシー '));
    expect(mockNavigation.navigate).toHaveBeenCalledWith('PrivacyPolicy');
  });

  it('does not show Alert when user cancels', async () => {
    mockSignInWithGoogle.mockResolvedValue({
      success: false,
      error: { code: 'CANCELLED', message: 'cancelled' },
    });

    const { getByTestId } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );

    fireEvent.press(getByTestId('google-login-button'));

    await waitFor(() => {
      expect(mockSignInWithGoogle).toHaveBeenCalled();
    });
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  describe('新しく登録した人を、最初の記録へ案内する（#396）', () => {
    const originalOS = Platform.OS;

    beforeEach(() => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios', configurable: true });
    });
    afterEach(() => {
      Object.defineProperty(Platform, 'OS', { get: () => originalOS, configurable: true });
    });

    const signIn = async (button: 'google' | 'apple', user: typeof NEW_USER) => {
      const mock = button === 'google' ? mockSignInWithGoogle : mockSignInWithApple;
      mock.mockResolvedValue({ success: true, user, session: {} });
      const r = render(<LoginScreen navigation={mockNavigation as never} route={mockRoute} />);
      await act(async () => {
        fireEvent.press(r.getByTestId(`${button}-login-button`));
      });
      return r;
    };

    it.each(['google', 'apple'] as const)(
      'AC-8: %s で登録したら、戻らずに案内を出す',
      async button => {
        const r = await signIn(button, NEW_USER);
        expect(r.getByTestId('first-record-guide')).toBeTruthy();
        expect(r.queryByTestId('google-login-button')).toBeNull();
        expect(mockNavigation.goBack).not.toHaveBeenCalled();
      }
    );

    it('AC-8: ［御朱印を記録する］で、ログインの画面を記録の画面に置き換える', async () => {
      const r = await signIn('google', NEW_USER);
      fireEvent.press(r.getByText('御朱印を記録する'));
      expect(mockNavigation.replace).toHaveBeenCalledTimes(1);
      expect(mockNavigation.replace).toHaveBeenCalledWith('Record');
    });

    it('AC-8: 「あとにする」で元の画面に戻る', async () => {
      const r = await signIn('google', NEW_USER);
      fireEvent.press(r.getByText('あとにする'));
      expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
      expect(mockNavigation.replace).not.toHaveBeenCalled();
    });

    it.each(['google', 'apple'] as const)(
      'AC-9: %s で入り直した人には出さず、元の画面に戻る',
      async button => {
        const r = await signIn(button, RETURNING_USER);
        expect(r.queryByTestId('first-record-guide')).toBeNull();
        expect(mockNavigation.goBack).toHaveBeenCalledTimes(1);
      }
    );

    it.each(['CANCELLED', 'SUPABASE_ERROR'])(
      'AC-10: %s では案内を出さず、ログインの画面に残る',
      async code => {
        mockSignInWithGoogle.mockResolvedValue({ success: false, error: { code, message: 'x' } });
        const r = render(<LoginScreen navigation={mockNavigation as never} route={mockRoute} />);
        await act(async () => {
          fireEvent.press(r.getByTestId('google-login-button'));
        });
        expect(r.queryByTestId('first-record-guide')).toBeNull();
        expect(r.getByTestId('later-button')).toBeTruthy();
        expect(mockNavigation.goBack).not.toHaveBeenCalled();
      }
    );
  });

  it('AC-10: ログイン中は「ログインしています…」を「あとにする」の代わりに出す（#396）', () => {
    mockIsSigningIn = true;
    const { getByText, queryByText } = render(
      <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
    );
    expect(getByText('ログインしています…')).toBeTruthy();
    expect(queryByText('あとにする')).toBeNull();
  });

  describe('Apple ログインボタン', () => {
    const originalOS = Platform.OS;

    afterEach(() => {
      Object.defineProperty(Platform, 'OS', { get: () => originalOS, configurable: true });
    });

    it('iOS では Apple ログインボタンが表示される', () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios', configurable: true });

      const { getByTestId } = render(
        <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
      );

      expect(getByTestId('apple-login-button')).toBeTruthy();
    });

    it('Android では Apple ログインボタンが表示されない', () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'android', configurable: true });

      const { queryByTestId } = render(
        <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
      );

      expect(queryByTestId('apple-login-button')).toBeNull();
    });

    it('Apple ボタンタップで signInWithApple が呼ばれ、成功時に goBack する', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios', configurable: true });

      mockSignInWithApple.mockResolvedValue({
        success: true,
        user: RETURNING_USER,
        session: {},
      });

      const { getByTestId } = render(
        <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
      );

      fireEvent.press(getByTestId('apple-login-button'));

      await waitFor(() => {
        expect(mockSignInWithApple).toHaveBeenCalled();
        expect(mockNavigation.goBack).toHaveBeenCalled();
      });
    });

    it('Apple ボタンタップでエラー時（CANCELLED 以外）に Alert が表示される', async () => {
      Object.defineProperty(Platform, 'OS', { get: () => 'ios', configurable: true });

      mockSignInWithApple.mockResolvedValue({
        success: false,
        error: { code: 'UNKNOWN_ERROR', message: 'Apple ログインエラー' },
      });

      const { getByTestId } = render(
        <LoginScreen navigation={mockNavigation as never} route={mockRoute} />
      );

      fireEvent.press(getByTestId('apple-login-button'));

      await waitFor(() => {
        expect(Alert.alert).toHaveBeenCalledWith('ログインエラー', 'Apple ログインエラー');
      });
    });
  });

  // ログインの途中で閉じると、登録は済むのに案内が出ない（Issue #396 D-6）
  it('ログイン中は、下へのスワイプでも戻る操作でも閉じない', () => {
    const remove = jest.fn();
    const addEventListener = jest
      .spyOn(BackHandler, 'addEventListener')
      .mockReturnValue({ remove } as never);
    const screen = <LoginScreen navigation={mockNavigation as never} route={mockRoute} />;

    const { rerender } = render(screen);
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
    expect(addEventListener).not.toHaveBeenCalled();

    mockIsSigningIn = true;
    rerender(<LoginScreen navigation={mockNavigation as never} route={mockRoute} />);
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: false });
    expect(addEventListener).toHaveBeenCalledTimes(1);
    expect(addEventListener.mock.calls[0][1]()).toBe(true);

    mockIsSigningIn = false;
    rerender(<LoginScreen navigation={mockNavigation as never} route={mockRoute} />);
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
    expect(remove).toHaveBeenCalledTimes(1);

    addEventListener.mockRestore();
  });
});
