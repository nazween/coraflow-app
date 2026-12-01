/**
 * What a poster shows, worked out from the league state (decision D11: there is no poster endpoint; the app draws it).
 *
 * `buildPoster(state, type)` is pure. It lists the rows to draw, the text of each, and `imageKeys`: one key for every picture
 * the poster loads (a flag next to a team, the trophy). The screen keeps the Share button off until every one of those has
 * loaded or failed, so the shared image never has a flag half drawn. A key belongs to one place on the poster ("fixture-3-home"),
 * not to one team: the same flag drawn five times is five pictures, and the poster waits for all five.
 */
import { formatDate } from '@/lib/format';

import type { LeagueMatch, LeagueState, LeagueTeam } from './schemas';
import { decidedShort, hasScore, matchStatus, sideName, sideScoreText, sideTeam, teamIndex, whenText, type Side, type TeamIndex } from './state';

export type PosterType = 'fixtures' | 'knockout';

export const POSTER_TYPES: readonly PosterType[] = ['fixtures', 'knockout'];

/** True for the two posters the module draws. */
export function isPosterType(value: unknown): value is PosterType {
  return value === 'fixtures' || value === 'knockout';
}

/** The key of the trophy picture in the poster's header, and of the one in the champion box. */
export const TROPHY_KEY = 'trophy';
export const CHAMPION_TROPHY_KEY = 'champion-trophy';

export interface PosterSide {
  team: LeagueTeam | null;
  name: string;
  /** The key of this side's flag, or null when the team has no flag to load. */
  imageKey: string | null;
}

export interface PosterMatch {
  id: number;
  /** "MATCH 01", "SEMIFINAL" or "GRAND FINAL". */
  label: string;
  /** The kick-off as the server wrote it, or "Date to be announced". */
  when: string;
  /** "", "LIVE", "FT", "POSTPONED" or "CANCELLED". */
  status: string;
  home: PosterSide;
  away: PosterSide;
  /** "2 – 1", or null before there is a score. */
  score: string | null;
  /** Each side's score with the penalty score in brackets ("1 (4)"); empty before there is a score. */
  homeScore: string;
  awayScore: string;
  /** "Pens 4–3" or "After extra time", or empty. */
  decided: string;
  /** The side that won a finished match, or null. */
  winner: Side | null;
}

export interface PosterPlace {
  /** 1, 2 or 3. */
  place: number;
  /** "Direct to the Grand Final" or "Semifinal", with the points once the league has started. */
  note: string;
  /** The team's name once the league has started, else "1st place" and so on. */
  name: string;
  /** The team once the league has started, else null (a "?" badge). */
  team: LeagueTeam | null;
  imageKey: string | null;
}

export interface PosterModel {
  type: PosterType;
  /** "Match fixtures" or "Knockout stage". */
  title: string;
  /** The tournament's name. */
  heading: string;
  /** "Updated 23 Nov 2026". */
  updated: string;
  /** The line under the title pill (fixtures poster) or above the places (knockout poster). */
  intro: string;
  /** The fixtures poster: the league matches. The knockout poster: empty. */
  fixtures: PosterMatch[];
  /** The knockout poster: the three qualification places. */
  places: PosterPlace[];
  /** The knockout poster: the semifinal and the final. */
  semifinal: PosterMatch | null;
  final: PosterMatch | null;
  champion: { team: LeagueTeam | null; name: string; imageKey: string | null };
  trophyUri: string | null;
  /** Every picture the poster loads. */
  imageKeys: string[];
  /**
   * What each of those pictures is, as "key=address", in the same order. When it changes (a new flag in a place, a new
   * trophy), the pictures load again and the poster screen waits for them again.
   */
  imageSignature: string;
  /** The name of the PNG file. */
  fileName: string;
  /** What a screen reader says about the poster preview. */
  summary: string;
}

const STATUS_WORD: Record<string, string> = { live: 'LIVE', completed: 'FT', postponed: 'POSTPONED', cancelled: 'CANCELLED' };

function flagKey(team: LeagueTeam | null, key: string): string | null {
  return team && team.flag_url ? key : null;
}

function posterSide(match: LeagueMatch, side: Side, teams: TeamIndex): PosterSide {
  const team = sideTeam(match, side, teams);
  return { team, name: sideName(match, side, teams), imageKey: flagKey(team, `match-${match.id}-${side}`) };
}

function posterLabel(match: LeagueMatch): string {
  if (match.label) return match.label.toUpperCase();
  if (match.stage === 'league') return `MATCH ${match.no}`;
  return match.stage === 'final' ? 'GRAND FINAL' : 'SEMIFINAL';
}

