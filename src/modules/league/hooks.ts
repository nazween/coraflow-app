import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { useCan } from '@/lib/modules';
import { useApiQuery, type ApiPage } from '@/lib/query';

import { fetchLeagueState } from './api';
import { LEAGUE_STATE_KEY } from './keys';
import type { LeagueState } from './schemas';

/**
 * The state of the National League, as a query on `['league', 'state']`.
 *
 * `query.data?.data` is the state. Each read sends the revision of the state already in the cache as `since`, and an
 * "unchanged" answer keeps that state (`fetchLeagueState`). Nothing here polls: the query reads again when a screen that
 * uses it mounts after the data went stale (30 s), on pull to refresh, on reconnect, and when a `league` change notice
 * arrives while a screen is mounted (module.ts `onNotice`). The editor screens use this hook too.
 *
 * The server answers "unchanged" on the revision alone, but `can_edit` and `countries` belong to the person. When the
 * saved `can_edit` disagrees with the person's `league.edit` capability (they were added to or taken off the editor list
 * since the state was saved), the read leaves `since` out once, so the full state for this person comes back.
 *
 * Pass `enabled: false` to hold the read back, for example while a capability is missing.
 */
export function useLeagueState(options: { enabled?: boolean } = {}) {
  const client = useQueryClient();
  const canEdit = useCan('league.edit');
  // The query function reads the capability at the moment of the request, like the cache below.
  const canEditRef = useRef(canEdit);
  useEffect(() => {
    canEditRef.current = canEdit;
  }, [canEdit]);
  return useApiQuery<LeagueState>(
    LEAGUE_STATE_KEY,
    async ({ signal }) => {
      // Read the cache at the moment of the request, not at render time: a refetch started by a notice sees the newest state.
      const saved = client.getQueryData<ApiPage<LeagueState>>(LEAGUE_STATE_KEY)?.data;
      // A saved state made for someone with other editor rights cannot be renewed by "unchanged": ask for the full state.
      const cached = saved && saved.can_edit === canEditRef.current ? saved : undefined;
      return { data: await fetchLeagueState(cached, signal) };
    },
    { enabled: options.enabled ?? true },
  );
}

/** `router.push` for a route string. Modules reach each other, and the admin screens, by route only. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to `fallback` when there is nothing under this one (a screen opened from a link or a push). */
export function useGoBack(fallback: string) {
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

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}
