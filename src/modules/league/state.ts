/**
 * Everything the screens work out from the league state: who plays whom, how a match is worded, which tab a match belongs to,
 * how the days are grouped. Pure functions, no React and no network, so each rule is tested on its own (`state.test.ts`).
 *
 * The words follow the website's own script (`public/js/national-league.js`): "Full time", "To be decided", "1st in the
 * league", "won 4-3 on penalties after extra time". Dates are the server's text (`kickoff_label`, which is in the portal's
 * time zone) or a calendar day read from `kickoff_at` with no zone conversion, so a match never moves to another day.
 */
import { formatDate } from '@/lib/format';
import type { IconName, PillTone } from '@/ui';

import type { LeagueMatch, LeagueState, LeagueTeam, StandingRow } from './schemas';

export type Side = 'home' | 'away';

// ---------------------------------------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------------------------------------

export type MatchStatus = 'upcoming' | 'live' | 'completed' | 'postponed' | 'cancelled';

const STATUSES: readonly MatchStatus[] = ['upcoming', 'live', 'completed', 'postponed', 'cancelled'];

/** The status of a match. A word the app does not know is read as "upcoming", the state before anything happens. */
export function matchStatus(match: Pick<LeagueMatch, 'status'>): MatchStatus {
  return (STATUSES as readonly string[]).includes(match.status) ? (match.status as MatchStatus) : 'upcoming';
}

export interface StatusLook {
  /** The word on the pill. */
  label: string;
  /** The same status inside a spoken sentence: "Team A 2, Team B 1, full time". */
  phrase: string;
  icon: IconName;
  tone: PillTone;
}

/** A status is an icon and a word, never a colour alone. */
export const STATUS_LOOK: Readonly<Record<MatchStatus, StatusLook>> = {
  upcoming: { label: 'Scheduled', phrase: 'scheduled', icon: 'clock', tone: 'sky' },
  live: { label: 'Live', phrase: 'live', icon: 'sparkle', tone: 'coral' },
  completed: { label: 'Full time', phrase: 'full time', icon: 'check-circle', tone: 'teal' },
  postponed: { label: 'Postponed', phrase: 'postponed', icon: 'history', tone: 'grey' },
  cancelled: { label: 'Cancelled', phrase: 'cancelled', icon: 'x-circle', tone: 'danger' },
};

// ---------------------------------------------------------------------------------------------------------
// Teams and sides
// ---------------------------------------------------------------------------------------------------------

export type TeamIndex = ReadonlyMap<number, LeagueTeam>;

/** The teams by id. */
export function teamIndex(state: Pick<LeagueState, 'teams'>): TeamIndex {
  return new Map(state.teams.map((team) => [team.id, team]));
}

/** The team of one side of a match, or null while it is not decided. */
export function sideTeam(match: LeagueMatch, side: Side, teams: TeamIndex): LeagueTeam | null {
  const id = side === 'home' ? match.home_team_id : match.away_team_id;
  return id === null ? null : (teams.get(id) ?? null);
}

/** The name of a side: the team, else the placeholder the server gives ("2nd place"), else "To be decided". */
export function sideName(match: LeagueMatch, side: Side, teams: TeamIndex): string {
  const team = sideTeam(match, side, teams);
  if (team && team.name !== '') return team.name;
  if (team) return `Team ${team.code}`;
  return (side === 'home' ? match.home_placeholder : match.away_placeholder) || 'To be decided';
}

/** "Team A" under a team that now carries a country name, so the drawn letter stays visible. Empty when it adds nothing. */
export function codeLabel(team: LeagueTeam | null): string {
  if (!team || team.code === '') return '';
  return team.name === `Team ${team.code}` ? '' : `Team ${team.code}`;
}

