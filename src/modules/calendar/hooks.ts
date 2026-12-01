/**
 * The hooks the calendar screens share: a month, one entry, what is still waiting in the outbox, and going back and forth
 * between the screens.
 */
import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { useOutbox } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';

import { CALENDAR_MODULE, fetchAround, fetchRange } from './api';
import { findEntry } from './cache';
import { aroundKey, monthKey } from './keys';
import { gridRange } from './month';
import type { CalendarEntry } from './types';

/** The calendar screen. Where "back" goes from a form that has nothing to go back to (a link opened it). */
export const CALENDAR_HOME = '/m/calendar';

/** The routes of the module. Modules reach each other by route only, so the paths are plain text. */
export const editRoute = (id: number | string): string => `/m/calendar/${id}/edit`;
export const newRoute = (date?: string): string => (date ? `/m/calendar/new?date=${date}` : '/m/calendar/new');

/** `router.push` for a route string. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to `fallback` when this screen was the first of its stack (a push or a link opened it). */
export function useGoBack(fallback: string = CALENDAR_HOME) {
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

/** A route parameter that is the id of an entry: digits only. Anything else is not an entry. */
export function entryIdParam(param: string | string[] | undefined): number | null {
  const text = Array.isArray(param) ? param[0] : param;
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text)) return null;
  return Number(text);
}

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/**
 * The entries of the 42 days a month grid shows, cached per month. `month` is any day of the month or `YYYY-MM`. A month that
 * was read before stays readable offline.
 */
export function useMonth(month: string, enabled = true) {
  const range = useMemo(() => gridRange(month), [month]);
  return useApiQuery<CalendarEntry[], Record<string, unknown>, CalendarEntry[]>(
    monthKey(month),
    ({ signal }) => (range ? fetchRange(range, signal) : Promise.resolve({ data: [] as CalendarEntry[] })),
    { enabled: enabled && range !== null, select: (page) => page.data },
  );
}

/**
 * One entry, for the edit form. The server has no read of a single entry, so it is found in the months the phone already holds
 * (the form is opened from one of them). When no month has it (a link opened the form), the server's default range, last month
 * to next month, is read once and searched.
 */
export function useEntry(id: number | null, enabled = true) {
  const client = useQueryClient();
  const cached = id === null ? undefined : findEntry(client, id);
  const around = useApiQuery<CalendarEntry[], Record<string, unknown>, CalendarEntry[]>(
    aroundKey(),
    ({ signal }) => fetchAround(signal),
    { enabled: enabled && id !== null && cached === undefined, select: (page) => page.data },
  );
  const entry = cached ?? (id === null ? undefined : around.data?.find((candidate) => candidate.id === id));
  return { entry, around };
}

/** How many writes of this module wait on the phone (or are being sent). */
export function usePendingCount(): number {
  return useOutbox(CALENDAR_MODULE).pending;
}
