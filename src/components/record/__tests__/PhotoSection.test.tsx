import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Image, StyleSheet } from 'react-native';
import { PhotoSection } from '../PhotoSection';
import { MAX_PHOTOS_PER_RECORD } from '@/constants/record';

let mockWindow = { width: 375, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ height: 667, scale: 2, ...mockWindow }),
}));

jest
  .spyOn(Image, 'getSize')
  .mockImplementation((_uri: string, success: (width: number, height: number) => void) => {
    success(300, 400);
  });

describe('PhotoSection', () => {
  const mockOnAddPress = jest.fn();
  const mockOnPickPress = jest.fn();
  const mockOnRemove = jest.fn();

  const defaultProps = {
    imageUris: [],
    onAddPress: mockOnAddPress,
    onPickPress: mockOnPickPress,
    onRemove: mockOnRemove,
    error: null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockWindow = { width: 375, fontScale: 1 };
  });

  // 家で昔の写真を入れる人が多い。撮影だけを大きく見せない
  describe('未選択のとき', () => {
    it('「撮影する」と「写真から選ぶ」が同じ見た目で並ぶ', () => {
      const { getByTestId, getByText } = render(<PhotoSection {...defaultProps} />);

      expect(getByTestId('photo-choice-camera').props.style).toEqual(
        getByTestId('photo-choice-library').props.style
      );
      expect(getByText('撮影する').props.style).toEqual(getByText('写真から選ぶ').props.style);
    });

    it('それぞれのボタンが、それぞれの動きを呼ぶ', () => {
      const { getByRole } = render(<PhotoSection {...defaultProps} />);

      fireEvent.press(getByRole('button', { name: '写真から選ぶ' }));
      expect(mockOnPickPress).toHaveBeenCalledTimes(1);
      expect(mockOnAddPress).not.toHaveBeenCalled();

      fireEvent.press(getByRole('button', { name: '撮影する' }));
      expect(mockOnAddPress).toHaveBeenCalledTimes(1);
      expect(mockOnPickPress).toHaveBeenCalledTimes(1);
    });

    // 横に並べたままだと「写真から選ぶ」が何行にも折れる
    it.each([
      [375, 1, 'row'],
      [375, 1.353, 'row'],
      [320, 1.353, 'column'],
      [375, 1.786, 'column'],
      [393, 3.571, 'column'],
    ])('幅 %s・文字 %s 倍なら %s に並べる', (width, fontScale, direction) => {
      mockWindow = { width, fontScale };
      const { getByTestId } = render(<PhotoSection {...defaultProps} />);

      expect(StyleSheet.flatten(getByTestId('photo-choices').props.style).flexDirection).toBe(
        direction
      );
    });
  });

  it('選択済み時に Image コンポーネント表示', () => {
    const { getByTestId } = render(
      <PhotoSection {...defaultProps} imageUris={['file://photo.jpg']} />
    );

    expect(getByTestId('photo-preview-0')).toBeTruthy();
  });

  it('error 表示', () => {
    const { getByText } = render(<PhotoSection {...defaultProps} error="写真を選択してください" />);

    expect(getByText('写真を選択してください')).toBeTruthy();
  });

  // Issue #180: 1箇所で複数枚いただける寺社がある
  describe('複数枚', () => {
    it('選んだ枚数だけ並ぶ', () => {
      const { getByTestId, queryByTestId } = render(
        <PhotoSection {...defaultProps} imageUris={['file://a.jpg', 'file://b.jpg']} />
      );

      expect(getByTestId('photo-preview-0')).toBeTruthy();
      expect(getByTestId('photo-preview-1')).toBeTruthy();
      expect(queryByTestId('photo-preview-2')).toBeNull();
    });

    it('1枚ずつ外せる', () => {
      const { getByTestId } = render(
        <PhotoSection {...defaultProps} imageUris={['file://a.jpg', 'file://b.jpg']} />
      );

      fireEvent.press(getByTestId('photo-remove-1'));

      // 位置で渡す。URI だと同じ写真が2枚あったとき両方消える
      expect(mockOnRemove).toHaveBeenCalledWith(1);
    });

    // 破壊的な操作なので、アイコンだけだと読み上げで何のボタンか分からない
    it('削除ボタンに読み上げ用のラベルが付く', () => {
      const { getByTestId } = render(
        <PhotoSection {...defaultProps} imageUris={['file://a.jpg']} />
      );

      expect(getByTestId('photo-remove-0').props.accessibilityLabel).toBe('写真を削除');
    });

    // 撮影の導線は写真が入ったあとも残す。2枚目に気づいたとき詰まないように
    it('写真があっても追加ボタンから撮影できる', () => {
      const { getByTestId } = render(
        <PhotoSection {...defaultProps} imageUris={['file://a.jpg']} />
      );

      fireEvent.press(getByTestId('photo-add'));

      expect(mockOnAddPress).toHaveBeenCalled();
    });

    it('上限まで入っていたら追加ボタンを出さない', () => {
      const uris = Array.from({ length: MAX_PHOTOS_PER_RECORD }, (_, i) => `file://${i}.jpg`);
      const { queryByTestId } = render(<PhotoSection {...defaultProps} imageUris={uris} />);

      expect(queryByTestId('photo-add')).toBeNull();
    });

    // 訪問日を決めるとき、写真に書かれた日付が読める大きさである必要がある（#178）
    it('1枚のときは全幅で、2枚以上のときはタイルになる', () => {
      const single = render(<PhotoSection {...defaultProps} imageUris={['file://a.jpg']} />);
      const singleWidth = single.getByTestId('photo-tile-0').props.style.width;

      const many = render(
        <PhotoSection {...defaultProps} imageUris={['file://a.jpg', 'file://b.jpg']} />
      );
      const tileWidth = many.getByTestId('photo-tile-0').props.style.width;

      expect(singleWidth).toBe('100%');
      expect(tileWidth).not.toBe('100%');
    });
  });
});
