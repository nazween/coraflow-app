/**
 * The queries of the Reviews module, one hook per answer, and what happens to the cache after a write.
 *
 * Each hook reads through `api.ts`, so the cache only ever holds answers that passed `schemas.ts`. The keys are in
 * `keys.ts`. Every screen state (loading, empty, error, offline, forbidden) is decided by the screen from what the hook
 * returns; `enabled` is how a screen waits for the person's rights.
 */
import type { QueryClient } from '@tanstack/react-query';

import { useApiInfiniteQuery, useApiQuery, type ApiPage, type CursorPageMeta } from '@/lib/query';

import { envelope, fetchBatch, fetchBatchPage, fetchCurrent, fetchLog, fetchMine, pageOf, type BatchPageMeta } from './api';
import { feedListKey, homeSummaryKey, taBatchKey, taKeys } from './keys';
import type { BatchDetail, BatchSummary, CurrentAnswer, LogAnswer, MineAnswer } from './schemas';

/** TA-01: the month the form starts on, and the five newest batches. */
export function useLog(enabled = true) {
  return useApiQuery<LogAnswer, CursorPageMeta, LogAnswer>(
    taKeys.custom('log'),
    async ({ signal }) => envelope(await fetchLog(signal)),
    { enabled, select: (page) => page.data },
  );
}

/** TA-05: the batches, 20 a page, as one cursor-paged list. */
export function useBatches(enabled = true) {
  return useApiInfiniteQuery<BatchSummary, BatchPageMeta>(
    taKeys.custom('batches'),
    ({ cursor, signal }) => fetchBatchPage(pageOf(cursor), signal),
    { enabled },
  );
}

export interface UseBatchOptions {
  /**
   * Read the batch from the server when the screen opens, even when a cached copy still counts as fresh. The edit form
   * uses it: it must start from what the server holds now, never from a copy kept on the phone.
   *
   * `staleTime: 0` goes with it, so that the read is also asked for when the right to log is only known after the screen
   * mounted (the read starts switched off and is switched on later): a query that is switched on asks only for a stale
   * answer, and a fresh copy is not one. Without it no read would be asked for at all on that screen.
   */
  alwaysRefetch?: boolean;
}

/** TA-06: one batch with its ranked entries. The id is the route's, so a route param and a notice give the same key. */
export function useBatch(id: string | number, enabled = true, { alwaysRefetch = false }: UseBatchOptions = {}) {
  return useApiQuery<BatchDetail, CursorPageMeta, BatchDetail>(taBatchKey(id), async ({ signal }) => envelope(await fetchBatch(id, signal)), {
    enabled,
    select: (page) => page.data,
    ...(alwaysRefetch ? { refetchOnMount: 'always' as const, staleTime: 0 } : {}),
  });
}

/** TA-03: the signed-in person's mentions. Anybody who is signed in may read it. */
export function useMine(enabled = true) {
  return useApiQuery<MineAnswer, CursorPageMeta, MineAnswer>(
    taKeys.custom('mine'),
    async ({ signal }) => envelope(await fetchMine(signal)),
    { enabled, select: (page) => page.data },
  );
}

/** TA-04: the running-period total alone. It is a small answer, so it gives My mentions its first paint. */
export function useCurrent(enabled = true) {
  return useApiQuery<CurrentAnswer, CursorPageMeta, CurrentAnswer>(
    taKeys.custom('current'),
    async ({ signal }) => envelope(await fetchCurrent(signal)),
    { enabled, select: (page) => page.data },
  );
}

/**
 * After a write made on this phone. The batch the server answered with is put in the cache, so its screen paints at
 * once with what the server holds now. Then the same queries are made stale as a change notice makes stale (`onNotice` in
 * `module.ts`): every query of the module (the ones that are open are read again, the others when they are next opened),
 * the Home summary (the Reviews card and tile) and the Feed list (the batch's post). With realtime off nothing else tells
 * Home and the Feed.
 */
export function refreshTaMentions(client: QueryClient, batch?: BatchDetail): void {
  if (batch) client.setQueryData<ApiPage<BatchDetail, CursorPageMeta>>(taBatchKey(batch.id), { data: batch, meta: {} });
  for (const queryKey of [taKeys.all(), homeSummaryKey(), feedListKey()]) {
    void client.invalidateQueries({ queryKey, refetchType: 'active' });
  }
}

/** Takes a batch out of the cache after a delete on this phone, so no screen can show it from the phone's memory. */
export function forgetBatch(client: QueryClient, id: string | number): void {
  client.removeQueries({ queryKey: taBatchKey(id), exact: true });
}
