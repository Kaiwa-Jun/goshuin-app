import { renderHook } from '@testing-library/react-native';
import { Alert, Linking } from 'react-native';
import { usePhotoPicker } from '@hooks/usePhotoPicker';
import { MAX_PHOTOS_PER_RECORD } from '@/constants/record';

const mockRequestCameraPermissionsAsync = jest.fn();
const mockLaunchCameraAsync = jest.fn();
const mockLaunchImageLibraryAsync = jest.fn();

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: (...args: unknown[]) => mockRequestCameraPermissionsAsync(...args),
  launchCameraAsync: (...args: unknown[]) => mockLaunchCameraAsync(...args),
  launchImageLibraryAsync: (...args: unknown[]) => mockLaunchImageLibraryAsync(...args),
}));

describe('usePhotoPicker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  describe('takePhoto', () => {
    it('権限があればカメラを起動し、撮影した URI を返す', async () => {
      mockRequestCameraPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockLaunchCameraAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///photo.jpg' }],
      });

      const { result } = renderHook(() => usePhotoPicker());
      const uri = await result.current.takePhoto();

      expect(mockLaunchCameraAsync).toHaveBeenCalled();
      // 撮った写真は今日のものなので、EXIF は取らない
      expect(mockLaunchCameraAsync.mock.calls[0][0]).not.toHaveProperty('exif');
      expect(uri).toBe('file:///photo.jpg');
    });

    // C-4: 権限が無いのに起動しようとしない
    it('権限が無ければカメラを起動せず Alert を出す', async () => {
      mockRequestCameraPermissionsAsync.mockResolvedValue({ status: 'denied' });

      const { result } = renderHook(() => usePhotoPicker());
      const uri = await result.current.takePhoto();

      expect(mockLaunchCameraAsync).not.toHaveBeenCalled();
      expect(Alert.alert).toHaveBeenCalled();
      expect(uri).toBeNull();
    });

    // C-5: iOS は一度拒否されると OS ダイアログが二度と出ないため、設定への導線が必須
    it('権限拒否の Alert から設定を開ける', async () => {
      mockRequestCameraPermissionsAsync.mockResolvedValue({ status: 'denied' });
      const openSettings = jest
        .spyOn(Linking, 'openSettings')
        .mockImplementation(() => Promise.resolve());

      const { result } = renderHook(() => usePhotoPicker());
      await result.current.takePhoto();

      const buttons = (Alert.alert as jest.Mock).mock.calls[0][2];
      const settingsButton = buttons.find((b: { text: string }) => b.text === '設定を開く');
      expect(settingsButton).toBeDefined();

      settingsButton.onPress();
      expect(openSettings).toHaveBeenCalled();
    });

    // C-7: キャンセルを「選択なし」として扱う
    it('撮影をキャンセルしたら null を返す', async () => {
      mockRequestCameraPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockLaunchCameraAsync.mockResolvedValue({ canceled: true });

      const { result } = renderHook(() => usePhotoPicker());
      const uri = await result.current.takePhoto();

      expect(uri).toBeNull();
    });

    // C-8: 起動に失敗したら原文を出す（A-1 で「何も起きない」に見えた反省）
    it('カメラ起動が失敗したらエラー原文を Alert に出す', async () => {
      mockRequestCameraPermissionsAsync.mockResolvedValue({ status: 'granted' });
      mockLaunchCameraAsync.mockRejectedValue(new Error('camera unavailable'));

      const { result } = renderHook(() => usePhotoPicker());
      const uri = await result.current.takePhoto();

      const messages = (Alert.alert as jest.Mock).mock.calls.map(c => `${c[0]} ${c[1]}`).join('\n');
      expect(messages).toContain('camera unavailable');
      expect(uri).toBeNull();
    });
  });

  describe('pickFromLibrary', () => {
    it('ギャラリーを開き、選んだ写真を返す', async () => {
      mockLaunchImageLibraryAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///library.jpg' }],
      });

      const { result } = renderHook(() => usePhotoPicker());
      const photos = await result.current.pickFromLibrary(MAX_PHOTOS_PER_RECORD);

      expect(mockLaunchImageLibraryAsync).toHaveBeenCalled();
      expect(photos).toEqual([{ uri: 'file:///library.jpg', takenOn: null }]);
    });

    // 1箇所で複数枚いただける寺社があるので、1枚ずつ登録させない（Issue #180）
    it('複数選んだら全部返す', async () => {
      mockLaunchImageLibraryAsync.mockResolvedValue({
        canceled: false,
        assets: [{ uri: 'file:///a.jpg' }, { uri: 'file:///b.jpg' }, { uri: 'file:///c.jpg' }],
      });

      const { result } = renderHook(() => usePhotoPicker());
      const photos = await result.current.pickFromLibrary(MAX_PHOTOS_PER_RECORD);

      expect(photos.map(p => p.uri)).toEqual(['file:///a.jpg', 'file:///b.jpg', 'file:///c.jpg']);
    });

    it('撮影日が読めた写真には、その日付を付けて返す', async () => {
      mockLaunchImageLibraryAsync.mockResolvedValue({
        canceled: false,
        assets: [
          { uri: 'file:///a.jpg', exif: { DateTimeOriginal: '2024:05:03 00:10:00' } },
          { uri: 'file:///b.jpg', exif: null },
        ],
      });

      const { result } = renderHook(() => usePhotoPicker());
      const photos = await result.current.pickFromLibrary(MAX_PHOTOS_PER_RECORD);

      expect(mockLaunchImageLibraryAsync).toHaveBeenCalledWith(
        expect.objectContaining({ exif: true })
      );
      expect(photos).toEqual([
        { uri: 'file:///a.jpg', takenOn: new Date(2024, 4, 3) },
        { uri: 'file:///b.jpg', takenOn: null },
      ]);
    });

    // EXIF から使うのは日付だけ。位置や機種を画面側に渡さない
    it('日付のほかの EXIF は返さない', async () => {
      mockLaunchImageLibraryAsync.mockResolvedValue({
        canceled: false,
        assets: [
          {
            uri: 'file:///a.jpg',
            exif: { DateTimeOriginal: '2024:05:03 10:00:00', GPSLatitude: 1, Make: 'Apple' },
          },
        ],
      });

      const { result } = renderHook(() => usePhotoPicker());
      const photos = await result.current.pickFromLibrary(MAX_PHOTOS_PER_RECORD);

      expect(Object.keys(photos[0]).sort()).toEqual(['takenOn', 'uri']);
    });

    // 上限が無いと、50枚選べてしまい中断手段のないアップロードが始まる
    it('残り枚数を選択上限としてピッカーに渡す', async () => {
      mockLaunchImageLibraryAsync.mockResolvedValue({ canceled: true });

      const { result } = renderHook(() => usePhotoPicker());
      await result.current.pickFromLibrary(3);

      expect(mockLaunchImageLibraryAsync).toHaveBeenCalledWith(
        expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 3 })
      );
    });

    it('選択をキャンセルしたら空配列を返す', async () => {
      mockLaunchImageLibraryAsync.mockResolvedValue({ canceled: true });

      const { result } = renderHook(() => usePhotoPicker());
      const photos = await result.current.pickFromLibrary(MAX_PHOTOS_PER_RECORD);

      expect(photos).toEqual([]);
    });

    it('ギャラリーが失敗したらエラー原文を Alert に出す', async () => {
      mockLaunchImageLibraryAsync.mockRejectedValue(new Error('library unavailable'));

      const { result } = renderHook(() => usePhotoPicker());
      const photos = await result.current.pickFromLibrary(MAX_PHOTOS_PER_RECORD);

      const messages = (Alert.alert as jest.Mock).mock.calls.map(c => `${c[0]} ${c[1]}`).join('\n');
      expect(messages).toContain('library unavailable');
      expect(photos).toEqual([]);
    });
  });
});
