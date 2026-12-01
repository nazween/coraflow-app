import React from 'react';
import { View } from 'react-native';

import { Card, Icon, PressableScale, Text, useTheme } from '@/ui';

import { dateBlockOf, isFull, leavesLine, phaseOf, returnsLine, spokenSummary } from '../format';
import type { PendingChange, Trip } from '../types';
import { SeatsBar } from './SeatsBar';
import { TripPills } from './TripPills';

/** The date block on the left of a card: 54 pt wide and 58 pt high, a tint of lagoon with the day in the display face. */
const BLOCK_WIDTH = 54;
const BLOCK_HEIGHT = 58;
const BLOCK_RADIUS = 14;
const ROW_GAP = 14;
const MIN_HEIGHT = 84;

export interface TripCardProps {
  trip: Trip;
  /** A join or leave of this trip that is still on its way to the server. */
  pending?: PendingChange;
  onPress: () => void;
  testID?: string;
}

/** What a screen reader says: the whole card as one sentence, with the statuses at the end. */
export function cardLabel(trip: Trip, pending?: PendingChange): string {
  const statuses: string[] = [];
  if (trip.joined) statuses.push('Joined');
  if (trip.status === 'cancelled') statuses.push('Cancelled');
  else if (trip.status === 'closed') statuses.push('Closed');
  else {
    const phase = phaseOf(trip);
    if (phase === 'under_way') statuses.push('Under way');
    else if (phase === 'finished') statuses.push('Finished');
  }
  if (isFull(trip)) statuses.push('Full');
  if (pending) statuses.push('Waiting to send');
  return [spokenSummary(trip), ...statuses].join(', ');
}

/**
 * One trip of the upcoming list, built like a row of the approvals list (the mockup's phone 5): the date as a block in the
 * display face, the name, the place, when it leaves and comes back (Maldives time), how many places are taken, and the pills
 * ("Joined", "Full"). The whole card is one 84 pt button that opens the trip.
 */
export function TripCard({ trip, pending, onPress, testID = `trip-card-${trip.id}` }: TripCardProps) {
  const { color, space } = useTheme();
  const block = dateBlockOf(trip.departure_at);
  const back = returnsLine(trip);

  return (
    <Card style={{ marginBottom: space.md }} testID={`${testID}-surface`}>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={cardLabel(trip, pending)}
        accessibilityHint="Opens the trip"
        onPress={onPress}
        scaleTo={1}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: ROW_GAP, paddingVertical: space.md + 2, paddingLeft: space.lg, paddingRight: space.md + 2, minHeight: MIN_HEIGHT }}
      >
        <View
          testID={`${testID}-date`}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: BLOCK_WIDTH,
            minHeight: BLOCK_HEIGHT,
            borderRadius: BLOCK_RADIUS,
            backgroundColor: color.lagoonTint,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {block ? (
            <>
              <Text role="title2" tone="lagoon" tabular style={{ textAlign: 'center' }}>
                {block.day}
              </Text>
              <Text role="caption" tone="lagoon" style={{ textAlign: 'center', letterSpacing: 0.6 }}>
                {block.month}
              </Text>
            </>
          ) : (
            <Icon name="cal" size={24} color={color.lagoon} />
          )}
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
          <Text role="body" numberOfLines={2} testID={`${testID}-name`}>
            {trip.name}
          </Text>
          {trip.location ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
              <Icon name="pin" size={15} color={color.muted} />
              <Text role="subhead" tone="muted" numberOfLines={1} style={{ flex: 1 }} testID={`${testID}-location`}>
                {trip.location}
              </Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs + 2, marginTop: space.xs }}>
            <Icon name="clock" size={15} color={color.lagoon} />
            <Text role="subhead" tone="lagoon" style={{ flex: 1 }} testID={`${testID}-when`}>
              {back === '' ? leavesLine(trip) : `${leavesLine(trip)} · ${back}`}
            </Text>
          </View>
          <View style={{ marginTop: space.sm }}>
            <SeatsBar trip={trip} testID={`${testID}-seats`} />
          </View>
          <TripPills trip={trip} pending={pending} style={{ marginTop: space.sm }} testID={`${testID}-pills`} />
        </View>
      </PressableScale>
    </Card>
  );
}
