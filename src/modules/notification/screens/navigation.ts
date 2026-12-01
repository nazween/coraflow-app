import { router } from 'expo-router';

import { INBOX_ROUTE, resolveLink } from '@/lib/links';
import { getRegistry } from '@/lib/modules/installed';

import type { NotificationItem } from '../schemas';

/** What opening a notification did. */
export type OpenOutcome =
  /** The person was taken to another screen. */
  | 'opened'
  /** It points at the Inbox itself (or nothing), so the person stays where they are. */
  | 'stayed'
  /** It points at something this phone cannot open (a module that is not installed, or one the person may not use). */
  | 'unavailable';

/**
 * Goes where a notification points: its `route` when it has one, else its `url` through the modules' `links`, else the Inbox
 * (the person stays). A route into a module the person may not use, or that is not installed, is `unavailable`. A tab is
 * navigated to, anything else is pushed on top.
 *
 * `can` is the person's capability check (`useCaps().can`). The registry is read here, when called, never at import time.
 */
export function openNotification(item: Pick<NotificationItem, 'id' | 'route' | 'url'>, can: (capability: string) => boolean): OpenOutcome {
  const registry = getRegistry();
  const result = resolveLink(
    { route: item.route ?? undefined, url: item.url ?? undefined, notification_id: String(item.id) },
    { resolveWebUrl: registry.resolveWebUrl, can },
  );
  if ('ignored' in result) return 'stayed';
  if ('fallback' in result) return 'unavailable';
  if (result.route === INBOX_ROUTE) return 'stayed';
  if (result.route.startsWith('/(tabs)/')) router.navigate(result.route as never);
  else router.push(result.route as never);
  return 'opened';
}
