import React, { useState } from 'react';
import { View } from 'react-native';

import { CursorList } from '@/features/workflow';
import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import { Banner, Button, ChipGroup, ForbiddenState, NavBar, OfflineBanner, Screen, useTheme } from '@/ui';

import { fetchRequests } from '../api';
import { PendingRow } from '../components/PendingRow';
import { RequestRow } from '../components/RequestRow';
import { StateFrame } from '../components/StateFrame';
import { ACTIVE_REQUEST_SENTENCE, FILTER_LABELS } from '../format';
import {
  NEW_ROUTE,
  hasWaitingCreate,
  requestRoute,
  useDepartmentRequest,
  useGoBack,
  useOpen,
  usePendingItems,
  useRequestCounts,
  useAnnounceRateLimit,
  type PendingItem,
} from '../hooks';
import { requestListKey } from '../keys';
import { dismissEntry, useBindBuggyClient } from '../outbox';
import { STATUS_FILTERS, type BuggyRequest, type StatusFilter } from '../types';

export interface RequestsScreenProps {
  /** The chip the list opens on (the route's `status` parameter). Default: All. */
  initialStatus?: StatusFilter;
}

/** What each empty list says. The "All" list for a person who may ask also says how to ask. */
function emptyFor(status: StatusFilter, mayAsk: boolean): { title: string; message: string } {
  if (status === 'all') {
    return {
      title: 'No maintenance requests yet',
      message: mayAsk ? 'When you ask for maintenance, it shows here.' : 'Requests for the buggy and the maintenance team show here.',
    };
  }
  return { title: `No ${FILTER_LABELS[status].toLowerCase()} requests`, message: 'Nothing matches this filter right now.' };
}

/**
 * The buggy requests (BUG-01): a person sees their own requests, the maintenance team and Admins see every request. Status chips
 * with their numbers (All, Pending, Assigned, In progress, Completed, Cancelled) narrow the list. "Ask for maintenance" shows only
 * with `buggy.request`, and is off while the person's department already has an open request (a banner says so and opens it)
 * and while a new request of this phone is still on its way (its "Sending" row says so).
 * A request that is still on its way is a "Sending" row at the top, and one the server refused is an error row.
 */
export function RequestsScreen({ initialStatus = 'all' }: RequestsScreenProps) {
  useBindBuggyClient();
  const { space } = useTheme();
  const goBack = useGoBack('/(tabs)/home');
  const open = useOpen();
  const online = useIsOnline();
  const access = useCan('buggy.access');
  const mayAsk = useCan('buggy.request');
  const manage = useCan('buggy.manage');
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const counts = useRequestCounts();
  const { request: openRequest } = useDepartmentRequest({ listShown: status === 'all' });
  const { items } = usePendingItems();
  useAnnounceRateLimit(items);

  if (!access) {
    return (
      <StateFrame title="Buggy" onBack={goBack} testID="buggy-forbidden-screen">
        <ForbiddenState testID="buggy-forbidden" />
      </StateFrame>
    );
  }

  const reopen = (item: PendingItem) => open(`${NEW_ROUTE}?retry=${encodeURIComponent(item.entry.id)}`);
  const dismiss = (item: PendingItem) => void dismissEntry(item.entry.id);
  const waiting = items.filter((item) => !item.failed).length;
  // A new request is a pending one, so it shows under All and Pending.
  const showSending = status === 'all' || status === 'pending';

  const chips = STATUS_FILTERS.map((value) => ({
    value,
    label: FILTER_LABELS[value],
    count: counts ? counts[value] : undefined,
  }));

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {!online ? <OfflineBanner testID="buggy-offline" status="offline" pendingCount={waiting} /> : null}
      {mayAsk && openRequest ? (
        <Banner
          testID="buggy-open-banner"
          tone="warn"
          icon="info"
          title={ACTIVE_REQUEST_SENTENCE}
          message="Tap to open it."
          accessibilityHint="Opens your department's open request"
          onPress={() => open(requestRoute(openRequest.id))}
        />
      ) : null}
      {mayAsk ? (
        <Button
          testID="buggy-new"
          label="Ask for maintenance"
          icon="plus"
          block
          // Off while the department has an open request, and while this phone is still sending one (a second would be refused).
          disabled={openRequest !== null || hasWaitingCreate(items)}
          onPress={() => open(NEW_ROUTE)}
        />
      ) : null}
      <ChipGroup
        testID="buggy-chips"
        accessibilityLabel="Status"
        options={chips}
        value={status}
        onChange={(value) => setStatus(value as StatusFilter)}
      />
      {showSending
        ? items.map((item) => <PendingRow key={item.entry.id} item={item} online={online} onReopen={reopen} onDismiss={dismiss} />)
        : null}
    </View>
  );

  return (
    <Screen
      testID="buggy-screen"
      scroll="list"
      navBar={<NavBar testID="buggy-nav" title="Buggy" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />}
    >
      <CursorList<BuggyRequest>
        testID="buggy-list"
        queryKey={requestListKey(status)}
        fetchPage={(cursor, signal) => fetchRequests(status, cursor, signal)}
        renderItem={({ item }) => <RequestRow request={item} showRequester={manage} onPress={(request) => open(requestRoute(request.id))} />}
        keyExtractor={(request) => String(request.id)}
        empty={{ ...emptyFor(status, mayAsk), icon: 'buggy' }}
        errorTitle="Couldn't load the requests"
        header={header}
      />
    </Screen>
  );
}
