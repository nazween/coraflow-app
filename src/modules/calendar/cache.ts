/**
 * Changes to the cached calendar entries: the optimistic edit of a create, an update or a delete that waits in the outbox, and
 * putting things back when the server refuses it.
 *
 * The cache holds the API envelope. A month is a plain query (`{ data: CalendarEntry[], meta }`), and so is the default range.
 * Every function keeps that shape and keeps a query's age, so a tap does not make a list look freshly fetched. Nothing here
 * logs, and nothing keeps a name beyond the cache itself.
 */
import type { QueryClient } from '@tanstack/react-query';

import { CALENDAR_LIST_ROOT } from './keys';
import { firstDayOf, gridRange, lastDayOf } from './month';
import type { CalendarEntry } from './types';

interface RowsData {
  data: CalendarEntry[];
  meta?: Record<string, unknown>;
}

function isRowsData(data: unknown): data is RowsData {
  return typeof data === 'object' && data !== null && Array.isArray((data as { data?: unknown }).data);
}

/** The view a list key stands for: `{view: 'month', month}` or `{view: 'around'}`. */
function filtersOf(queryKey: readonly unknown[]): { view?: string; month?: string } {
  const filters = queryKey[2];
  return typeof filters === 'object' && filters !== null ? (filters as { view?: string; month?: string }) : {};
}

/**
 * Applies `change` to the rows of every cached list: it gets the rows of one query and answers the rows to keep, or the same
 * array when nothing changed. Queries it changes are written back with their age.
 */
function mapLists(client: QueryClient, change: (rows: CalendarEntry[], filters: ReturnType<typeof filtersOf>) => CalendarEntry[]): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...CALENDAR_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isRowsData(data)) continue;
    const rows = change(data.data, filtersOf(query.queryKey));
    if (rows !== data.data) client.setQueryData(query.queryKey, { ...data, data: rows }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** The entry as the cache shows it now, or undefined when no month the phone holds has it. */
export function findEntry(client: QueryClient, id: number): CalendarEntry | undefined {
  for (const [, data] of client.getQueriesData({ queryKey: [...CALENDAR_LIST_ROOT] })) {
    const row = isRowsData(data) ? data.data.find((candidate) => candidate.id === id) : undefined;
    if (row) return row;
  }
  return undefined;
}

/** Start order, which is the order the server sends a range in. */
function compareStart(a: CalendarEntry, b: CalendarEntry): number {
  return a.starts_at < b.starts_at ? -1 : a.starts_at > b.starts_at ? 1 : a.id - b.id;
}

/** True when the grid of this month would show the entry: it overlaps one of the 42 days. */
function belongsToMonth(entry: CalendarEntry, month: string): boolean {
  const range = gridRange(month);
  if (!range) return false;
  const first = firstDayOf(entry);
  return first !== '' && first <= range.to && lastDayOf(entry) >= range.from;
}

/**
 * Writes an entry over every cached copy of it: a month that has it changes it in place (or drops it when it no longer reaches
 * one of the month's days), and a month that now reaches it gets it. This is the one call for an optimistic add or edit, for
 * putting a refused change back, and for the server's own answer.
 */
export function syncEntry(client: QueryClient, entry: CalendarEntry): void {
  mapLists(client, (rows, filters) => {
    const has = rows.some((row) => row.id === entry.id);
    if (filters.view === 'month' && typeof filters.month === 'string') {
      const belongs = belongsToMonth(entry, filters.month);
      if (has && !belongs) return rows.filter((row) => row.id !== entry.id);
      if (has) return rows.map((row) => (row.id === entry.id ? { ...row, ...entry } : row));
      return belongs ? [...rows, entry].sort(compareStart) : rows;
    }
    return has ? rows.map((row) => (row.id === entry.id ? { ...row, ...entry } : row)) : rows;
  });
}

/** Takes the entry out of every cached list and answers it, or undefined when no list had it. */
export function removeEntry(client: QueryClient, id: number): CalendarEntry | undefined {
  let removed: CalendarEntry | undefined;
  mapLists(client, (rows) => {
    const gone = rows.find((row) => row.id === id);
    if (!gone) return rows;
    removed ??= gone;
    return rows.filter((row) => row.id !== id);
  });
  return removed;
}

/**
 * The lowest id in any cached list, or 0 when none is below 0. Temporary rows (negative ids) are kept on the phone across a
 * restart, so a new temporary id must go below this one.
 */
export function lowestCachedId(client: QueryClient): number {
  let lowest = 0;
  for (const [, data] of client.getQueriesData({ queryKey: [...CALENDAR_LIST_ROOT] })) {
    if (!isRowsData(data)) continue;
    for (const row of data.data) if (typeof row?.id === 'number' && row.id < lowest) lowest = row.id;
  }
  return lowest;
}

/** Takes every temporary row (an add that was not answered yet, negative id) out of the cached lists. */
export function removeTemporary(client: QueryClient): void {
  mapLists(client, (rows) => (rows.some((row) => row.id < 0) ? rows.filter((row) => row.id >= 0) : rows));
}
