import React from 'react';
import { View } from 'react-native';

import { Button, Text, useTheme } from '@/ui';

import { BLOCKER_SENTENCE, blockerOf } from '../format';
import type { Trip } from '../types';

export interface JoinButtonProps {
  trip: Pick<Trip, 'can' | 'joined' | 'status' | 'departed' | 'departure_at' | 'seats_left'>;
  onJoin: () => void;
  /** Asks first (the screen's `leave` does), then leaves. */
  onLeave: () => void;
  testID?: string;
}

/**
 * The one button of a trip, by what the server says this person may do (`can`):
 *  - `can.join`: "Join this trip", the primary action (a coral fill with black ink);
 *  - `can.leave`: "Leave this trip", the secondary action (the screen confirms before it leaves);
 *  - neither: no button, and a line that says why a person who is not on the trip cannot join ("This trip is full.").
 */
export function JoinButton({ trip, onJoin, onLeave, testID = 'trip-join' }: JoinButtonProps) {
  const { space } = useTheme();

  if (trip.can.join) {
    return (
      <Button testID={`${testID}-join`} label="Join this trip" icon="plus" variant="primary" block onPress={onJoin} accessibilityHint="Reserves a place for you" />
    );
  }
  if (trip.can.leave) {
    return (
      <Button testID={`${testID}-leave`} label="Leave this trip" variant="secondary" block onPress={onLeave} accessibilityHint="Gives your place back" />
    );
  }

  const blocker = trip.joined ? null : blockerOf(trip);
  if (!blocker) return null;
  return (
    <View testID={`${testID}-blocked`} style={{ paddingVertical: space.sm }}>
      <Text role="subhead" tone="muted" accessibilityRole="text" testID={`${testID}-reason`}>
        {BLOCKER_SENTENCE[blocker]}
      </Text>
    </View>
  );
}
