/**
 * Hooks the buggy screens share: going back, the request and the department's open request as queries, the chips' numbers, and
 * the writes still on the phone.
 */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { useMe } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { useOutbox, type OutboxEntry } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { BUGGY_MODULE, CREATE_KIND, fetchPendingRequests, fetchRequest, fetchRequests } from './api';
import { allListFirstPage, findInLists, latestCountsRaw } from './cache';
import { inboxRequestsKey, openRequestKey, requestDetailKey } from './keys';
import { isRequestStatus, parseCounts } from './schemas';
import { RATE_LIMITED_SENTENCE, sentenceFor } from './format';
import type { BuggyRequest, RequestCounts, StatusFilter } from './types';

export const LIST_ROUTE = '/m/buggy';
export const NEW_ROUTE = `${LIST_ROUTE}/new`;

export function requestRoute(id: number): string {
  return `${LIST_ROUTE}/${id}`;
}

/** The list opened on one status chip: the Inbox section's "See all" opens the pending ones. */
export function listRoute(status: StatusFilter): string {
  return status === 'all' ? LIST_ROUTE : `${LIST_ROUTE}?status=${status}`;
}

/**
 * How the route of a request's detail is shown (the stack layout gives it to `[id]`): a screen of the stack that fades in, with no
 * native header. `ModalDetail` draws the full-screen look (the solid bar, the Close button, the zoom), so it still reads as the
 * mockup's modal detail.
 *
 * It is deliberately NOT a native `fullScreenModal` (the workflow kit's MODAL_DETAIL_SCREEN_OPTIONS). On iOS a UIKit modal sits
 * above the app's root view, while the app's confirm sheets and the manager's sheet are drawn in that root view (SheetHost), so
 * "Cancel request" would ask its question behind the modal where nobody can see it. As a plain screen of the stack both work.
 */
export const REQUEST_DETAIL_SCREEN_OPTIONS = {
  headerShown: false,
  animation: 'fade',
} as const;

/** Back to where the screen was opened from; with nothing under it (a link or a push), to `fallback`. */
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

/** Opens a route of this module (or any route string). */
export function useOpen() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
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

/** A route parameter that is the id of a request: digits only. */
export function requestIdOf(param: string | string[] | undefined): number | null {
  const text = Array.isArray(param) ? param[0] : param;
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text)) return null;
  return Number(text);
}

/** The status chip a route parameter names, or "all" when it names none. */
export function statusParamOf(param: string | string[] | undefined): StatusFilter {
  const text = Array.isArray(param) ? param[0] : param;
  return text !== undefined && isRequestStatus(text) ? text : 'all';
}

/**
 * One request. A row of a list the person has already loaded is shown at once while the detail is fetched, so opening a row never
 * starts with an empty screen.
 */
export function useRequest(id: number | null) {
  const client = useQueryClient();
  return useApiQuery(requestDetailKey(id ?? 0), ({ signal }) => fetchRequest(id as number, signal), {
    enabled: id !== null,
    placeholderData: () => {
      const found = id === null ? undefined : findInLists(client, id);
      return found ? { data: found, meta: {} } : undefined;
    },
  });
}

/** The numbers of the status chips: `meta.counts` of the freshest list on the phone, or null before any list was read. */
export function useRequestCounts(): RequestCounts | null {
  const client = useQueryClient();
  const subscribe = useCallback((onChange: () => void) => client.getQueryCache().subscribe(onChange), [client]);
  const getSnapshot = useCallback(() => latestCountsRaw(client), [client]);
  const raw = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => (raw === null ? null : parseCounts(raw)), [raw]);
}

/** Whether a request is the person's department's own: filed by the person, or by someone of the same department. */
export function belongsToMyDepartment(request: Pick<BuggyRequest, 'requester' | 'department'>, me: { id: number; department: string | null }): boolean {
  if (request.requester.id !== null && request.requester.id === me.id) return true;
  return me.department !== null && me.department.trim() !== '' && request.department === me.department;
}

export interface DepartmentRequestOptions {
  /**
   * The screen itself shows the "All" list (the list screen on its All chip). The rows then come from that list, which pull to
   * refresh and the change notices keep fresh, and no second, identical request is made.
   */
  listShown?: boolean;
}

