import React from 'react';
import { View } from 'react-native';

import { Card, Pill, Text, useTheme } from '@/ui';

import { whenLine } from '../../format';
import type { EventItem } from '../../types';

export interface PendingEventCardProps {
  event: EventItem;
  testID?: string;
}

/**
 * A new event that has not reached the server yet: its name, when it starts, and "Waiting to send". It has a temporary id, so it
 * opens nothing; it is replaced by the real event as soon as the server has made it, or taken away with the server's sentence
 * when the server refuses it.
 */
export function PendingEventCard({ event, testID = `event-card-${event.id}` }: PendingEventCardProps) {
  const { space } = useTheme();
  return (
    <Card
      padded
      style={{ marginBottom: space.md }}
      testID={testID}
      accessible
      accessibilityLabel={`${event.name}, ${whenLine(event)}, waiting to send`}
    >
      <View style={{ gap: space.xs }}>
        <Text role="body" numberOfLines={2} testID={`${testID}-name`}>
          {event.name}
        </Text>
        <Text role="subhead" tone="lagoon" testID={`${testID}-when`}>
          {whenLine(event)}
        </Text>
        <Pill testID={`${testID}-pending`} tone="sky" icon="clock" label="Waiting to send" style={{ marginTop: space.xs, alignSelf: 'flex-start' }} />
      </View>
    </Card>
  );
}
