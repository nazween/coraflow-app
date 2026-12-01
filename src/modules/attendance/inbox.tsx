import React from 'react';
import { View } from 'react-native';

import { formatDateTime } from '@/lib/format';
import type { InboxCounts } from '@/lib/modules';
import { Card, EmptyState, ErrorState, ForbiddenState, LinkButton, Row, SkeletonRow, useTheme, type ErrorLike } from '@/ui';

import { HUB_ROUTE, isForbiddenError, reviewRoute, useOpen, useSheetsQuery } from './sheets/hooks';
import { periodTitle } from './sheets/format';

/** How many sheets the Inbox shows before "See all". */
export const INBOX_ROWS = 3;

export const INBOX_ERROR_TITLE = "Couldn't load attendance sheets";
export const INBOX_EMPTY_TITLE = 'All caught up';
export const INBOX_EMPTY_MESSAGE = 'Attendance sheets that wait for your signature will show up here.';

const OFFLINE: ErrorLike = { code: 'network' };

/**
 * How many sheets wait for this person's signature, from the shell's Inbox counts. The server counts them under `attendance.to_sign`;
 * when the merged counts are keyed by the module id instead (`attendance`) that is read too; 0 when neither is there.
 */
export function inboxCount(inbox: InboxCounts): number {
  const counts = inbox.counts;
  const value = counts['attendance.to_sign'] ?? counts.attendance;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * The "Attendance sheets" section of the Inbox: the first sheets an HOD has to sign (the name, the period and when it was submitted),
 * and "See all". A row opens the review screen at /m/attendance/review/{id}. The Inbox tab draws the section's title and count; this
 * draws only the rows. It reads the list the hub reads, so the module's change notices refresh it.
 */
export function InboxSection() {
  const { space } = useTheme();
  const open = useOpen();
  const query = useSheetsQuery();
  const rows = (query.data?.to_sign ?? []).slice(0, INBOX_ROWS);

  if (query.data === undefined) {
    if (query.isError) {
      if (isForbiddenError(query.error)) return <ForbiddenState testID="attendance-inbox-forbidden" />;
      return (
        <ErrorState
          testID="attendance-inbox-error"
          title={INBOX_ERROR_TITLE}
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    }
    if (query.fetchStatus === 'paused') {
      return <ErrorState testID="attendance-inbox-offline" title={INBOX_ERROR_TITLE} error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />;
    }
    return <SkeletonRow testID="attendance-inbox-skeleton" count={2} leading="circle" card />;
  }

  if (rows.length === 0) {
    return <EmptyState testID="attendance-inbox-empty" title={INBOX_EMPTY_TITLE} message={INBOX_EMPTY_MESSAGE} icon="calcheck" />;
  }

  return (
    <View testID="attendance-inbox" style={{ gap: space.xs }}>
      <Card>
        {rows.map((summary) => {
          const submitted = formatDateTime(summary.submitted_at);
          return (
            <Row
              key={summary.id}
              testID={`attendance-inbox-row-${summary.id}`}
              icon="calcheck"
              iconTone="sky"
              title={summary.owner?.name || summary.name || 'A staff member'}
              subtitle={[periodTitle(summary.period), submitted ? `submitted ${submitted}` : ''].filter(Boolean).join(' · ')}
              onPress={() => open(reviewRoute(summary.id))}
            />
          );
        })}
      </Card>
      <View style={{ alignItems: 'flex-end' }}>
        <LinkButton testID="attendance-inbox-see-all" label="See all" size="sm" icon="chev-r" onPress={() => open(HUB_ROUTE)} />
      </View>
    </View>
  );
}
