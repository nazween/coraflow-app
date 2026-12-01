import type { QueryKey } from '@tanstack/react-query';

import { defaultNoticeKeys, type ChangeNotice } from '@/lib/modules';
import { canonicalId, keys, type DetailId, type ModuleQueryKey } from '@/lib/query';

import type { TripScope } from './types';

/**
 * The query keys of the trip module. Every key starts with `trip` (plan section 9.4):
 *
 *   ['trip', 'list', {scope}]                  a list of trips ("upcoming" here; "manage", "history" and "security" in part 2)
 *   ['trip', 'detail', id]                     one trip with the people on it
 *   ['trip', 'detail', id, 'participants']     the names on a trip
 *
 * The participants key is under the trip's own detail key on purpose: a notice or a write that marks the detail stale marks the
 * names stale too (a key matches by prefix).
 */
export const tripKeys = keys('trip');

/** Matches every list of trips, whatever the scope. */
export const TRIP_LIST_ROOT = tripKeys.list();

export function tripListKey(scope: TripScope): ModuleQueryKey {
  return tripKeys.list({ scope });
}

export function tripDetailKey(id: DetailId): ModuleQueryKey {
  return tripKeys.detail(id);
}

export function participantsKey(id: DetailId): ModuleQueryKey {
  return tripKeys.custom('detail', canonicalId(id), 'participants');
}

/** Home's summary: it shows the next trips. */
export const HOME_SUMMARY_ROOT: ModuleQueryKey = ['home', 'summary'];
/** The Feed list: trip cards are filtered live from the trip rows (wave A plan 2.5). */
export const FEED_LIST_ROOT: ModuleQueryKey = ['feed', 'list'];

/**
 * A notice about a trip (`trip`: created, updated, deleted, joined, left, participants_changed, roll_call, departed, returned)
 * makes the lists and the trip itself stale, which is the default; it also makes Home's summary stale (Home shows upcoming
 * trips) and the Feed list (its trip cards follow the trip's status, seats and people). Nothing here waits on a person, so the
 * Inbox counts are left alone.
 */
export function tripNoticeKeys(notice: ChangeNotice): QueryKey[] {
  return [...defaultNoticeKeys(notice), [...HOME_SUMMARY_ROOT], [...FEED_LIST_ROOT]];
}

/** What a write of this module leaves stale once the server has answered. */
export function afterWriteKeys(id?: DetailId): QueryKey[] {
  return [
    [...TRIP_LIST_ROOT],
    id === undefined ? [...tripKeys.custom('detail')] : [...tripDetailKey(id)],
    [...HOME_SUMMARY_ROOT],
    [...FEED_LIST_ROOT],
  ];
}
