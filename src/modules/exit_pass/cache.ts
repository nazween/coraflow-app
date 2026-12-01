/**
 * Changes to the cached passes: the optimistic edits of a write that waits in the outbox, and putting things back when the
 * server refuses it.
 *
 * The cache holds the API envelope. A list is an infinite query (`{ pages: [{ data: ExitPass[], meta }], pageParams }`), a detail
 * is `{ data: ExitPass, meta }`. Every function keeps those shapes and keeps a query's age, so a tap does not make a list look
 * freshly fetched. Nothing here logs.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { EXIT_PASS_LIST_ROOT, passDetailKey } from './keys';
import type { ExitPass } from './types';

interface ListPage {
  data: ExitPass[];
  meta?: Record<string, unknown>;
}
interface ListData {
  pages: ListPage[];
  pageParams?: unknown[];
}
interface DetailData {
  data: ExitPass;
  meta?: Record<string, unknown>;
}

/** Cached queries as they were: where a refused write puts them back. */
export type Captured = [QueryKey, unknown][];

function isListData(data: unknown): data is ListData {
  return typeof data === 'object' && data !== null && Array.isArray((data as ListData).pages);
}

function isDetailData(data: unknown): data is DetailData {
  return typeof data === 'object' && data !== null && typeof (data as DetailData).data === 'object' && (data as DetailData).data !== null;
}

/** Every list of passes in the cache, and the detail of `id` when it is asked for, exactly as they are now. */
export function capture(client: QueryClient, id?: number): Captured {
  const captured: Captured = client.getQueriesData({ queryKey: EXIT_PASS_LIST_ROOT }).map(([key, data]) => [key, data]);
  if (id !== undefined) {
    const detail = client.getQueryData(passDetailKey(id));
    if (detail !== undefined) captured.push([passDetailKey(id), detail]);
  }
  return captured;
}

/** Puts captured queries back. A query that was taken out of the cache is made again with its old answer. */
export function restore(client: QueryClient, captured: Captured): void {
  for (const [key, data] of captured) client.setQueryData(key, data);
}

function mapLists(client: QueryClient, change: (rows: ExitPass[]) => ExitPass[]): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...EXIT_PASS_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    let touched = false;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data)) return page;
      const rows = change(page.data);
      if (rows !== page.data) touched = true;
      return rows === page.data ? page : { ...page, data: rows };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** The pass leaves every list (a withdrawn pass). Its detail stays until the server has answered, so a screen that is still open never refetches a pass that is going away. */
export function removePass(client: QueryClient, id: number): void {
  mapLists(client, (rows) => (rows.some((row) => row.id === id) ? rows.filter((row) => row.id !== id) : rows));
}

/** Changes the fields of a pass in every list and in its detail. */
export function patchPass(client: QueryClient, id: number, changes: Partial<ExitPass>): void {
  mapLists(client, (rows) => (rows.some((row) => row.id === id) ? rows.map((row) => (row.id === id ? { ...row, ...changes } : row)) : rows));
  const query = client.getQueryCache().find({ queryKey: passDetailKey(id), exact: true });
  const data = query?.state.data;
  if (query && isDetailData(data)) {
    client.setQueryData(query.queryKey, { ...data, data: { ...data.data, ...changes } }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** Puts a pass the server answered into its detail and over its row in every list. */
export function putPass(client: QueryClient, pass: ExitPass): void {
  mapLists(client, (rows) => (rows.some((row) => row.id === pass.id) ? rows.map((row) => (row.id === pass.id ? pass : row)) : rows));
  client.setQueryData(passDetailKey(pass.id), { data: pass, meta: {} });
}

/** A pass made by this person goes to the top of their own list ("mine"), unless it is already there. */
export function prependMine(client: QueryClient, pass: ExitPass): void {
  const isMine = (key: QueryKey) => (key[2] as { scope?: string } | undefined)?.scope === 'mine';
  for (const query of client.getQueryCache().findAll({ queryKey: [...EXIT_PASS_LIST_ROOT] })) {
    if (!isMine(query.queryKey)) continue;
    const data = query.state.data;
    if (!isListData(data) || data.pages.length === 0) continue;
    if (data.pages.some((page) => Array.isArray(page?.data) && page.data.some((row) => row.id === pass.id))) continue;
    const [first, ...rest] = data.pages;
    client.setQueryData(
      query.queryKey,
      { ...data, pages: [{ ...first, data: [pass, ...(Array.isArray(first?.data) ? first.data : [])] }, ...rest] },
      { updatedAt: query.state.dataUpdatedAt },
    );
  }
}

/** A pass found in a list the person has already loaded, so a detail can open at once with what the row knew. */
export function findInLists(client: QueryClient, id: number): ExitPass | undefined {
  for (const [, data] of client.getQueriesData({ queryKey: EXIT_PASS_LIST_ROOT })) {
    if (!isListData(data)) continue;
    for (const page of data.pages) {
      const found = Array.isArray(page?.data) ? page.data.find((row) => row.id === id) : undefined;
      if (found) return found;
    }
  }
  return undefined;
}
