import { useCallback, useEffect, useMemo } from 'react';
import { useQueryClient, type UseInfiniteQueryResult } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { STALE_TIME_MS, useApiInfiniteQuery, type ApiInfiniteData } from '@/lib/query';

import { getNotifications } from '../api';
import { NOTIFICATION_LIST_ROOT, notificationListKey } from '../keys';
import { bindNotificationClient } from '../outbox';
import type { NotificationItem, NotificationPageMeta } from '../schemas';
import { useRefetchStaleOnFocus } from './useFocusRefetch';

export interface UseNotifications {
  /** The rows of every loaded page, newest first, each id once. Empty while there is no answer. */
  items: NotificationItem[];
  /** True once there is an answer (fresh or cached). While false, show a skeleton, an error or the offline state. */
  hasData: boolean;
  /** The server's unread number for the person, from the first loaded page; undefined while unknown. */
  unread: number | undefined;
  /** The server said 403: the person may not open the Inbox. The cached rows are not shown. */
  forbidden: boolean;
  query: UseInfiniteQueryResult<ApiInfiniteData<NotificationItem, NotificationPageMeta>, Error>;
}

/** Each id once, keeping the first: a page fetched after a new row arrived can repeat the last row of the page before it. */
function uniqueById(items: readonly NotificationItem[]): NotificationItem[] {
  const seen = new Set<number>();
  const rows: NotificationItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    rows.push(item);
  }
  return rows;
}

/**
 * The person's notifications as one infinite list: GET /notifications by cursor, 25 a page (wave A plan 3.3).
 *
 * Freshness: the list is stale after 30 s and refetches when the app returns to the foreground, when the tab gains focus (which
 * also covers a read made through the old API, which sends no change notice), and when a `notification` notice arrives (the
 * manifest's `onNotice`). Offline, the cached pages stay on screen and the read waits for the connection.
 */
export function useNotifications(): UseNotifications {
  const client = useQueryClient();
  useEffect(() => {
    bindNotificationClient(client);
  }, [client]);

  const query = useApiInfiniteQuery<NotificationItem, NotificationPageMeta>(
    notificationListKey(),
    ({ cursor, signal }) => getNotifications(cursor, signal),
    { staleTime: STALE_TIME_MS },
  );
  useRefetchStaleOnFocus(NOTIFICATION_LIST_ROOT);

  // A 403 is final whatever is cached: the person's access was removed and the cache must not go on showing the rows.
  const forbidden = query.isError && isApiError(query.error) && query.error.isForbidden();
  const loaded = forbidden ? undefined : query.data?.items;
  const items = useMemo(() => (loaded ? uniqueById(loaded) : []), [loaded]);
  const unread = forbidden ? undefined : query.data?.pages[0]?.meta?.unread_count;

  return { items, hasData: loaded !== undefined, unread, forbidden, query };
}

/** Loads the next page when there is one and none is on its way. Never rejects. */
export function useLoadMore(query: Pick<UseNotifications['query'], 'hasNextPage' | 'isFetchingNextPage' | 'isFetchNextPageError' | 'fetchNextPage'>) {
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  return useCallback(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
}
