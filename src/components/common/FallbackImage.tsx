import React, { useState } from 'react';
import { Image, type ImageProps } from 'react-native';

import { legacyStampUrl } from '@/utils/stampThumb';

type Props = Omit<ImageProps, 'source' | 'onError'> & {
  uri: string;
  /**
   * 出せなかったときに替える URL。R2 の原本なら、それも出せないときに Supabase の原本を
   * 見る（R2 に無い写真の最後の逃げ道。Issue #227 S4b）
   */
  fallbackUri?: string;
  /** 落とす先に替えたとき。替えた先の URL を渡す */
  onFallback?: (uri: string) => void;
  /** 落とす先も出せなかったとき。落とす先が無ければ最初の失敗で */
  onFinalError?: () => void;
  /**
   * 渡された URL（落とす前）が読めたとき。落とす先が読めたときは呼ばない。
   * 一時の失敗で落ちたあと、付け直しで読めたことを呼び出し側の控えに返すために使う
   */
  onPrimaryLoad?: () => void;
};

/**
 * 御朱印の写真を R2 の変換で出し、出せなければ元の写真に落とす（Issue #227 S4a-2 D-7）。
 *
 * R2 に無い写真（旧バージョンのアプリが Supabase にだけ上げたもの・R2 の書き込みだけ
 * 失敗したもの）を出し続けるため。元も出せなければ取り直さず、呼び出し側の失敗の見た目に任せる
 */
export function FallbackImage({
  uri,
  fallbackUri,
  onFallback,
  onFinalError,
  onPrimaryLoad,
  onLoad,
  ...rest
}: Props) {
  /*
   * どの URL から落ちたかを控える。行が使い回されて URL が変わったら控えが合わなくなり、
   * 新しい URL から出し直す
   */
  const [fallen, setFallen] = useState<{ from: string; to: string } | null>(null);
  const current = fallen?.from === uri ? fallen.to : uri;

  return (
    <Image
      {...rest}
      source={{ uri: current }}
      onLoad={e => {
        if (current === uri) onPrimaryLoad?.();
        onLoad?.(e);
      }}
      onError={() => {
        const next = current === uri ? fallbackUri : legacyStampUrl(current);
        if (next === undefined) {
          onFinalError?.();
          return;
        }
        setFallen({ from: uri, to: next });
        onFallback?.(next);
      }}
    />
  );
}
