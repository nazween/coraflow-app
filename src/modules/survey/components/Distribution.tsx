import React from 'react';
import { View } from 'react-native';

import { Text, useTheme } from '@/ui';

import { answersLabel, percentWidth, scoreShare } from '../format';
import type { ScoreCounts } from '../schemas';

const BAR_HEIGHT = 10;
const SCORE_WIDTH = 16;
const COUNT_WIDTH = 40;

export interface DistributionProps {
  /** How many people gave each score: index 0 is a score of 1, index 4 a score of 5. */
  counts: ScoreCounts;
  /** The question, for the screen reader's label of each bar. */
  label: string;
  testID?: string;
}

/**
 * The five scores of one question as five bars, from 5 at the top to 1 at the bottom. A bar is as long as that score's
 * share of everyone who answered the question; the count is written beside it, so the picture is never the only way to read
 * it. A screen reader hears each bar as "Wellbeing, score 5, 2 answers".
 */
export function Distribution({ counts, label, testID = 'distribution' }: DistributionProps) {
  const { color, space } = useTheme();
  const scores = [5, 4, 3, 2, 1] as const;

  return (
    <View testID={testID} style={{ gap: space.sm }}>
      {scores.map((score) => {
        const n = counts[score - 1];
        return (
          <View
            key={score}
            testID={`${testID}-${score}`}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`${label}, score ${score}, ${answersLabel(n)}`}
            accessibilityValue={{ min: 0, max: 100, now: Math.round(scoreShare(counts, score) * 100) }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}
          >
            <Text role="caption" tone="muted" tabular style={{ width: SCORE_WIDTH, textAlign: 'right' }}>
              {score}
            </Text>
            <View style={{ flex: 1, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: color.fill2, overflow: 'hidden' }}>
              <View
                testID={`${testID}-${score}-fill`}
                style={{ width: percentWidth(scoreShare(counts, score)), height: '100%', borderRadius: BAR_HEIGHT / 2, backgroundColor: color.tealInk }}
              />
            </View>
            <Text role="caption" tone="lagoon" tabular style={{ width: COUNT_WIDTH, textAlign: 'right' }} testID={`${testID}-${score}-count`}>
              {n}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
