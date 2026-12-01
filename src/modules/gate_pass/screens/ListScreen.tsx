import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { ForbiddenState, GlassButton, NavBar, OfflineBanner, Screen, Segmented, Text, useTheme, type SegmentOption } from '@/ui';

import { fetchPassPage } from '../api';
import { GatePassRow } from '../components/GatePassRow';
import { NEW_ROUTE, passRoute, useApprovalsPending, useBindGatePassClient, useGoBack, useOpen } from '../hooks';
import { gatePassListKey, type ListScope } from '../keys';
import type { GatePassRow as Row } from '../schemas';

export type ListTab = ListScope;

export interface ListScreenProps {
  /** The `?tab=` of the route: `approvals` opens on To approve, `mine` on Mine. */
  tab?: string;
}

export const LIST_TITLE = 'Gate passes';

/** What an empty list says, for each tab. */
export function emptyCopy(tab: ListTab, canCreate: boolean): { title: string; message: string } {
  switch (tab) {
    case 'approvals':
      return { title: 'All caught up', message: 'Gate passes that wait for your approval will appear here.' };
    case 'mine':
      return {
        title: 'No gate passes of yours yet',
        message: canCreate ? 'Tap + to prepare a pass for items that leave the resort.' : 'Passes you prepare will appear here.',
      };
    default:
      return { title: 'No gate passes yet', message: canCreate ? 'Tap + to prepare the first one.' : 'Gate passes will appear here.' };
  }
}

/** The tab a `?tab=` link names: only `approvals` and `mine` are tabs besides the default. */
export function tabFromParam(value: unknown, canApprove: boolean): ListTab {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === 'approvals' && canApprove) return 'approvals';
  if (raw === 'mine') return 'mine';
  return 'all';
}

/**
 * `/m/gate_pass`: the gate passes (GP-01). A person with `gate_pass.access` sees All and Mine; a person with
 * `gate_pass.approvals` also gets a To approve tab, with the number of passes that wait. `?tab=approvals` (Home's row, the
 * Inbox section's "See all", a push) opens on it. The + button needs `gate_pass.create`.
 */
export function ListScreen({ tab }: ListScreenProps) {
  const allowed = useCan('gate_pass.access');
  const goBack = useGoBack('/(tabs)/apps');
  if (!allowed) {
    return (
      <Screen
        testID="gate-pass-forbidden-screen"
        navBar={<NavBar title={LIST_TITLE} largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
      >
        <ForbiddenState testID="gate-pass-forbidden" />
      </Screen>
    );
  }
  return <PassList tabParam={tab} />;
}

function PassList({ tabParam }: { tabParam?: string }) {
  useBindGatePassClient();
  const { space } = useTheme();
  const goBack = useGoBack('/(tabs)/apps');
  const open = useOpen();
  const online = useIsOnline();
  const canApprove = useCan('gate_pass.approvals');
  const canCreate = useCan('gate_pass.create');
  const pending = useApprovalsPending(canApprove);

  const [tab, setTab] = useState<ListTab>(() => tabFromParam(tabParam, canApprove));
  // A link that arrives while the screen is open (a push, Home's row) moves the tab; the person's own choice is kept otherwise.
  const [seenParam, setSeenParam] = useState(tabParam);
  if (seenParam !== tabParam) {
    setSeenParam(tabParam);
    setTab(tabFromParam(tabParam, canApprove));
  }
  // A tab the person may not use (the right was taken away) falls back to All.
  const shown: ListTab = tab === 'approvals' && !canApprove ? 'all' : tab;

  const options = useMemo<SegmentOption[]>(() => {
    const list: SegmentOption[] = [
      { value: 'all', label: 'All' },
      { value: 'mine', label: 'Mine' },
    ];
    if (canApprove) {
      const count = pending.data;
      list.push({
        value: 'approvals',
        label: 'To approve',
        count: typeof count === 'number' && count > 0 ? count : undefined,
        accessibilityLabel: typeof count === 'number' && count > 0 ? `To approve, ${count} waiting` : 'To approve',
      });
    }
    return list;
  }, [canApprove, pending.data]);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="gate-pass-offline" status="offline" /> : null}
      <Segmented testID="gate-pass-tabs" accessibilityLabel="Show gate passes" options={options} value={shown} onChange={(next) => setTab(next as ListTab)} />
      {shown === 'approvals' ? (
        <Text role="caption" tone="muted" testID="gate-pass-approvals-hint">
          These passes wait at your step. Once you approve, a pass moves on to the next step.
        </Text>
      ) : null}
    </View>
  );

  return (
    <Screen
      testID="gate-pass-list-screen"
      scroll="list"
      navBar={
        <NavBar
          testID="gate-pass-nav"
          title={LIST_TITLE}
          largeTitle
          leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          trailing={canCreate ? <GlassButton testID="gate-pass-new" icon="plus" accessibilityLabel="New gate pass" onPress={() => open(NEW_ROUTE)} /> : undefined}
        />
      }
    >
      <CursorList<Row>
        testID="gate-pass-list"
        queryKey={gatePassListKey(shown)}
        fetchPage={(cursor, signal) => fetchPassPage(shown, cursor, signal)}
        renderItem={({ item }) => <GatePassRow pass={item} onPress={(pass) => open(passRoute(pass.id))} />}
        keyExtractor={(pass) => String(pass.id)}
        skeletonLeading="square"
        empty={{ ...emptyCopy(shown, canCreate), icon: 'gate' }}
        errorTitle="Couldn't load gate passes"
        header={header}
      />
    </Screen>
  );
}
