import React, { useState } from 'react';
import { Animated, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '@theme/colors';
import { typography } from '@theme/typography';
import { spacing, borderRadius } from '@theme/spacing';
import { formatJapaneseEraDate } from '@utils/japaneseEra';
import { FallbackImage } from '@components/common/FallbackImage';
import { ImageLoadingCover, type LoadingBookMode } from '@components/gallery/ImageLoadingCover';

/**
 * 覗いている（中央ではない）ページの不透明度。
 *
 * 奥行きの表現は GoshuinchoFlipView 側の折り（rotateY）と影が担うので、
 * ここでの減衰は控えめにする。強く落とすと紙が透けて見えてしまう。
 */
export const PEEK_OPACITY = 0.9;

/** 高さ / 幅。縦長の帳面に見えるようにする */
export const PAGE_ASPECT_RATIO = 1.5;

const BLANK_ICON_SIZE = 32;

/** 時計から引いた値。表示の切り替えの動きの間だけ渡される（Issue #276） */
type AnimatedNumber = Animated.Value | Animated.AnimatedInterpolation<number>;

type GoshuinchoPageProps = {
  width: number;
  isCurrent: boolean;
  onPress: () => void;
  /** 詳細へ連続的に繋ぐために、写真と文字の位置を測れるようにする（Issue #202） */
  registerNode?: (part: 'image' | 'text', node: View | null) => void;
  /** 読み込んだ写真の実寸。飛ぶ先の大きさを決めるのに使う */
  onImageLoad?: (width: number, height: number) => void;
  /** 飛んでいる最中は隠す。出したままだと同じ御朱印が二重に見える */
  hidden?: boolean;
  /**
   * 写真が届くまでの下地の真ん中の本（Issue #275）。画面に出ているページと両隣は
   * 'flip'（動く）、めくる途中で入ってくるページは 'still'、画面に出ないページは 'none'
   */
  loadingBook?: LoadingBookMode;
  /** 視差効果を減らす。オンなら本は止まり、下地はその場で外す */
  reduceMotion?: boolean;
  /**
   * 表示の切り替えで、紙が縮む・広がる倍率（Issue #276）。紙の中心で縮む。
   * 渡されていないときは transform を付けない
   */
  surfaceScale?: AnimatedNumber;
  /** 表示の切り替えで、名前と日付の行が消える・出る不透明度（Issue #276） */
  footerOpacity?: AnimatedNumber;
} & (
  | {
      variant: 'stamp';
      stampId: string;
      imageUrl: string;
      /**
       * imageUrl が出せなかったときに1回だけ替える元の写真（Issue #227 S4a-2）。
       * 替えている間も読み込み中の下地は出したまま
       */
      fallbackUrl?: string;
      /** 元の写真に替えたとき */
      onImageFallback?: (uri: string) => void;
      /** imageUrl（元の写真ではない方）が読めたとき。付け直して読めたら落ちた控えを消すため */
      onPrimaryImageLoad?: () => void;
      spotName: string;
      visitedAt: string;
    }
  | {
      variant: 'blank';
      /**
       * 記録が 0 枚か。白紙は記録が何枚あっても最後に付くので、言葉を枚数で分ける
       * （0 枚「最初の1枚を撮る」・1 枚以上「次の1枚を撮る」。Issue #327 D-11）
       */
      first?: boolean;
    }
);

export function GoshuinchoPage(props: GoshuinchoPageProps) {
  const {
    width,
    isCurrent,
    onPress,
    registerNode,
    onImageLoad,
    hidden,
    loadingBook = 'still',
    reduceMotion = false,
    surfaceScale,
    footerOpacity,
  } = props;
  const testID = props.variant === 'blank' ? 'flip-blank-page' : `flip-page-${props.stampId}`;

  /*
   * 読み込み中 = 落ち着いた URL が今の URL と違う。知らせは URL ごとに持つので、
   * 同じ知らせが何回来ても結果は同じ（Expo Web の Image は onLoad を何度も呼ぶ）。
   * URL が変わったら読み込み中に戻る
   */
  const imageUrl = props.variant === 'stamp' ? props.imageUrl : null;
  const [settledUri, setSettledUri] = useState<string | null>(null);
  const loading = imageUrl !== null && settledUri !== imageUrl;

  return (
    <TouchableOpacity
      testID={testID}
      onPress={onPress}
      activeOpacity={0.9}
      style={[styles.page, { width }, !isCurrent && styles.peek]}
    >
      <Animated.View
        ref={node => {
          // Animated.View の ref は中の View。型だけ LegacyRef が混ざる
          registerNode?.('image', node as View | null);
        }}
        testID={props.variant === 'blank' ? undefined : `flip-page-surface-${props.stampId}`}
        style={[
          styles.surface,
          { height: width * PAGE_ASPECT_RATIO },
          hidden && styles.hidden,
          surfaceScale !== undefined && { transform: [{ scale: surfaceScale }] },
        ]}
      >
        {props.variant === 'blank' ? (
          <View style={styles.blankSlot}>
            <MaterialIcons name="photo-camera" size={BLANK_ICON_SIZE} color={colors.gray[400]} />
            <Text style={styles.blankLabel}>
              {props.first ? '最初の1枚を撮る' : '次の1枚を撮る'}
            </Text>
          </View>
        ) : (
          <>
            <FallbackImage
              testID={`flip-page-image-${props.stampId}`}
              uri={props.imageUrl}
              // 変換が出せなければ元の写真へ。落ち着いたかは imageUrl で控えるので、
              // 元を読みにいく間も下地は出したまま（Issue #227 S4a-2）
              fallbackUri={props.fallbackUrl}
              onFallback={props.onImageFallback}
              onPrimaryLoad={props.onPrimaryImageLoad}
              resizeMode="contain"
              onLoad={e => {
                // 先に落ち着かせる。Web の nativeEvent には source が無く、後ろで例外になる
                setSettledUri(props.imageUrl);
                onImageLoad?.(e.nativeEvent.source.width, e.nativeEvent.source.height);
              }}
              // 届かなかったら下地を消して、今までどおりの白い紙に戻す
              onFinalError={() => setSettledUri(props.imageUrl)}
              style={styles.image}
            />
            {/* contain の写真は周りが透けるので、下に敷かず上に重ねる */}
            <ImageLoadingCover
              loading={loading}
              variant="page"
              book={loadingBook}
              reduceMotion={reduceMotion}
              testID={`flip-page-loading-${props.stampId}`}
            />
          </>
        )}
      </Animated.View>

      {props.variant === 'stamp' && (
        <Animated.View
          ref={node => {
            registerNode?.('text', node as View | null);
          }}
          testID={`flip-page-footer-${props.stampId}`}
          style={[
            styles.footer,
            hidden && styles.hidden,
            footerOpacity !== undefined && { opacity: footerOpacity },
          ]}
        >
          <Text
            testID={`flip-page-spot-name-${props.stampId}`}
            style={styles.spotName}
            numberOfLines={1}
          >
            {props.spotName}
          </Text>
          <PageDate stampId={props.stampId} visitedAt={props.visitedAt} />
        </Animated.View>
      )}
    </TouchableOpacity>
  );
}

function PageDate({ stampId, visitedAt }: { stampId: string; visitedAt: string }) {
  const formatted = formatJapaneseEraDate(visitedAt);
  if (!formatted) return null;

  return (
    <Text testID={`flip-page-date-${stampId}`} style={styles.date}>
      {formatted}
    </Text>
  );
}

const styles = StyleSheet.create({
  hidden: {
    opacity: 0,
  },
  page: {
    alignItems: 'center',
  },
  peek: {
    opacity: PEEK_OPACITY,
  },
  surface: {
    alignSelf: 'stretch',
    // ここは画面の地ではなく「紙」。地の色が変わっても白のまま
    backgroundColor: colors.white,
    borderColor: colors.gray[200],
    borderWidth: 1,
    borderRadius: borderRadius.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  blankSlot: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  blankLabel: {
    ...typography.bodySmall,
    color: colors.gray[400],
  },
  footer: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  spotName: {
    ...typography.bodySmall,
    color: colors.gray[800],
    flexShrink: 1,
  },
  date: {
    ...typography.caption,
    color: colors.gray[500],
    marginLeft: spacing.sm,
  },
});
