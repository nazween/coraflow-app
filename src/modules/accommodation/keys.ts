import type { QueryKey } from '@tanstack/react-query';

import { keys } from '@/lib/query';

/** The query keys of the Accommodation module. Every key starts with the module id (plan section 9.4). */
export const accommodationKeys = keys('accommodation');

/** The one cached read of the module: every block, room, occupant and photo in a single answer. */
export function overviewKey() {
  return accommodationKeys.custom('overview');
}

/**
 * What a change to a room makes stale: the overview. A notice from another phone refreshes it (a mounted screen reads it again
 * in the background), and the screen uses the same list after a move, when the room the person left is out of date.
 *
 * Home and the Inbox are not touched: the manager's change reaches the occupants through the My Room module, and a manager's own
 * Home numbers do not depend on who lives where.
 */
export function overviewNoticeKeys(): QueryKey[] {
  return [[...overviewKey()]];
}
