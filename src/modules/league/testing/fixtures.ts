/**
 * Test helpers of the National League module: a made-up tournament (six teams "Team A" to "Team F", no real people), the
 * answers of `GET /league` on the fake server, and the capability lists. Tests only; the app never imports this folder.
 *
 * `leagueState()` builds the state as the server would send it: the table is worked out from the results given (3 points a
 * win, 1 a draw, then goal difference, goals for and the team code), so a test only states the scores it cares about.
 */
import { ok } from '@/testing/envelope';
import type { FakeServer } from '@/testing/fakeServer';

/** Everyone holds `league.access`; `league.menu` follows the Mobile menu setting. */
export const LEAGUE_CAPS = ['league.access', 'league.menu'];
export const EDITOR_CAPS = [...LEAGUE_CAPS, 'league.edit'];

export type Raw = Record<string, unknown>;

/** The flag URL of a country, as the v1 state gives it: on the portal, so it needs the bearer. */
export function flagUrl(country: string): string {
  return `https://portal.coracoraresorts.com/api/v1/league/flags/png/${country}`;
}

export const TROPHY_URL = 'https://portal.example.test/storage/league/trophy.png';

const COUNTRIES = ['mv', 'lk', 'in', 'bd', 'np', 'pk'] as const;
const COUNTRY_NAMES = ['Maldives', 'Sri Lanka', 'India', 'Bangladesh', 'Nepal', 'Pakistan'] as const;
const CODES = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

/** Team number `n` (1 to 6): id `n`, code A to F, a flag, no logo. */
export function team(n: number, overrides: Raw = {}): Raw {
  return {
    id: n,
    code: CODES[n - 1],
    name: `Team ${CODES[n - 1]}`,
    country_code: COUNTRIES[n - 1],
    country_name: COUNTRY_NAMES[n - 1],
    flag_url: flagUrl(COUNTRIES[n - 1]),
    logo_url: null,
    ...overrides,
  };
}

/** The 15 pairings of a six-team round robin, in match order (match 1 is team 1 against team 2). */
const PAIRINGS: readonly (readonly [number, number])[] = [
  [1, 2], [3, 4], [5, 6],
  [1, 3], [2, 5], [4, 6],
  [1, 4], [2, 6], [3, 5],
  [1, 5], [2, 4], [3, 6],
  [1, 6], [2, 3], [4, 5],
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The kick-off of a league match: three a night from the 23rd of November 2026 at 18:00, 19:00 and 20:00. */
function kickoff(no: number): { at: string; label: string } {
  const night = Math.floor((no - 1) / 3);
  const slot = (no - 1) % 3;
  const date = new Date(Date.UTC(2026, 10, 23 + night));
  const hour = 18 + slot;
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return {
    at: `2026-11-${dd}T${hour}:00`,
    label: `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} · ${hour}:00`,
  };
}

export interface MatchOptions {
  status?: string;
  /** [home, away]. A score makes the match completed unless `status` says otherwise. */
  score?: readonly [number, number];
  extraTime?: boolean;
  penalties?: readonly [number, number];
  venue?: string | null;
  version?: number;
  overrides?: Raw;
}

function winnerOf(home: number | null, away: number | null, score: readonly [number, number] | undefined, penalties?: readonly [number, number]) {
  if (!score || home === null || away === null) return null;
  if (score[0] !== score[1]) return score[0] > score[1] ? home : away;
  if (penalties) return penalties[0] > penalties[1] ? home : away;
  return null;
}

function match(no: number, stage: string, home: number | null, away: number | null, options: MatchOptions): Raw {
  const { at, label } = no <= 15 ? kickoff(no) : { at: null, label: null };
  const score = options.score;
  const status = options.status ?? (score ? 'completed' : 'upcoming');
  const placeholders: Record<string, [string, string]> = {
    semifinal: ['2nd place', '3rd place'],
    final: ['1st place', 'Semifinal winner'],
  };
  return {
    id: 100 + no,
    no,
    label: stage === 'semifinal' ? 'Semifinal' : stage === 'final' ? 'Grand Final' : `Match ${String(no).padStart(2, '0')}`,
    stage,
    home_team_id: home,
    away_team_id: away,
    home_placeholder: placeholders[stage]?.[0] ?? null,
    away_placeholder: placeholders[stage]?.[1] ?? null,
    kickoff_at: at,
    kickoff_label: label,
    venue: options.venue === undefined ? 'Test Ground' : options.venue,
    status,
    home_score: score ? score[0] : null,
    away_score: score ? score[1] : null,
    extra_time: options.extraTime ?? false,
    home_penalties: options.penalties ? options.penalties[0] : null,
    away_penalties: options.penalties ? options.penalties[1] : null,
    winner_team_id: status === 'completed' ? winnerOf(home, away, score, options.penalties) : null,
    version: options.version ?? 1,
    ...options.overrides,
  };
}

interface Row {
  team_id: number;
  code: string;
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  gd: number;
  pts: number;
  form: string[];
}

/** The table of the completed league matches: points, goal difference, goals for, then the code. */
function table(matches: Raw[]): Raw[] {
  const rows = new Map<number, Row>(
    [1, 2, 3, 4, 5, 6].map((n) => [n, { team_id: n, code: CODES[n - 1], p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, form: [] }]),
  );
  for (const m of matches) {
    if (m.stage !== 'league' || m.status !== 'completed') continue;
    for (const [id, f, a] of [
      [m.home_team_id as number, m.home_score as number, m.away_score as number],
      [m.away_team_id as number, m.away_score as number, m.home_score as number],
    ] as const) {
      const row = rows.get(id)!;
      row.p += 1;
      row.gf += f;
      row.ga += a;
      row.gd = row.gf - row.ga;
      if (f > a) {
        row.w += 1;
        row.pts += 3;
        row.form.push('W');
      } else if (f === a) {
        row.d += 1;
        row.pts += 1;
        row.form.push('D');
      } else {
        row.l += 1;
        row.form.push('L');
      }
    }
  }
  return [...rows.values()]
    .sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.code.localeCompare(b.code))
    .map((row, index) => ({
      ...row,
      pos: index + 1,
      shared_pos: index + 1,
      tied: false,
      decided_by: null,
      zone: index === 0 ? 'final' : index < 3 ? 'semifinal' : 'eliminated',
    }));
}

