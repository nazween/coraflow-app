import { useEffect } from 'react';
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import type { InboxCounts } from '@/lib/modules';
import { STALE_TIME_MS, useApiQuery, type ApiPage } from '@/lib/query';

import { getInboxCounts } from '../api';
import { syncIconBadge } from '../badge';
import { INBOX_COUNTS_KEY, UNREAD_COUNT_KEY, inboxCountsKey } from '../keys';
import { bindNotificationClient } from '../outbox';
import { parseInboxCounts } from '../schemas';
import { useRefetchStaleOnFocus } from './useFocusRefetch';

const selectCounts = (page: ApiPage<unknown, ApiMeta>): InboxCounts => parseInboxCounts(page.data);

export interface UseInboxCountsOptions {
  /** Turn the read off (a signed-out shell, or no Inbox section to count). Default true. */
  enabled?: boolean;
}

/**
 * The Inbox counts: `{counts, badge, rows}` from GET /inbox/counts, under the key `['notification', 'counts']` that the
 * whole app shares (wave A plan 2.5). The shell's tab badge, Home's bell and the Inbox screen read this one cache entry, so
 * there is one request for all of them. `query.data` is the parsed counts; the cache holds the envelope.
 *
 * Freshness (wave A plan 3.1, until Wave B's exit-pass hooks send notices):
 *  - stale after 30 s, and refetched when the app returns to the foreground (the query client's focus manager);
 *  - refetched when the tab (or screen) this hook runs in gains focus, if it is stale;
 *  - a change notice for `notification` or for any module that returns this key from its `onNotice` refetches it;
 *  - the shell marks it stale with every pulse answer (task A-APP-90 wraps the shell's `fetchPulse`).
 *
 * The app icon badge follows the unread number: the hook writes it whenever the number changes and with every new counts
 * answer (a push may have set the icon meanwhile), wherever the hook runs.
 * Mount it somewhere that is always mounted while signed in (the shell's tab bar) so the icon stays right on every tab.
 */
export function useInboxCounts(options: UseInboxCountsOptions = {}): UseQueryResult<InboxCounts> {
  const { enabled = true } = options;
  const client = useQueryClient();
  useEffect(() => {
    bindNotificationClient(client);
  }, [client]);

  const query = useApiQuery<unknown, ApiMeta, InboxCounts>(inboxCountsKey(), ({ signal }) => getInboxCounts(signal), {
    enabled,
    staleTime: STALE_TIME_MS,
    select: selectCounts,
  });
  useRefetchStaleOnFocus(INBOX_COUNTS_KEY, enabled);

  const unread = query.data?.counts[UNREAD_COUNT_KEY];
  // Keyed on the answer as well as the number: a push may have changed the icon since the app last wrote it (see badge.ts).
  const answeredAt = query.dataUpdatedAt;
  useEffect(() => {
    if (enabled && typeof unread === 'number') syncIconBadge(unread, answeredAt);
  }, [enabled, unread, answeredAt]);

  return query;
}
