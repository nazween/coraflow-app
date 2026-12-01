/**
 * The approver's pending device requests: the query, which of them are leaving (decided on this phone, the write on its way) and
 * how many still wait. The list is cursor paged; a person rarely has more than one page waiting, so the pane shows a "Show more"
 * button instead of paging by scroll.
 *
 * Nothing here is kept on the disk: the module says `persist: false` and the query says so too, because a request holds the
 * reason a person gave.
 */
import { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError, type ApiMeta } from '@/lib/api';
import { useApiInfiniteQuery } from '@/lib/query';

import { fetchRequests } from './api';
import { wifiAdminKeys } from './keys';
import { useBindWifiAdminClient, useDecisions } from './outbox';
import type { WifiRequest } from './types';

export interface UseWifiRequests {
  query: ReturnType<typeof useRequestsQuery>;
  /** Every loaded request, the leaving ones included (they stay in the list until their card has folded away). */
  items: WifiRequest[];
  /** The ids that are leaving, with which way they were decided. */
  decisions: ReadonlyMap<number, 'approve' | 'reject'>;
  /** How many still wait: the number on the "Requests" segment. `fallback` stands in until the list has loaded. */
  waiting: number;
  /** The server answered 403: this person may not look. */
  forbidden: boolean;
}

function useRequestsQuery(enabled: boolean) {
  return useApiInfiniteQuery<WifiRequest, ApiMeta>(wifiAdminKeys.requests(), ({ cursor, signal }) => fetchRequests(cursor, signal), {
    enabled,
    // A request holds the reason a person gave: it stays out of the disk cache whatever the module flag says.
    persist: false,
  });
}

/**
 * @param enabled   false for a person without `wifi.admin`: nothing is asked of the server
 * @param fallback  the count the person's own WiFi state gives (`pending_requests`), used until the list has loaded and when
 *                  more pages wait than are loaded
 */
export function useWifiRequests(enabled: boolean, fallback = 0): UseWifiRequests {
  const client = useQueryClient();
  useBindWifiAdminClient(client, enabled);
  const query = useRequestsQuery(enabled);
  const decisions = useDecisions();

  const items = query.data?.items;
  const hasMore = query.hasNextPage;
  const waiting = useMemo(() => {
    if (!items) return Math.max(0, fallback);
    const stillWaiting = items.filter((request) => !decisions.has(request.id)).length;
    if (!hasMore) return stillWaiting;
    // More pages wait than are loaded: the server's own count, less what was decided here and is among the loaded ones.
    const leavingLoaded = items.length - stillWaiting;
    return Math.max(stillWaiting, fallback - leavingLoaded);
  }, [items, decisions, hasMore, fallback]);

  const forbidden = query.data === undefined && isApiError(query.error) && query.error.isForbidden();

  return { query, items: items ?? [], decisions, waiting, forbidden };
}
