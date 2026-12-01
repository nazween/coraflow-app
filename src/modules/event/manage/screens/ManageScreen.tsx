import React from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Card, ForbiddenState, GlassButton, NavBar, OfflineBanner, Row, Screen, Text, useTheme } from '@/ui';

import { fetchEvents } from '../../api';
import { EventCard } from '../../components/EventCard';
import { StateFrame } from '../../components/StateFrame';
import { EVENT_HOME, eventRoute, useGo, useGoBack } from '../../hooks';
import type { EventItem } from '../../types';
import { PendingEventCard } from '../components/PendingEventCard';
import { usePendingCount } from '../hooks';
import { NEW_ROUTE, manageListKey } from '../keys';
import { useBindManageClient } from '../outbox';

/** The id a row has until the server has made it: below zero. */
export function isTemporary(event: Pick<EventItem, 'id'>): boolean {
  return event.id < 0;
}

/**
 * `/m/event/manage` (EVT-09): every event a person with `event.create` can manage, newest first, with "New event" on top. A card opens
 * the event, where its Edit, Add places, Tell staff, Share link and Delete are. An event that is being made shows at the top with
 * "Waiting to send" until the server answers. Only a person with `event.create` gets this screen.
 */
export function ManageScreen() {
  useBindManageClient();
  const { space } = useTheme();
  const goBack = useGoBack(EVENT_HOME);
  const go = useGo();
  const online = useIsOnline();
  const allowed = useCan('event.create');
  const pending = usePendingCount();

  if (!allowed) {
    return (
      <StateFrame title="Manage events" onBack={goBack} testID="event-manage-forbidden-screen">
        <ForbiddenState testID="event-manage-forbidden" />
      </StateFrame>
    );
  }

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="event-manage-offline" status="offline" pendingCount={pending} /> : null}
      <Card>
        <Row
          testID="event-manage-new"
          icon="plus"
          iconTone="sand"
          title="New event"
          subtitle="For everyone, or for teams"
          onPress={() => go(NEW_ROUTE)}
        />
      </Card>
      <Text role="caption" tone="muted" testID="event-manage-hint">
        Open an event to edit it, add places, tell staff, share its link or delete it.
      </Text>
    </View>
  );

  return (
    <Screen
      testID="event-manage"
      scroll="list"
      navBar={
        <NavBar
          testID="event-manage-nav"
          title="Manage events"
          largeTitle
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          trailing={<GlassButton testID="event-manage-new-button" label="New event" onPress={() => go(NEW_ROUTE)} />}
        />
      }
    >
      <CursorList<EventItem>
        testID="event-manage-list"
        queryKey={manageListKey}
        fetchPage={(cursor, signal) => fetchEvents('manage', cursor, signal)}
        renderItem={({ item }) =>
          isTemporary(item) ? <PendingEventCard event={item} /> : <EventCard event={item} onPress={() => go(eventRoute(item.id))} />
        }
        keyExtractor={(event) => String(event.id)}
        skeletonLeading="square"
        empty={{ title: 'No events yet', message: 'Events you make show here, with the ones other managers made.', icon: 'ticket' }}
        errorTitle="Couldn't load the events"
        header={header}
      />
    </Screen>
  );
}
