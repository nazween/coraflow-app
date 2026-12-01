import React from 'react';
import { View } from 'react-native';

import { Card, EmptyState, ErrorState, ForbiddenState, LinkButton, SkeletonRow, useTheme, type ErrorLike } from '@/ui';

import { useApprovalRows, useBindGatePassClient, useOpen, isForbiddenError, APPROVALS_ROUTE, passRoute } from '../hooks';
import { GatePassRow } from './GatePassRow';

/** How many passes the Inbox shows before "See all". */
export const INBOX_ROWS = 3;

export const INBOX_ERROR_TITLE = "Couldn't load gate passes";
export const INBOX_EMPTY_TITLE = 'Nothing to approve';
export const INBOX_EMPTY_MESSAGE = 'Gate passes that wait for you will show up here.';

/** What the error card is told when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

/**
 * The Gate passes section of the Inbox (wave B, section 4): at most three of the passes that wait for this person, and "See
 * all". The Inbox screen draws the section's title and its count; this draws only the rows. It reads the same query as the To
 * approve tab, so the module's change notices refresh it.
 */
export function InboxSection() {
  useBindGatePassClient();
  const { space } = useTheme();
  const open = useOpen();
  const query = useApprovalRows();
  const rows = query.data?.items.slice(0, INBOX_ROWS) ?? [];

  if (query.data === undefined) {
    if (query.isError) {
      if (isForbiddenError(query.error)) return <ForbiddenState testID="gate-pass-inbox-forbidden" />;
      return (
        <ErrorState
          testID="gate-pass-inbox-error"
          title={INBOX_ERROR_TITLE}
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    }
    if (query.fetchStatus === 'paused') {
      return <ErrorState testID="gate-pass-inbox-offline" title={INBOX_ERROR_TITLE} error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />;
    }
    return <SkeletonRow testID="gate-pass-inbox-skeleton" count={2} leading="square" card />;
  }

  if (rows.length === 0) {
    return <EmptyState testID="gate-pass-inbox-empty" title={INBOX_EMPTY_TITLE} message={INBOX_EMPTY_MESSAGE} icon="gate" />;
  }

  return (
    <View testID="gate-pass-inbox" style={{ gap: space.xs }}>
      <Card>
        {rows.map((pass) => (
          <GatePassRow key={pass.id} pass={pass} bare onPress={() => open(passRoute(pass.id))} />
        ))}
      </Card>
      <View style={{ alignItems: 'flex-end' }}>
        <LinkButton testID="gate-pass-inbox-see-all" label="See all" size="sm" icon="chev-r" onPress={() => open(APPROVALS_ROUTE)} />
      </View>
    </View>
  );
}
