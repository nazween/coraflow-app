import type { QueryKey } from '@tanstack/react-query';

import { todayYmd } from '@/features/datetime';
import { defaultNoticeKeys, type ChangeNotice } from '@/lib/modules';
import { keys, type DetailId, type ModuleQueryKey } from '@/lib/query';

import { monthOf } from './month';
import type { ActivityScope } from './types';

export const ACTIVITY_MODULE = 'activity';

/**
 * The query keys of the activity module. Every key starts with `activity` (plan section 9.4):
 *
 *   ['activity', 'list', {view: 'month', month: '2026-11'}]   what the grid of one month shows (its 42 days), cached per month
 *   ['activity', 'list', {view: 'today', day: '2026-11-22'}]  what is on today (the day is in the key)
 *   ['activity', 'list', {scope: 'upcoming' | 'past'}]        the List tab (cursor paged)
 *   ['activity', 'detail', id]                                one activity
 *
 * Every list is under `['activity', 'list']`, so the default notice keys reach all of them at once. Part 2 (import and
 * attendance) keeps its queries under `['activity', 'detail', id, ...]`, so a notice about an activity reaches them too.
 */
export const activityKeys = keys(ACTIVITY_MODULE);

/** Matches every list of activities: the months, today and the two scopes. */
export const ACTIVITY_LIST_ROOT = activityKeys.list();

/** The grid of a month. `month` is any day of it or `YYYY-MM`. */
export function monthKey(month: string): ModuleQueryKey {
  return activityKeys.list({ view: 'month', month: monthOf(month) || month });
}

/**
 * What is on a day, today by default. The day is part of the key: the cache is kept on the phone for a day, so a phone that
 * is offline the next morning must not show yesterday's list under today's heading.
 */
export function todayKey(day: string = todayYmd()): ModuleQueryKey {
  return activityKeys.list({ view: 'today', day });
}

/** The List tab: upcoming or past. */
export function scopeKey(scope: ActivityScope): ModuleQueryKey {
  return activityKeys.list({ scope });
}

export function activityDetailKey(id: DetailId): ModuleQueryKey {
  return activityKeys.detail(id);
}

/** Home's summary: it counts today's activities. */
export const HOME_SUMMARY_ROOT: ModuleQueryKey = ['home', 'summary'];

/** The Feed list: an activity card is read from the activity row, so a notice has to refresh it (wave-A.md 2.5). */
export const FEED_LIST_ROOT: ModuleQueryKey = ['feed', 'list'];

/**
 * A notice about an activity (`activity`: created, updated, deleted, moved, imported; `attendance`: changed) makes the lists
 * and the activity stale, which is the default, and Home's summary with them, because Home counts today's activities. The
 * Feed list follows too. Nothing here waits on a person, so the Inbox counts are left alone.
 */
export function activityNoticeKeys(notice: ChangeNotice): QueryKey[] {
  return [...defaultNoticeKeys(notice), [...HOME_SUMMARY_ROOT], [...FEED_LIST_ROOT]];
}

/** What a write of this module leaves stale once the server has answered. */
export function afterWriteKeys(id?: DetailId): QueryKey[] {
  return [
    [...ACTIVITY_LIST_ROOT],
    id === undefined ? [...activityKeys.custom('detail')] : [...activityDetailKey(id)],
    [...HOME_SUMMARY_ROOT],
    [...FEED_LIST_ROOT],
  ];
}
