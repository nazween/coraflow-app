import React, { useRef, useState } from 'react';
import { View } from 'react-native';

import { confirm, Card, Group, Row, Section, toast, useTheme } from '@/ui';

import { EVENT_HOME, useGo, useGoBack } from '../../hooks';
import type { DetailActionsProps } from '../../slots';
import { DELETE_MESSAGE } from '../format';
import { broadcastRoute, editRoute } from '../keys';
import { requestCapacity, requestDelete, useBindManageClient } from '../outbox';
import { isShareableLink, shareEventLink } from '../share';
import { CapacitySheet } from './CapacitySheet';

export const SHARE_FAILED_MESSAGE = "We couldn't open the share sheet. Try again.";

/**
 * The block of actions under the Join card of an event (EVT-11 to EVT-15), by what the server says this person may do with this
 * event (`can`): Edit and "Add places" when `can.manage`, "Tell staff" when `can.broadcast`, "Share link" when the event has a
 * public link, Delete when `can.delete`. It draws nothing when none applies, so an Employee, a Super Admin, or a head of department
 * who did not make the event sees nothing here. The server enforces every rule too.
 */
export function DetailActions({ event }: DetailActionsProps) {
  const { space } = useTheme();
  const client = useBindManageClient();
  const go = useGo();
  const goBack = useGoBack(EVENT_HOME);
  const [adding, setAdding] = useState(false);
  const addRef = useRef<View>(null);

  const { manage, broadcast, delete: canDelete } = event.can;
  const link = isShareableLink(event.public_url) ? event.public_url : null;
  const showShare = manage && link !== null;
  // A row with a temporary id is an event the server has not made yet: nothing can be done with it.
  if (event.id < 0 || (!manage && !broadcast && !canDelete && !showShare)) return null;

  const remove = async () => {
    const yes = await confirm({
      title: `Delete ${event.name}?`,
      message: DELETE_MESSAGE,
      confirmLabel: 'Delete event',
      destructive: true,
    });
    if (!yes) return;
    void requestDelete({ client, event });
    toast({ message: 'Event deleted', tone: 'success' });
    goBack();
  };

  const share = async () => {
    if (link === null) return;
    if ((await shareEventLink(event.name, link)) === 'failed') toast({ message: SHARE_FAILED_MESSAGE, tone: 'danger' });
  };

  return (
    <Group style={{ marginBottom: space.lg }}>
      <Section title="Manage this event" variant="small">
        <Card testID="event-actions">
          {manage ? (
            <Row testID="event-action-edit" icon="pencil" title="Edit" subtitle="Name, times, place, places and who can see it" onPress={() => go(editRoute(event.id))} />
          ) : null}
          {manage ? (
            <Row
              ref={addRef}
              testID="event-action-places"
              icon="plus"
              title="Add places"
              subtitle={`${event.max_participants} places now`}
              onPress={() => setAdding(true)}
            />
          ) : null}
          {broadcast ? (
            <Row testID="event-action-tell" icon="bell" title="Tell staff" subtitle="Send the event to everyone again" onPress={() => go(broadcastRoute(event.id))} />
          ) : null}
          {showShare ? (
            <Row testID="event-action-share" icon="share" title="Share link" subtitle="Anyone with the link can sign up" onPress={() => void share()} />
          ) : null}
          {canDelete ? (
            <Row testID="event-action-delete" icon="x-circle" title="Delete event" destructive chevron={false} onPress={() => void remove()} />
          ) : null}
        </Card>
      </Section>

      <CapacitySheet
        visible={adding}
        onClose={() => setAdding(false)}
        event={event}
        opener={addRef}
        onSave={(places) => void requestCapacity({ client, event, places })}
      />
    </Group>
  );
}
