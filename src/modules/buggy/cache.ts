/**
 * Changes to the cached requests: the optimistic edits of a write that waits in the outbox, putting things back when the server
 * refuses it, and reading what the phone already knows.
 *
 * The cache holds the API envelope. A list is an infinite query (`{ pages: [{ data: BuggyRequest[], meta }], pageParams }`); the
 * department's open request and the Inbox section's rows are plain queries over the same rows (`{ data: BuggyRequest[], meta }`); a
 * detail is `{ data: BuggyRequest, meta }`. Every function keeps those shapes and keeps a query's age, so a tap does not make a
 * list look freshly fetched. Nothing here logs.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { BUGGY_LIST_ROOT, inboxRequestsKey, openRequestKey, requestDetailKey, requestListKey } from './keys';
import type { BuggyRequest } from './types';

interface ListPage {
  data: BuggyRequest[];
  meta?: Record<string, unknown>;
}
interface InfiniteList {
  pages: ListPage[];
  pageParams?: unknown[];
}
interface Envelope<T> {
  data: T;
  meta?: Record<string, unknown>;
}

/** Cached queries as they were: where a refused write puts them back. */
export type Captured = [QueryKey, unknown][];

function isInfiniteList(data: unknown): data is InfiniteList {
  return typeof data === 'object' && data !== null && Array.isArray((data as InfiniteList).pages);
}

function isRows(data: unknown): data is Envelope<BuggyRequest[]> {
  return typeof data === 'object' && data !== null && Array.isArray((data as Envelope<unknown>).data);
}

function isDetail(data: unknown): data is Envelope<BuggyRequest> {
  const inner = typeof data === 'object' && data !== null ? (data as Envelope<unknown>).data : undefined;
  return typeof inner === 'object' && inner !== null && !Array.isArray(inner);
}

/** Every query that holds rows of requests: the lists of every status, the department's open request and the Inbox rows. */
function rowQueries(client: QueryClient) {
  const cache = client.getQueryCache();
  return [BUGGY_LIST_ROOT, openRequestKey(), inboxRequestsKey()].flatMap((root) => cache.findAll({ queryKey: [...root] }));
}

/** Every query that holds rows, and the detail of `id` when it is asked for, exactly as they are now. */
export function capture(client: QueryClient, id?: number): Captured {
  const captured: Captured = rowQueries(client).map((query) => [query.queryKey, query.state.data]);
  if (id !== undefined) {
    const detail = client.getQueryData(requestDetailKey(id));
    if (detail !== undefined) captured.push([requestDetailKey(id), detail]);
  }
  return captured;
}

/** Puts captured queries back. */
export function restore(client: QueryClient, captured: Captured): void {
  for (const [key, data] of captured) client.setQueryData(key, data);
}

function mapRows(client: QueryClient, change: (rows: BuggyRequest[]) => BuggyRequest[]): void {
  for (const query of rowQueries(client)) {
    const data = query.state.data;
    const options = { updatedAt: query.state.dataUpdatedAt };
    if (isInfiniteList(data)) {
      let touched = false;
      const pages = data.pages.map((page) => {
        if (!page || !Array.isArray(page.data)) return page;
        const rows = change(page.data);
        if (rows !== page.data) touched = true;
        return rows === page.data ? page : { ...page, data: rows };
      });
      if (touched) client.setQueryData(query.queryKey, { ...data, pages }, options);
    } else if (isRows(data)) {
      const rows = change(data.data);
      if (rows !== data.data) client.setQueryData(query.queryKey, { ...data, data: rows }, options);
    }
  }
}

/** Changes the fields of a request in every list and in its detail. */
export function patchRequest(client: QueryClient, id: number, changes: Partial<BuggyRequest>): void {
  mapRows(client, (rows) => (rows.some((row) => row.id === id) ? rows.map((row) => (row.id === id ? { ...row, ...changes } : row)) : rows));
  const query = client.getQueryCache().find({ queryKey: requestDetailKey(id), exact: true });
  const data = query?.state.data;
  if (query && isDetail(data)) {
    client.setQueryData(query.queryKey, { ...data, data: { ...data.data, ...changes } }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** A request as a list row holds it: the people it can be assigned to belong to the detail only. */
function rowOf(request: BuggyRequest): BuggyRequest {
  if (request.assignees === undefined) return request;
  const { assignees, ...row } = request;
  void assignees;
  return row;
}

/**
 * Puts a request the server answered into its detail and over its row in every list. The answer of a write has no `assignees`
 * (only a read of the detail does), so the people the detail already knew are kept.
 */
export function putRequest(client: QueryClient, request: BuggyRequest): void {
  mapRows(client, (rows) => (rows.some((row) => row.id === request.id) ? rows.map((row) => (row.id === request.id ? rowOf(request) : row)) : rows));
  const known = client.getQueryData(requestDetailKey(request.id));
  const assignees = request.assignees ?? (isDetail(known) ? known.data.assignees : undefined);
  client.setQueryData(requestDetailKey(request.id), { data: assignees ? { ...request, assignees } : request, meta: {} });
}

/** A request found in a list the person has already loaded, so a detail can open at once with what the row knew. */
export function findInLists(client: QueryClient, id: number): BuggyRequest | undefined {
  for (const query of rowQueries(client)) {
    const data = query.state.data;
    const pages: { data?: unknown }[] = isInfiniteList(data) ? data.pages : isRows(data) ? [data] : [];
    for (const page of pages) {
      const found = Array.isArray(page?.data) ? (page.data as BuggyRequest[]).find((row) => row.id === id) : undefined;
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * The rows of the first page of the cached "All" list, exactly as cached (the same array until the list is fetched again), or
 * undefined before that list was read.
 */
export function allListFirstPage(client: QueryClient): BuggyRequest[] | undefined {
  const data = client.getQueryData(requestListKey('all'));
  const rows = isInfiniteList(data) ? data.pages[0]?.data : undefined;
  return Array.isArray(rows) ? rows : undefined;
}

/**
 * The `meta.counts` of the freshest list the phone holds, exactly as it is cached (the same object until a list is fetched
 * again), or null. The numbers do not depend on the status filter, so any list will do.
 */
export function latestCountsRaw(client: QueryClient): unknown {
  let best: { raw: unknown; at: number } | null = null;
  for (const query of client.getQueryCache().findAll({ queryKey: [...BUGGY_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isInfiniteList(data)) continue;
    const raw = data.pages[0]?.meta?.counts;
    if (raw === undefined || raw === null) continue;
    if (best === null || query.state.dataUpdatedAt >= best.at) best = { raw, at: query.state.dataUpdatedAt };
  }
  return best === null ? null : best.raw;
}
