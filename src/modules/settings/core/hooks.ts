import { useQueryClient, type QueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { isApiError, type ApiError, type ApiMeta } from '@/lib/api';
import { useApiQuery, type ApiPage, type ApiQueryOptions } from '@/lib/query';
import { errorSentence, type ErrorLike } from '@/ui';
import { duration } from '@/ui/theme';

import {
  fetchBranding,
  fetchCalendar,
  fetchGatePass,
  fetchMobileMenu,
  fetchOverview,
  fetchScraper,
  fetchSecurity,
  fetchWhatsAppStatus,
  type Answer,
} from './api';
import {
  brandingKey,
  calendarKey,
  gatePassKey,
  mobileMenuKey,
  overviewKey,
  scraperKey,
  securityKey,
  whatsappKey,
} from './keys';
import type { Branding, Calendar, GatePass, MobileMenu, Overview, Scraper, Security, WhatsAppStatus } from './schemas';

/** The server keeps the WhatsApp answer for 30 seconds, so asking more often than that only returns the same thing. */
export const WHATSAPP_STALE_MS = 30_000;

/** The toast of a switch that did not save (the mockup's words). */
export const SWITCH_NOT_SAVED = "Couldn't save. Check your connection.";

/** How long the "Saved" tick stays: three counts of the numerals' duration (token based, so it follows the theme). */
export const SAVED_TICK_MS = duration.countUp * 3;

/** A read of one block. The query holds the envelope; `select` gives the screens the block itself. */
function useBlock<T>(
  key: readonly [string, ...unknown[]],
  fetcher: (signal: AbortSignal) => Promise<Answer<T>>,
  options: ApiQueryOptions<T, ApiMeta, T, ApiError> = {},
): UseQueryResult<T, ApiError> {
  return useApiQuery<T, ApiMeta, T, ApiError>(key, ({ signal }) => fetcher(signal), { select: (page) => page.data, ...options });
}

/** The top list's summary. Kept in memory and on disk like any list of this module. */
export const useOverview = () => useBlock<Overview>(overviewKey(), fetchOverview);

export const useCalendar = () => useBlock<Calendar>(calendarKey(), fetchCalendar);

export const useSecurity = () => useBlock<Security>(securityKey(), fetchSecurity);

export const useBranding = () => useBlock<Branding>(brandingKey(), fetchBranding);

export const useMobileMenu = () => useBlock<MobileMenu>(mobileMenuKey(), fetchMobileMenu);

/** The approvers are people: names and staff IDs stay out of the disk cache (meta.persist false). */
export const useGatePass = () => useBlock<GatePass>(gatePassKey(), fetchGatePass, { persist: false });

export const useScraper = () => useBlock<Scraper>(scraperKey(), fetchScraper);

/**
 * The WhatsApp state for the Notifications row. Fresh for 30 seconds (the server's own cache time), no refetch interval,
 * no retries (a failed request is shown as "Gateway offline" at once and never holds up the list), and never written to
 * disk: a saved "Connected" from yesterday would be a wrong answer after a cold start.
 */
export function useWhatsAppStatus(): UseQueryResult<WhatsAppStatus, ApiError> {
  return useBlock<WhatsAppStatus>(whatsappKey(), fetchWhatsAppStatus, {
    staleTime: WHATSAPP_STALE_MS,
    refetchInterval: false,
    retry: false,
    persist: false,
  });
}

export function useSettingsClient(): QueryClient {
  return useQueryClient();
}

/** The block a query holds right now, or undefined before its first answer. */
export function readBlock<T>(client: QueryClient, key: readonly [string, ...unknown[]]): T | undefined {
  return client.getQueryData<ApiPage<T>>(key)?.data;
}

/** Puts a block into the cache, so every screen that reads it shows it without another request. */
export function writeBlock<T>(client: QueryClient, key: readonly [string, ...unknown[]], update: (block: T) => T): void {
  client.setQueryData<ApiPage<T>>(key, (old) => (old ? { ...old, data: update(old.data) } : old));
}

/** Replaces a block with the server's answer. When the block was never read, it is stored as a new answer. */
export function storeBlock<T>(client: QueryClient, key: readonly [string, ...unknown[]], data: T): void {
  client.setQueryData<ApiPage<T>>(key, (old) => ({ meta: old?.meta ?? {}, data }));
}

/**
 * Makes the top list read the server again: its sub-lines come from there. The top list stays mounted under every detail
 * screen, so this refetches in the background and the line is right by the time the person goes back.
 */
export function refreshOverview(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: overviewKey(), refetchType: 'active' });
}

/**
 * Runs saves one after another. A save that replaces a set of switches (the five calendar items) builds its body from the
 * newest cached block, so two quick flips must not overlap: the second waits for the first and then reads the first one's
 * result. A job that fails does not stop the ones behind it.
 */
export function useSaveQueue(): <T>(job: () => Promise<T>) => Promise<T> {
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const run = tail.current.then(job);
    tail.current = run.catch(() => undefined);
    return run;
  }, []);
}

export type SaveStatus = 'idle' | 'saving' | 'saved';

/**
 * One "Saving, then Saved" mark for a screen with many switches (the Mobile menu): it shows a spinner while any save is out
 * and the tick when the last one has come back, then goes quiet. A save that fails ends the spinner and leaves no tick.
 */
export function useSaveStatus(): { status: SaveStatus; track: <T>(job: () => Promise<T>) => Promise<T> } {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const pending = useRef(0);
  const mounted = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const track = useCallback(async <T,>(job: () => Promise<T>): Promise<T> => {
    if (timer.current !== null) clearTimeout(timer.current);
    pending.current += 1;
    if (mounted.current) setStatus('saving');
    try {
      const result = await job();
      pending.current -= 1;
      if (pending.current === 0 && mounted.current) {
        setStatus('saved');
        timer.current = setTimeout(() => {
          if (mounted.current) setStatus('idle');
        }, SAVED_TICK_MS);
      }
      return result;
    } catch (error) {
      pending.current -= 1;
      if (pending.current === 0 && mounted.current) setStatus('idle');
      throw error;
    }
  }, []);

  return { status, track };
}

export function isRateLimited(error: unknown): boolean {
  return isApiError(error) && error.status === 429;
}

/** The sentence under a refused save and under a toast for a failed form: the rate limit in its own words, else the server's. */
export function failureSentence(error: unknown): string {
  if (isRateLimited(error)) return 'Try again in a minute.';
  return errorSentence((error ?? null) as ErrorLike | null);
}

/** One sentence for a switch that did not save: the rate limit in its own words, the mockup's sentence otherwise. */
export function switchFailureMessage(error: unknown): string {
  return isRateLimited(error) ? 'Try again in a minute.' : SWITCH_NOT_SAVED;
}

/**
 * One save at a time for a form: `enter()` answers false while an earlier save is still out (a second press sends nothing)
 * and `leave()` frees it. A ref, not state, so a press right after the first one is already refused.
 */
export function useSaveGuard(): { enter: () => boolean; leave: () => void } {
  const busy = useRef(false);
  return useMemo(
    () => ({
      enter: () => {
        if (busy.current) return false;
        busy.current = true;
        return true;
      },
      leave: () => {
        busy.current = false;
      },
    }),
    [],
  );
}
