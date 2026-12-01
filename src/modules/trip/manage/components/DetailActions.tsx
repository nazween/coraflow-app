import React from 'react';

import { Card, Group, Row } from '@/ui';

import { useGo } from '../../navigation';
import type { DetailActionsProps } from '../../slots';
import { editRoute, peopleRoute, rollCallRoute } from '../navigation';

/**
 * The block under the Join card of a trip: "Edit trip" and "Participants" for a person who may manage this trip (`can.manage`:
 * its creator, an HR head of department, an Admin), and "Roll call" for the gate (`can.roll_call`: Security, Admin). The rights
 * come with the trip, so another head of department sees none of the manager's rows on a trip that is not theirs. The block is
 * drawn for every trip and returns nothing when there is nothing to show.
 */
export function DetailActions({ trip }: DetailActionsProps) {
  const go = useGo();
  const canManage = trip.can.manage;
  const canRollCall = trip.can.roll_call;
  if (!canManage && !canRollCall) return null;

  return (
    <Group testID="trip-manage-actions">
      <Card>
        {canManage ? (
          <Row
            testID="trip-action-edit"
            icon="pencil"
            iconTone="sky"
            title="Edit trip"
            subtitle="Name, times, places and status"
            accessibilityLabel="Edit trip"
            onPress={() => go(editRoute(trip.id))}
          />
        ) : null}
        {canManage ? (
          <Row
            testID="trip-action-people"
            icon="people"
            iconTone="teal"
            title="Participants"
            subtitle="Add or remove staff and guests"
            accessibilityLabel="Participants"
            onPress={() => go(peopleRoute(trip.id))}
          />
        ) : null}
        {canRollCall ? (
          <Row
            testID="trip-action-roll-call"
            icon="clip"
            iconTone="sand"
            title="Roll call"
            subtitle="Tick who is here at the gate"
            accessibilityLabel="Roll call"
            onPress={() => go(rollCallRoute(trip.id))}
          />
        ) : null}
      </Card>
    </Group>
  );
}
