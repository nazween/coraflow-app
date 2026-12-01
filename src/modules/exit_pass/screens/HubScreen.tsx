import React from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Button, Card, ForbiddenState, NavBar, OfflineBanner, Row, Screen, Text, useTheme } from '@/ui';

import { fetchPasses } from '../api';
import { PassRow } from '../components/PassRow';
import { PendingRow } from '../components/PendingRow';
import { StateFrame } from '../components/StateFrame';
import { HUB_ROUTE, useGoBack, useOpen, usePendingItems, type PendingItem } from '../hooks';
import { passListKey } from '../keys';
import { dismissEntry, useBindExitPassClient } from '../outbox';
import { forgetRejection, useRejectionVersion } from '../rejections';
import { useHubRows } from '../slots';
import type { ExitPass } from '../types';

export const NEW_ROUTE = `${HUB_ROUTE}/new`;
export const ON_BEHALF_ROUTE = `${HUB_ROUTE}/on-behalf`;
export const ALL_ROUTE = `${HUB_ROUTE}/all`;

const MINE = { scope: 'mine' } as const;

/**
 * The exit pass hub (EXP-01): the person's own passes, newest first, with a "New pass" button. A request that is still on its way
 * is a "Sending" row at the top, and one the server refused is an error row that reopens the form. Entry rows lead to the people
 * a person may ask for, to every pass (the `sysadmin` account) and, filled in by part 2, to Approvals and the Gate.
 */
export function HubScreen() {
  useBindExitPassClient();
  const { space } = useTheme();
  const goBack = useGoBack('/(tabs)/home');
  const open = useOpen();
  const online = useIsOnline();
  const access = useCan('exit_pass.access');
  const create = useCan('exit_pass.create');
  const approve = useCan('exit_pass.approve');
  const security = useCan('exit_pass.security');
  const viewAll = useCan('exit_pass.view_all');
  const forOthers = useCan('exit_pass.create_for_others');
  const Slot = useHubRows();
  const { items } = usePendingItems();
  // The words of a refusal are recorded after the outbox has marked the entry; this brings the row up to date.
  useRejectionVersion();

  if (!access) {
    return (
      <StateFrame title="Exit pass" onBack={goBack} testID="exit-pass-hub-forbidden-screen">
        <ForbiddenState testID="exit-pass-hub-forbidden" />
      </StateFrame>
    );
  }

  const reopen = (item: PendingItem) => open(`${item.kind === 'create' ? NEW_ROUTE : ON_BEHALF_ROUTE}?retry=${encodeURIComponent(item.entry.id)}`);
  const dismiss = (item: PendingItem) => {
    forgetRejection(item.entry.id);
    void dismissEntry(item.entry.id);
  };
  const waiting = items.filter((item) => !item.failed).length;
  const entryRows = [
    forOthers ? (
      <Row
        key="on-behalf"
        testID="exit-pass-on-behalf-row"
        icon="people"
        iconTone="sky"
        title="Request for other people"
        subtitle="Ask for a pass for someone in your team"
        onPress={() => open(ON_BEHALF_ROUTE)}
      />
    ) : null,
    viewAll ? (
      <Row key="all" testID="exit-pass-all-row" icon="exit" iconTone="sand" title="All passes" subtitle="Every pass at the resort" onPress={() => open(ALL_ROUTE)} />
    ) : null,
  ].filter((row) => row !== null);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="exit-pass-offline" status="offline" pendingCount={waiting} /> : null}
      {create ? <Button testID="exit-pass-new" label="New pass" icon="plus" block onPress={() => open(NEW_ROUTE)} /> : null}
      {Slot && (approve || security) ? (
        <View testID="exit-pass-hub-slot">
          {/* eslint-disable-next-line react-hooks/static-components -- a slot component registered once at load, not created in render */}
          <Slot canApprove={approve} canGate={security} />
        </View>
      ) : null}
      {entryRows.length > 0 ? <Card>{entryRows}</Card> : null}
      <Text role="section" tone="lagoon" accessibilityRole="header" style={{ marginTop: space.sm }}>
        My passes
      </Text>
      {items.map((item) => (
        <PendingRow key={item.entry.id} item={item} online={online} onReopen={reopen} onDismiss={dismiss} />
      ))}
    </View>
  );

  return (
    <Screen
      testID="exit-pass-hub"
      scroll="list"
      navBar={<NavBar testID="exit-pass-hub-nav" title="Exit pass" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <CursorList<ExitPass>
        testID="exit-pass-list"
        queryKey={passListKey(MINE)}
        fetchPage={(cursor, signal) => fetchPasses(MINE, cursor, signal)}
        renderItem={({ item }) => <PassRow pass={item} onPress={(pass) => open(`${HUB_ROUTE}/${pass.id}`)} />}
        keyExtractor={(pass) => String(pass.id)}
        empty={{ title: 'No exit passes yet', message: 'When you ask for one, it shows here.', icon: 'exit' }}
        errorTitle="Couldn't load your passes"
        header={header}
      />
    </Screen>
  );
}
