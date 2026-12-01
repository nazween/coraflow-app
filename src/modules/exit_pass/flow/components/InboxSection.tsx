import React from 'react';
import { View } from 'react-native';

import { Card, EmptyState, ErrorState, ForbiddenState, LinkButton, SkeletonRow, useTheme, type ErrorLike } from '@/ui';

import { isForbiddenError, useOpen } from '../../hooks';
import { useDecidedIds } from '../decisions';
import { PENDING_ROUTE, passRoute, usePendingRows } from '../hooks';
import { ApprovalRow } from './ApprovalRow';

/** How many passes the Inbox shows before "See all". */
export const INBOX_ROWS = 3;

export const INBOX_ERROR_TITLE = "Couldn't load exit passes";
export const INBOX_EMPTY_TITLE = 'All caught up';
export const INBOX_EMPTY_MESSAGE = 'Exit passes that wait for you will show up here.';

/** What the error card is told when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

/**
 * The Exit passes section of the Inbox (wave B plan 4; this is the Approvals section that Wave A's row NOTIF-05 waits for): the
 * first three of the passes that wait for this person, and "See all". The Inbox tab draws the section's title and its count; this
 * draws only the rows. It reads the same query as the approvals screen's Pending list, so the module's change notices refresh it,
 * and a pass the person has just decided (its 5 seconds of Undo) is not shown.
 */
export function InboxSection() {
  const { space } = useTheme();
  const open = useOpen();
  const query = usePendingRows();
  const decided = useDecidedIds();
  const rows = (query.data?.items ?? []).filter((pass) => !decided.has(pass.id)).slice(0, INBOX_ROWS);

  if (query.data === undefined) {
    if (query.isError) {
      if (isForbiddenError(query.error)) return <ForbiddenState testID="exit-pass-inbox-forbidden" />;
      return (
        <ErrorState
          testID="exit-pass-inbox-error"
          title={INBOX_ERROR_TITLE}
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    }
    if (query.fetchStatus === 'paused') {
      return <ErrorState testID="exit-pass-inbox-offline" title={INBOX_ERROR_TITLE} error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />;
    }
    return <SkeletonRow testID="exit-pass-inbox-skeleton" count={2} leading="circle" card />;
  }

  if (rows.length === 0) {
    return <EmptyState testID="exit-pass-inbox-empty" title={INBOX_EMPTY_TITLE} message={INBOX_EMPTY_MESSAGE} icon="exit" />;
  }

  return (
    <View testID="exit-pass-inbox" style={{ gap: space.xs }}>
      <Card>
        {rows.map((pass) => (
          <ApprovalRow key={pass.id} pass={pass} bare testID={`exit-pass-inbox-row-${pass.id}`} onPress={() => open(passRoute(pass.id))} />
        ))}
      </Card>
      <View style={{ alignItems: 'flex-end' }}>
        <LinkButton testID="exit-pass-inbox-see-all" label="See all" size="sm" icon="chev-r" onPress={() => open(PENDING_ROUTE)} />
      </View>
    </View>
  );
}
