import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

import { Button } from '@components/common/Button';
import { FIRST_STAMP_CARD_TITLE } from '@utils/firstStamp';
import { colors } from '@theme/colors';
import { borderRadius, spacing } from '@theme/spacing';
import { typography } from '@theme/typography';

interface FirstRecordGuideProps {
  onRecord: () => void;
  onLater: () => void;
}

/**
 * 記録以外の所から新しく登録した人を、最初の記録へ誘う（Issue #396）。
 * ログインの画面・窓の中身を、登録できたその場でこれに入れ替える
 */
export function FirstRecordGuide({ onRecord, onLater }: FirstRecordGuideProps) {
  return (
    <View style={styles.content} testID="first-record-guide">
      <View style={styles.iconContainer}>
        <MaterialIcons name="camera-alt" size={32} color={colors.primary[500]} />
      </View>
      <Text style={styles.done}>登録できました</Text>
      <Text style={styles.title}>{FIRST_STAMP_CARD_TITLE}</Text>
      <Text style={styles.description}>前にいただいた御朱印も、{'\n'}写真があれば記録できます</Text>
      <Button
        title="御朱印を記録する"
        variant="primary"
        onPress={onRecord}
        style={styles.record}
        testID="first-record-guide-record"
      />
      <TouchableOpacity
        onPress={onLater}
        accessibilityRole="button"
        testID="first-record-guide-later"
      >
        <Text style={styles.later}>あとにする</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    alignItems: 'center',
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: borderRadius['2xl'],
    backgroundColor: colors.primary[50],
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  done: {
    ...typography.bodySmall,
    color: colors.gray[500],
    marginBottom: spacing.sm,
  },
  title: {
    ...typography.h3,
    color: colors.gray[800],
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  description: {
    ...typography.body,
    color: colors.gray[500],
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  record: {
    width: '100%',
  },
  later: {
    ...typography.body,
    color: colors.gray[500],
    marginTop: spacing.lg,
  },
});
