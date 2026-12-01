/**
 * The writes of the National League editor screens (wave D plan section 5.5, rows NL-05 to NL-13). Every answer is checked
 * with a zod schema before a screen sees it. Only the people on the league's allowlist may write; the server refuses anyone
 * else with a 403. A write needs a connection and is never queued in the outbox: the version check needs the server's answer.
 *
 *   PATCH  /league/matches/{id}          {status, home_score, away_score, extra_time, home_penalties, away_penalties,
 *                                          kickoff_at, venue, version, confirm_overwrite?, override_reason?}
 *   PATCH  /league/teams/{id}            {name, country_code}
 *   POST   /league/teams/{id}/logo       multipart "image" (4096 KB)         DELETE the same path
 *   POST   /league/trophy                multipart "image" (8192 KB)         DELETE the same path
 *   PATCH  /league/settings              {tiebreak_order[], override_reason?}
 *   POST   /league/ties                  {order[], override_reason?}
 *   POST   /league/reseed                {confirm: true, reason}
 *   GET    /league/audit                 the newest 300 entries
 *   POST   /league/audit/{id}/revert     {override_reason?}
 *
 * Each write answers `{changed, message, log_id?, state}`. A conflict is a 409 (`stale`, or `conflict` with a `reason`): see
 * `conflict.ts`. A write carries a new Idempotency-Key on every call (the client makes it), so the repeat after a
 * `confirm_overwrite` or an `override_required` is a new request and never replays the first answer.
 */
import { api } from '@/lib/api';

import { parseAuditList, parseWriteAnswer, type AuditEntry, type WriteAnswer } from './schemas';

const BASE = '/league';

/** The body of `PATCH /league/matches/{id}`. `kickoff_at` is the portal's local time, `YYYY-MM-DDTHH:mm`, with no offset. */
export interface MatchPatch {
  status: string;
  home_score: number | null;
  away_score: number | null;
  extra_time: boolean;
  home_penalties: number | null;
  away_penalties: number | null;
  kickoff_at: string | null;
  venue: string;
  /** The version of the match the editor saw. A write on another version is refused (409 `stale`). */
  version: number;
  confirm_overwrite?: boolean;
  override_reason?: string;
}

/** Saves a match (NL-05). */
export async function updateMatch(id: number, body: MatchPatch): Promise<WriteAnswer> {
  const result = await api.patch<unknown>(`${BASE}/matches/${id}`, body);
  return parseWriteAnswer(result.data);
}

/** Saves a team's name and country (NL-06). `country_code` is `null` for "no country". */
export async function updateTeam(id: number, body: { name: string; country_code: string | null }): Promise<WriteAnswer> {
  const result = await api.patch<unknown>(`${BASE}/teams/${id}`, body);
  return parseWriteAnswer(result.data);
}

/** Replaces a team's logo (NL-07). `form` holds one file part, "image". */
export async function uploadTeamLogo(id: number, form: FormData): Promise<WriteAnswer> {
  const result = await api.upload<unknown>(`${BASE}/teams/${id}/logo`, form);
  return parseWriteAnswer(result.data);
}

/** Removes a team's logo (NL-07). The file stays on the server; the change is in the change log. */
export async function removeTeamLogo(id: number): Promise<WriteAnswer> {
  const result = await api.delete<unknown>(`${BASE}/teams/${id}/logo`);
  return parseWriteAnswer(result.data);
}

/** Replaces the trophy photo (NL-08). */
export async function uploadTrophy(form: FormData): Promise<WriteAnswer> {
  const result = await api.upload<unknown>(`${BASE}/trophy`, form);
  return parseWriteAnswer(result.data);
}

/** Goes back to the drawn trophy (NL-08). */
export async function removeTrophy(): Promise<WriteAnswer> {
  const result = await api.delete<unknown>(`${BASE}/trophy`);
  return parseWriteAnswer(result.data);
}

/** Saves the order of the four tie-breakers (NL-09). Once the knockout has begun it needs an `override_reason`. */
export async function updateSettings(tiebreakOrder: readonly string[], overrideReason?: string): Promise<WriteAnswer> {
  const body: { tiebreak_order: string[]; override_reason?: string } = { tiebreak_order: [...tiebreakOrder] };
  if (overrideReason !== undefined) body.override_reason = overrideReason;
  const result = await api.patch<unknown>(`${BASE}/settings`, body);
  return parseWriteAnswer(result.data);
}

/** Approves an order for teams that are level in the table (NL-10): team ids, best first. */
export async function resolveTie(order: readonly number[], overrideReason?: string): Promise<WriteAnswer> {
  const body: { order: number[]; override_reason?: string } = { order: [...order] };
  if (overrideReason !== undefined) body.override_reason = overrideReason;
  const result = await api.post<unknown>(`${BASE}/ties`, body);
  return parseWriteAnswer(result.data);
}

/** Seeds the semifinal and the final from the final league table (NL-11). Destructive: a changed seat clears its result. */
export async function reseed(reason: string): Promise<WriteAnswer> {
  const result = await api.post<unknown>(`${BASE}/reseed`, { confirm: true, reason });
  return parseWriteAnswer(result.data);
}

/** The change log, newest first, at most 300 entries (NL-12). Editors only. */
export async function fetchAudit(signal?: AbortSignal): Promise<AuditEntry[]> {
  const result = await api.get<unknown>(`${BASE}/audit`, { signal });
  return parseAuditList(result.data);
}

/** Undoes one change (NL-13). */
export async function revertAudit(id: number, overrideReason?: string): Promise<WriteAnswer> {
  const body: { override_reason?: string } = {};
  if (overrideReason !== undefined) body.override_reason = overrideReason;
  const result = await api.post<unknown>(`${BASE}/audit/${id}/revert`, body);
  return parseWriteAnswer(result.data);
}
