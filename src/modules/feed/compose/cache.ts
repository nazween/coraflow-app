/**
 * Changes to the cached feed that the Feed actions make: a new post at the top, an edited text, a post taken out and put
 * back. They work on every cached list page and every cached post (`['feed','list']` and `['feed','detail',id]`), keep each
 * query's age (so a change does not make the list look freshly read) and write a query only when something in it changed.
 */
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import type { ApiPage } from '@/lib/query';

import { FEED_LIST_ROOT } from '../keys';
import { patchCachedItems } from '../reactions';
import type { FeedItem, FeedPageMeta } from '../types';

type ListData = InfiniteData<ApiPage<FeedItem[], FeedPageMeta>, string | undefined>;

function isList(data: unknown): data is ListData {
  return typeof data === 'object' && data !== null && Array.isArray((data as ListData).pages);
}

function rowsOf(page: unknown): FeedItem[] | null {
  const rows = (page as ApiPage<FeedItem[], FeedPageMeta> | undefined)?.data;
  return Array.isArray(rows) ? rows : null;
}

/** True for the entry of staff post `postId`: its key is `post_<id>` and it carries that id. */
export function isPostEntry(item: FeedItem, postId: number): boolean {
  return item.post_id === postId && item.key === `post_${postId}`;
}

/**
 * Puts a new entry at the top of the first page of every cached list: below the pinned entries, which the server keeps on
 * top, and above everything else. An entry that is already in the list is left alone. A list with no page loaded is skipped.
 */
export function insertAtTop(client: QueryClient, item: FeedItem): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...FEED_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isList(data) || data.pages.length === 0) continue;
    if (data.pages.some((page) => rowsOf(page)?.some((row) => row.key === item.key))) continue;
    const first = rowsOf(data.pages[0]);
    if (first === null) continue;
    const firstFree = first.findIndex((row) => !row.is_pinned);
    const at = firstFree === -1 ? first.length : firstFree;
    const pages = [{ ...data.pages[0], data: [...first.slice(0, at), item, ...first.slice(at)] }, ...data.pages.slice(1)];
    client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** Sets the text of staff post `postId` in every cached copy (null: a post that has no text). */
export function setPostText(client: QueryClient, postId: number, text: string | null): void {
  patchCachedItems(client, (item) => (isPostEntry(item, postId) && item.text !== text ? { ...item, text } : item));
}

/** What the cache shows as the text of staff post `postId` right now, from the first copy found; undefined when it is not cached. */
export function cachedPostText(client: QueryClient, postId: number): string | null | undefined {
  let found: string | null | undefined;
  patchCachedItems(client, (item) => {
    if (found === undefined && isPostEntry(item, postId)) found = item.text;
    return item;
  });
  return found;
}

/** Writes the server's own copy of an entry over every cached copy of it (its hearts are the caller's to lay over). */
export function replaceEntry(client: QueryClient, next: FeedItem): void {
  patchCachedItems(client, (item) => (item.key === next.key ? next : item));
}

/** Where a removed entry sat, so it can be put back. */
export interface RemovedRow {
  queryKey: readonly unknown[];
  pageIndex: number;
  rowIndex: number;
  item: FeedItem;
}

/**
 * Takes staff post `postId` out of every cached list page (the card collapses at once) and answers where each copy sat. The
 * cached post itself stays: the screen that shows it is leaving.
 */
export function removePostRows(client: QueryClient, postId: number): RemovedRow[] {
  const removed: RemovedRow[] = [];
  for (const query of client.getQueryCache().findAll({ queryKey: [...FEED_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isList(data)) continue;
    let touched = false;
    const pages = data.pages.map((page, pageIndex) => {
      const rows = rowsOf(page);
      if (rows === null || !rows.some((row) => isPostEntry(row, postId))) return page;
      touched = true;
      const kept: FeedItem[] = [];
      rows.forEach((row, rowIndex) => {
        if (isPostEntry(row, postId)) removed.push({ queryKey: query.queryKey, pageIndex, rowIndex, item: row });
        else kept.push(row);
      });
      return { ...page, data: kept };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
  return removed;
}

/**
 * Puts removed entries back where they were. A page that is gone (the list was read again meanwhile) cannot take its entry
 * back: the answer says so, and the caller reads the list again, which brings the entry back from the server.
 */
export function restoreRows(client: QueryClient, removed: readonly RemovedRow[]): { restored: number; missed: number } {
  let restored = 0;
  let missed = 0;
  for (const row of removed) {
    const data = client.getQueryData(row.queryKey);
    const page = isList(data) ? data.pages[row.pageIndex] : undefined;
    const rows = rowsOf(page);
    if (!isList(data) || rows === null) {
      missed += 1;
      continue;
    }
    if (data.pages.some((candidate) => rowsOf(candidate)?.some((entry) => entry.key === row.item.key))) continue;
    const at = Math.min(row.rowIndex, rows.length);
    const pages = data.pages.map((candidate, index) =>
      index === row.pageIndex ? { ...candidate, data: [...rows.slice(0, at), row.item, ...rows.slice(at)] } : candidate,
    );
    client.setQueryData(row.queryKey, { ...data, pages }, { updatedAt: client.getQueryState(row.queryKey)?.dataUpdatedAt });
    restored += 1;
  }
  return { restored, missed };
}

/**
 * Takes staff post `postId` out of every cached list page again, without keeping where it sat. The overlay of a delete that
 * is still on its way uses it when a read of the list brings the post back.
 */
export function dropPostRows(client: QueryClient, postId: number): boolean {
  return removePostRows(client, postId).length > 0;
}
