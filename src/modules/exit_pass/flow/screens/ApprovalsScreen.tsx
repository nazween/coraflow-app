import React, { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';

import { CollapsingItem, CursorList } from '@/features/workflow';
import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Button, EmptyState, ForbiddenState, Icon, LinkButton, NavBar, OfflineBanner, Screen, SearchField, Segmented, Text, useTheme } from '@/ui';

import { StateFrame } from '../../components/StateFrame';
import { HUB_ROUTE, useDebouncedValue, useGoBack, useOpen } from '../../hooks';
import { stageStatus } from '../../stage';
import type { ExitPass } from '../../types';
import { fetchApprovals } from '../api';
import { ApprovalFilterSheet, NO_FILTERS, filterCount, type ApprovalFilterValues } from '../components/ApprovalFilterSheet';
import { ApprovalRow } from '../components/ApprovalRow';
import { useDecidedCount, useDecidedIds, useIsDecided } from '../decisions';
import { SEARCH_DEBOUNCE_MS, SEARCH_MAX_LENGTH, passRoute, useApprovals, useFilterChoices, useWaitingWrites } from '../hooks';
import { approvalsKey } from '../keys';
import { STATUS_LABELS, approvalsEmpty, approvalsHint, approvalsSubtitle } from '../look';
import { useBindFlowClient } from '../outbox';
import { APPROVAL_STATUSES, type ApprovalFilters, type ApprovalStatus } from '../types';

/** One row of the list: it folds away while the person's decision on it waits for the server (and Undo brings it back in place). */
const ApprovalItem = React.memo(function ApprovalItem({ pass, status, onOpen }: { pass: ExitPass; status: ApprovalStatus; onOpen: (pass: ExitPass) => void }) {
  const decided = useIsDecided(pass.id);
  return (
    <CollapsingItem itemKey={String(pass.id)} collapsed={status === 'pending' && decided} testID={`exit-pass-collapse-${pass.id}`}>
      <ApprovalRow pass={pass} onPress={onOpen} status={status === 'pending' ? undefined : stageStatus(pass.stage)} />
    </CollapsingItem>
  );
});

/**
 * The approvals (EXP-06 and EXP-07, the mockup's phone 5): the large title "Exit passes" with "<n> waiting for you · <department>", the Pending /
 * Approved / Rejected control with the number that waits, a hint worded for the person's step, and the passes as 84 pt rows that
 * open the pass. A person whose queue spans several departments (an Admin, the HR head, the Executive Office head) also gets a
 * search and a Filter button; a plain head of department sees neither, because there is nothing to choose. Both stay on screen
 * while a filter or a search narrows the list, whichever list is shown, so "Clear" is always within reach.
 *
 * The count is the server's own and is never narrowed by a filter. It goes down at once when the person decides a pass.
 */
export function ApprovalsScreen() {
  const allowed = useCan('exit_pass.approve');
  const goBack = useGoBack(HUB_ROUTE);
  if (!allowed) {
    return (
      <StateFrame title="Exit passes" onBack={goBack} testID="exit-pass-approvals-forbidden-screen">
        <ForbiddenState testID="exit-pass-approvals-forbidden" />
      </StateFrame>
    );
  }
  return <Approvals />;
}

