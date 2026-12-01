import React from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Card, ForbiddenState, NavBar, OfflineBanner, Row, Screen, useTheme } from '@/ui';

import { EventsList } from '../components/EventsList';
import { HubHeaderSlot } from '../components/SlotHosts';
import { StateFrame } from '../components/StateFrame';
import { HISTORY_ROUTE, useGo, useGoBack, usePendingChanges } from '../hooks';
import { useBindEventClient } from '../outbox';

/**
 * The upcoming events (EVT-01): a card for each, newest id first as the server pages them, with "Past events" above them. Part 2
 * puts its "Manage" button in the navigation bar (`setHubHeaderAction`). The routes of this module have no tab bar, so the screen
 * draws its own Back button and its own offline note.
 */
export function UpcomingScreen() {
  useBindEventClient();
  const { space } = useTheme();
  const goBack = useGoBack('/(tabs)/home');
  const go = useGo();
  const online = useIsOnline();
  const allowed = useCan('event.access');
  const pending = usePendingChanges();

  if (!allowed) {
    return (
      <StateFrame title="Events" onBack={goBack} testID="event-upcoming-forbidden-screen">
        <ForbiddenState testID="event-upcoming-forbidden" />
      </StateFrame>
    );
  }

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="event-upcoming-offline" status="offline" pendingCount={pending.size} /> : null}
      <Card>
        <Row
          testID="event-past-link"
          icon="history"
          iconTone="sand"
          title="Past events"
          subtitle="Events that have ended or closed"
          onPress={() => go(HISTORY_ROUTE)}
        />
      </Card>
    </View>
  );

  return (
    <Screen
      testID="event-upcoming"
      scroll="list"
      navBar={
        <NavBar
          testID="event-upcoming-nav"
          title="Events"
          largeTitle
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          trailing={<HubHeaderSlot />}
        />
      }
    >
      <EventsList
        testID="event-list"
        scope="upcoming"
        header={header}
        errorTitle="Couldn't load the events"
        empty={{ title: 'No upcoming events', message: 'When an event is planned, it shows here.', icon: 'ticket' }}
      />
    </Screen>
  );
}
