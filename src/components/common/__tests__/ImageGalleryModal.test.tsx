import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Dimensions, Image, StyleSheet } from 'react-native';
import { ImageGalleryModal, GalleryImage } from '../ImageGalleryModal';
import { TYPICAL_STAMP_ASPECT } from '@/constants/stampImage';

jest
  .spyOn(Image, 'getSize')
  .mockImplementation((_uri: string, success: (width: number, height: number) => void) => {
    success(800, 1200);
  });

const mockImages: GalleryImage[] = [
  {
    id: '1',
    imageUrl: 'https://example.com/stamp1.jpg',
    userName: 'ユーザーA',
    memo: '良い天気でした',
    visitedAt: '2024-06-15',
  },
  {
    id: '2',
    imageUrl: 'https://example.com/stamp2.jpg',
    userName: null,
    memo: null,
    visitedAt: '2024-07-20',
  },
  {
    id: '3',
    imageUrl: 'https://example.com/stamp3.jpg',
    userName: 'ユーザーB',
    memo: '限定御朱印',
    visitedAt: null,
  },
];

describe('ImageGalleryModal', () => {
  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    images: mockImages,
    initialIndex: 0,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('visible=true で画像が表示されること', () => {
    const { getByTestId } = render(<ImageGalleryModal {...defaultProps} />);
    expect(getByTestId('gallery-image')).toBeTruthy();
  });

  /*
   * 縮小した方が出せないとき（R2 に原本が無い写真）は、元の写真に落として出し続ける。
   * 元も出せなければそれ以上は替えない（取り直しを繰り返さない）（Issue #227 S4a AC-14）
   */
  it('写真が出せなければ fallbackUrl に一度だけ落ちる', () => {
    const onImageFallback = jest.fn();
    const images: GalleryImage[] = [
      {
        id: 'old',
        imageUrl: 'https://img.example/cdn-cgi/image/width=1200/u/old.jpg',
        fallbackUrl: 'https://supabase.example/storage/u/old.jpg',
        visitedAt: '2024-06-15',
      },
    ];
    const { getByTestId } = render(
      <ImageGalleryModal {...defaultProps} images={images} onImageFallback={onImageFallback} />
    );

    expect(getByTestId('gallery-image').props.source.uri).toBe(
      'https://img.example/cdn-cgi/image/width=1200/u/old.jpg'
    );

    fireEvent(getByTestId('gallery-image'), 'error');
    expect(getByTestId('gallery-image').props.source.uri).toBe(
      'https://supabase.example/storage/u/old.jpg'
    );

    fireEvent(getByTestId('gallery-image'), 'error');
    expect(getByTestId('gallery-image').props.source.uri).toBe(
      'https://supabase.example/storage/u/old.jpg'
    );
    expect(onImageFallback).toHaveBeenCalledTimes(1);
  });

  it('R2 の原本も出せなければ、Supabase の原本に落ちる（#227 S4b）', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    const images: GalleryImage[] = [
      {
        id: 'old',
        imageUrl: 'https://img.goshuinsanpo.com/cdn-cgi/image/width=1200/u/old.jpg',
        fallbackUrl: 'https://img.goshuinsanpo.com/u/old.jpg',
        visitedAt: '2024-06-15',
      },
    ];
    const { getByTestId } = render(<ImageGalleryModal {...defaultProps} images={images} />);

    fireEvent(getByTestId('gallery-image'), 'error');
    fireEvent(getByTestId('gallery-image'), 'error');

    expect(getByTestId('gallery-image').props.source.uri).toBe(
      'https://test.supabase.co/storage/v1/object/public/goshuin-images/u/old.jpg'
    );
  });

  it('visible=false で何も表示されないこと', () => {
    const { queryByTestId } = render(<ImageGalleryModal {...defaultProps} visible={false} />);
    expect(queryByTestId('gallery-image')).toBeNull();
  });

  it('ユーザー名が表示されること', () => {
    const { getByText } = render(<ImageGalleryModal {...defaultProps} />);
    expect(getByText('ユーザーA')).toBeTruthy();
  });

  it('メモが表示されること', () => {
    const { getByText } = render(<ImageGalleryModal {...defaultProps} />);
    expect(getByText('良い天気でした')).toBeTruthy();
  });

  it('訪問日がフォーマットされて表示されること', () => {
    const { getByText } = render(<ImageGalleryModal {...defaultProps} />);
    expect(getByText('2024/06/15')).toBeTruthy();
  });

  it('カウンターが表示されること', () => {
    const { getByText } = render(<ImageGalleryModal {...defaultProps} />);
    expect(getByText('1 / 3')).toBeTruthy();
  });

  it('ユーザー名が null の場合は表示されないこと', () => {
    const { queryByTestId } = render(<ImageGalleryModal {...defaultProps} initialIndex={1} />);
    expect(queryByTestId('gallery-username')).toBeNull();
  });

  it('メモが null の場合は表示されないこと', () => {
    const { queryByTestId } = render(<ImageGalleryModal {...defaultProps} initialIndex={1} />);
    expect(queryByTestId('gallery-memo')).toBeNull();
  });

  it('閉じるボタンで onClose が呼ばれること', () => {
    const onClose = jest.fn();
    const { getByTestId } = render(<ImageGalleryModal {...defaultProps} onClose={onClose} />);
    fireEvent.press(getByTestId('gallery-close-button'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('画像が空の場合は何も表示されないこと', () => {
    const { queryByTestId } = render(<ImageGalleryModal {...defaultProps} images={[]} />);
    expect(queryByTestId('gallery-image')).toBeNull();
  });

  it('initialIndex=1 で2枚目から表示されること', () => {
    const { getByText } = render(<ImageGalleryModal {...defaultProps} initialIndex={1} />);
    expect(getByText('2 / 3')).toBeTruthy();
    expect(getByText('2024/07/20')).toBeTruthy();
  });

  // 一覧を開いた直後に押すと、写真がまだ届いていないことがある。
  // 白いままだと壊れて見えるので、正しい形の枠を先に出す（Issue #192）
  describe('写真が届く前', () => {
    it('よくある形の枠を出す', () => {
      const { getByTestId } = render(<ImageGalleryModal {...defaultProps} />);

      const height = StyleSheet.flatten(getByTestId('gallery-frame').props.style).height;
      expect(height).toBeCloseTo(Dimensions.get('window').width / TYPICAL_STAMP_ASPECT, 1);
    });

    // スピナーは「遅い・怪しい」の記号。ふつうに届く場面で出すと不安にさせるだけ
    it('いきなりスピナーは出さない', () => {
      const { queryByTestId } = render(<ImageGalleryModal {...defaultProps} />);

      expect(queryByTestId('gallery-image-slow')).toBeNull();
    });
  });

  // 御朱印帳からは、一覧のタイルと1対1で繋がる動きで開く。途中で別の1枚に
  // 移るとその結びつきが切れるので、横スワイプを外している（Issue #192）
  describe('横に移れない設定（swipeable=false）', () => {
    it('件数を出さない', () => {
      const { queryByTestId } = render(<ImageGalleryModal {...defaultProps} swipeable={false} />);

      expect(queryByTestId('gallery-counter')).toBeNull();
    });

    it('件数は既定では出る', () => {
      const { getByTestId } = render(<ImageGalleryModal {...defaultProps} />);

      expect(getByTestId('gallery-counter')).toBeTruthy();
    });

    // 並べるのは今の1枚だけ。隣を先に読み込まないぶん、今の1枚が早く出る
    it('今の1枚だけを置く', () => {
      const { getByTestId } = render(
        <ImageGalleryModal {...defaultProps} initialIndex={1} swipeable={false} />
      );

      const strip = getByTestId('gallery-gesture-area');
      expect(strip.props.children).toHaveLength(1);
    });

    it('指定された1枚を出す', () => {
      const { getByText } = render(
        <ImageGalleryModal {...defaultProps} initialIndex={1} swipeable={false} />
      );

      expect(getByText('2024/07/20')).toBeTruthy();
    });
  });
});
