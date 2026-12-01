import type { QueryKey } from '@tanstack/react-query';

import { defaultNoticeKeys, type ChangeNotice } from '@/lib/modules';
import { canonicalId, keys, type DetailId, type ModuleQueryKey } from '@/lib/query';

import type { EventScope } from './types';

/**
 * The query keys of the event module. Every key starts with `event` (plan section 9.4):
 *
 *   ['event', 'list', {scope}]                  a list of events ("upcoming" and "history" here; "manage" in part 2)
 *   ['event', 'detail', id]                     one event, with its teams when it is a team event
 *   ['event', 'detail', id, 'teams']            the team cards of an event
 *   ['event', 'detail', id, 'participants']     who is on an event
 *
 * The teams and the participants are under the event's own detail key on purpose: a notice or a write that marks the detail
 * stale marks them stale too (a key matches by prefix).
 */
export const eventKeys = keys('event');

/** Matches every list of events, whatever the scope. */
export const EVENT_LIST_ROOT = eventKeys.list();

export function eventListKey(scope: EventScope): ModuleQueryKey {
  return eventKeys.list({ scope });
}

export function eventDetailKey(id: DetailId): ModuleQueryKey {
  return eventKeys.detail(id);
}

export function teamsKey(id: DetailId): ModuleQueryKey {
  return eventKeys.custom('detail', canonicalId(id), 'teams');
}

export function participantsKey(id: DetailId): ModuleQueryKey {
  return eventKeys.custom('detail', canonicalId(id), 'participants');
}

/** Home's summary: it shows the next events. */
export const HOME_SUMMARY_ROOT: ModuleQueryKey = ['home', 'summary'];

/** The Feed list: an event card is filtered from the event row, so a notice has to refresh it (wave-A.md 2.5). */
export const FEED_LIST_ROOT: ModuleQueryKey = ['feed', 'list'];

/**
 * A notice about an event (`event`: created, updated, deleted, capacity_changed, joined, left, team_joined) makes the lists and
 * the event itself stale, which is the default; it also makes Home's summary stale (Home shows the next events) and the Feed
 * list. Nothing here waits on a person, so the Inbox counts are left alone.
 */
export function eventNoticeKeys(notice: ChangeNotice): QueryKey[] {
  return [...defaultNoticeKeys(notice), [...HOME_SUMMARY_ROOT], [...FEED_LIST_ROOT]];
}

/** What a write of this module leaves stale once the server has answered. */
export function afterWriteKeys(id?: DetailId): QueryKey[] {
  return [
    [...EVENT_LIST_ROOT],
    id === undefined ? [...eventKeys.custom('detail')] : [...eventDetailKey(id)],
    [...HOME_SUMMARY_ROOT],
    [...FEED_LIST_ROOT],
  ];
}