function Approvals() {
  useBindFlowClient();
  const { space, color } = useTheme();
  const me = useMe();
  const goBack = useGoBack(HUB_ROUTE);
  const online = useIsOnline();
  const waiting = useWaitingWrites();
  const decidedCount = useDecidedCount();
  const decided = useDecidedIds();
  const [status, setStatus] = useState<ApprovalStatus>('pending');
  const [filters, setFilters] = useState<ApprovalFilterValues>(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const [text, setText] = useState('');
  const q = useDebouncedValue(text, SEARCH_DEBOUNCE_MS).trim();

  const query = useMemo<ApprovalFilters>(
    () => ({
      status,
      q: q || undefined,
      department: filters.department,
      transfer_mode: filters.transfer_mode,
      leave_type: filters.leave_type,
      departure_date: filters.departure_date,
      return_date: filters.return_date,
    }),
    [status, q, filters],
  );

  // The same query as the list below (they share it). The first page's `meta` has the unfiltered pending count and the
  // departments; the last answer stays while a new list loads, so the control and the button do not blink.
  const first = useApprovals(query, { keepPrevious: true });
  const meta = first.data?.pages[0]?.meta;
  const departments = meta?.filters.departments;
  const count = filterCount(filters);
  const searching = text.trim() !== '';
  // The search and the Filter button belong to a queue of several departments. They also stay while anything narrows the list:
  // the departments are those of the list on screen (the server sends them per status, and a list that failed has none), so
  // without this an Admin who filtered the Approved list and went back to Pending would have a narrowed list and nothing to clear.
  const offerFilters = (departments?.length ?? 0) > 1 || count > 0 || searching;
  // The sheet lists the queue's departments plus any chosen one the list no longer reports, so it can still be unticked.
  const sheetDepartments = useMemo(() => [...new Set([...(departments ?? []), ...filters.department])], [departments, filters.department]);
  const choices = useFilterChoices(offerFilters);
  const serverPending = meta?.counts.pending ?? null;
  const pending = serverPending === null ? null : Math.max(0, serverPending - decidedCount);
  const narrowed = q !== '' || filterCount(filters) > 0;
  const rows = first.data?.items ?? [];
  // (Not while the rows are the last list's, kept on screen until the new one is here.)
  const allDecided = status === 'pending' && !first.isPlaceholderData && rows.length > 0 && rows.every((pass) => decided.has(pass.id));
  const empty = approvalsEmpty(status, narrowed);

  const open = useOpen();
  const openPass = useCallback((pass: ExitPass) => open(passRoute(pass.id)), [open]);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {/* Offline only: a decision in its 5 seconds of Undo is "waiting" too, and must not read as "Sending". */}
      {!online ? <OfflineBanner testID="exit-pass-approvals-offline" status="offline" pendingCount={waiting} /> : null}
      <Segmented
        testID="exit-pass-approvals-segments"
        accessibilityLabel="Show passes"
        options={APPROVAL_STATUSES.map((value) => ({
          value,
          label: STATUS_LABELS[value],
          count: value === 'pending' && pending !== null ? pending : undefined,
          accessibilityLabel: value === 'pending' && pending !== null ? `Pending, ${pending}` : STATUS_LABELS[value],
        }))}
        value={status}
        onChange={(next) => setStatus(next as ApprovalStatus)}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 }}>
        <Icon name="info" size={16} color={color.muted} />
        <Text role="caption" tone="muted" testID="exit-pass-approvals-hint" style={{ flex: 1 }}>
          {approvalsHint(me?.user.role, me?.user.department)}
        </Text>
      </View>
      {offerFilters ? (
        <View style={{ gap: space.sm }}>
          <SearchField
            testID="exit-pass-approvals-search"
            value={text}
            onChange={setText}
            placeholder="Search by name, staff ID or pass number"
            accessibilityLabel="Search passes"
            maxLength={SEARCH_MAX_LENGTH}
            autoCapitalize="none"
            autoCorrect={false}
            style={{ paddingHorizontal: 0 }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Button
              testID="exit-pass-approvals-filter"
              variant="secondary"
              size="sm"
              label={count > 0 ? `Filter (${count})` : 'Filter'}
              accessibilityHint="Choose departments, transport, type of leave and days"
              onPress={() => setFiltering(true)}
            />
            {count > 0 ? <LinkButton testID="exit-pass-approvals-clear" label="Clear" onPress={() => setFilters(NO_FILTERS)} /> : null}
          </View>
        </View>
      ) : null}
      {allDecided ? <EmptyState testID="exit-pass-approvals-all-decided" title={empty.title} message={empty.message} icon={empty.icon} /> : null}
    </View>
  );

  return (
    <>
      <Screen
        testID="exit-pass-approvals"
        scroll="list"
        navBar={
          <NavBar
            testID="exit-pass-approvals-nav"
            title="Exit passes"
            largeTitle
            subtitle={approvalsSubtitle(pending, me?.user.department)}
            leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }}
          />
        }
      >
        <CursorList<ExitPass>
          testID="exit-pass-approvals-list"
          queryKey={approvalsKey(query)}
          fetchPage={(cursor, signal) => fetchApprovals(query, cursor, signal)}
          renderItem={({ item }) => <ApprovalItem pass={item} status={status} onOpen={openPass} />}
          keyExtractor={(pass) => String(pass.id)}
          empty={empty}
          errorTitle="Couldn't load exit passes"
          header={header}
        />
      </Screen>
      <ApprovalFilterSheet
        visible={filtering}
        value={filters}
        departments={sheetDepartments}
        transferModes={choices.transferModes}
        leaveTypes={choices.leaveTypes}
        onClose={() => setFiltering(false)}
        onApply={setFilters}
      />
    </>
  );
}
