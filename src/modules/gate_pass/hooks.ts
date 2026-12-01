import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';

import { useApiInfiniteQuery, useApiQuery, type CursorPageMeta } from '@/lib/query';

import { fetchApprovalsPending, fetchPass, fetchPassPage, fetchQrLinks, fetchUnits } from './api';
import { gatePassKeys, gatePassListKey, gatePassQrKey, gatePassUnitsKey } from './keys';
import { bindGatePassClient } from './outbox';
import type { GatePass, GatePassRow, QrLinks } from './schemas';

/** How long the links stay in memory after the screen that asked for them has gone (they are never written to the disk). */
export const QR_KEEP_MS = 5 * 60_000;

/** The module's list screen. */
export const LIST_ROUTE = '/m/gate_pass';
export const NEW_ROUTE = '/m/gate_pass/new';
/** The list on its To approve tab (what Home's row and the Inbox section's "See all" open). */
export const APPROVALS_ROUTE = '/m/gate_pass?tab=approvals';

export function passRoute(id: number | string): string {
  return `${LIST_ROUTE}/${id}`;
}

export function qrRoute(id: number | string): string {
  return `${LIST_ROUTE}/${id}/qr`;
}

/** Back one screen, or to `fallback` (the list by default) when the screen was the first of its stack (a link or a push opened it). */
export function useGoBack(fallback: string = LIST_ROUTE) {
  const router = useRouter();
  return useCallback(() => {
    let canGoBack = false;
    try {
      canGoBack = router.canGoBack();
    } catch {
      canGoBack = false;
    }
    if (canGoBack) router.back();
    else router.replace(fallback as never);
  }, [router, fallback]);
}

/** `router.push` for a route string. Modules reach each other by route only, so the paths are plain text. */
export function useOpen() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

export function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { status } = error as { status?: unknown };
  return typeof status === 'number' ? status : undefined;
}

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/** The server said 404, or the error is shaped like it. */
export function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}

/** Gives the outbox handlers the query client of this screen, so that an answer reaches the cache of what is on screen. */
export function useBindGatePassClient(): void {
  const client = useQueryClient();
  useEffect(() => {
    bindGatePassClient(client);
  }, [client]);
}

/** One pass in full. A 404 is final (the pass is not there, or this person may not know it), so it is not retried. */
export function usePass(id: string | number, enabled = true) {
  return useApiQuery<GatePass, CursorPageMeta, GatePass>(
    gatePassKeys.detail(id),
    async ({ signal }) => ({ data: await fetchPass(id, signal) }),
    { enabled, select: (page) => page.data },
  );
}

/** How many passes wait for this person: the number on the To approve tab. */
export function useApprovalsPending(enabled = true) {
  return useApiQuery<number, CursorPageMeta, number>(
    gatePassKeys.counts(),
    async ({ signal }) => ({ data: await fetchApprovalsPending(signal) }),
    { enabled, select: (page) => page.data },
  );
}

/**
 * The first page of the To approve list, read for the Inbox section. It is the same query as the To approve tab (same key, same
 * fetcher), so the section and the tab share one answer, and a change notice for the module refreshes both.
 */
export function useApprovalRows(enabled = true) {
  return useApiInfiniteQuery<GatePassRow, CursorPageMeta>(
    gatePassListKey('approvals'),
    ({ cursor, signal }) => fetchPassPage('approvals', cursor, signal),
    { enabled },
  );
}

/**
 * The two public form links of a pass. They are capability URLs (anyone who holds one can open the form), so the answer is
 * never written to the phone's disk (`persist: false`) and is read again every time the screen opens.
 */
export function useQrLinks(id: string | number, enabled = true) {
  return useApiQuery<QrLinks, CursorPageMeta, QrLinks>(
    gatePassQrKey(id),
    async ({ signal }) => ({ data: await fetchQrLinks(id, signal) }),
    { enabled, persist: false, refetchOnMount: 'always', gcTime: QR_KEEP_MS, select: (page) => page.data },
  );
}

/** The unit suggestions for what was typed. The answer for the text before stays on screen while the next one loads. */
export function useUnitSuggestions(q: string, enabled = true) {
  return useApiQuery<string[], CursorPageMeta, string[]>(
    gatePassUnitsKey(q),
    async ({ signal }) => ({ data: await fetchUnits(q, signal) }),
    { enabled, staleTime: 5 * 60_000, placeholderData: keepPreviousData, select: (page) => page.data },
  );
}

/** The value, but only after it has stopped changing for `ms` milliseconds. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}
