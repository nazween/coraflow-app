import { router } from 'expo-router';

import { routeOf } from '../api';

/** Where the bell goes: the Inbox tab (approvals, tasks and notifications under one badge). */
export const INBOX_TAB_ROUTE = '/(tabs)/inbox';

/** The module that owns the security screen; the "Sign in faster" card is drawn only while it is installed. */
export const PROFILE_MODULE = 'profile';

/** The security screen the "Sign in faster" card opens, on the method it suggests. */
export function securityRoute(method: 'pin' | 'passkey'): string {
  return `/m/profile/security?setup=${method}`;
}

/**
 * Opens a route the server named. It is checked first (`normalizeAppRoute`: only "/m/<module>/..." and the tabs pass), so
 * a wrong string from the server goes nowhere instead of to an unknown screen. A tab is navigated to (it is already
 * mounted), any other screen is pushed on top. Answers false when the route was not usable.
 */
export function openRoute(route: string | null | undefined): boolean {
  const safe = routeOf(route);
  if (safe === null) return false;
  if (safe.startsWith('/(tabs)/')) router.navigate(safe as never);
  else router.push(safe as never);
  return true;
}
