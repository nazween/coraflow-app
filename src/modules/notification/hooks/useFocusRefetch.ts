import { useEffect } from 'react';
import { useQueryClient, type QueryKey } from '@tanstack/react-query';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';

/**
 * Refetches the queries under `queryKey` that are stale when the screen this hook runs in gains focus (wave A plan 3.1,
 * "Freshness until Wave B"). TanStack knows nothing about a tab being focused, and the old API changes the unread state
 * without telling the realtime layer, so looking at the Inbox is the moment to ask again.
 *
 * Only a query that is stale (older than its 30 s stale time) and mounted is refetched, and one that is already on its way
 * is left alone, so passing through the tab quickly costs nothing. It runs once when the screen mounts as well, which is
 * free for the same reason. Where there is no navigator (a test that renders one screen) the screen counts as focused.
 * `queryKey` must be a constant: the effect restarts when it changes.
 */
export function useRefetchStaleOnFocus(queryKey: QueryKey, enabled = true): void {
  const client = useQueryClient();
  const focused = useScreenFocus();
  useEffect(() => {
    if (!enabled || !focused) return;
    void client.refetchQueries({ queryKey, stale: true, type: 'active' }, { cancelRefetch: false });
  }, [client, enabled, focused, queryKey]);
}
