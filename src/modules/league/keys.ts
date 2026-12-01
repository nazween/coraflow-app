import type { ModuleQueryKey } from '@/lib/query';
import { keys } from '@/lib/query';

/**
 * Query keys of the National League module. Every key starts with `league` (master plan section 9.4). The whole tournament
 * is one answer, so there is one key:
 *
 *   ['league', 'state']     the full state of GET /league (teams, matches, table, can_edit ...)
 *
 * The editor screens (D-APP-07) read the same key, and a write answers with the new state and puts it here.
 */
export const leagueKeys = keys('league');

/** The key of the one state query. */
export const LEAGUE_STATE_KEY: ModuleQueryKey = leagueKeys.custom('state');

/** What a `league` change notice makes stale: the state, and nothing else. Only a screen that is mounted refetches it. */
export function leagueNoticeKeys(): ModuleQueryKey[] {
  return [LEAGUE_STATE_KEY];
}
