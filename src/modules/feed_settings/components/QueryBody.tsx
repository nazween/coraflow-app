import type { UseQueryResult } from '@tanstack/react-query';
import React from 'react';

import type { ApiError } from '@/lib/api';
import { ErrorState, ForbiddenState, Group, SkeletonRow } from '@/ui';

export interface QueryBodyProps<T> {
  query: UseQueryResult<T, ApiError>;
  /** What the screen is about, for "Couldn't load <title>". */
  title: string;
  /** How many skeleton rows to draw while the first answer is on its way. */
  rows?: number;
  children: (data: T) => React.ReactNode;
}

/**
 * The states of a screen that reads one query: a skeleton with the footprint of the rows while it loads, "You don't have
 * access" for a 403, an error with "Try again" (also when the phone is offline and nothing was cached), and the content
 * once there is data. Data that is already there stays on screen while a refresh fails.
 */
export function QueryBody<T>({ query, title, rows = 4, children }: QueryBodyProps<T>) {
  if (query.data !== undefined) return <>{children(query.data)}</>;

  if (query.isError) {
    if (query.error?.status === 403) {
      return (
        <Group>
          <ForbiddenState />
        </Group>
      );
    }
    return (
      <Group>
        <ErrorState title={`Couldn't load ${title}`} error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      </Group>
    );
  }

  if (query.fetchStatus === 'paused') {
    return (
      <Group>
        <ErrorState
          title={`Couldn't load ${title}`}
          error={{ code: 'network', status: 0 }}
          onRetry={() => void query.refetch()}
          retrying={false}
        />
      </Group>
    );
  }

  return (
    <Group>
      <SkeletonRow count={rows} card />
    </Group>
  );
}
