import React from 'react';
import { View } from 'react-native';

import { Card, Icon, Pill, PressableScale, Text, useTheme } from '@/ui';

import { leavesLine, returnsLine } from '../../format';
import type { Trip } from '../../types';
import { peopleCount } from '../format';

const MIN_HEIGHT = 84;

/** The marks the gate has made on a trip, as the words of its pills. Closed and cancelled trips say so too. */
export function securityStatuses(trip: Pick<Trip, 'departed' | 'returned' | 'status'>): string[] {
  const statuses: string[] = [];
  if (trip.status === 'cancelled') statuses.push('Cancelled');
  else if (trip.status === 'closed') statuses.push('Closed');
  if (trip.departed) statuses.push('Departed');
  if (trip.returned) statuses.push('Returned');
  if (!trip.departed && !trip.returned) statuses.push('Not departed');
  return statuses;
}

/** What a screen reader says: the whole row as one sentence. */
export function securityLabel(trip: Trip): string {
  const when = returnsLine(trip) === '' ? leavesLine(trip) : `${leavesLine(trip)}, ${returnsLine(trip)}`;
  return [trip.name, when, trip.location, peopleCount(trip.participants_count), ...securityStatuses(trip)].filter((part) => part && part !== '').join(', ');
}

export interface SecurityRowProps {
  trip: Trip;
  onPress: () => void;
  testID?: string;
}

/**
 * One trip of the trip desk: the name, when it leaves and comes back, how many people are on it and the marks the gate has
 * made ("Departed", "Returned", or "Not departed"). The whole row is one button that opens the roll call.
 */
export function SecurityRow({ trip, onPress, testID = `trip-security-row-${trip.id}` }: SecurityRowProps) {
  const { color, space } = useTheme();
  const back = returnsLine(trip);
  return (
    <Card style={{ marginBottom: space.md }} testID={`${testID}-surface`}>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={securityLabel(trip)}
        accessibilityHint="Opens the roll call"
        onPress={onPress}
        scaleTo={1}
        style={{ paddingVertical: space.md + 2, paddingHorizontal: space.lg, minHeight: MIN_HEIGHT, gap: space.xs }}
      >
        <Text role="body" numberOfLines={2} testID={`${testID}-name`}>
          {trip.name}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs + 2 }}>
          <Icon name="clock" size={15} color={color.lagoon} />
          <Text role="subhead" tone="lagoon" style={{ flex: 1 }} testID={`${testID}-when`}>
            {back === '' ? leavesLine(trip) : `${leavesLine(trip)} · ${back}`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
          <Icon name="people" size={15} color={color.muted} />
          <Text role="subhead" tone="muted" testID={`${testID}-people`}>
            {peopleCount(trip.participants_count)}
          </Text>
        </View>
        <View testID={`${testID}-pills`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm }}>
          {trip.status === 'cancelled' ? <Pill testID={`${testID}-cancelled`} tone="danger" icon="x" label="Cancelled" /> : null}
          {trip.status === 'closed' ? <Pill testID={`${testID}-closed`} tone="grey" icon="lock" label="Closed" /> : null}
          {trip.departed ? <Pill testID={`${testID}-departed`} tone="teal" icon="boat" label="Departed" /> : null}
          {trip.returned ? <Pill testID={`${testID}-returned`} tone="teal" icon="check" label="Returned" /> : null}
          {!trip.departed && !trip.returned ? <Pill testID={`${testID}-waiting`} tone="grey" icon="clock" label="Not departed" /> : null}
        </View>
      </PressableScale>
    </Card>
  );
}