export interface LeagueStateOptions {
  revision?: number;
  canEdit?: boolean;
  /** Scores of league matches by match number: `{1: [2, 1]}` makes match 1 a 2-1 full-time result. */
  results?: Record<number, readonly [number, number]>;
  /** League matches by number that are live, with their score so far. */
  live?: Record<number, readonly [number, number]>;
  /** Matches by number given another status ("postponed", "cancelled"). */
  statuses?: Record<number, string>;
  /** The semifinal and the final, once their teams are known. */
  knockout?: { semifinal?: MatchOptions & { teams?: readonly [number, number] }; final?: MatchOptions & { teams?: readonly [number, number] } };
  /** The champion's team number. */
  champion?: number | null;
  trophy?: string | null;
  teams?: Raw[];
  tournament?: Raw;
  /** Anything else to put at the top level of the state. */
  extra?: Raw;
}

/** The state as `GET /league` sends it. */
export function leagueState(options: LeagueStateOptions = {}): Raw {
  const { revision = 5, canEdit = false, results = {}, live = {}, statuses = {}, knockout = {}, champion = null, trophy = TROPHY_URL } = options;
  const matches: Raw[] = PAIRINGS.map(([home, away], index) => {
    const no = index + 1;
    const live_ = live[no];
    return match(no, 'league', home, away, {
      score: results[no] ?? live_,
      status: statuses[no] ?? (live_ ? 'live' : results[no] ? 'completed' : 'upcoming'),
    });
  });
  const semifinal = knockout.semifinal;
  const final = knockout.final;
  matches.push(match(16, 'semifinal', semifinal?.teams?.[0] ?? null, semifinal?.teams?.[1] ?? null, semifinal ?? {}));
  matches.push(match(17, 'final', final?.teams?.[0] ?? null, final?.teams?.[1] ?? null, final ?? {}));

  const standings = table(matches);
  const completed = matches.filter((m) => m.status === 'completed');
  const leagueCompleted = completed.filter((m) => m.stage === 'league').length;
  const leader = leagueCompleted > 0 ? (standings[0].team_id as number) : null;
  const knockoutStarted = matches.some((m) => (m.stage === 'semifinal' || m.stage === 'final') && ['live', 'completed'].includes(m.status as string));

  return {
    revision,
    tournament: {
      name: 'Test National League 2026',
      status: champion ? 'completed' : knockoutStarted ? 'semifinal' : 'league',
      stage_label: champion ? 'Champions crowned' : knockoutStarted ? 'Semifinal' : 'League stage',
      champion_team_id: champion,
      trophy_url: trophy,
      tiebreak_order: ['goal_difference', 'goals_for', 'wins', 'head_to_head'],
      league_complete: leagueCompleted === 15,
      league_finalized_at: null,
      knockout_started: knockoutStarted,
      seeding_mismatch: false,
      matches_total: matches.length,
      matches_completed: completed.length,
      league_completed: leagueCompleted,
      upcoming: matches.filter((m) => ['upcoming', 'postponed'].includes(m.status as string)).length,
      leader_team_id: leader,
      teams_locked: false,
      teams_locked_label: null,
      ...options.tournament,
    },
    teams: options.teams ?? [1, 2, 3, 4, 5, 6].map((n) => team(n)),
    matches,
    standings,
    ties: [],
    raw_ties: [],
    can_edit: canEdit,
    ...(canEdit ? { countries: { mv: 'Maldives', lk: 'Sri Lanka' } } : {}),
    ...options.extra,
  };
}

export interface LeagueRoutes {
  /** The state the fake server holds. Replace it (or change its revision) to play a change from another phone. */
  state: Raw;
  /** Every `since` the app sent, in order (`undefined` for a request without one). */
  sinces: (string | string[] | undefined)[];
}

/**
 * Puts `GET /league` on the fake server: it answers `{unchanged: true, revision}` when `since` is the current revision and
 * the whole state otherwise, as the portal does. Change `routes.state` between calls to play an edit.
 */
export function installLeagueRoutes(server: FakeServer, state: Raw = leagueState()): LeagueRoutes {
  const routes: LeagueRoutes = { state, sinces: [] };
  server.get('/league', (request) => {
    const since = request.query.since;
    routes.sinces.push(since);
    const revision = routes.state.revision as number;
    if (typeof since === 'string' && /^\d+$/.test(since) && Number(since) > 0 && Number(since) === revision) {
      return ok({ unchanged: true, revision });
    }
    return ok(routes.state);
  });
  return routes;
}
