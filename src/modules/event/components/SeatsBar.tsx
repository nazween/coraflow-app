import React from 'react';
import { View } from 'react-native';

import { ProgressBar, Text, useTheme } from '@/ui';

import { seatsFraction, seatsLeftText, seatsTaken } from '../format';
import type { EventItem } from '../types';

export interface SeatsBarProps {
  event: Pick<EventItem, 'participants_count' | 'max_participants' | 'seats_left'>;
  /** Adds "8 places left" at the right of the line. */
  showLeft?: boolean;
  testID?: string;
}

/**
 * How many places are taken: the progress bar and the words under it ("12 of 20 places taken"). The bar alone would say it in
 * colour only, so the words are always there; a screen reader hears them as the bar's value.
 */
export function SeatsBar({ event, showLeft = false, testID = 'seats-bar' }: SeatsBarProps) {
  const { space } = useTheme();
  const taken = seatsTaken(event);
  return (
    <View testID={testID} style={{ gap: space.xs + 2 }}>
      <ProgressBar testID={`${testID}-bar`} height={6} value={seatsFraction(event)} accessibilityLabel="Places taken" valueText={taken} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
        <Text role="caption" tone="muted" tabular testID={`${testID}-text`}>
          {taken}
        </Text>
        {showLeft ? (
          <Text role="caption" tone="muted" testID={`${testID}-left`}>
            {seatsLeftText(event)}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
