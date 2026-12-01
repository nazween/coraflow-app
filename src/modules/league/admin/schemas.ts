/**
 * The shapes of the National League editor screens (wave D plan section 5.5, rows NL-05 to NL-13): what a write answers,
 * what the change log holds, and the small forms (a reason, a team).
 *
 * Every write answers `{changed, message, log_id?, state}`. The state is the same object `GET /league` sends, so it is read
 * with the viewer's own schema (`../schemas`), and the screens put it straight into the query cache. The schemas are loose
 * for the same reason as the viewer's: the answer comes from a server service, a missing key gets a default and an unknown
 * key is kept.
 */
import { z } from 'zod';

import { leagueStateSchema, type LeagueState } from '../schemas';

/** Longest team name the server takes (spaces are collapsed first). */
export const TEAM_NAME_MAX = 40;
/** Longest venue text. */
export const VENUE_MAX = 120;
/** A reason must be at least this long (the server's rule for an override, a reseed and a revert). */
export const REASON_MIN = 5;
export const REASON_MAX = 500;

/** The server's limits for the two kinds of upload, in bytes (4096 KB and 8192 KB). */
export const LOGO_MAX_BYTES = 4 * 1024 * 1024;
export const TROPHY_MAX_BYTES = 8 * 1024 * 1024;

/** The highest score or penalty count the server takes. */
export const SCORE_MAX = 99;

/** A whole number as a number, or as the digits of one. */
const looseNumber = z.union([z.number(), z.string().regex(/^-?\d+$/).transform(Number)]);
const numberOrNull = looseNumber.nullish().transform((value) => value ?? null);
const textOrNull = z
  .string()
  .nullish()
  .transform((value) => value ?? null);
const textOrEmpty = z
  .string()
  .nullish()
  .transform((value) => value ?? '');
const flag = z
  .union([z.boolean(), z.literal(0), z.literal(1)])
  .nullish()
  .transform((value) => value === true || value === 1);

/**
 * What every write answers. `changed: false` means the request held nothing new (no revision moved). `state` is the fresh
 * league state for the person who asked; it is `null` only if a server forgot it, and then the caller reads the league
 * again instead of replacing it.
 */
export const writeAnswerSchema = z.looseObject({
  changed: z
    .boolean()
    .nullish()
    .transform((value) => value ?? true),
  message: textOrEmpty,
  log_id: numberOrNull,
  state: leagueStateSchema.nullish().transform((value) => value ?? null),
});
export type WriteAnswer = z.infer<typeof writeAnswerSchema>;

/** One entry of the change log (NL-12). `before` and `after` are whatever the service recorded; see `format.ts`. */
export const auditEntrySchema = z.looseObject({
  id: looseNumber,
  /** ISO 8601 with the portal's offset. */
  at: textOrNull,
  /** The website's own label: "22 Nov 2026 · 14:05". */
  at_label: textOrNull,
  user_code: textOrNull,
  /** "System" for a change the portal made itself. */
  user_name: textOrNull,
  action: textOrEmpty,
  subject: textOrNull,
  before: z.unknown().optional(),
  after: z.unknown().optional(),
  reason: textOrNull,
  reverted: flag,
  revertible: flag,
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

export const auditListSchema = z
  .array(auditEntrySchema)
  .nullish()
  .transform((value) => value ?? []);

/** Reads the answer of a write. */
export function parseWriteAnswer(data: unknown): WriteAnswer {
  return writeAnswerSchema.parse(data);
}

/** Reads the answer of `GET /league/audit`. */
export function parseAuditList(data: unknown): AuditEntry[] {
  return auditListSchema.parse(data);
}

export type { LeagueState };

// ---------------------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------------------

/** The reason of an override, a reseed or a revert: trimmed, 5 to 500 characters. */
export const reasonSchema = z
  .string()
  .trim()
  .min(REASON_MIN, `Give a reason of at least ${REASON_MIN} characters.`)
  .max(REASON_MAX, `Keep the reason under ${REASON_MAX} characters.`);

export const reasonFormSchema = z.object({ reason: reasonSchema });
export type ReasonFormValues = z.infer<typeof reasonFormSchema>;

/** The team sheet. An empty `country_code` means "no country". */
export const teamFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a team name.').max(TEAM_NAME_MAX, `Keep the name under ${TEAM_NAME_MAX} characters.`),
  country_code: z.string(),
});
export type TeamFormValues = z.infer<typeof teamFormSchema>;
