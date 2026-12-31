import { MaterialIcons } from '@expo/vector-icons';
import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { FallbackImage } from '@components/common/FallbackImage';
import { getStampImageUrl, getStampThumbUrl, getStampViewUrl } from '@services/stamps';
import { colors } from '@theme/colors';
import { shadows } from '@theme/shadows';
import { borderRadius } from '@theme/spacing';

interface Props {
  imagePath: string | null;
  /** view: 表紙・いちばん多く参った / thumb: コラージュ */
  variant: 'view' | 'thumb';
  style?: StyleProp<ViewStyle>;
}

/**
 * 年報の写真（Issue #274 D-14）。縮小版 → 元の写真 → 写真の枠 の順に落とす。
 * 落とし方は FallbackImage に任せる（Issue #227 S4b）。見本（imagePath が null）は最初から枠
 */
export function ReportPhoto({ imagePath, variant, style }: Props) {
  const [failed, setFailed] = useState(false);

  if (imagePath === null || failed) {
    return (
      <View testID="annual-photo-placeholder" style={[styles.frame, styles.placeholder, style]}>
        <MaterialIcons name="photo" size={24} color={colors.washiSub} />
      </View>
    );
  }

  return (
    <View style={[styles.frame, style]}>
      <FallbackImage
        testID="annual-photo-image"
        uri={variant === 'view' ? getStampViewUrl(imagePath) : getStampThumbUrl(imagePath)}
        fallbackUri={getStampImageUrl(imagePath)}
        style={styles.image}
        resizeMode="cover"
        onFinalError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: borderRadius.md,
    backgroundColor: colors.washiShade,
    ...shadows.md,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
    borderRadius: borderRadius.md,
  },
});
