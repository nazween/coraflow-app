import React, { useCallback } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Button, ForbiddenState, LinkButton, NavBar, OfflineBanner, Screen, Text, useTheme } from '@/ui';

import { StateFrame } from '../../components/StateFrame';
import { HUB_ROUTE, useGoBack, useOpen } from '../../hooks';
import type { ExitPass } from '../../types';
import { fetchGate } from '../api';
import { ApprovalRow } from '../components/ApprovalRow';
import { DEPARTURES_ROUTE, SCAN_ROUTE, passRoute, GATE_KINDS, useWaitingWrites } from '../hooks';
import { gateKey } from '../keys';
import { GATE_BUTTON_HEIGHT } from '../look';
import { useBindFlowClient } from '../outbox';

/**
 * The gate hub (EXP-10, /m/exit_pass/security-check): a large "Scan a pass" button, the passes that are approved for today, and a
 * link to everyone leaving today. A pass opened from the list shows its detail with "Let through" and "Stop", for a guard who knows
 * the person and has no need of the camera. Built for the shared gate phone: it asks the server every time, and what the guard did
 * and has not been sent yet is counted in the offline banner.
 */
export function GateHubScreen() {
  const allowed = useCan('exit_pass.security');
  const goBack = useGoBack(HUB_ROUTE);
  if (!allowed) {
    return (
      <StateFrame title="Gate" onBack={goBack} testID="exit-pass-gate-forbidden-screen">
        <ForbiddenState testID="exit-pass-gate-forbidden" />
      </StateFrame>
    );
  }
  return <GateHub />;
}

function GateHub() {
  useBindFlowClient();
  const { space } = useTheme();
  const goBack = useGoBack(HUB_ROUTE);
  const open = useOpen();
  const online = useIsOnline();
  const waiting = useWaitingWrites(GATE_KINDS);
  const openPass = useCallback((pass: ExitPass) => open(passRoute(pass.id)), [open]);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online || waiting > 0 ? <OfflineBanner testID="exit-pass-gate-offline" status={online ? 'online' : 'offline'} pendingCount={waiting} /> : null}
      <Button
        testID="exit-pass-scan"
        icon="qr"
        label="Scan a pass"
        block
        style={{ minHeight: GATE_BUTTON_HEIGHT }}
        accessibilityHint="Opens the camera to read the QR code of a pass"
        onPress={() => open(SCAN_ROUTE)}
      />
      <LinkButton testID="exit-pass-departures-link" label="Everyone leaving today" icon="chev-r" style={{ alignSelf: 'center' }} onPress={() => open(DEPARTURES_ROUTE)} />
      <Text role="section" tone="lagoon" accessibilityRole="header" style={{ marginTop: space.sm }}>
        Ready to go today
      </Text>
    </View>
  );

  return (
    <Screen
      testID="exit-pass-gate"
      scroll="list"
      navBar={<NavBar testID="exit-pass-gate-nav" title="Gate" largeTitle subtitle="Security at the jetty" leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <CursorList<ExitPass>
        testID="exit-pass-gate-list"
        queryKey={gateKey()}
        fetchPage={(cursor, signal) => fetchGate(cursor, signal)}
        renderItem={({ item }) => <ApprovalRow pass={item} onPress={openPass} testID={`exit-pass-gate-row-${item.id}`} />}
        keyExtractor={(pass) => String(pass.id)}
        empty={{ title: 'Nobody is waiting', message: 'Passes that are approved for today show here.', icon: 'shield' }}
        errorTitle="Couldn't load the passes"
        header={header}
      />
    </Screen>
  );
}
