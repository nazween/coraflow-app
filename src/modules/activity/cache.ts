/**
 * Changes to the cached activities: the optimistic edit of a create, an update, a delete or a move that waits in the outbox,
 * and putting things back when the server refuses it.
 *
 * The cache holds the API envelope. A month and today are plain queries (`{ data: Activity[], meta }`), the List tab is an
 * infinite query (`{ pages: [{ data: Activity[], meta }], pageParams }`) and an activity's detail is `{ data: Activity, meta }`.
 * Every function keeps those shapes and keeps a query's age, so a tap does not make a list look freshly fetched. Nothing here
 * logs, and nothing keeps a name beyond the cache itself.
 */
import type { QueryClient } from '@tanstack/react-query';

import { todayYmd } from '@/features/datetime';

import { ACTIVITY_LIST_ROOT, activityDetailKey } from './keys';
import { coversDay, firstDayOf, gridRange, lastDayOf } from './month';
import type { Activity } from './types';

interface RowsData {
  data: Activity[];
  meta?: Record<string, unknown>;
}
interface PagesData {
  pages: RowsData[];
  pageParams?: unknown[];
}
interface DetailData {
  data: Activity;
  meta?: Record<string, unknown>;
}

function isObject(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null;
}

function isRowsData(data: unknown): data is RowsData {
  return isObject(data) && Array.isArray(data.data);
}

function isPagesData(data: unknown): data is PagesData {
  return isObject(data) && Array.isArray(data.pages);
}

function isDetailData(data: unknown): data is DetailData {
  return isObject(data) && isObject(data.data) && !Array.isArray(data.data);
}

interface ListFilters {
  view?: string;
  month?: string;
  day?: string;
  scope?: string;
}

/** The view a list key stands for: `{view: 'month', month}`, `{view: 'today', day}`, `{scope}` or nothing. */
function filtersOf(queryKey: readonly unknown[]): ListFilters {
  const filters = queryKey[2];
  return isObject(filters) ? (filters as ListFilters) : {};
}

/**
 * Applies `change` to the rows of every cached list (months, today and the List tab's pages): it gets the rows of one query
 * and answers the rows to keep, or the same array when nothing changed. Queries it changes are written back with their age.
 */
function mapLists(client: QueryClient, change: (rows: Activity[], filters: ListFilters) => Activity[]): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...ACTIVITY_LIST_ROOT] })) {
    const data = query.state.data;
    const filters = filtersOf(query.queryKey);
    if (isRowsData(data)) {
      const rows = change(data.data, filters);
      if (rows !== data.data) client.setQueryData(query.queryKey, { ...data, data: rows }, { updatedAt: query.state.dataUpdatedAt });
    } else if (isPagesData(data)) {
      let touched = false;
      const pages = data.pages.map((page) => {
        if (!page || !Array.isArray(page.data)) return page;
        const rows = change(page.data, filters);
        if (rows === page.data) return page;
        touched = true;
        return { ...page, data: rows };
      });
      if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
    }
  }
}

/** The activity as the cache shows it now (the detail first, then any list), or undefined when it is not cached. */
export function findActivity(client: QueryClient, id: number): Activity | undefined {
  const detail = client.getQueryData(activityDetailKey(id));
  if (isDetailData(detail)) return detail.data;
  for (const [, data] of client.getQueriesData({ queryKey: [...ACTIVITY_LIST_ROOT] })) {
    const pages = isPagesData(data) ? data.pages : isRowsData(data) ? [data] : [];
    for (const page of pages) {
      const row = Array.isArray(page?.data) ? page.data.find((candidate) => candidate.id === id) : undefined;
      if (row) return row;
    }
  }
  return undefined;
}

/** What a cached copy becomes when the activity is written over it: the new values, and the count it already held. */
function merged(row: Activity, activity: Activity): Activity {
  return { ...row, ...activity };
}

/** Start order, which is the order the server sends a range in. */
function compareStart(a: Activity, b: Activity): number {
  return a.start_at < b.start_at ? -1 : a.start_at > b.start_at ? 1 : a.id - b.id;
}

/**
 * Writes an activity over every cached copy of it: in the lists, where it is changed in place (a month or today that no
 * longer shows one of its days drops it, and one that now does gets it), and in its detail. This is the one call for an
 * optimistic edit or move, for putting a refused change back, and for the server's own answer. `detail` makes the detail
 * entry when none is cached (the server's answer: the screen can open the activity at once).
 */
export function syncActivity(client: QueryClient, activity: Activity, { detail = false }: { detail?: boolean } = {}): void {
  mapLists(client, (rows, filters) => {
    const has = rows.some((row) => row.id === activity.id);
    if (filters.view === 'month' || filters.view === 'today') {
      const belongs = belongsTo(activity, filters);
      if (has && !belongs) return rows.filter((row) => row.id !== activity.id);
      if (has) return rows.map((row) => (row.id === activity.id ? merged(row, activity) : row));
      return belongs ? [...rows, activity].sort(compareStart) : rows;
    }
    return has ? rows.map((row) => (row.id === activity.id ? merged(row, activity) : row)) : rows;
  });
  const key = activityDetailKey(activity.id);
  const cached = client.getQueryCache().find({ queryKey: [...key], exact: true });
  const data = cached?.state.data;
  if (cached && isDetailData(data)) {
    client.setQueryData(key, { ...data, data: merged(data.data, activity) }, { updatedAt: cached.state.dataUpdatedAt });
  } else if (detail) {
    client.setQueryData(key, { data: activity, meta: {} });
  }
}

/** Takes the activity out of every cached list. The detail is left as it is (the screen is leaving it). */
export function removeActivity(client: QueryClient, id: number): Activity | undefined {
  let removed: Activity | undefined;
  mapLists(client, (rows) => {
    const gone = rows.find((row) => row.id === id);
    if (!gone) return rows;
    removed ??= gone;
    return rows.filter((row) => row.id !== id);
  });
  return removed;
}

/** True when a list of this view would show the activity: a month grid that overlaps its days, or a day's list when it covers that day. */
function belongsTo(activity: Activity, filters: ListFilters): boolean {
  if (filters.view === 'month' && typeof filters.month === 'string') {
    const range = gridRange(filters.month);
    if (!range) return false;
    const first = firstDayOf(activity);
    return first !== '' && first <= range.to && lastDayOf(activity) >= range.from;
  }
  if (filters.view === 'today') return coversDay(activity, typeof filters.day === 'string' ? filters.day : todayYmd());
  return false;
}

/**
 * The lowest id in the cached lists, or 0 when no list holds a temporary row (negative id). The cache is kept on the phone
 * across restarts, so a new temporary id goes below this one and never lands on a row that still waits from before.
 */
export function lowestCachedId(client: QueryClient): number {
  let lowest = 0;
  for (const [, data] of client.getQueriesData({ queryKey: [...ACTIVITY_LIST_ROOT] })) {
    const pages = isPagesData(data) ? data.pages : isRowsData(data) ? [data] : [];
    for (const page of pages) {
      if (!Array.isArray(page?.data)) continue;
      for (const row of page.data) if (row.id < lowest) lowest = row.id;
    }
  }
  return lowest;
}

/** Takes every temporary row (a create that was not answered yet, negative id) out of the cached lists. */
export function removeTemporary(client: QueryClient): void {
  mapLists(client, (rows) => (rows.some((row) => row.id < 0) ? rows.filter((row) => row.id >= 0) : rows));
}
