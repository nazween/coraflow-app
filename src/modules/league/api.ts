/**
 * The read of the National League (wave D plan section 5.5, NL-01).
 *
 *   GET /league?since=<revision>   -> {unchanged: true, revision}   when the revision is still the current one
 *                                  -> the full state                 otherwise (and when `since` is left out)
 *
 * The phone keeps the last state it was given. Asking again sends that state's revision as `since`; "unchanged" means the
 * state on the phone is still right, so the cached object is handed back as it is (the same object, so nothing on screen
 * redraws). There is no timer: a refetch comes from opening the screen, pulling to refresh, coming back online, or a
 * `league` change notice (module.ts).
 */
import { api } from '@/lib/api';

import { parseLeagueAnswer, type LeagueAnswer, type LeagueState } from './schemas';

/**
 * GET /league. `since` is the revision the phone already holds; leave it out for the full state. A revision of 0 or less
 * is never sent (the server treats it as "no revision" too).
 */
export async function fetchLeague(since: number | undefined, signal?: AbortSignal): Promise<LeagueAnswer> {
  const query = since !== undefined && Number.isFinite(since) && since > 0 ? { since } : undefined;
  const { data } = await api.get<unknown>('/league', { query, signal });
  return parseLeagueAnswer(data);
}

/**
 * The state to show after one more read, given the state the phone already holds (or `undefined` on the first read).
 *
 *  - the server sends a state: that is the new state;
 *  - the server says "unchanged" and the phone holds the state of that revision: the cached object is kept as it is;
 *  - the server says "unchanged" but the phone holds nothing (or another revision): the cache cannot be trusted, so the
 *    full state is asked for again, once, without `since`.
 */
export async function fetchLeagueState(cached: LeagueState | undefined, signal?: AbortSignal): Promise<LeagueState> {
  const answer = await fetchLeague(cached?.revision, signal);
  if (!answer.unchanged) return answer.state;
  if (cached && cached.revision === answer.revision) return cached;

  const full = await fetchLeague(undefined, signal);
  if (full.unchanged) throw new Error('The league answered "unchanged" to a request that had no revision.');
  return full.state;
}