function posterMatch(match: LeagueMatch, teams: TeamIndex): PosterMatch {
  const status = matchStatus(match);
  const winner =
    status === 'completed' && match.winner_team_id !== null
      ? match.winner_team_id === match.home_team_id
        ? 'home'
        : match.winner_team_id === match.away_team_id
          ? 'away'
          : null
      : null;
  return {
    id: match.id,
    label: posterLabel(match),
    when: whenText(match),
    status: STATUS_WORD[status] ?? '',
    home: posterSide(match, 'home', teams),
    away: posterSide(match, 'away', teams),
    score: hasScore(match) ? `${match.home_score} – ${match.away_score}` : null,
    homeScore: hasScore(match) ? sideScoreText(match, 'home') : '',
    awayScore: hasScore(match) ? sideScoreText(match, 'away') : '',
    decided: decidedShort(match),
    winner,
  };
}

function ordinalWord(n: number): string {
  return ['1st place', '2nd place', '3rd place'][n - 1] ?? `${n}th place`;
}

/** Builds the poster of one type from the state. */
export function buildPoster(state: LeagueState, type: PosterType, now: number = Date.now()): PosterModel {
  const teams = teamIndex(state);
  const trophyUri = state.tournament.trophy_url !== null && state.tournament.trophy_url !== '' ? state.tournament.trophy_url : null;
  const imageKeys: string[] = trophyUri ? [TROPHY_KEY] : [];

  const leagueMatches = state.matches.filter((match) => match.stage === 'league').sort((a, b) => a.no - b.no);
  const fixtures = type === 'fixtures' ? leagueMatches.map((match) => posterMatch(match, teams)) : [];
  const semifinalMatch = state.matches.find((match) => match.stage === 'semifinal') ?? null;
  const finalMatch = state.matches.find((match) => match.stage === 'final') ?? null;
  const semifinal = type === 'knockout' && semifinalMatch ? posterMatch(semifinalMatch, teams) : null;
  const final = type === 'knockout' && finalMatch ? posterMatch(finalMatch, teams) : null;

  const started = state.tournament.league_completed > 0;
  const places: PosterPlace[] = [];
  if (type === 'knockout') {
    state.standings.slice(0, 3).forEach((row, index) => {
      const team = started ? (teams.get(row.team_id) ?? null) : null;
      places.push({
        place: index + 1,
        note: `${index === 0 ? 'Direct to the Grand Final' : 'Semifinal'}${started ? ` · ${row.pts} pts` : ''}`,
        name: team ? team.name || `Team ${team.code}` : ordinalWord(index + 1),
        team,
        imageKey: flagKey(team, `place-${index + 1}`),
      });
    });
  }

  const championId = state.tournament.champion_team_id;
  const championTeam = championId === null ? null : (teams.get(championId) ?? null);
  const champion = {
    team: championTeam,
    name: championTeam ? championTeam.name || `Team ${championTeam.code}` : 'To be crowned',
    imageKey: type === 'knockout' ? flagKey(championTeam, 'champion') : null,
  };

  for (const row of [...fixtures, semifinal, final]) {
    if (!row) continue;
    for (const side of [row.home, row.away]) if (side.imageKey) imageKeys.push(side.imageKey);
  }
  for (const place of places) if (place.imageKey) imageKeys.push(place.imageKey);
  if (champion.imageKey) imageKeys.push(champion.imageKey);
  if (type === 'knockout' && trophyUri) imageKeys.push(CHAMPION_TROPHY_KEY);

  const sources = new Map<string, string>();
  if (trophyUri) {
    sources.set(TROPHY_KEY, trophyUri);
    sources.set(CHAMPION_TROPHY_KEY, trophyUri);
  }
  for (const row of [...fixtures, semifinal, final]) {
    if (!row) continue;
    for (const side of [row.home, row.away]) if (side.imageKey && side.team) sources.set(side.imageKey, side.team.flag_url ?? '');
  }
  for (const place of places) if (place.imageKey && place.team) sources.set(place.imageKey, place.team.flag_url ?? '');
  if (champion.imageKey && champion.team) sources.set(champion.imageKey, champion.team.flag_url ?? '');
  const imageSignature = imageKeys.map((key) => `${key}=${sources.get(key) ?? ''}`).join('\n');

  const title = type === 'fixtures' ? 'Match fixtures' : 'Knockout stage';
  const confirmed = state.tournament.league_complete;
  const intro =
    type === 'fixtures'
      ? `${state.teams.length} teams · single round robin · ${leagueMatches.length} league matches · win 3, draw 1, loss 0`
      : `League qualification${confirmed ? '' : ' · provisional'}`;
  const heading = state.tournament.name || 'National League';

  return {
    type,
    title,
    heading,
    updated: `Updated ${formatDate(now)}`,
    intro,
    fixtures,
    places,
    semifinal,
    final,
    champion,
    trophyUri,
    imageKeys,
    imageSignature,
    fileName: `national-league-${type}.png`,
    summary:
      type === 'fixtures'
        ? `${heading} poster: ${plural(leagueMatches.length, 'league match', 'league matches')}`
        : `${heading} poster: the knockout stage${championTeam ? `, champion ${champion.name}` : ''}`,
  };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
