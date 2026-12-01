/**
 * The header of the runner (mockup phone 7): what is asked ("Question 12 of 48"), the running score, and how far the
 * inspection is. The score is the server's: `get_inspection` after each save. It is not worked out on the phone, so until the
 * server gives one (the website scores an inspection when it is completed) the score is a dash, and while a batch is on its
 * way a score the server gave carries an "Updating" mark. A dash carries none: there is nothing to update yet.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { CountUp, Icon, ProgressBar, Spinner, Text, useTheme } from '@/ui';

/** How long the score takes to count to a new value (the design brief: 340 ms). */
export const SCORE_COUNT_MS = 340;

export interface ScoreBarProps {
  number: number;
  total: number;
  answered: number;
  /** The score the server keeps for the inspection (0 to 100), or null when it gives none. */
  score: number | null;
  /** An answer batch is on its way: the score may change. */
  updating: boolean;
  testID?: string;
}

export function ScoreBar({ number, total, answered, score, updating, testID = 'audit-runner-progress' }: ScoreBarProps) {
  const theme = useTheme();
  const { color, space } = theme;
  // The block ends in a hairline, as the mockup's, and the score is a white pill with a faint ring.
  const rule = { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.sep };
  const ring = { borderWidth: StyleSheet.hairlineWidth, borderColor: color.sep };

  return (
    <View style={[styles.block, rule, { gap: space.xs }]} testID={testID}>
      <View style={styles.row}>
        <Text role="subhead" tone="lagoon" testID={`${testID}-label`}>
          {`Question ${String(number)} of ${String(total)}`}
        </Text>
        <View style={[styles.scorePill, ring, { backgroundColor: color.card }]} accessible accessibilityLabel={scoreLabel(score, updating)} testID={`${testID}-score`}>
          <Icon name="chart" size={16} color={color.tealInk} />
          <Text role="subhead" tone="text">
            Score
          </Text>
          {score === null ? (
            <Text role="subhead" tone="text" tabular testID={`${testID}-score-value`}>
              —
            </Text>
          ) : (
            <CountUp value={Math.round(score)} duration={SCORE_COUNT_MS} format={(value) => `${String(value)}%`} role="subhead" testID={`${testID}-score-value`} />
          )}
          {updating && score !== null ? (
            <View style={styles.updating} accessible accessibilityLabel="Updating" testID={`${testID}-updating`}>
              <Spinner size={12} thickness={1.5} />
              <Text role="caption" tone="muted">
                Updating
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      <ProgressBar
        value={total > 0 ? answered / total : 0}
        accessibilityLabel="Inspection progress"
        valueText={`${String(answered)} of ${String(total)} answered`}
        testID={`${testID}-bar`}
      />
    </View>
  );
}

function scoreLabel(score: number | null, updating: boolean): string {
  const value = score === null ? 'not given yet' : `${String(Math.round(score))} percent`;
  return `Score, ${value}${updating && score !== null ? ', updating' : ''}`;
}

const styles = StyleSheet.create({
  block: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  scorePill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, paddingLeft: 8, paddingRight: 10, borderRadius: 14 },
  updating: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});
