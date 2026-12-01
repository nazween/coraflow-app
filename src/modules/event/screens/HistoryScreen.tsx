import React from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, NavBar, OfflineBanner, Screen, useTheme } from '@/ui';

import { EventsList } from '../components/EventsList';
import { StateFrame } from '../components/StateFrame';
import { EVENT_HOME, useGoBack, usePendingChanges } from '../hooks';
import { useBindEventClient } from '../outbox';

/**
 * The past events (EVT-02): the events that have ended, or are closed, as the same cards as the upcoming list. Joining is over for
 * them, so each card shows "Ended" or "Closed" and opens the event for a look at who took part.
 */
export function HistoryScreen() {
  useBindEventClient();
  const { space } = useTheme();
  const goBack = useGoBack(EVENT_HOME);
  const online = useIsOnline();
  const allowed = useCan('event.access');
  const pending = usePendingChanges();

  if (!allowed) {
    return (
      <StateFrame title="Past events" onBack={goBack} testID="event-history-forbidden-screen">
        <ForbiddenState testID="event-history-forbidden" />
      </StateFrame>
    );
  }

  const header = !online ? (
    <View style={{ paddingBottom: space.md }}>
      <OfflineBanner testID="event-history-offline" status="offline" pendingCount={pending.size} />
    </View>
  ) : undefined;

  return (
    <Screen
      testID="event-history"
      scroll="list"
      navBar={<NavBar testID="event-history-nav" title="Past events" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <EventsList
        testID="event-history-list"
        scope="history"
        header={header}
        errorTitle="Couldn't load the past events"
        empty={{ title: 'No past events', message: 'Events that have ended show here.', icon: 'history' }}
      />
    </Screen>
  );
}
