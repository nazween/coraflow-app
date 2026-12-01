import React from 'react';
import { View } from 'react-native';

import { Card, Icon, PressableScale, Text, useTheme } from '@/ui';

import { dateBlockOf, isFull, isOver, spokenSummary, whenLine } from '../format';
import type { EventItem, PendingChange } from '../types';
import { EventPills } from './EventPills';
import { SeatsBar } from './SeatsBar';

/** The date block on the left of a card: 54 pt wide and 58 pt high, a tint of lagoon with the day in the display face. */
const BLOCK_WIDTH = 54;
const BLOCK_HEIGHT = 58;
const BLOCK_RADIUS = 14;
const ROW_GAP = 14;
const MIN_HEIGHT = 84;

export interface EventCardProps {
  event: EventItem;
  /** A write of this event that is still on its way to the server. */
  pending?: PendingChange;
  onPress: () => void;
  testID?: string;
}

/** What a screen reader says: the whole card as one sentence, with the statuses at the end. */
export function cardLabel(event: EventItem, pending?: PendingChange): string {
  const statuses: string[] = [];
  if (event.joined) statuses.push('Joined');
  if (event.mode === 'team') statuses.push('Team event');
  if (isOver(event)) statuses.push('Ended');
  else if (event.status !== 'open') statuses.push('Closed');
  else if (isFull(event)) statuses.push('Full');
  if (pending) statuses.push('Waiting to send');
  return [spokenSummary(event), ...statuses].join(', ');
}

/**
 * One event of a list, built like a row of the approvals list (the mockup's phone 5) and like a trip: the date as a block in the
 * display face, the name, the type, the place, when it starts and ends (Maldives time), how many places are taken, and the pills
 * ("Joined", "Team event", "Full"). The whole card is one 84 pt button that opens the event.
 */
export function EventCard({ event, pending, onPress, testID = `event-card-${event.id}` }: EventCardProps) {
  const { color, space } = useTheme();
  const block = dateBlockOf(event.starts_at);

  return (
    <Card style={{ marginBottom: space.md }} testID={`${testID}-surface`}>
      <PressableScale
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={cardLabel(event, pending)}
        accessibilityHint="Opens the event"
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
          {event.type ? (
            <Text role="caption" tone="muted" numberOfLines={1} testID={`${testID}-type`}>
              {event.type}
            </Text>
          ) : null}
          <Text role="body" numberOfLines={2} testID={`${testID}-name`}>
            {event.name}
          </Text>
          {event.location ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 }}>
              <Icon name="pin" size={15} color={color.muted} />
              <Text role="subhead" tone="muted" numberOfLines={1} style={{ flex: 1 }} testID={`${testID}-location`}>
                {event.location}
              </Text>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.xs + 2, marginTop: space.xs }}>
            <Icon name="clock" size={15} color={color.lagoon} />
            <Text role="subhead" tone="lagoon" style={{ flex: 1 }} testID={`${testID}-when`}>
              {whenLine(event)}
            </Text>
          </View>
          <View style={{ marginTop: space.sm }}>
            <SeatsBar event={event} testID={`${testID}-seats`} />
          </View>
          <EventPills event={event} pending={pending} style={{ marginTop: space.sm }} testID={`${testID}-pills`} />
        </View>
      </PressableScale>
    </Card>
  );
}
