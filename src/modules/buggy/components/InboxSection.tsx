import React from 'react';
import { View } from 'react-native';

import { Card, EmptyState, ErrorState, ForbiddenState, LinkButton, SkeletonRow, useTheme, type ErrorLike } from '@/ui';

import { INBOX_ROWS } from '../api';
import { isForbiddenError, listRoute, requestRoute, useInboxRequests, useOpen } from '../hooks';
import { useBindBuggyClient } from '../outbox';
import { RequestRow } from './RequestRow';

export const INBOX_ERROR_TITLE = "Couldn't load buggy requests";
export const INBOX_EMPTY_TITLE = 'Nothing is waiting';
export const INBOX_EMPTY_MESSAGE = 'New buggy requests will show up here.';

/** What the error card is told when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

/**
 * The Buggy requests section of the Inbox (wave B, section 4), for the maintenance team and Admins: the first three pending
 * requests and "See all". The Inbox screen draws the section's title and its count; this draws only the rows. It reads its own
 * query under the module's keys, so the module's change notices refresh it.
 */
export function InboxSection() {
  useBindBuggyClient();
  const { space } = useTheme();
  const open = useOpen();
  const query = useInboxRequests();
  const rows = query.data?.slice(0, INBOX_ROWS) ?? [];

  if (query.data === undefined) {
    if (query.isError) {
      if (isForbiddenError(query.error)) return <ForbiddenState testID="buggy-inbox-forbidden" />;
      return (
        <ErrorState
          testID="buggy-inbox-error"
          title={INBOX_ERROR_TITLE}
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    }
    if (query.fetchStatus === 'paused') {
      return <ErrorState testID="buggy-inbox-offline" title={INBOX_ERROR_TITLE} error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />;
    }
    return <SkeletonRow testID="buggy-inbox-skeleton" count={2} leading="square" card />;
  }

  if (rows.length === 0) {
    return <EmptyState testID="buggy-inbox-empty" title={INBOX_EMPTY_TITLE} message={INBOX_EMPTY_MESSAGE} icon="buggy" />;
  }

  return (
    <View testID="buggy-inbox" style={{ gap: space.xs }}>
      <Card>
        {rows.map((request) => (
          <RequestRow key={request.id} request={request} showRequester bare onPress={() => open(requestRoute(request.id))} />
        ))}
      </Card>
      <View style={{ alignItems: 'flex-end' }}>
        <LinkButton testID="buggy-inbox-see-all" label="See all" size="sm" icon="chev-r" onPress={() => open(listRoute('pending'))} />
      </View>
    </View>
  );
}