export function ordinal(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '–';
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${suffixes[(v - 20) % 10] ?? suffixes[v] ?? suffixes[0]}`;
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

// ---------------------------------------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------------------------------------

/** A score is shown for a match that is on or finished, when both numbers are in. */
export function hasScore(match: LeagueMatch): boolean {
  const status = matchStatus(match);
  return (status === 'live' || status === 'completed') && match.home_score !== null && match.away_score !== null;
}

/** "2 – 1", or null when there is no score to show. */
export function scoreText(match: LeagueMatch): string | null {
  return hasScore(match) ? `${match.home_score} – ${match.away_score}` : null;
}

/** One side's score: the goals, with the penalty shoot-out score in brackets when there was one ("1 (4)"). Empty without a score. */
export function sideScoreText(match: LeagueMatch, side: Side): string {
  const goals = side === 'home' ? match.home_score : match.away_score;
  const penalties = side === 'home' ? match.home_penalties : match.away_penalties;
  if (goals === null) return '';
  return match.home_penalties !== null && penalties !== null ? `${goals} (${penalties})` : String(goals);
}

/** "Pens 4–3" or "After extra time" under the score of a finished match; empty when it was decided in normal time. */
export function decidedShort(match: LeagueMatch): string {
  if (matchStatus(match) !== 'completed') return '';
  if (match.home_penalties !== null && match.away_penalties !== null) return `Pens ${match.home_penalties}–${match.away_penalties}`;
  return match.extra_time ? 'After extra time' : '';
}

/** "Team A won 4–3 on penalties after extra time", for a finished knockout match. Empty for a league match. */
export function decidedLine(match: LeagueMatch, teams: TeamIndex): string {
  if (matchStatus(match) !== 'completed' || match.stage === 'league') return '';
  const winner = match.winner_team_id === null ? null : (teams.get(match.winner_team_id) ?? null);
  const name = winner ? winner.name || `Team ${winner.code}` : '';
  if (match.home_penalties !== null && match.away_penalties !== null) {
    const high = Math.max(match.home_penalties, match.away_penalties);
    const low = Math.min(match.home_penalties, match.away_penalties);
    return `${name ? `${name} won` : 'Won'} ${high}–${low} on penalties after extra time`;
  }
  if (!name) return match.extra_time ? 'After extra time' : '';
  return `${name} won${match.extra_time ? ' after extra time' : ''}`;
}

/**
 * What a screen reader says for the score of a match: "Team A 2, Team B 1, full time". A finished match adds how it was
 * decided ("after extra time", "penalties 4 to 3"). Without a score it says that the match has none yet.
 */
export function scoreLabel(match: LeagueMatch, teams: TeamIndex): string {
  const home = sideName(match, 'home', teams);
  const away = sideName(match, 'away', teams);
  const status = matchStatus(match);
  if (!hasScore(match)) return `${home} versus ${away}, no score yet, ${STATUS_LOOK[status].phrase}`;
  const parts = [`${home} ${match.home_score}`, `${away} ${match.away_score}`, STATUS_LOOK[status].phrase];
  if (status === 'completed') {
    if (match.home_penalties !== null && match.away_penalties !== null) {
      parts.push(`penalties ${match.home_penalties} to ${match.away_penalties}`);
    } else if (match.extra_time) {
      parts.push('after extra time');
    }
  }
  return parts.join(', ');
}

// ---------------------------------------------------------------------------------------------------------
// Days
// ---------------------------------------------------------------------------------------------------------

/** The calendar day of the kick-off, "2026-11-23", or null when the match has no date. */
export function dayKey(match: LeagueMatch): string | null {
  const match10 = /^\d{4}-\d{2}-\d{2}/.exec(match.kickoff_at ?? '');
  return match10 ? match10[0] : null;
}

export const NO_DATE_HEADING = 'Date to be announced';

/** "Mon, 23 Nov" for a day key; the text of the key itself if it is not a real date. */
export function dayHeading(key: string | null): string {
  if (key === null) return NO_DATE_HEADING;
  return formatDate(key, { weekday: true, year: 'never' }) || key;
}

/** The kick-off as the server wrote it, or "Date to be announced". */
export function whenText(match: LeagueMatch): string {
  return match.kickoff_label || NO_DATE_HEADING;
}

function byKickoff(a: LeagueMatch, b: LeagueMatch): number {
  if (a.kickoff_at !== b.kickoff_at) {
    if (a.kickoff_at === null) return 1;
    if (b.kickoff_at === null) return -1;
    return a.kickoff_at < b.kickoff_at ? -1 : 1;
  }
  return a.no - b.no;
}

export interface DayGroup {
  /** The day key, or "none" for the matches with no date. */
  key: string;
  heading: string;
  matches: LeagueMatch[];
}

/**
 * Groups matches by the day they kick off. `order` is the direction of the days and of the matches inside a day; matches
 * with no date always come last.
 */
export function groupByDay(matches: readonly LeagueMatch[], order: 'asc' | 'desc' = 'asc'): DayGroup[] {
  const sorted = [...matches].sort(byKickoff);
  const dated = sorted.filter((match) => dayKey(match) !== null);
  const undated = sorted.filter((match) => dayKey(match) === null);
  const ordered = order === 'asc' ? dated : dated.reverse();

  const groups: DayGroup[] = [];
  for (const match of ordered) {
    const key = dayKey(match) as string;
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.matches.push(match);
    else groups.push({ key, heading: dayHeading(key), matches: [match] });
  }
  if (undated.length > 0) {
    groups.push({ key: 'none', heading: NO_DATE_HEADING, matches: order === 'asc' ? undated : undated.reverse() });
  }
  return groups;
}

// ---------------------------------------------------------------------------------------------------------
// What each tab shows
// ---------------------------------------------------------------------------------------------------------

/**
 * The Fixtures tab: every match that has not finished (scheduled, live, postponed, cancelled), except a knockout match whose
 * teams are not decided yet, which is shown on the Knockout tab.
 */
export function fixturesOf(state: LeagueState): LeagueMatch[] {
  return state.matches.filter(
    (match) =>
      matchStatus(match) !== 'completed' && (match.stage === 'league' || (match.home_team_id !== null && match.away_team_id !== null)),
  );
}

/** The Results tab: the finished matches. */
export function resultsOf(state: LeagueState): LeagueMatch[] {
  return state.matches.filter((match) => matchStatus(match) === 'completed');
}

export interface Knockout {
  /** One card each. The league has one semifinal (2nd against 3rd); the screen draws as many as the state holds. */
  semifinals: LeagueMatch[];
  final: LeagueMatch | null;
}

export function knockoutOf(state: LeagueState): Knockout {
  return {
    semifinals: state.matches.filter((match) => match.stage === 'semifinal').sort((a, b) => a.no - b.no),
    final: state.matches.find((match) => match.stage === 'final') ?? null,
  };
}

/** What the knockout card says about where a side comes from: "2nd in the league", "Semifinal winner". */
export function seedLabel(match: LeagueMatch, side: Side, state: LeagueState, teams: TeamIndex): string {
  const seats: Record<string, Partial<Record<Side, number>>> = { semifinal: { home: 2, away: 3 }, final: { home: 1 } };
  const position = seats[match.stage]?.[side];
  const known = (side === 'home' ? match.home_team_id : match.away_team_id) !== null;
  if (!position) return known ? 'Semifinal winner' : 'Winner of the semifinal';
  if (known) return `${ordinal(position)} in the league`;
  const row = state.standings[position - 1];
  const current = row ? teams.get(row.team_id) : undefined;
  return state.tournament.league_completed > 0 && current ? `Currently ${current.name} (provisional)` : 'Decided by the league';
}

/** "Semifinal" or "Grand Final", and the line under it. */
export function knockoutTitle(match: LeagueMatch): { title: string; subtitle: string } {
  if (match.stage === 'final') return { title: match.label || 'Grand Final', subtitle: '1st v semifinal winner' };
  return { title: match.label || 'Semifinal', subtitle: '2nd v 3rd · winner reaches the final' };
}

// ---------------------------------------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------------------------------------

/** The rows in table order. */
export function standingRows(state: LeagueState): StandingRow[] {
  return [...state.standings].sort((a, b) => (a.pos > 0 && b.pos > 0 ? a.pos - b.pos : 0));
}

/** The place shown in the first column: the position, or "=2" for a team that shares one once games have been played. */
export function posLabel(row: StandingRow, state: LeagueState): string {
  if (state.tournament.league_completed === 0) return String(row.pos);
  return row.tied ? `=${row.shared_pos}` : String(row.pos);
}

/** Where the row's team stands for the knockout. */
export function zoneText(row: StandingRow): string {
  if (row.pos === 1) return 'Grand Final place';
  return row.pos <= 3 ? 'Semifinal place' : 'Outside the knockout places';
}

/** The whole row as one sentence for a screen reader, which hears the team cell and not the scrolling numbers. */
export function standingLabel(row: StandingRow, team: LeagueTeam | null, state: LeagueState): string {
  const name = team ? team.name || `Team ${team.code}` : `Team ${row.code}`;
  const place = row.tied && state.tournament.league_completed > 0 ? `joint ${ordinal(row.shared_pos)}` : ordinal(row.pos);
  const stats = `played ${row.p}, won ${row.w}, drawn ${row.d}, lost ${row.l}, goals for ${row.gf}, against ${row.ga}, goal difference ${signed(row.gd)}`;
  const zone = state.tournament.league_completed > 0 ? `, ${zoneText(row).toLowerCase()}` : '';
  return `${place}, ${name}, ${plural(row.pts, 'point', 'points')}, ${stats}${zone}`;
}

// ---------------------------------------------------------------------------------------------------------
// The header
// ---------------------------------------------------------------------------------------------------------

export function championOf(state: LeagueState, teams: TeamIndex): LeagueTeam | null {
  const id = state.tournament.champion_team_id;
  return id === null ? null : (teams.get(id) ?? null);
}

export function leaderOf(state: LeagueState, teams: TeamIndex): LeagueTeam | null {
  const id = state.tournament.leader_team_id;
  return id === null ? null : (teams.get(id) ?? null);
}

export type Standing = { kind: 'champion' | 'leader'; team: LeagueTeam } | { kind: 'tied' | 'none' };

/** Who the header card talks about: the champion once there is one, else the leader, else a word about why there is none. */
export function headline(state: LeagueState, teams: TeamIndex): Standing {
  const champion = championOf(state, teams);
  if (champion) return { kind: 'champion', team: champion };
  const leader = leaderOf(state, teams);
  if (leader) return { kind: 'leader', team: leader };
  return state.tournament.league_completed > 0 ? { kind: 'tied' } : { kind: 'none' };
}

/** "4 of 17 matches played". */
export function progressLine(state: LeagueState): string {
  const { matches_completed: done, matches_total: total } = state.tournament;
  return `${done} of ${plural(total, 'match', 'matches')} played`;
}
