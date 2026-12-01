/**
 * What the editor screens (task D-APP-07, `src/modules/league/admin/`) reuse from the viewer. Import from "../shared".
 *
 *   useLeagueState()                    the state query on ['league', 'state'] (sends `since`, keeps the state on "unchanged")
 *   TeamBadge                           a team's flag or logo in a circle, with the team code as the fallback
 *   FlagHeadersProvider, useFlagHeaders the bearer headers a flag request needs, resolved once per screen
 *   TrophyImage                         the trophy picture (a public file) with the trophy icon as the fallback
 *   leagueKeys, LEAGUE_STATE_KEY        the query keys
 *   the state types and the pure helpers (team lookup, status wording, day groups)
 */
export { useLeagueState, useGo, useGoBack, isForbiddenError } from './hooks';
export { LEAGUE_STATE_KEY, leagueKeys, leagueNoticeKeys } from './keys';
export { fetchLeague, fetchLeagueState } from './api';
export { FlagHeadersProvider, useFlagHeaders } from './components/FlagHeaders';
export type { FlagHeaders } from './components/FlagHeaders';
export { TeamBadge } from './components/TeamBadge';
export type { TeamBadgeProps } from './components/TeamBadge';
export { TrophyImage } from './components/TrophyImage';
export { StatusPill } from './components/StatusPill';
export { parseLeagueAnswer, parseLeagueState } from './schemas';
export type {
  LeagueAnswer,
  LeagueMatch,
  LeagueState,
  LeagueTeam,
  LeagueTie,
  LeagueTournament,
  StandingRow,
} from './schemas';
export {
  STATUS_LOOK,
  codeLabel,
  decidedLine,
  decidedShort,
  groupByDay,
  hasScore,
  matchStatus,
  ordinal,
  scoreLabel,
  scoreText,
  sideName,
  sideTeam,
  teamIndex,
  whenText,
} from './state';
export type { MatchStatus, Side, TeamIndex } from './state';
