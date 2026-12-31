import { fireEvent, render, waitFor } from '@testing-library/react-native';

import { PrefectureDetailScreen, squareViewBox } from '@screens/PrefectureDetailScreen';
import { JAPAN_PREFECTURE_BOXES } from '@/constants/japanMap';

jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
  const RN = require('react-native');
  return { SafeAreaView: RN.View, useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) };
});

jest.mock('@hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'user-1' } }) }));

const mockFetchStamps = jest.fn();
const mockFetchSpotCount = jest.fn();
jest.mock('@services/stamps', () => ({
  fetchStampsByPrefecture: (...a: unknown[]) => mockFetchStamps(...a),
  getStampThumbUrl: (p: string) => `thumb://${p}`,
  getStampViewUrl: (p: string) => `view://${p}`,
  getStampImageUrl: (p: string) => `https://img.goshuinsanpo.com/${p}`,
}));
jest.mock('@services/collection', () => ({
  fetchSpotCountByPrefecture: (...a: unknown[]) => mockFetchSpotCount(...a),
}));

const stamp = (id: string, spotId: string) => ({
  id,
  spot_id: spotId,
  image_path: `${id}.jpg`,
  visited_at: '2026-09-20',
  memo: null,
  spots: { name: '湯島天満宮', type: 'shrine' },
});

const navigation = {
  goBack: jest.fn(),
  getParent: jest.fn(() => ({ navigate: jest.fn() })),
};

const setup = (prefecture = '東京都') =>
  render(
    <PrefectureDetailScreen
      navigation={navigation as never}
      route={{ key: 'k', name: 'PrefectureDetail', params: { prefecture } } as never}
    />
  );

describe('PrefectureDetailScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchStamps.mockResolvedValue([stamp('s1', 'a'), stamp('s2', 'a'), stamp('s3', 'b')]);
    mockFetchSpotCount.mockResolvedValue(20);
  });

  it('見出しは正式名で、戻る導線がある', async () => {
    const { getByText, getByTestId } = setup();

    expect(getByText('東京都')).toBeTruthy();
    fireEvent.press(getByTestId('prefecture-back'));
    expect(navigation.goBack).toHaveBeenCalled();
    await waitFor(() => expect(mockFetchStamps).toHaveBeenCalled());
  });

  // 一覧に出ている枚数と数字が食い違わないよう、取ってきた御朱印から数える
  it('枚数と箇所数を、一覧と同じ元から数える', async () => {
    const { getByTestId } = setup();

    await waitFor(() => expect(getByTestId('prefecture-count').props.children).toBe('3枚'));
    expect(getByTestId('prefecture-sub').props.children).toBe('2 / 20箇所');
  });

  it('その県で1回だけ取りに行く', async () => {
    setup();

    await waitFor(() => expect(mockFetchStamps).toHaveBeenCalledWith('user-1', '東京都'));
    expect(mockFetchStamps).toHaveBeenCalledTimes(1);
  });

  it('御朱印をタップすると、その1枚から全画面で開く', async () => {
    const { findByTestId, UNSAFE_getByType } = setup();

    fireEvent.press(await findByTestId('prefecture-stamp-s2'));

    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    const { ImageGalleryModal } = require('@components/common/ImageGalleryModal');
    const gallery = UNSAFE_getByType(ImageGalleryModal);
    expect(gallery.props.visible).toBe(true);
    expect(gallery.props.initialIndex).toBe(1);
    // あゆみから編集・削除には入らせない
    expect(gallery.props.onEdit).toBeUndefined();
    expect(gallery.props.onDelete).toBeUndefined();
    // シートに入れ子にしないので、全画面のモーダルのまま出す
    expect(gallery.props.useModal).toBeUndefined();
  });

  /*
   * 縮小版は R2 の変換で配る。R2 に原本が無い写真（旧バージョンのアプリが Supabase に
   * だけ上げたもの）は404になるので、元の写真に落として表示を続ける（御朱印帳と同じ作法・#227 S4a）
   */
  it('縮小版が無ければ、元の写真に落として出し続ける', async () => {
    const { findByTestId } = setup();
    const image = await findByTestId('prefecture-stamp-image-s1');

    expect(image.props.source.uri).toBe('thumb://s1.jpg');
    fireEvent(image, 'error');

    expect((await findByTestId('prefecture-stamp-image-s1')).props.source.uri).toBe(
      'https://img.goshuinsanpo.com/s1.jpg'
    );

    // R2 の原本も無ければ Supabase の原本へ（#227 S4b）
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    fireEvent(await findByTestId('prefecture-stamp-image-s1'), 'error');
    expect((await findByTestId('prefecture-stamp-image-s1')).props.source.uri).toBe(
      'https://test.supabase.co/storage/v1/object/public/goshuin-images/s1.jpg'
    );
  });

  describe('まだ行っていない県', () => {
    beforeEach(() => mockFetchStamps.mockResolvedValue([]));

    it('行き止まりにせず、地図への導線を出す', async () => {
      const parentNavigate = jest.fn();
      (navigation.getParent as jest.Mock).mockReturnValue({ navigate: parentNavigate });
      const { findByTestId, getByText } = setup('高知県');

      expect(getByText('まだ御朱印がありません')).toBeTruthy();
      fireEvent.press(await findByTestId('prefecture-see-spots'));

      expect(parentNavigate).toHaveBeenCalledWith('MapTab', {
        screen: 'Map',
        params: { focusPrefecture: '高知県' },
      });
    });
  });
});

describe('squareViewBox', () => {
  const parse = (vb: string) => {
    const [x, y, w, h] = vb.split(' ').map(Number);
    return { x, y, w, h };
  };

  /*
   * 枠は正方形なのに viewBox を県の縦横比にすると、比の食い違いの扱いが
   * 描画側の解釈任せになり、実機で県の左が切れた
   */
  it('正方形の viewBox を返す', () => {
    for (const name of ['宮城県', '東京都', '北海道', '長崎県', '沖縄県']) {
      const { w, h } = parse(squareViewBox(name));
      expect(w).toBeCloseTo(h, 5);
    }
  });

  it('県が枠の真ん中に来て、余白が残る', () => {
    for (const name of ['宮城県', '静岡県', '神奈川県']) {
      const box = JAPAN_PREFECTURE_BOXES[name];
      const vb = parse(squareViewBox(name));

      // 県が枠の内側に完全に収まる
      expect(vb.x).toBeLessThan(box.x);
      expect(vb.y).toBeLessThan(box.y);
      expect(vb.x + vb.w).toBeGreaterThan(box.x + box.width);
      expect(vb.y + vb.h).toBeGreaterThan(box.y + box.height);

      // 中心が一致する
      expect(vb.x + vb.w / 2).toBeCloseTo(box.x + box.width / 2, 5);
      expect(vb.y + vb.h / 2).toBeCloseTo(box.y + box.height / 2, 5);
    }
  });
});
