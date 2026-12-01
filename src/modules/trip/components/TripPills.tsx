import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Pill, useTheme } from '@/ui';

import { isFull, phaseOf } from '../format';
import type { PendingChange, Trip } from '../types';

export interface TripPillsProps {
  trip: Pick<Trip, 'joined' | 'seats_left' | 'status' | 'departed' | 'departure_at' | 'returned' | 'return_at'>;
  /** A join or leave that is still on its way to the server. */
  pending?: PendingChange;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The statuses of a trip as pills, each an icon and a word: "Joined" when the person is on it, "Full" when no place is left,
 * "Closed" or "Cancelled" for a trip that takes nobody new, "Under way" for a trip that has left and is not back, "Finished"
 * for a trip that is over (marked as back, or its return time has passed), and "Waiting to send" while a join or a leave is still
 * on its way. Renders nothing when none applies.
 */
export function TripPills({ trip, pending, style, testID = 'trip-pills' }: TripPillsProps) {
  const { space } = useTheme();
  const pills: React.ReactNode[] = [];

  if (trip.joined) pills.push(<Pill key="joined" testID={`${testID}-joined`} tone="teal" icon="check" label="Joined" />);
  if (trip.status === 'cancelled') pills.push(<Pill key="cancelled" testID={`${testID}-cancelled`} tone="danger" icon="x" label="Cancelled" />);
  else if (trip.status === 'closed') pills.push(<Pill key="closed" testID={`${testID}-closed`} tone="grey" icon="lock" label="Closed" />);
  else {
    const phase = phaseOf(trip);
    if (phase === 'under_way') pills.push(<Pill key="left" testID={`${testID}-left`} tone="grey" icon="boat" label="Under way" />);
    else if (phase === 'finished') pills.push(<Pill key="finished" testID={`${testID}-finished`} tone="grey" icon="history" label="Finished" />);
  }
  if (isFull(trip)) pills.push(<Pill key="full" testID={`${testID}-full`} tone="coral" icon="people" label="Full" />);
  if (pending) pills.push(<Pill key="pending" testID={`${testID}-pending`} tone="sky" icon="clock" label="Waiting to send" />);

  if (pills.length === 0) return null;
  return (
    <View testID={testID} style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }, style]}>
      {pills}
    </View>
  );
}
