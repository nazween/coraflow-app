import React from 'react';
import { View } from 'react-native';

import { useMe } from '@/lib/auth';
import { Card, EmptyState, ErrorState, ForbiddenState, LinkButton, SkeletonRow, useTheme, type ErrorLike } from '@/ui';

import { HUB_ROUTE, isForbiddenError, taskRoute, useOpen, useTaskList } from '../hooks';
import { useBindTaskClient } from '../outbox';
import type { TaskFilters } from '../types';
import { TaskRow } from './TaskRow';

/** How many tasks the Inbox shows before "See all". */
export const INBOX_ROWS = 3;

export const INBOX_ERROR_TITLE = "Couldn't load your tasks";
export const INBOX_EMPTY_TITLE = 'No open tasks';
export const INBOX_EMPTY_MESSAGE = 'Tasks that people give you will show up here.';

/** The Inbox reads the same list as the "To me" tab, so a notice or a status change refreshes both. */
export const INBOX_FILTERS: TaskFilters = { scope: 'to_me' };

/** What the error card is told when the phone is offline and nothing is saved: "Check your connection and try again." */
const OFFLINE: ErrorLike = { code: 'network' };

/**
 * The Tasks section of the Inbox (wave B, section 4): at most three of the open tasks given to this person, soonest due first, and
 * "See all". The Inbox screen draws the section's title and its count (`task.open`); this draws only the rows. It reads the same
 * query as the "To me" tab, so the module's change notices refresh it.
 */
export function InboxSection() {
  useBindTaskClient();
  const { space } = useTheme();
  const open = useOpen();
  const me = useMe();
  const query = useTaskList(INBOX_FILTERS);
  const rows = query.data?.items.slice(0, INBOX_ROWS) ?? [];

  if (query.data === undefined) {
    if (query.isError) {
      if (isForbiddenError(query.error)) return <ForbiddenState testID="task-inbox-forbidden" />;
      return (
        <ErrorState
          testID="task-inbox-error"
          title={INBOX_ERROR_TITLE}
          error={query.error as ErrorLike}
          onRetry={() => void query.refetch()}
          retrying={query.isRefetching}
        />
      );
    }
    if (query.fetchStatus === 'paused') {
      return <ErrorState testID="task-inbox-offline" title={INBOX_ERROR_TITLE} error={OFFLINE} onRetry={() => void query.refetch()} retrying={false} />;
    }
    return <SkeletonRow testID="task-inbox-skeleton" count={2} leading="circle" card />;
  }

  if (rows.length === 0) {
    return <EmptyState testID="task-inbox-empty" title={INBOX_EMPTY_TITLE} message={INBOX_EMPTY_MESSAGE} icon="tasks" />;
  }

  return (
    <View testID="task-inbox" style={{ gap: space.xs }}>
      <Card separatorInset={72}>
        {rows.map((task) => (
          <TaskRow key={task.id} task={task} scope="to_me" meStaffId={me?.user.staff_id} bare onPress={() => open(taskRoute(task.id))} />
        ))}
      </Card>
      <View style={{ alignItems: 'flex-end' }}>
        <LinkButton testID="task-inbox-see-all" label="See all" size="sm" icon="chev-r" onPress={() => open(HUB_ROUTE)} />
      </View>
    </View>
  );
}
