import { router } from 'expo-router';

import { moduleOfRoute, normalizeAppRoute } from '@/lib/links';

import type { FeedLink } from './types';

/** The Feed tab: where "back" goes from a post that was opened by a link or a push and has nothing behind it. */
export const FEED_TAB_ROUTE = '/(tabs)/feed';

/** The post screen of a staff post. `id` is digits. */
export function postRoute(id: number | string): string {
  return `/m/feed/post/${id}`;
}

/**
 * The route a card's link row opens, or null when there is none to open: the server named a module that is not installed
 * in this build (the row is hidden, as for any server-named route), or a route that is not one the app opens, or a route
 * that belongs to another module than the one the card says (a link is only followed inside the module it names).
 */
export function linkRouteOf(link: FeedLink | null, hasModule: (module: string) => boolean): string | null {
  if (link === null || !hasModule(link.module)) return null;
  const route = normalizeAppRoute(link.route);
  return route !== null && moduleOfRoute(route) === link.module ? route : null;
}

/** Opens a route that `linkRouteOf` approved. */
export function openFeedRoute(route: string): void {
  router.push(route as never);
}

/** Back one screen, or to the Feed tab when the post was the first screen (a link or a push opened it). */
export function leavePost(): void {
  let canGoBack = false;
  try {
    canGoBack = router.canGoBack();
  } catch {
    canGoBack = false;
  }
  if (canGoBack) router.back();
  else router.replace(FEED_TAB_ROUTE as never);
}
