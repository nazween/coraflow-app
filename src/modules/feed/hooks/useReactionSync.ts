import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { useScreenFocus } from '@/features/workflow/useScreenFocus';
import { useApiQuery, type CursorPageMeta } from '@/lib/query';

import { getReactions } from '../api';
import { feedReactionsKey } from '../keys';
import { applyReactionMap, bindReactionClient, loadedReactionKeys } from '../reactions';
import type { ReactionMap } from '../types';

/** How often the counts are asked again while the Feed is focused and the app is in the foreground. */
export const REACTION_POLL_MS = 60_000;

function subscribeToAppState(notify: () => void): () => void {
  const subscription = AppState.addEventListener('change', notify);
  return () => subscription?.remove();
}

const appStateNow = (): string => AppState.currentState;

/** True while the app is in the foreground. */
export function useAppActive(): boolean {
  return useSyncExternalStore(subscribeToAppState, appStateNow, appStateNow) === 'active';
}

/**
 * Keeps the hearts of the loaded cards current without refetching the list (FEED-06).
 *
 * The server sends at most one reaction notice per item per 10 seconds and drops the change that follows inside that
 * window (a heart at 0 s notifies, the un-heart at 5 s does not, and no version moves, so the pulse does not cover it
 * either). So the counts are asked for in four ways, all through one query, `['feed', 'reactions']`:
 *
 *  - a reaction notice returns that key from the manifest's `onNotice`, which makes the query stale and refetches it;
 *  - the Feed tab gaining focus (the query is enabled again, and it is never fresh);
 *  - the app returning to the foreground while the tab is focused (TanStack's focus manager, wired to AppState);
 *  - every 60 seconds while the tab is focused and the app is in the foreground.
 *
 * Nothing runs while the tab is not focused: the query is disabled, so it neither fetches nor answers a notice. Each
 * run asks for the keys that are loaded at that moment (at most 50, the server's limit) and writes the answer into the
 * cached list and posts; a heart that is still on its way is applied on top (`pending.ts`).
 *
 * `hasItems` is whether the list has loaded: with no card there is nothing to ask about.
 */
export function useReactionSync(hasItems: boolean): void {
  const client = useQueryClient();
  const focused = useScreenFocus();
  const active = useAppActive();
  const enabled = focused && hasItems;

  // The outbox handler writes the server's answer to a heart into this client, also for a heart queued before a restart.
  useEffect(() => {
    bindReactionClient(client);
  }, [client]);

  const query = useApiQuery<ReactionMap, CursorPageMeta, ReactionMap>(
    feedReactionsKey(),
    async ({ signal }) => {
      const keys = loadedReactionKeys(client);
      if (keys.length === 0) return { data: {} };
      const map = await getReactions(keys, signal);
      applyReactionMap(client, map);
      return { data: map };
    },
    // Never fresh: every focus, notice and tick is a real question. The answers are small and never go to disk.
    { enabled, staleTime: 0, persist: false, select: (page) => page.data },
  );

  // TanStack hands out the same refetch function for the life of the query, so the timer is not rebuilt on every render.
  const { refetch } = query;

  useEffect(() => {
    if (!enabled || !active) return;
    const timer = setInterval(() => {
      void refetch({ cancelRefetch: false });
    }, REACTION_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, active, refetch]);
}
