/**
 * The payload of `GET /league` (wave D plan section 5.5, research r7 section 3.5): the whole National League in one answer.
 *
 * The state is built by a server service (`TournamentService::state`) and passed on almost as it is, so every object here is
 * "loose": a key this file does not know is kept, and a key that is missing or null gets a plain default instead of failing
 * the whole screen. Only the revision and the tournament object are required; a missing list (teams, matches, standings,
 * ties) is empty, so a half-built tournament shows an empty state instead of an error. The editor screens (D-APP-07) read
 * the same types, so the keys they need (`raw_ties`, `countries`, the tie-break order, the team lock) are here too.
 *
 *   {revision, tournament{...}, teams[...], matches[...], standings[...], ties[...], can_edit, countries?, raw_ties?}
 *   {unchanged: true, revision}                      when `?since=<revision>` is the current revision
 */
import { z } from 'zod';

/** A whole number as a number, or as the digits of one (the server sends numbers; a proxy or a cast may not). */
const looseNumber = z.union([z.number(), z.string().regex(/^-?\d+$/).transform(Number)]);
/** A number that may be missing or null: an id, or a score that is not entered yet. */
const numberOrNull = looseNumber.nullish().transform((value) => value ?? null);
/** A count that is 0 when missing. */
const count = looseNumber.nullish().transform((value) => value ?? 0);
/** A boolean the server may send as 0 or 1; missing is false. */
const flag = z
  .union([z.boolean(), z.literal(0), z.literal(1)])
  .nullish()
  .transform((value) => value === true || value === 1);
/** Text that may be missing or null. An empty text stays empty. */
const textOrNull = z
  .string()
  .nullish()
  .transform((value) => value ?? null);
/** Text a screen always shows something for. */
const textOrEmpty = z
  .string()
  .nullish()
  .transform((value) => value ?? '');
const idList = z
  .array(looseNumber)
  .nullish()
  .transform((value) => value ?? []);
const textList = z
  .array(z.string())
  .nullish()
  .transform((value) => value ?? []);

/** One team. `flag_url` is a v1 URL (it needs the bearer); `logo_url` is a public file. Either may be null. */
export const leagueTeamSchema = z.looseObject({
  id: looseNumber,
  /** The drawn letter: "A", "B" ... */
  code: textOrEmpty,
  name: textOrEmpty,
  country_code: textOrNull,
  country_name: textOrNull,
  flag_url: textOrNull,
  logo_url: textOrNull,
});
export type LeagueTeam = z.infer<typeof leagueTeamSchema>;

/**
 * One match. `stage` is `league`, `semifinal` or `final`; `status` is `upcoming`, `live`, `completed`, `postponed` or
 * `cancelled` (an unknown word is kept and read as "upcoming" by `matchStatus` in state.ts). `kickoff_at` is the portal's
 * local `YYYY-MM-DDTHH:mm` with no offset; `kickoff_label` is the text the website shows ("Mon 23 Nov · 18:00").
 * `version` is what a write must send back (D-APP-07).
 */
export const leagueMatchSchema = z.looseObject({
  id: looseNumber,
  no: looseNumber,
  label: textOrEmpty,
  stage: textOrEmpty,
  home_team_id: numberOrNull,
  away_team_id: numberOrNull,
  /** "2nd place", "Semifinal winner" ...: what stands in for a team that is not known yet. */
  home_placeholder: textOrNull,
  away_placeholder: textOrNull,
  kickoff_at: textOrNull,
  kickoff_label: textOrNull,
  venue: textOrNull,
  status: textOrEmpty,
  home_score: numberOrNull,
  away_score: numberOrNull,
  extra_time: flag,
  home_penalties: numberOrNull,
  away_penalties: numberOrNull,
  winner_team_id: numberOrNull,
  version: count,
});
export type LeagueMatch = z.infer<typeof leagueMatchSchema>;

/**
 * One line of the table. `pos` is the place in the sorted table; `shared_pos` is the first place of the group a tied team
 * stands in. `zone` is `final` (1st), `semifinal` (2nd and 3rd) or `eliminated`.
 */
export const standingRowSchema = z.looseObject({
  team_id: looseNumber,
  code: textOrEmpty,
  p: count,
  w: count,
  d: count,
  l: count,
  gf: count,
  ga: count,
  gd: count,
  pts: count,
  /** The last five results, oldest first: "W", "D" or "L". */
  form: textList,
  pos: count,
  shared_pos: count,
  tied: flag,
  decided_by: textOrNull,
  zone: textOrEmpty,
});
export type StandingRow = z.infer<typeof standingRowSchema>;

/** Teams that are level on every tie-break. `affects_qualification` is true when the tie crosses a knockout place. */
export const leagueTieSchema = z.looseObject({
  team_ids: idList,
  from: count,
  to: count,
  affects_qualification: flag,
});
export type LeagueTie = z.infer<typeof leagueTieSchema>;

export const leagueTournamentSchema = z.looseObject({
  name: textOrEmpty,
  /** `league`, `semifinal`, `final` or `completed`. */
  status: textOrEmpty,
  /** "League stage", "Semifinal", "Grand Final", "Champions crowned". */
  stage_label: textOrEmpty,
  champion_team_id: numberOrNull,
  /** A public file: no header. */
  trophy_url: textOrNull,
  tiebreak_order: textList,
  league_complete: flag,
  league_finalized_at: textOrNull,
  knockout_started: flag,
  seeding_mismatch: flag,
  matches_total: count,
  matches_completed: count,
  league_completed: count,
  upcoming: count,
  leader_team_id: numberOrNull,
  teams_locked: flag,
  teams_locked_label: textOrNull,
});
export type LeagueTournament = z.infer<typeof leagueTournamentSchema>;

const arrayOf = <T extends z.ZodType>(item: T) => z.array(item).nullish().transform((value) => value ?? []);

/** The full state: what every screen of the module is drawn from. */
export const leagueStateSchema = z.looseObject({
  revision: looseNumber,
  tournament: leagueTournamentSchema,
  teams: arrayOf(leagueTeamSchema),
  matches: arrayOf(leagueMatchSchema),
  standings: arrayOf(standingRowSchema),
  ties: arrayOf(leagueTieSchema),
  /** Editors only: the ties with no manual order applied, for the tie screen of D-APP-07. */
  raw_ties: arrayOf(leagueTieSchema),
  can_edit: flag,
  /** Editors only: country code to country name, the list the team sheet picks from. */
  countries: z.record(z.string(), z.string()).nullish().transform((value) => value ?? null),
});
export type LeagueState = z.infer<typeof leagueStateSchema>;

/** `{unchanged: true, revision}`: the answer to `?since=<current revision>`. */
export const leagueUnchangedSchema = z.looseObject({
  unchanged: z.literal(true),
  revision: looseNumber,
});

/** What the server answered: nothing new, or the whole state. */
export type LeagueAnswer = { unchanged: true; revision: number } | { unchanged: false; state: LeagueState };

function isUnchanged(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { unchanged?: unknown }).unchanged === true;
}

/** Checks the full state of `GET /league`. Throws a ZodError when the three lists or the revision are missing. */
export function parseLeagueState(data: unknown): LeagueState {
  return leagueStateSchema.parse(data);
}

/** Reads an answer of `GET /league`: `{unchanged: true, revision}` or the state. */
export function parseLeagueAnswer(data: unknown): LeagueAnswer {
  if (isUnchanged(data)) {
    const { revision } = leagueUnchangedSchema.parse(data);
    return { unchanged: true, revision };
  }
  return { unchanged: false, state: parseLeagueState(data) };
}
