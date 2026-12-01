/**
 * The match sheet's form (task D-APP-07, NL-05): the values the person edits, the rules that decide what the sheet shows,
 * and the body of `PATCH /league/matches/{id}` built from them. Pure functions, no React and no network, so each rule is
 * tested on its own (`match.test.ts`).
 *
 * The rules follow the tournament service (`TournamentService::normaliseMatchInput`):
 *  - the scores count for a live or a finished match; for any other status they are left out;
 *  - extra time and penalties exist for the knockout (a semifinal or the final) only; a shoot-out follows extra time, and it
 *    is only used for a finished game that is level; a knockout game cannot be cancelled;
 *  - the kick-off is the portal's local time: `YYYY-MM-DDTHH:mm` with no offset, which the server takes as it is.
 */
import { z } from 'zod';

import type { LeagueMatch } from '../schemas';
import { matchStatus, type MatchStatus } from '../state';
import type { MatchPatch } from './api';
import { SCORE_MAX, VENUE_MAX } from './schemas';

/** What the match sheet edits. Scores and penalties are numbers (the Stepper's); a clear text is "". */
export interface MatchFormValues {
  status: MatchStatus;
  home_score: number;
  away_score: number;
  extra_time: boolean;
  home_penalties: number;
  away_penalties: number;
  /** `DD-MM-YYYY`, or "" for no date. */
  kickoff_date: string;
  /** `HH:MM`, 24 hours, or "" for no time. */
  kickoff_time: string;
  venue: string;
}

/** A semifinal or the final. */
export function isKnockout(match: Pick<LeagueMatch, 'stage'>): boolean {
  return match.stage !== 'league';
}

/** A live or a finished match has a score. */
export function isScored(status: MatchStatus): boolean {
  return status === 'live' || status === 'completed';
}

/** The statuses an editor may pick: a knockout game cannot be cancelled (it needs a winner), so postpone it instead. */
export function statusChoices(match: Pick<LeagueMatch, 'stage'>): MatchStatus[] {
  const all: MatchStatus[] = ['upcoming', 'live', 'completed', 'postponed', 'cancelled'];
  return isKnockout(match) ? all.filter((status) => status !== 'cancelled') : all;
}

/** The extra time switch is for a knockout game that has a score. */
export function showExtraTime(values: Pick<MatchFormValues, 'status'>, knockout: boolean): boolean {
  return knockout && isScored(values.status);
}

/** The penalty counters: extra time is on, in a knockout game that has a score. */
export function showPenalties(values: Pick<MatchFormValues, 'status' | 'extra_time'>, knockout: boolean): boolean {
  return showExtraTime(values, knockout) && values.extra_time;
}

/** Whether the shoot-out is part of what is saved: a finished knockout game, level after extra time. */
export function usesShootout(values: MatchFormValues, knockout: boolean): boolean {
  return (
    showPenalties(values, knockout) && values.status === 'completed' && values.home_score === values.away_score
  );
}

// ---------------------------------------------------------------------------------------------------------
// Kick-off: a masked date and time
// ---------------------------------------------------------------------------------------------------------

/** Types `23112026` or `23-11-2026` and gets `23-11-2026`: digits only, the dashes put in as the person types. */
export function maskDate(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
  return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
}

/** Types `1830` or `18:30` and gets `18:30`. */
export function maskTime(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 4);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

/** `2026-11-23T18:00` (the portal's text) to the two fields, `23-11-2026` and `18:00`. Anything unreadable is "no kick-off". */
export function splitKickoff(kickoffAt: string | null): { date: string; time: string } {
  const found = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(kickoffAt ?? '');
  if (!found) return { date: '', time: '' };
  return { date: `${found[3]}-${found[2]}-${found[1]}`, time: `${found[4]}:${found[5]}` };
}

function isRealDate(day: number, month: number, year: number): boolean {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= last;
}

export type KickoffResult = { ok: true; value: string | null } | { ok: false; field: 'kickoff_date' | 'kickoff_time'; message: string };

/**
 * The two fields as the portal's kick-off text, `2026-11-23T18:00`. Both empty is "no kick-off" (`null`). One without the
 * other, a date that does not exist and a time that is not a time are refused with a sentence for the field.
 */
