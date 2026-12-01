import React from 'react';
import { View } from 'react-native';

import { ProgressBar, Text, useTheme } from '@/ui';

import { seatsFraction, seatsLeftText, seatsTaken } from '../format';
import type { Trip } from '../types';

export interface SeatsBarProps {
  trip: Pick<Trip, 'participants_count' | 'max_participants' | 'seats_left'>;
  /** Adds "8 places left" at the right of the line. */
  showLeft?: boolean;
  testID?: string;
}

/**
 * How many places are taken: the progress bar and the words under it ("12 of 20 places taken"). The bar alone would say it in
 * colour only, so the words are always there; a screen reader hears them once, as the bar's value (the caption is hidden from it).
 */
export function SeatsBar({ trip, showLeft = false, testID = 'seats-bar' }: SeatsBarProps) {
  const { space } = useTheme();
  const taken = seatsTaken(trip);
  return (
    <View testID={testID} style={{ gap: space.xs + 2 }}>
      <ProgressBar testID={`${testID}-bar`} height={6} value={seatsFraction(trip)} accessibilityLabel="Places taken" valueText={taken} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
        {/* The bar already says this to a screen reader as its value: the words are for the eye only, so they are not heard twice. */}
        <Text role="caption" tone="muted" tabular testID={`${testID}-text`} accessibilityElementsHidden importantForAccessibility="no">
          {taken}
        </Text>
        {showLeft ? (
          <Text role="caption" tone="muted" testID={`${testID}-left`}>
            {seatsLeftText(trip)}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
