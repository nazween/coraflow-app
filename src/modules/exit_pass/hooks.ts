/**
 * Hooks the exit pass screens share: going back, the pass and the form as queries, and the writes still on the phone.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { todayYmd } from '@/features/datetime';
import { useOutbox } from '@/lib/outbox';
import type { OutboxEntry } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';

import { fetchPass, fetchPassForm, EXIT_PASS_MODULE, CREATE_KIND, ON_BEHALF_KIND } from './api';
import { findInLists } from './cache';
import { DEFAULT_LEAVE_TYPES, DEFAULT_TRANSFER_MODES } from './choices';
import { passDetailKey, passFormKey } from './keys';
import type { ExitPass, PassForm } from './types';

export const HUB_ROUTE = '/m/exit_pass';

/**
 * How the route of a pass's detail is shown (the stack layout gives it to `[id]/index`): a screen of the stack that fades in, with
 * no native header. `ModalDetail` draws the full-screen look (the solid bar, the Close button, the zoom), so it still reads as the
 * mockup's modal detail.
 *
 * It is deliberately NOT a native `fullScreenModal` (the workflow kit's MODAL_DETAIL_SCREEN_OPTIONS). On iOS a UIKit modal sits
 * above the app's root view, while the app's confirm sheets and toasts are drawn in that root view (SheetHost, ToastHost), so
 * "Withdraw request" would ask its question behind the modal where nobody can see it, and a screen pushed after the modal (the
 * edit form) would open under it. As a plain screen of the stack both work.
 */
export const PASS_DETAIL_SCREEN_OPTIONS = {
  headerShown: false,
  animation: 'fade',
} as const;

/** Back to where the screen was opened from; with nothing under it (a link or a push), to `fallback`. */
export function useGoBack(fallback: string = HUB_ROUTE) {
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

/** A route parameter that is the id of a pass: digits only. */
export function passIdOf(param: string | string[] | undefined): number | null {
  const text = Array.isArray(param) ? param[0] : param;
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text)) return null;
  return Number(text);
}

/**
 * One pass. A row of a list the person has already loaded is shown at once while the detail is fetched, so opening a row never
 * starts with an empty screen, and an approved pass still shows its QR code when the phone has no connection.
 */
export function usePass(id: number | null, options: { persist?: boolean } = {}) {
  const client = useQueryClient();
  const key = passDetailKey(id ?? 0);
  return useApiQuery(key, ({ signal }) => fetchPass(id as number, signal), {
    enabled: id !== null,
    persist: options.persist,
    placeholderData: () => {
      const found = id === null ? undefined : findInLists(client, id);
      return found ? { data: found, meta: {} } : undefined;
    },
  });
}

/** The pass as this phone already knows it: its cached detail, or a row of a loaded list. Nothing is fetched. */
export function knownPass(client: QueryClient, id: number): ExitPass | undefined {
  const detail = client.getQueryData<{ data?: ExitPass }>(passDetailKey(id));
  return detail?.data ?? findInLists(client, id);
}

/** Two staff ids name the same person (the portal compares them without case). */
export function samePerson(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && a !== '' && a.toLowerCase() === b.toLowerCase();
}

/** What a form needs when the server's own answer is not here yet (offline, or still loading). */
export function fallbackForm(canCreateForOthers: boolean): PassForm {
  return {
    leave_types: [...DEFAULT_LEAVE_TYPES],
    transfer_modes: [...DEFAULT_TRANSFER_MODES],
    open_pass: null,
    can_create_for_others: canCreateForOthers,
    today: todayYmd(),
  };
}

/** How long the new-pass screen waits for the server's answer about an open pass before it goes on with what it has. */
export const FORM_WAIT_MS = 2500;

/**
 * The form's lists and the person's open pass. `fresh` asks the server again on every opening, because "do I already have a
 * pass waiting" must not come from an old answer. `ready` turns true when the answer is here, or the phone cannot ask (no
 * connection), or the answer is taking too long; the screen waits for it before it decides between a new pass and the edit of
 * the open one.
 */
export function usePassFormData(fresh: boolean) {
  const query = useApiQuery(passFormKey(), ({ signal }) => fetchPassForm(signal), {
    select: (page) => page.data,
    ...(fresh ? { staleTime: 0, refetchOnMount: 'always' as const } : {}),
  });
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!fresh) return undefined;
    const timer = setTimeout(() => setGaveUp(true), FORM_WAIT_MS);
    return () => clearTimeout(timer);
  }, [fresh]);
  // Settled: the answer is here, or the request failed, or it waits for a connection (paused). A query that has not started yet
  // (pending and idle, the first render) is not settled: the screen decides once, so it must not decide on nothing.
  const notStarted = query.status === 'pending' && query.fetchStatus === 'idle';
  const settled = query.fetchStatus !== 'fetching' && !notStarted;
  return { query, form: query.data, ready: !fresh || settled || gaveUp };
}

/** A write of this module that is still on the phone: waiting, being sent, or refused by the server. */
export interface PendingItem {
  entry: OutboxEntry;
  kind: 'create' | 'on_behalf';
  /** The server refused it: the row is an error row. */
  failed: boolean;
}

/** The entries of this module that show as rows on the hub, newest first. */
export function pendingItemsOf(entries: readonly OutboxEntry[]): PendingItem[] {
  return entries
    .filter((entry) => entry.module === EXIT_PASS_MODULE && (entry.kind === CREATE_KIND || entry.kind === ON_BEHALF_KIND))
    .filter((entry) => entry.state === 'pending' || entry.state === 'sending' || entry.state === 'dead')
    .map((entry): PendingItem => ({ entry, kind: entry.kind as PendingItem['kind'], failed: entry.state === 'dead' }))
    .sort((a, b) => b.entry.createdAt - a.entry.createdAt);
}

/** The writes of this module still on the phone, kept up to date. */
export function usePendingItems(): { items: PendingItem[]; loaded: boolean } {
  const { entries, loaded } = useOutbox(EXIT_PASS_MODULE);
  const items = useMemo(() => pendingItemsOf(entries), [entries]);
  return { items, loaded };
}

/** A refused entry by id, for the form that reopens with its values. `loaded` is false until the outbox has been read. */
export function useRefusedEntry(entryId: string | undefined): { entry: OutboxEntry | null; loaded: boolean } {
  const { entries, loaded } = useOutbox(EXIT_PASS_MODULE);
  const entry = useMemo(
    () => (entryId ? (entries.find((candidate) => candidate.id === entryId && candidate.state === 'dead') ?? null) : null),
    [entries, entryId],
  );
  return { entry, loaded };
}


/** The value once it has stopped changing for `ms`. The first value is returned at once. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}
