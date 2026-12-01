import React from 'react';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, Group, NavBar, OfflineBanner, Screen } from '@/ui';

import { fetchTrips } from '../api';
import { HubHeaderSlot } from '../components/SlotHosts';
import { TripCard } from '../components/TripCard';
import { tripListKey } from '../keys';
import { tripRoute, useGo, useGoBack } from '../navigation';
import { useBindTripClient } from '../outbox';
import { PendingProvider, usePendingFor } from '../pending';
import type { Trip } from '../types';

/** What the person needs to open the screen at all: the server grants it to everybody who is signed in. */
export const TRIP_ACCESS_CAP = 'trip.access';

export const EMPTY_TITLE = 'No trips are planned right now.';
export const EMPTY_MESSAGE = 'When a trip is planned, it appears here and you can join it.';

function TripRow({ trip, onOpen }: { trip: Trip; onOpen: (id: number) => void }) {
  const pending = usePendingFor(trip.id);
  return <TripCard trip={trip} pending={pending} onPress={() => onOpen(trip.id)} />;
}

/**
 * `/m/trip` (TRIP-01): the trips that are open and not over yet, soonest to the server's order, one card each. Pull to refresh;
 * the next page is read when the end is near. A card shows "Joined" when the person is on the trip and "Full" when no place is
 * left, and opens the trip. The header holds whatever part 2 registered (the "Manage" and "Trip desk" buttons) and nothing when
 * nothing is. Offline, the last list stays on screen under the banner.
 */
export function UpcomingScreen() {
  const allowed = useCan(TRIP_ACCESS_CAP);
  const goBack = useGoBack();

  const navBar = (
    <NavBar
      testID="trip-nav"
      title="Trips"
      largeTitle
      leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
      trailing={<HubHeaderSlot />}
    />
  );

  if (!allowed) {
    // Not a list: the default scroll mode pads the card under the floating bar, and the Group gives it the 16 pt gutter.
    return (
      <Screen testID="trip-upcoming-screen" navBar={navBar}>
        <Group testID="trip-forbidden-group">
          <ForbiddenState testID="trip-forbidden" />
        </Group>
      </Screen>
    );
  }

  return (
    <Screen testID="trip-upcoming-screen" scroll="list" navBar={navBar}>
      <UpcomingList />
    </Screen>
  );
}

function UpcomingList() {
  useBindTripClient();
  const online = useIsOnline();
  const go = useGo();

  return (
    <PendingProvider>
      <CursorList<Trip>
        testID="trip-list"
        queryKey={tripListKey('upcoming')}
        fetchPage={(cursor, signal) => fetchTrips('upcoming', cursor, signal)}
        renderItem={({ item }) => <TripRow trip={item} onOpen={(id) => go(tripRoute(id))} />}
        keyExtractor={(trip) => String(trip.id)}
        skeletonLeading="square"
        errorTitle="Couldn't load trips"
        empty={{ title: EMPTY_TITLE, message: EMPTY_MESSAGE, icon: 'map' }}
        header={!online ? <OfflineBanner status="offline" /> : undefined}
      />
    </PendingProvider>
  );
}

