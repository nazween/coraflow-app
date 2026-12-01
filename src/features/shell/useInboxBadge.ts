/**
 * The number on the Inbox tab: `badge` from `GET /inbox/counts` (`{counts, badge, rows}`), the server's own total of
 * everything that waits on the person. It is not the sum of the Inbox sections' counts: the notification section counts only
 * the unread notifications, while the server's badge also holds what other modules have waiting (for example exit passes).
 *
 * The counts come from the notification module's query (`useInboxCounts`, key `['notification', 'counts']`), the one the Inbox
 * screen and Home read as well, so there is one cache entry and one request for all of them. The same hook keeps the app icon
 * badge at the unread number, and because it is mounted here, in the tab layout that stays mounted while the person is signed
 * in, the icon follows on every tab and not only on the Inbox.
 *
 * Nothing is fetched until some module declares an Inbox section the person may see (the sections are the Inbox's contents; with
 * none there is nothing to count) and the session is signed in.
 *
 * The import below is the notification module's barrel (`@/modules/notification`): it holds the hook and its keys and imports
 * no screen, so the shell can use it without reaching the module registry's own list.
 */
import { useMemo } from 'react';

import { useSessionStatus } from '@/lib/auth';
import { getRegistry } from '@/lib/modules/installed';
import { useCaps, type InboxCounts } from '@/lib/modules';
import { useInboxCounts } from '@/modules/notification';

/** The server's badge. A missing answer counts as "nothing waiting". */
export function inboxBadge(counts: InboxCounts | null | undefined): number {
  const badge = counts?.badge;
  return typeof badge === 'number' && Number.isFinite(badge) && badge > 0 ? Math.floor(badge) : 0;
}

/** The number for the Inbox tab. */
export function useInboxBadge(): number {
  const caps = useCaps();
  const status = useSessionStatus();
  const sections = useMemo(() => getRegistry().inboxSections(caps), [caps]);
  const enabled = status === 'signedIn' && sections.length > 0;
  const query = useInboxCounts({ enabled });
  return inboxBadge(enabled ? query.data : null);
}
