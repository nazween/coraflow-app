import React from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, Group, NavBar, OfflineBanner, Screen, Text, useTheme } from '@/ui';

import { fetchTrips } from '../../api';
import { tripListKey } from '../../keys';
import { TRIP_HOME, useGo, useGoBack } from '../../navigation';
import type { Trip } from '../../types';
import { SECURITY_CAP } from '../components/HeaderButtons';
import { SecurityRow } from '../components/SecurityRow';
import { rollCallRoute } from '../navigation';
import { useBindManageClient } from '../outbox';

export const SECURITY_TITLE = 'Trip desk';

/**
 * `/m/trip/security` (TRIP-14): the trips from today on, for the gate. Each row says whether the trip has departed and whether
 * it has returned, and opens its roll call. Only Security and an Admin (`trip.security`) get it; the server says so too.
 */
export function SecurityBoardScreen() {
  const allowed = useCan(SECURITY_CAP);
  const goBack = useGoBack(TRIP_HOME);
  if (!allowed) {
    return (
      <Screen
        testID="trip-security-forbidden-screen"
        navBar={<NavBar title={SECURITY_TITLE} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      >
        <Group>
          <ForbiddenState testID="trip-security-forbidden" />
        </Group>
      </Screen>
    );
  }
  return <Board />;
}

function Board() {
  useBindManageClient();
  const { space } = useTheme();
  const online = useIsOnline();
  const go = useGo();
  const goBack = useGoBack(TRIP_HOME);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="trip-security-offline" status="offline" /> : null}
      <Text role="caption" tone="muted" testID="trip-security-hint">
        Trips from today on. Open one to take the roll call.
      </Text>
    </View>
  );

  return (
    <Screen
      testID="trip-security-screen"
      scroll="list"
      navBar={<NavBar testID="trip-security-nav" title={SECURITY_TITLE} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <CursorList<Trip>
        testID="trip-security-list"
        queryKey={tripListKey('security')}
        fetchPage={(cursor, signal) => fetchTrips('security', cursor, signal)}
        renderItem={({ item }) => <SecurityRow trip={item} onPress={() => go(rollCallRoute(item.id))} />}
        keyExtractor={(trip) => String(trip.id)}
        skeletonLeading="square"
        errorTitle="Couldn't load trips"
        empty={{ title: 'No trips from today on', message: 'Trips that leave today or later appear here.', icon: 'map' }}
        header={header}
      />
    </Screen>
  );
}
