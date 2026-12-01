import React, { useCallback } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, NavBar, OfflineBanner, Pill, Screen, useTheme } from '@/ui';

import { StateFrame } from '../../components/StateFrame';
import { useGoBack, useOpen } from '../../hooks';
import type { ExitPass } from '../../types';
import { fetchDepartures } from '../api';
import { ApprovalRow } from '../components/ApprovalRow';
import { GATE_ROUTE, passRoute, useDepartures, GATE_KINDS, useWaitingWrites } from '../hooks';
import { departuresKey } from '../keys';
import { departureStatus, summaryPills } from '../look';
import { useBindFlowClient } from '../outbox';

/**
 * Today's departures (EXP-14, /m/exit_pass/departures): everyone with a pass for today, with four pills at the top (ready, let
 * through, stopped, waiting for approval) and each pass's own status in the list. It follows the module's change notices (a pass
 * cleared at the gate, an approval) like every list of the module, so it is current while it is on screen.
 */
export function TodayScreen() {
  const allowed = useCan('exit_pass.security');
  const goBack = useGoBack(GATE_ROUTE);
  if (!allowed) {
    return (
      <StateFrame title="Leaving today" onBack={goBack} testID="exit-pass-today-forbidden-screen">
        <ForbiddenState testID="exit-pass-today-forbidden" />
      </StateFrame>
    );
  }
  return <Today />;
}

function Today() {
  useBindFlowClient();
  const { space } = useTheme();
  const goBack = useGoBack(GATE_ROUTE);
  const open = useOpen();
  const online = useIsOnline();
  const waiting = useWaitingWrites(GATE_KINDS);
  const openPass = useCallback((pass: ExitPass) => open(passRoute(pass.id)), [open]);
  // The same query as the list below: the first page's `meta` carries the four numbers.
  const first = useDepartures();
  const summary = first.data?.pages[0]?.meta.summary ?? null;

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online || waiting > 0 ? <OfflineBanner testID="exit-pass-today-offline" status={online ? 'online' : 'offline'} pendingCount={waiting} /> : null}
      {summary ? (
        <View testID="exit-pass-summary" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {summaryPills(summary).map((pill) => (
            <Pill
              key={pill.key}
              testID={`exit-pass-summary-${pill.key}`}
              tone={pill.tone}
              icon={pill.icon}
              label={`${pill.label} ${pill.count}`}
              accessibilityLabel={`${pill.label}, ${pill.count}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen
      testID="exit-pass-today"
      scroll="list"
      navBar={<NavBar testID="exit-pass-today-nav" title="Leaving today" largeTitle subtitle="Everyone with a pass for today" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <CursorList<ExitPass>
        testID="exit-pass-today-list"
        queryKey={departuresKey()}
        fetchPage={(cursor, signal) => fetchDepartures(cursor, signal)}
        renderItem={({ item }) => <ApprovalRow pass={item} onPress={openPass} status={departureStatus(item.stage)} testID={`exit-pass-today-row-${item.id}`} />}
        keyExtractor={(pass) => String(pass.id)}
        empty={{ title: 'Nobody leaves today', message: 'Passes for today show here.', icon: 'boat' }}
        errorTitle="Couldn't load today's departures"
        header={header}
      />
    </Screen>
  );
}