/** The "All" list's first page as the cache holds it, kept up to date. */
function useAllListFirstPage(): BuggyRequest[] | undefined {
  const client = useQueryClient();
  const subscribe = useCallback((onChange: () => void) => client.getQueryCache().subscribe(onChange), [client]);
  const getSnapshot = useCallback(() => allListFirstPage(client), [client]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/**
 * The open request of the person's department, found in the first page of the requests they may see (their own, or all of them
 * for a manager). A colleague's request does not show here for an ordinary person: the server still refuses a second one (409),
 * and the new-request screen says so. Asked only of a person who may ask for maintenance, and only once the person is known.
 *
 * With `listShown` the rows are those of the "All" list on screen. Otherwise the first page is asked under `['buggy','open']`,
 * and the cached "All" list (when there is one) is shown meanwhile, so the form opened from the list has its banner at once.
 */
export function useDepartmentRequest(options: DepartmentRequestOptions = {}): { request: BuggyRequest | null; loaded: boolean } {
  const { listShown = false } = options;
  const me = useMe();
  const allowed = useCan('buggy.access');
  const mayAsk = useCan('buggy.request');
  const listRows = useAllListFirstPage();
  const query = useApiQuery(openRequestKey(), ({ signal }) => fetchRequests('all', undefined, signal), {
    enabled: allowed && mayAsk && me !== null && !listShown,
    select: (page) => page.data,
  });
  const rows = listShown ? listRows : (query.data ?? listRows);
  const request = useMemo(() => {
    if (!me || !rows) return null;
    return rows.find((row) => row.is_open && belongsToMyDepartment(row, me.user)) ?? null;
  }, [me, rows]);
  return { request, loaded: rows !== undefined };
}

/** The first pending requests for the Inbox section. */
export function useInboxRequests() {
  return useApiQuery(inboxRequestsKey(), ({ signal }) => fetchPendingRequests(signal), { select: (page) => page.data });
}

/** A write of this module that is still on the phone: waiting, being sent, or refused by the server. */
export interface PendingItem {
  entry: OutboxEntry;
  /** The server refused it: the row is an error row. */
  failed: boolean;
  /** The sentence the row says under its pill: the refusal, or the wait on a limit. Null when there is nothing to say. */
  sentence: string | null;
}

/** The status and words of `lastError` ("429 rate_limited", "409 conflict active_request_exists"): what the outbox keeps of an answer. */
function parseLastError(lastError: string | null): { status?: number; code?: string; reason?: string } {
  const parts = (lastError ?? '').split(/\s+/).filter((part) => part !== '');
  const status = parts[0] && /^\d{3}$/.test(parts[0]) ? Number(parts[0]) : undefined;
  const [code, reason] = status === undefined ? parts : parts.slice(1);
  return { status, code, reason };
}

/** The sentence a pending or refused new request says. A request that waits on the hourly limit says so; one that waits on a connection says nothing here. */
export function sentenceOfEntry(entry: Pick<OutboxEntry, 'state' | 'lastError'>): string | null {
  const { status, code, reason } = parseLastError(entry.lastError);
  if (entry.state === 'dead') return sentenceFor(status, code, reason);
  return status === 429 ? RATE_LIMITED_SENTENCE : null;
}

/** The new requests of this person that show as rows on the list, newest first. */
export function pendingItemsOf(entries: readonly OutboxEntry[]): PendingItem[] {
  return entries
    .filter((entry) => entry.module === BUGGY_MODULE && entry.kind === CREATE_KIND)
    .filter((entry) => entry.state === 'pending' || entry.state === 'sending' || entry.state === 'dead')
    .map((entry): PendingItem => ({ entry, failed: entry.state === 'dead', sentence: sentenceOfEntry(entry) }))
    .sort((a, b) => b.entry.createdAt - a.entry.createdAt);
}

/** The new requests of this module still on the phone, kept up to date. */
export function usePendingItems(): { items: PendingItem[]; loaded: boolean } {
  const { entries, loaded } = useOutbox(BUGGY_MODULE);
  const items = useMemo(() => pendingItemsOf(entries), [entries]);
  return { items, loaded };
}

/** A refused new request by id (never a cancel or an update), for the form that reopens with its values. `loaded` is false until the outbox has been read. */
export function useRefusedEntry(entryId: string | undefined): { entry: OutboxEntry | null; loaded: boolean } {
  const { entries, loaded } = useOutbox(BUGGY_MODULE);
  const entry = useMemo(
    () => (entryId ? (entries.find((candidate) => candidate.id === entryId && candidate.kind === CREATE_KIND && candidate.state === 'dead') ?? null) : null),
    [entries, entryId],
  );
  return { entry, loaded };
}

/** The new requests whose hourly-limit sentence was already said, for as long as the app runs (a reopened list says it no more). */
const announcedRateLimits = new Set<string>();

// Forgotten with the rest of the person's data on a shared phone.
registerWipeHook('buggy.announced', () => {
  announcedRateLimits.clear();
});

/** Forgets which sentences were said. For the tests. */
export function resetAnnouncedRateLimits(): void {
  announcedRateLimits.clear();
}

/**
 * Says the sentence of the hourly limit once for each request that waits on it, however often the list is opened. The person has
 * left the form by then, so the "Sending" row alone could go unseen; the phone keeps trying by itself, so this is information, not
 * an error.
 */
export function useAnnounceRateLimit(items: readonly PendingItem[]): void {
  useEffect(() => {
    for (const item of items) {
      if (item.sentence === RATE_LIMITED_SENTENCE && !announcedRateLimits.has(item.entry.id)) {
        announcedRateLimits.add(item.entry.id);
        toast({ message: RATE_LIMITED_SENTENCE, tone: 'info' });
      }
    }
  }, [items]);
}

/** Whether a new request of this phone is still on its way (waiting or being sent, not refused): a second one would be refused. */
export function hasWaitingCreate(items: readonly PendingItem[]): boolean {
  return items.some((item) => !item.failed);
}
