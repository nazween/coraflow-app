import type { QueryKey } from '@tanstack/react-query';

import { keys, type DetailId, type ModuleQueryKey } from '@/lib/query';

import { monthOf } from './month';

export const CALENDAR_MODULE = 'calendar';

/**
 * The query keys of the calendar module. Every key starts with `calendar` (plan section 9.4):
 *
 *   ['calendar', 'list', {view: 'month', month: '2026-11'}]   what the grid of one month shows (its 42 days), cached per month
 *   ['calendar', 'list', {view: 'around'}]                    the server's default range (last month to next month), read only
 *                                                             when an entry has to be found that no month holds yet (a link)
 *
 * The server has no read of one entry, so there is no detail key: an entry is found in the months the phone already holds.
 * Every list is under `['calendar', 'list']`, so the default notice keys reach all of them at once.
 */
export const calendarKeys = keys(CALENDAR_MODULE);

/** Matches every list of entries: the months and the default range. */
export const CALENDAR_LIST_ROOT = calendarKeys.list();

/** The grid of a month. `month` is any day of it or `YYYY-MM`. */
export function monthKey(month: string): ModuleQueryKey {
  return calendarKeys.list({ view: 'month', month: monthOf(month) || month });
}

/** The server's default range, read when an entry is not in any month the phone holds. */
export function aroundKey(): ModuleQueryKey {
  return calendarKeys.list({ view: 'around' });
}

/** What a write of this module leaves stale once the server has answered: every list. */
export function afterWriteKeys(id?: DetailId): QueryKey[] {
  return id === undefined ? [[...CALENDAR_LIST_ROOT]] : [[...CALENDAR_LIST_ROOT], [...calendarKeys.detail(id)]];
}
