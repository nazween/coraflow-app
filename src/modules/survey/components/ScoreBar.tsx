import React from 'react';
import { View } from 'react-native';

import { Text, useTheme } from '@/ui';

import { NO_SCORE, SCORE_MAX, formatAverage, percentWidth, scoreFraction, scoreLabel } from '../format';

/** The height of a bar's track and the room its number takes, so the numbers of a list line up. */
const BAR_HEIGHT = 10;
const NUMBER_WIDTH = 40;

export interface ScoreBarProps {
  /** What the bar measures ("Wellbeing"): said by a screen reader with the number, not drawn here. */
  label: string;
  /** The average from 1 to 5, or null when nobody answered. */
  average: number | null;
  testID?: string;
}

/**
 * An average as a bar and a number. The bar is a plain track with a filled View in the theme's teal ink whose width is the
 * average out of 5; the number is always written beside it (a dash when nobody answered), because a colour or a length
 * alone is not a status. A screen reader hears one thing: "Wellbeing, average 4.2 of 5".
 */
export function ScoreBar({ label, average, testID = 'score-bar' }: ScoreBarProps) {
  const { color, space } = useTheme();
  const answered = average !== null && Number.isFinite(average);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={scoreLabel(label, average)}
      accessibilityValue={answered ? { min: 0, max: SCORE_MAX, now: average, text: `${formatAverage(average)} of ${SCORE_MAX}` } : { text: 'no answers yet' }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}
    >
      <View
        testID={`${testID}-track`}
        style={{ flex: 1, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: color.fill2, overflow: 'hidden' }}
      >
        <View
          testID={`${testID}-fill`}
          style={{ width: percentWidth(scoreFraction(average)), height: '100%', borderRadius: BAR_HEIGHT / 2, backgroundColor: color.tealInk }}
        />
      </View>
      <Text role="subhead" tone={answered ? 'lagoon' : 'muted'} tabular style={{ width: NUMBER_WIDTH, textAlign: 'right' }} testID={`${testID}-value`}>
        {answered ? formatAverage(average) : NO_SCORE}
      </Text>
    </View>
  );
}
