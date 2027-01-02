import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { colors } from '@theme/colors';
import { spacing } from '@theme/spacing';
import { typography } from '@theme/typography';

interface SigningInRowProps {
  label?: string;
  testID?: string;
}

/** ログイン中の表示。「あとにする」の所に、代わりに出す（Issue #396 D-6） */
export function SigningInRow({
  label = 'ログインしています…',
  testID = 'signing-in-row',
}: SigningInRowProps) {
  return (
    <View style={styles.row} accessibilityLiveRegion="polite" testID={testID}>
      <ActivityIndicator size="small" color={colors.gray[500]} />
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  label: {
    ...typography.body,
    color: colors.gray[500],
  },
});
