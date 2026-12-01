import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import type { ApiMeta } from '@/lib/api';
import { STALE_TIME_MS, invalidateForNotice, useApiQuery, type ApiPage } from '@/lib/query';

import { getHome, getInboxCounts, isInstalledModule, needsYouMismatch, selectInboxCounts, type IsInstalled } from '../api';
import type { SkeletonCardLabel } from '../components/HomeSkeleton';
import { HOME_SUMMARY_ROOT, INBOX_COUNTS_KEY, homeSummaryKey } from '../keys';
import type { HomeData, HomeInboxCounts } from '../types';

/**
 * The two reads of the Home screen and the rules that keep them fresh until Wave B's exit-pass hooks send notices (wave A
 * plan 3.1, "Freshness until Wave B"):
 *
 *  - `['home', 'summary', profile]` is stale after 30 s. The app returning to the foreground refetches it through the
 *    query client's focus manager (the foundation wires it to AppState), and so does the Home tab gaining focus (below).
 *  - `['notification', 'counts']` is read with a plain query (the Inbox module owns the screen; Home only shows the badge)
 *    with the same two rules. The shell's tab badge and the Inbox screen share this one cache entry, so there is one
 *    request for all three.
 *  - When the counts show a number that differs from the matching "Needs you" row, the summary is invalidated: an approval
 *    made on the website changes the counts without any notice reaching the phone.
 *
 * Home is never refetched on every pulse tick: it is the heaviest read of the app. It refetches only when it is stale and
 * the person looks at it, or when a notice names `['home', 'summary']`.
 */
export interface UseHome {
  /** The parsed answer, or undefined while there is none (loading, or failed with nothing cached). */
  home: HomeData | undefined;
  /** The summary query itself: `isError`, `error`, `fetchStatus` ('paused' while offline), `refetch`. */
  summary: ReturnType<typeof useSummaryQuery>;
  /** The Inbox counts, or undefined until they are known. */
  counts: HomeInboxCounts | undefined;
  /** Pull to refresh: both reads again. Never rejects. */
  refresh: () => Promise<void>;
}

function useSummaryQuery(profile: string | undefined) {
  return useApiQuery<HomeData, ApiMeta>(homeSummaryKey(profile), ({ signal }) => getHome(profile, signal), {
    staleTime: STALE_TIME_MS,
  });
}

/**
 * Refetches Home and the counts when the Home tab gains focus, but only the ones that are stale. It reads the focus of the
 * screen it runs in (true where there is no navigator, as in a test that renders one screen), and it runs once when the
 * screen mounts as well: a query that is fresh or already on its way is left alone, so that costs nothing.
 */
function useRefetchStaleOnFocus(): void {
  const client = useQueryClient();
  const focused = useScreenFocus();
  useEffect(() => {
    if (!focused) return;
    for (const queryKey of [HOME_SUMMARY_ROOT, INBOX_COUNTS_KEY]) {
      // `stale` leaves a fresh query alone; `cancelRefetch: false` leaves one that is already on its way alone.
      void client.refetchQueries({ queryKey, stale: true, type: 'active' }, { cancelRefetch: false });
    }
  }, [client, focused]);
}

/**
 * Asks for a fresh summary when the counts and the "Needs you" rows disagree, once for each disagreement.
 *
 * Nothing is compared while the summary is on its way (tab focus, the foreground or a cold start often refetch both reads
 * together, and the lighter counts read lands first): invalidating then would cancel that fetch and start another, two
 * reads of the heaviest screen for one change. The comparison runs again when the fetch lands, with the new rows.
 */
function useInvalidateOnMismatch(home: HomeData | undefined, counts: HomeInboxCounts | undefined, summaryFetching: boolean): void {
  const client = useQueryClient();
  const acted = useRef<string | null>(null);

  useEffect(() => {
    if (!home || !counts || summaryFetching) return;
    const mismatch = needsYouMismatch(home, counts);
    if (mismatch === null) {
      acted.current = null;
      return;
    }
    // The same disagreement is not acted on twice: a refetch that still disagrees (a row the layout never shows) must not
    // loop.
    if (mismatch === acted.current) return;
    acted.current = mismatch;
    void invalidateForNotice(client, [HOME_SUMMARY_ROOT]);
  }, [client, home, counts, summaryFetching]);
}

export function useHome(profile?: string): UseHome {
  const summary = useSummaryQuery(profile);
  const countsQuery = useApiQuery<unknown, ApiMeta, HomeInboxCounts>(INBOX_COUNTS_KEY, ({ signal }) => getInboxCounts(signal), {
    staleTime: STALE_TIME_MS,
    select: selectInboxCounts,
  });

  const home = summary.data?.data;
  const counts = countsQuery.data;

  useRefetchStaleOnFocus();
  useInvalidateOnMismatch(home, counts, summary.isFetching);

  const { refetch: refetchSummary } = summary;
  const { refetch: refetchCounts } = countsQuery;
  const refresh = useCallback(async () => {
    await Promise.all([refetchSummary(), refetchCounts()]);
  }, [refetchSummary, refetchCounts]);

  return { home, summary, counts, refresh };
}

/**
 * The names of the cards of this layout from another cache entry, so the loading placeholders can carry real labels: the
 * same layout can be in the cache under another key (the person's own layout is `['home', 'summary']`, and also
 * `['home', 'summary', 'hod']` after a preview of their own profile). Only an answer of the very layout being loaded is
 * used: the one of `profile` when one was asked for, else the person's own layout (an answer that was not a preview).
 * Only read while there is no answer for this key. Nothing found gives plain grey placeholders.
 */
export function useKnownCardLabels(enabled: boolean, has: IsInstalled, profile?: string): SkeletonCardLabel[] {
  const client = useQueryClient();
  return useMemo(() => {
    if (!enabled) return [];
    for (const [, cached] of client.getQueriesData<ApiPage<HomeData, ApiMeta>>({ queryKey: HOME_SUMMARY_ROOT })) {
      const answer = cached?.data;
      if (!answer) continue;
      const sameLayout = profile ? answer.profile === profile : answer.previewing === false;
      if (!sameLayout) continue;
      const known = answer.cards.items.filter((card) => isInstalledModule(has, card.module)).map((card) => ({ label: card.label, icon: card.icon }));
      if (known.length > 0) return known;
    }
    return [];
  }, [client, enabled, has, profile]);
}
