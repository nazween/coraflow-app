import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import { Pill, useTheme } from '@/ui';

import { isFull, isOver } from '../format';
import type { EventItem, PendingChange } from '../types';

export interface EventPillsProps {
  event: Pick<EventItem, 'joined' | 'mode' | 'status' | 'starts_at' | 'ends_at' | 'seats_left'>;
  /** A write that is still on its way to the server. */
  pending?: PendingChange;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The statuses of an event as pills, each an icon and a word: "Joined" when the person is on it, "Team event" for a team event,
 * "Ended" or "Closed" for an event that takes nobody new, "Full" when no place is left on an event that is still open, and
 * "Waiting to send" while a join or a leave is still on its way. Renders nothing when none applies.
 */
export function EventPills({ event, pending, style, testID = 'event-pills' }: EventPillsProps) {
  const { space } = useTheme();
  const pills: React.ReactNode[] = [];
  const ended = isOver(event);
  const closed = !ended && event.status !== 'open';

  if (event.joined) pills.push(<Pill key="joined" testID={`${testID}-joined`} tone="teal" icon="check" label="Joined" />);
  if (event.mode === 'team') pills.push(<Pill key="team" testID={`${testID}-team`} tone="sky" icon="people" label="Team event" />);
  if (ended) pills.push(<Pill key="ended" testID={`${testID}-ended`} tone="grey" icon="history" label="Ended" />);
  else if (closed) pills.push(<Pill key="closed" testID={`${testID}-closed`} tone="grey" icon="lock" label="Closed" />);
  else if (isFull(event)) pills.push(<Pill key="full" testID={`${testID}-full`} tone="coral" icon="alert" label="Full" />);
  if (pending) pills.push(<Pill key="pending" testID={`${testID}-pending`} tone="sky" icon="clock" label="Waiting to send" />);

  if (pills.length === 0) return null;
  return (
    <View testID={testID} style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }, style]}>
      {pills}
    </View>
  );
}
