import { useEffect, useId, useRef, useState } from 'react';
import type { QueryClient, UseQueryResult } from '@tanstack/react-query';
import { usePreventScreenCapture } from 'expo-screen-capture';

import type { ApiError } from '@/lib/api';
import { canonicalId, invalidateForNotice, useApiQuery, type ApiPage, type CursorPageMeta } from '@/lib/query';
import { haptic, toast } from '@/ui';
import { duration } from '@/ui/theme';

import { fetchResults, fetchRound, fetchRounds, fetchSuggestions, isRoundId } from './api';
import { surveyKeys, resultsKey, roundKey, suggestionsKey } from './keys';
import type { ResultFilters, Round, RoundDetail, Suggestion, SurveyResults } from './schemas';

/**
 * Blocks screenshots and screen recording while the calling screen is mounted. Survey results and the words people wrote
 * are HR data. Every mounted screen gets its own key: expo-screen-capture keeps the keys in one set and lets capture
 * through again as soon as the set is empty, so with the shared key `default` the first screen that closed would
 * re-allow capture while another survey screen is still on show.
 */
export function useBlockScreenCapture(): void {
  const id = useId();
  usePreventScreenCapture(`survey:${id}`);
}

/**
 * The rounds. No survey answer is ever written to the phone's disk: the module is `persist: false` in its manifest, and
 * every query says so again with `persist: false`, so a change to one cannot let data onto the disk.
 */
export function useRounds(enabled = true): UseQueryResult<Round[], ApiError> {
  return useApiQuery<Round[], CursorPageMeta, Round[], ApiError>(
    surveyKeys.list(),
    ({ signal }) => fetchRounds(signal),
    { persist: false, enabled, select: (page) => page.data },
  );
}

/** One round with its links. A route id that is not digits is no round, and nothing is requested for it. */
export function useRound(id: string, enabled = true): UseQueryResult<RoundDetail, ApiError> {
  return useApiQuery<RoundDetail, CursorPageMeta, RoundDetail, ApiError>(
    roundKey(id),
    ({ signal }) => fetchRound(id, signal),
    { persist: false, enabled: enabled && isRoundId(id), select: (page) => page.data },
  );
}

/**
 * The averages for one filter set. There is deliberately no `placeholderData`: the numbers of one filter set must never stand
 * under the chips of another (unmasked HR data attributed to the wrong group), least of all offline, where the request for
 * the new set is paused and would never replace them. A filter set that is not in the cache shows the screen's loading state.
 */
export function useResults(id: string, filters: ResultFilters, enabled = true): UseQueryResult<SurveyResults, ApiError> {
  return useApiQuery<SurveyResults, CursorPageMeta, SurveyResults, ApiError>(
    resultsKey(id, filters),
    ({ signal }) => fetchResults(id, filters, signal),
    { persist: false, enabled: enabled && isRoundId(id), select: (page) => page.data },
  );
}

/** The free-text answers for one filter set. No `placeholderData`, for the same reason as `useResults`. */
export function useSuggestions(id: string, filters: ResultFilters, enabled = true): UseQueryResult<Suggestion[], ApiError> {
  return useApiQuery<Suggestion[], CursorPageMeta, Suggestion[], ApiError>(
    suggestionsKey(id, filters),
    ({ signal }) => fetchSuggestions(id, filters, signal),
    { persist: false, enabled: enabled && isRoundId(id), select: (page) => page.data },
  );
}

/** What the screens refresh after a write of their own, so the phone that made a change shows what another phone would. */
export function refreshRound(client: QueryClient, id: string | number): void {
  void invalidateForNotice(client, [
    [...surveyKeys.list()],
    [...roundKey(id)],
    [...surveyKeys.custom('results', canonicalId(id))],
    [...surveyKeys.custom('suggestions', canonicalId(id))],
  ]);
}

/** Puts a saved round into the cached detail and list, so a switch shows the server's answer without another request. */
export function patchRound(client: QueryClient, id: string | number, update: (detail: RoundDetail) => RoundDetail): void {
  client.setQueryData<ApiPage<RoundDetail>>(roundKey(id), (old) => (old ? { ...old, data: update(old.data) } : old));
}

export type SaveStatus = 'idle' | 'saving' | 'saved';

/** How long the "Saved" tick stays: three counts of the numerals' duration (token based, so it follows the theme). */
export const SAVED_TICK_MS = duration.countUp * 3;

/**
 * The shortest time the spinner shows (wave D plan section 4.3, rule 4: "spinner 500 ms, then the Saved tick"), the
 * numerals' duration token, so a fast answer does not flash the spinner for a single frame.
 */
export const SAVING_MIN_MS = duration.countUp;

/** The toast of a switch that did not save (the mockup's words). */
export const SWITCH_NOT_SAVED = "Couldn't save. Check your connection.";

/**
 * A switch that saves as it is flipped (wave D plan section 4.3, rule 4): it moves at once, `status` is `saving` while the
 * request runs (at least `SAVING_MIN_MS`) and `saved` for a moment after, and when the save fails it springs back to the server's value with an
 * error haptic and the toast "Couldn't save. Check your connection." One save runs at a time.
 *
 * `serverValue` is what the cache holds. `save` resolves when the server accepted the value and throws when it did not.
 */
export function useSwitchSave(serverValue: boolean, save: (next: boolean) => Promise<unknown>) {
  const [wanted, setWanted] = useState<boolean | null>(null);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const mounted = useRef(true);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const toggle = async (next: boolean): Promise<void> => {
    if (running.current) return;
    running.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    setWanted(next);
    setStatus('saving');
    const started = Date.now();
    try {
      await save(next);
      const left = SAVING_MIN_MS - (Date.now() - started);
      if (left > 0 && mounted.current) {
        // The unmount clean-up clears this timer, and then nothing below runs.
        await new Promise<void>((resolve) => {
          timer.current = setTimeout(resolve, left);
        });
      }
      if (!mounted.current) return;
      setWanted(null);
      setStatus('saved');
      timer.current = setTimeout(() => {
        if (mounted.current) setStatus('idle');
      }, SAVED_TICK_MS);
    } catch {
      if (!mounted.current) return;
      setWanted(null);
      setStatus('idle');
      haptic('error');
      toast({ message: SWITCH_NOT_SAVED, tone: 'danger' });
    } finally {
      running.current = false;
    }
  };

  return { value: wanted ?? serverValue, status, toggle };
}
