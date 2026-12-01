import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, GlassButton, Group, NavBar, OfflineBanner, Screen, Segmented, useTheme, type SegmentOption } from '@/ui';

import { fetchTrips } from '../../api';
import { TripCard } from '../../components/TripCard';
import { tripListKey } from '../../keys';
import { TRIP_HOME, tripRoute, useGo, useGoBack } from '../../navigation';
import { PendingProvider, usePendingFor } from '../../pending';
import type { Trip } from '../../types';
import { MANAGE_LIST_CAP } from '../components/HeaderButtons';
import { NEW_TRIP_ROUTE } from '../navigation';
import { useBindManageClient } from '../outbox';

export type ManageTab = 'manage' | 'history';

const TAB_OPTIONS: SegmentOption[] = [
  { value: 'manage', label: 'Upcoming' },
  { value: 'history', label: 'History' },
];

export const MANAGE_TITLE = 'Manage trips';

export interface ManageScreenProps {
  /** The `?tab=` of the route: `history` opens on History (the website's trip history page links here). */
  tab?: string | string[];
}

/** The tab a `?tab=` names: History, or Upcoming for anything else. */
export function tabFromParam(value: unknown): ManageTab {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === 'history' ? 'history' : 'manage';
}

/** What an empty list says, for each tab. */
export function emptyCopy(tab: ManageTab, canCreate: boolean): { title: string; message: string } {
  if (tab === 'history') {
    return { title: 'No past trips yet', message: 'Trips that are over, closed or cancelled appear here with their final numbers.' };
  }
  return {
    title: 'No upcoming trips',
    message: canCreate ? 'Tap New trip to plan one.' : 'Trips you manage appear here.',
  };
}

function ManageRow({ trip, onOpen }: { trip: Trip; onOpen: (id: number) => void }) {
  const pending = usePendingFor(trip.id);
  return <TripCard trip={trip} pending={pending} onPress={() => onOpen(trip.id)} />;
}

/**
 * `/m/trip/manage` (TRIP-06): the trips a manager looks after. Upcoming (open trips that are not over: the same cards as the
 * hub, so the people and the places show) and History (trips that are over, closed or cancelled, with their final numbers). A
 * card opens the same detail as everywhere. "New trip" needs `trip.create`. The list needs `trip.manage_list`; the server says
 * so too (403), and the screen then shows the forbidden state.
 */
export function ManageScreen({ tab }: ManageScreenProps) {
  const allowed = useCan(MANAGE_LIST_CAP);
  const goBack = useGoBack(TRIP_HOME);
  if (!allowed) {
    return (
      <Screen
        testID="trip-manage-forbidden-screen"
        navBar={<NavBar title={MANAGE_TITLE} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      >
        <Group>
          <ForbiddenState testID="trip-manage-forbidden" />
        </Group>
      </Screen>
    );
  }
  return <ManageList tabParam={tab} />;
}

function ManageList({ tabParam }: { tabParam?: string | string[] }) {
  useBindManageClient();
  const { space } = useTheme();
  const online = useIsOnline();
  const go = useGo();
  const goBack = useGoBack(TRIP_HOME);
  const canCreate = useCan('trip.create');

  const [tab, setTab] = useState<ManageTab>(() => tabFromParam(tabParam));
  // A link that arrives while the screen is open (a push, the website's history page) moves the tab; the person's own choice is
  // kept otherwise.
  const [seenParam, setSeenParam] = useState(tabParam);
  if (seenParam !== tabParam) {
    setSeenParam(tabParam);
    setTab(tabFromParam(tabParam));
  }

  const copy = useMemo(() => emptyCopy(tab, canCreate), [tab, canCreate]);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="trip-manage-offline" status="offline" /> : null}
      <Segmented testID="trip-manage-tabs" accessibilityLabel="Show trips" options={TAB_OPTIONS} value={tab} onChange={(next) => setTab(next as ManageTab)} />
    </View>
  );

  return (
    <Screen
      testID="trip-manage-screen"
      scroll="list"
      navBar={
        <NavBar
          testID="trip-manage-nav"
          title={MANAGE_TITLE}
          largeTitle
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          trailing={canCreate ? <GlassButton testID="trip-manage-new" label="New trip" accessibilityLabel="New trip" onPress={() => go(NEW_TRIP_ROUTE)} /> : undefined}
        />
      }
    >
      <PendingProvider>
        <CursorList<Trip>
          testID="trip-manage-list"
          queryKey={tripListKey(tab)}
          fetchPage={(cursor, signal) => fetchTrips(tab, cursor, signal)}
          renderItem={({ item }) => <ManageRow trip={item} onOpen={(id) => go(tripRoute(id))} />}
          keyExtractor={(trip) => String(trip.id)}
          skeletonLeading="square"
          errorTitle="Couldn't load trips"
          empty={{ ...copy, icon: 'map' }}
          header={header}
        />
      </PendingProvider>
    </Screen>
  );
}
