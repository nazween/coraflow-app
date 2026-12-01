import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import type { ApiPage } from '@/lib/query';
import { errorSentence, haptic, toast, type ErrorLike } from '@/ui';

import { LEAGUE_STATE_KEY, isForbiddenError, leagueKeys, useLeagueState, type LeagueState } from '../shared';
import type { WriteAnswer } from './schemas';

/** The routes of the editor screens. */
export const ADMIN_ROUTES = {
  league: '/m/league',
  menu: '/m/league/admin',
  matches: '/m/league/admin/matches',
  teams: '/m/league/admin/teams',
  settings: '/m/league/admin/settings',
  log: '/m/league/admin/log',
} as const;

/** The change log's query: `['league', 'audit']`. It names the editors, so it is never written to disk. */
export const AUDIT_KEY = leagueKeys.custom('audit');

/**
 * Puts the state a write answered into the cache under `['league', 'state']`, so every screen follows at once and nothing
 * is asked a second time. A read of the state still out is cancelled first. The change log is marked stale: the write added a line to it, and the Log screen (when it is on
 * screen) reads it again.
 *
 * An answer with no state (a server that forgot it) cannot replace the cache, so the league is read again instead.
 */
export function applyWriteAnswer(client: QueryClient, answer: WriteAnswer): void {
  if (answer.state) {
    // A read that started before the write would otherwise land after it and put the older state back.
    void client.cancelQueries({ queryKey: LEAGUE_STATE_KEY });
    client.setQueryData<ApiPage<LeagueState>>(LEAGUE_STATE_KEY, { data: answer.state, meta: {} });
  } else {
    void client.invalidateQueries({ queryKey: LEAGUE_STATE_KEY });
  }
  void client.invalidateQueries({ queryKey: AUDIT_KEY, refetchType: 'active' });
}

/** The toast of a write that went through: the server's own sentence, or the plain "nothing to save" for `changed: false`. */
export function toastForAnswer(answer: WriteAnswer, fallback: string): void {
  if (!answer.changed) {
    toast({ message: answer.message || 'No changes to save.', tone: 'info' });
    return;
  }
  toast({ message: answer.message || fallback, tone: 'success' });
}

/** One sentence for a failed write: a field's own message for a 422, the server's sentence otherwise, and a plain one offline. */
export function failureMessage(error: unknown): string {
  if (isApiError(error)) {
    if (error.isNetwork()) return "Couldn't save. Check your connection.";
    if (error.isForbidden()) return 'Only the approved league editors can change the league.';
    if (error.isValidation()) {
      if (error.reason === 'too_large') return 'That picture is too large for the server. Choose a smaller one.';
      const first = Object.values(error.fields).find((messages) => messages.length > 0)?.[0];
      if (first) return first;
    }
  }
  return errorSentence(error as ErrorLike);
}

/**
 * Tells the person a write failed: an error haptic and a toast. A 403 also reads the league again, because the person may
 * have been taken off the editor list, and then the screen shows the "no access" state.
 */
export function reportFailure(client: QueryClient, error: unknown): void {
  haptic('error');
  if (isApiError(error) && error.isForbidden()) void client.invalidateQueries({ queryKey: LEAGUE_STATE_KEY });
  toast({ message: failureMessage(error), tone: 'danger' });
}

/**
 * The league state for an editor screen. `forbidden` is true when the state says the person cannot edit, or the server
 * refused the read (403). Until the state is there, `state` is undefined and the screen shows its loading or error state.
 */
export function useAdminState() {
  const query = useLeagueState();
  const state = query.data?.data;
  const forbidden = state !== undefined ? !state.can_edit : query.isError && isForbiddenError(query.error);
  return { query, state, forbidden };
}

/**
 * Runs one job at a time. A second press while the first is out starts nothing, and `busy` is true meanwhile (for a spinner
 * on the button). `busy` is not set after the owner is gone.
 */
export function useSingleFlight() {
  const flying = useRef(false);
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async (job: () => Promise<void>): Promise<void> => {
    if (flying.current) return;
    flying.current = true;
    setBusy(true);
    try {
      await job();
    } finally {
      flying.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);

  return { busy, run };
}

/**
 * Reads the league again and answers its state, or `null` when the read failed (the saved state is then not "fresh", and a
 * caller that wants fresh values must not use it). The match editor calls it after a `stale` answer.
 */
export function useReloadLeague(): () => Promise<LeagueState | null> {
  const { refetch } = useLeagueState();
  return useCallback(async () => {
    const result = await refetch();
    return result.isError ? null : (result.data?.data ?? null);
  }, [refetch]);
}
