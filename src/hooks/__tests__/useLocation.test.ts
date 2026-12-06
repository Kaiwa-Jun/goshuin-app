import { renderHook, act, waitFor } from '@testing-library/react-native';
import {
  LAST_KNOWN_MAX_AGE_MS,
  LAST_KNOWN_TIMEOUT_MS,
  LOCATION_TIMEOUT_MS,
  useLocation,
} from '@hooks/useLocation';
import { DEFAULT_LOCATION } from '@utils/geo';

const mockGetForegroundPermissionsAsync = jest.fn();
const mockGetCurrentPositionAsync = jest.fn();
const mockRequestForegroundPermissionsAsync = jest.fn();
const mockGetLastKnownPositionAsync = jest.fn();

jest.mock('expo-location', () => ({
  getForegroundPermissionsAsync: (...args: unknown[]) => mockGetForegroundPermissionsAsync(...args),
  getCurrentPositionAsync: (...args: unknown[]) => mockGetCurrentPositionAsync(...args),
  getLastKnownPositionAsync: (...args: unknown[]) => mockGetLastKnownPositionAsync(...args),
  requestForegroundPermissionsAsync: (...args: unknown[]) =>
    mockRequestForegroundPermissionsAsync(...args),
  PermissionStatus: {
    GRANTED: 'granted',
    DENIED: 'denied',
    UNDETERMINED: 'undetermined',
  },
  Accuracy: {
    Balanced: 3,
  },
}));

describe('useLocation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('starts with loading state', () => {
    mockGetForegroundPermissionsAsync.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useLocation());
    expect(result.current.isLoading).toBe(true);
    expect(result.current.location).toBeNull();
  });

  it('returns location when permission is granted', async () => {
    mockGetForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mockGetCurrentPositionAsync.mockResolvedValue({
      coords: { latitude: 38.26, longitude: 140.87 },
    });

    const { result } = renderHook(() => useLocation());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.location).toEqual({ latitude: 38.26, longitude: 140.87 });
    expect(result.current.permissionStatus).toBe('granted');
    expect(result.current.error).toBeNull();
  });

  it('falls back to DEFAULT_LOCATION when permission is denied', async () => {
    mockGetForegroundPermissionsAsync.mockResolvedValue({ status: 'denied' });

    const { result } = renderHook(() => useLocation());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.location).toEqual(DEFAULT_LOCATION);
    expect(result.current.permissionStatus).toBe('denied');
  });

  it('falls back to DEFAULT_LOCATION when getCurrentPosition fails', async () => {
    mockGetForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mockGetCurrentPositionAsync.mockRejectedValue(new Error('Location unavailable'));

    const { result } = renderHook(() => useLocation());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.location).toEqual(DEFAULT_LOCATION);
    expect(result.current.error).toBe('Location unavailable');
  });

  it('refreshLocation re-fetches location', async () => {
    mockGetForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
    mockGetCurrentPositionAsync
      .mockResolvedValueOnce({ coords: { latitude: 38.26, longitude: 140.87 } })
      .mockResolvedValueOnce({ coords: { latitude: 35.68, longitude: 139.77 } });

    const { result } = renderHook(() => useLocation());

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.location).toEqual({ latitude: 38.26, longitude: 140.87 });

    await act(async () => {
      await result.current.refreshLocation();
    });

    expect(result.current.location).toEqual({ latitude: 35.68, longitude: 139.77 });
  });

  // 位置が返ってこない端末があり、待ち続けると地図のカードも＋も出なかった（1.4.0）
  describe('位置が返ってこないとき', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    it('上限を過ぎたら待つのをやめ、最後に分かっていた位置を使う', async () => {
      mockGetForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockGetCurrentPositionAsync.mockReturnValue(new Promise(() => {}));
      mockGetLastKnownPositionAsync.mockResolvedValue({
        coords: { latitude: 35.01, longitude: 135.77 },
      });

      const { result } = renderHook(() => useLocation());
      // 許可の確かめが返ってから待ち始める
      await act(async () => {});
      await act(async () => {
        jest.advanceTimersByTime(LOCATION_TIMEOUT_MS - 1);
      });
      expect(result.current.isLoading).toBe(true);

      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.location).toEqual({ latitude: 35.01, longitude: 135.77 });
      expect(result.current.error).toBeNull();
      // 古すぎる位置は「今いる所」として使わない
      expect(mockGetLastKnownPositionAsync).toHaveBeenCalledWith({ maxAge: LAST_KNOWN_MAX_AGE_MS });
    });

    it('最後の位置も無ければ、既定の位置にして読み込み中を終える', async () => {
      mockGetForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockGetCurrentPositionAsync.mockReturnValue(new Promise(() => {}));
      mockGetLastKnownPositionAsync.mockResolvedValue(null);

      const { result } = renderHook(() => useLocation());
      // 許可の確かめが返ってから待ち始める
      await act(async () => {});
      await act(async () => {
        jest.advanceTimersByTime(LOCATION_TIMEOUT_MS);
      });

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.location).toEqual(DEFAULT_LOCATION);
      expect(result.current.error).not.toBeNull();
    });

    it('最後の位置を読む所も返ってこなければ、既定の位置にして読み込み中を終える', async () => {
      mockGetForegroundPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockGetCurrentPositionAsync.mockReturnValue(new Promise(() => {}));
      mockGetLastKnownPositionAsync.mockReturnValue(new Promise(() => {}));

      const { result } = renderHook(() => useLocation());
      await act(async () => {});
      await act(async () => {
        jest.advanceTimersByTime(LOCATION_TIMEOUT_MS);
      });
      await act(async () => {
        jest.advanceTimersByTime(LAST_KNOWN_TIMEOUT_MS);
      });

      await waitFor(() => expect(result.current.isLoading).toBe(false));
      expect(result.current.location).toEqual(DEFAULT_LOCATION);
    });

    it('上限は 10 秒以内', () => {
      expect(LOCATION_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
    });
  });
});
