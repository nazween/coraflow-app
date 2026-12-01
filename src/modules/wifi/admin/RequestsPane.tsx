import React from 'react';
import { View } from 'react-native';

import { Button, Card, EmptyState, ErrorState, ForbiddenState, Group, Icon, Row, Text, useTheme, type ErrorLike } from '@/ui';

import { openCodes } from './navigation';
import { RequestCard, RequestCardSkeleton } from './RequestCard';
import type { UseWifiRequests } from './useRequests';
import type { WifiRequest } from './types';

/** The hint under the control (the mockup's ".ap-hint"). */
export const REQUESTS_HINT = 'Only the sysadmin account can approve. Approving raises the limit on the gateway.';

export interface RequestsPaneProps {
  model: UseWifiRequests;
  /** The phone has no connection: Approve and Reject are grey and say "Needs a connection". The cached list stays. */
  offline: boolean;
  /** What "now" is, for the times on the cards. */
  now: number;
  onApprove: (request: WifiRequest) => void;
  onReject: (request: WifiRequest) => void;
}

/**
 * The Requests pane of the WiFi screen (WIFI-05, the mockup's `pane=requests`): the hint, one card for each request that waits
 * (Approve and Reject with the 5-second Undo), "No requests waiting" when there are none, and a link row to the staff WiFi codes.
 *
 * Loading shows a card with the footprint of two requests, an error shows "Try again", and a 403 shows the no-access state. With
 * no connection the list that was loaded stays on screen and the buttons say "Needs a connection".
 */
export function RequestsPane({ model, offline, now, onApprove, onReject }: RequestsPaneProps) {
  const { color, space } = useTheme();
  const { query, items, decisions, waiting, forbidden } = model;
  const loaded = query.data !== undefined;
  const failed = !loaded && query.isError && !forbidden;
  const paused = !loaded && query.fetchStatus === 'paused';

  if (forbidden) {
    return (
      <Group>
        <ForbiddenState testID="wifi-requests-forbidden" />
      </Group>
    );
  }

  let list: React.ReactNode;
  if (failed || (paused && !query.isFetching)) {
    list = (
      <ErrorState
        testID="wifi-requests-error"
        title="Couldn't load requests"
        error={paused && !failed ? { code: 'network', status: 0 } : (query.error as ErrorLike)}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching && !paused}
      />
    );
  } else if (!loaded) {
    list = (
      <Card testID="wifi-requests-loading">
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Loading requests"
          accessibilityState={{ busy: true }}
        >
          <RequestCardSkeleton />
          <RequestCardSkeleton separated />
        </View>
      </Card>
    );
  } else {
    list = (
      <>
        {items.length > 0 ? (
          // Every request has been decided here: the folded cards take no room, and the empty state below says it is done.
          <Card testID="wifi-requests-list" style={waiting === 0 ? { opacity: 0 } : undefined}>
            <View>
              {items.map((request, index) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  now={now}
                  separated={index > 0}
                  leaving={decisions.has(request.id)}
                  offline={offline}
                  onApprove={onApprove}
                  onReject={onReject}
                />
              ))}
            </View>
          </Card>
        ) : null}
        {waiting === 0 ? (
          <EmptyState
            testID="wifi-requests-empty"
            icon="check-circle"
            tone="teal"
            title="No requests waiting"
            message="New requests show up here and on your Home."
          />
        ) : null}
        {query.hasNextPage ? (
          <View style={{ marginTop: space.md, alignItems: 'center' }}>
            <Button
              testID="wifi-requests-more"
              label="Show more"
              size="sm"
              variant="secondary"
              loading={query.isFetchingNextPage}
              disabled={offline}
              onPress={() => void query.fetchNextPage()}
            />
          </View>
        ) : null}
      </>
    );
  }

  // A failed read is not worth a hint of its own: the error says what to do.
  return (
    <>
      <Group>
        <View
          testID="wifi-requests-hint"
          accessible
          accessibilityRole="text"
          accessibilityLabel={REQUESTS_HINT}
          style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', marginHorizontal: space.xs, marginBottom: space.md }}
        >
          <Icon name="info" size={16} color={color.muted} />
          <Text role="caption" tone="muted" style={{ flex: 1 }} importantForAccessibility="no">
            {REQUESTS_HINT}
          </Text>
        </View>
        {list}
      </Group>
      <Group>
        <Card>
          <Row
            testID="wifi-codes-link"
            icon="search"
            iconTone="sky"
            title="Staff WiFi codes"
            subtitle="Search anyone's code, devices and MAC lock"
            accessibilityHint="Opens Staff WiFi codes"
            onPress={openCodes}
          />
        </Card>
      </Group>
    </>
  );
}
