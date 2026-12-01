/**
 * Hooks the transport screens share: the routes, going back, the three reads as queries, the trip an edit screen is about, and the
 * two errors every screen reads the same way (a 403, and the 409 that says a month is locked).
 */
import { useCallback } from 'react';
import { useRouter } from 'expo-router';
import type { QueryClient } from '@tanstack/react-query';

import { isMonthKey } from '@/features/opskit';
import { isApiError } from '@/lib/api';
import { useApiQuery } from '@/lib/query';
import { errorSentence, type ErrorLike } from '@/ui';

import { fetchMonth, fetchReport, fetchSettings } from './api';
import { MONTH_ROOT, transportKeys } from './keys';
import type { TransportMonth, Trip } from './schemas';

export const HOME_ROUTE = '/m/transport';
export const NEW_TRIP_ROUTE = `${HOME_ROUTE}/trip/new`;
export const REPORT_ROUTE = `${HOME_ROUTE}/report`;
export const SETTINGS_ROUTE = `${HOME_ROUTE}/settings`;

/** The edit screen of one trip. `month` tells it where to look (there is no single-trip read). */
export function tripRoute(id: number | string, month?: string | null): string {
  return isMonthKey(month) ? `${HOME_ROUTE}/trip/${id}?month=${month}` : `${HOME_ROUTE}/trip/${id}`;
}

/** Back to where the screen was opened from; with nothing under it (a link or a push), to `fallback`. */
export function useGoBack(fallback: string = HOME_ROUTE) {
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

/** Opens a route (a path string). */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** The first value of a route parameter. */
export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** A route parameter that is the id of a trip or a refuel: digits only. */
export function idOf(value: string | string[] | undefined): number | null {
  const text = firstParam(value);
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text)) return null;
  return Number(text);
}

/** A route parameter that is a month, "YYYY-MM", or null. */
export function monthOf(value: string | string[] | undefined): string | null {
  const text = firstParam(value);
  return isMonthKey(text) ? text : null;
}

/** A route parameter that is a day, "YYYY-MM-DD", or null. */
export function dayOf(value: string | string[] | undefined): string | null {
  const text = firstParam(value);
  return typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
}

export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/** The `reason` the portal gives when a write meets a month whose locked flag is set. */
export const MONTH_LOCKED = 'month_locked';

/** True for the 409 that says the month is locked (add, edit, delete, refuel). The message is the website's own sentence. */
export function isMonthLockedError(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && error.reason === MONTH_LOCKED;
}

/**
 * The sentence for a write the server refused: its own when it sent one ("Month not found", "Cannot add 800L. Current balance
 * is ...", "Cannot edit trip in locked month"), because the API writes its messages for the person. For anything else (a dropped
 * connection, a plain Error) it is the sentence of the status.
 */
export function failureSentence(error: unknown): string {
  if (isApiError(error) && typeof error.message === 'string' && error.message.trim() !== '') return error.message.trim();
  return errorSentence(error as ErrorLike);
}

// ---------------------------------------------------------------------------------------------------------
// The reads
// ---------------------------------------------------------------------------------------------------------

/** One month of the log. */
export function useTransportMonth(month: string, enabled = true) {
  return useApiQuery(
    transportKeys.month(month),
    ({ signal }) => fetchMonth(month, signal),
    { select: (page) => page.data, enabled: enabled && isMonthKey(month) },
  );
}

export function useTransportSettings(enabled = true) {
  return useApiQuery(transportKeys.settings(), ({ signal }) => fetchSettings(signal), { select: (page) => page.data, enabled });
}

export function useTransportReport(month: string, enabled = true) {
  return useApiQuery(
    transportKeys.report(month),
    ({ signal }) => fetchReport(month, signal),
    { select: (page) => page.data, enabled: enabled && isMonthKey(month) },
  );
}

/** The month a trip is in, when a month the phone has read holds it. */
export function findCachedTrip(client: QueryClient, id: number): { month: string; trip: Trip } | null {
  const months = client.getQueriesData<{ data: TransportMonth }>({ queryKey: MONTH_ROOT });
  for (const [key, page] of months) {
    const trip = page?.data.trips.find((item) => item.id === id);
    if (trip) return { month: String(key[2]), trip };
  }
  return null;
}
