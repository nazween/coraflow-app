/**
 * The hooks the activity screens share: a month, today, one activity, what is still waiting in the outbox, and going back and
 * forth between the screens.
 */
import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { useOutbox } from '@/lib/outbox';
import { useApiQuery } from '@/lib/query';

import { ACTIVITY_MODULE, fetchActivity, fetchRange, fetchToday } from './api';
import { findActivity } from './cache';
import { activityDetailKey, monthKey, todayKey } from './keys';
import { gridRange } from './month';
import type { Activity } from './types';

/** Where "back" goes when there is nothing to go back to (a screen opened from a push or a link). */
export const ACTIVITY_HOME = '/m/activity';

/** The routes of the module. Modules reach each other by route only, so the paths are plain text. */
export const activityRoute = (id: number | string): string => `/m/activity/${id}`;
export const editRoute = (id: number | string): string => `/m/activity/${id}/edit`;
export const newRoute = (date?: string): string => (date ? `/m/activity/new?date=${date}` : '/m/activity/new');

/** `router.push` for a route string. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** `router.replace` for a route string. */
export function useReplace() {
  const router = useRouter();
  return useCallback((href: string) => router.replace(href as never), [router]);
}

/** Back one screen, or to `fallback` when this screen was the first of its stack (a push or a link opened it). */
export function useGoBack(fallback: string = ACTIVITY_HOME) {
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

/** A route parameter that is the id of an activity: digits only. Anything else is not an activity. */
export function activityIdParam(param: string | string[] | undefined): number | null {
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

/** The server said 404, or the error is shaped like it. */
export function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}

/**
 * The activities of the 42 days a month grid shows, cached per month. `month` is any day of the month or `YYYY-MM`. A month
 * that was read before stays readable offline.
 */
export function useMonth(month: string, enabled = true) {
  const range = useMemo(() => gridRange(month), [month]);
  return useApiQuery<Activity[], Record<string, unknown>, Activity[]>(
    monthKey(month),
    ({ signal }) => (range ? fetchRange(range, signal) : Promise.resolve({ data: [] as Activity[] })),
    { enabled: enabled && range !== null, select: (page) => page.data },
  );
}

/** What is on today. */
export function useToday(enabled = true) {
  return useApiQuery<Activity[], Record<string, unknown>, Activity[]>(todayKey(), ({ signal }) => fetchToday(signal), {
    enabled,
    select: (page) => page.data,
  });
}

/** One activity. While it loads, the row of a list the person already saw stands in for it. */
export function useActivity(id: number | null, enabled = true, { alwaysRefetch = false }: { alwaysRefetch?: boolean } = {}) {
  const client = useQueryClient();
  return useApiQuery<Activity, Record<string, unknown>, Activity>(
    activityDetailKey(id ?? 0),
    ({ signal }) => fetchActivity(id as number, signal),
    {
      enabled: enabled && id !== null,
      select: (page) => page.data,
      // The edit form asks for a read every time it opens, so that it can start from what the server holds now.
      ...(alwaysRefetch ? { refetchOnMount: 'always' as const } : {}),
      placeholderData: () => {
        const row = id === null ? undefined : findActivity(client, id);
        return row ? { data: row, meta: {} } : undefined;
      },
    },
  );
}

/** How many writes of this module wait on the phone (or are being sent). */
export function usePendingCount(): number {
  return useOutbox(ACTIVITY_MODULE).pending;
}