export function joinKickoff(date: string, time: string): KickoffResult {
  const d = date.trim();
  const t = time.trim();
  if (d === '' && t === '') return { ok: true, value: null };
  if (d === '') return { ok: false, field: 'kickoff_date', message: 'Enter the date, or clear the time as well.' };
  if (t === '') return { ok: false, field: 'kickoff_time', message: 'Enter the time, or clear the date as well.' };

  const dm = /^(\d{2})-(\d{2})-(\d{4})$/.exec(d);
  if (!dm || !isRealDate(Number(dm[1]), Number(dm[2]), Number(dm[3]))) {
    return { ok: false, field: 'kickoff_date', message: 'Enter a real date as DD-MM-YYYY.' };
  }
  const tm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  if (!tm) return { ok: false, field: 'kickoff_time', message: 'Enter the time as HH:MM, 24 hours.' };
  return { ok: true, value: `${dm[3]}-${dm[2]}-${dm[1]}T${tm[1]}:${tm[2]}` };
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

/** The sheet's values for a match, as the state holds it now. */
export function formValuesOf(match: LeagueMatch): MatchFormValues {
  const kickoff = splitKickoff(match.kickoff_at);
  return {
    status: matchStatus(match),
    home_score: match.home_score ?? 0,
    away_score: match.away_score ?? 0,
    extra_time: match.extra_time,
    home_penalties: match.home_penalties ?? 0,
    away_penalties: match.away_penalties ?? 0,
    kickoff_date: kickoff.date,
    kickoff_time: kickoff.time,
    venue: match.venue ?? '',
  };
}

const count = z.number().int().min(0, 'Enter a whole number from 0 to 99.').max(SCORE_MAX, 'Enter a whole number from 0 to 99.');

/** The words under the extra time switch of a level knockout game that has none. */
export const SHOOTOUT_HINT = 'A level knockout game goes to extra time and then penalties. Switch on extra time to enter the shoot-out.';

/**
 * The rules the sheet checks before it sends anything (the server checks them again). `stage` is the match's stage: the
 * knockout rules apply to anything but `league`.
 */
export function matchFormSchema(stage: string) {
  const knockout = stage !== 'league';
  return z
    .object({
      status: z.enum(['upcoming', 'live', 'completed', 'postponed', 'cancelled']),
      home_score: count,
      away_score: count,
      extra_time: z.boolean(),
      home_penalties: count,
      away_penalties: count,
      kickoff_date: z.string(),
      kickoff_time: z.string(),
      venue: z.string().max(VENUE_MAX, `Keep the venue under ${VENUE_MAX} characters.`),
    })
    .superRefine((values, context) => {
      const kickoff = joinKickoff(values.kickoff_date, values.kickoff_time);
      if (!kickoff.ok) context.addIssue({ code: 'custom', path: [kickoff.field], message: kickoff.message });

      if (knockout && values.status === 'cancelled') {
        context.addIssue({ code: 'custom', path: ['status'], message: 'A knockout game cannot be cancelled. Postpone it instead.' });
      }
      if (knockout && values.status === 'completed' && values.home_score === values.away_score) {
        if (!values.extra_time) {
          context.addIssue({ code: 'custom', path: ['extra_time'], message: SHOOTOUT_HINT });
        } else if (values.home_penalties === values.away_penalties) {
          context.addIssue({ code: 'custom', path: ['home_penalties'], message: 'The penalty shoot-out cannot end level.' });
        }
      }
    });
}

/** The two things a resend can add to the body. */
export interface MatchResend {
  confirm_overwrite?: boolean;
  override_reason?: string;
}

/**
 * The body of `PATCH /league/matches/{id}` for the values on the sheet: only what the status and the stage allow is filled,
 * the rest is left empty, so a field the sheet no longer shows cannot reach the server. `version` is the match's own, which
 * is what the server checks (409 `stale`).
 */
export function matchPatch(match: LeagueMatch, values: MatchFormValues, resend: MatchResend = {}): MatchPatch {
  const knockout = isKnockout(match);
  const scored = isScored(values.status);
  const shootout = usesShootout(values, knockout);
  const kickoff = joinKickoff(values.kickoff_date, values.kickoff_time);

  const body: MatchPatch = {
    status: values.status,
    home_score: scored ? values.home_score : null,
    away_score: scored ? values.away_score : null,
    extra_time: showExtraTime(values, knockout) ? values.extra_time : false,
    home_penalties: shootout ? values.home_penalties : null,
    away_penalties: shootout ? values.away_penalties : null,
    kickoff_at: kickoff.ok ? kickoff.value : null,
    venue: values.venue.trim(),
    version: match.version,
  };
  if (resend.confirm_overwrite) body.confirm_overwrite = true;
  if (resend.override_reason !== undefined) body.override_reason = resend.override_reason;
  return body;
}
