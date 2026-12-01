/**
 * What the editor screens do with a 409 from the league (wave D plan section 5.5).
 *
 * The server turns every refusal of the tournament service into a 409. The reason `stale` (the match changed since the
 * editor opened it) has the code `stale`; every other reason has the code `conflict` and says why in `reason`:
 *
 *   stale               the match was changed by someone else: reload it and let the editor check the new values
 *   confirm_overwrite   the match already has a confirmed result: ask, then send again with `confirm_overwrite: true`
 *   override_required   the knockout has begun: ask for a reason (5 or more characters), then send again with it
 *   teams_locked        the team picks are final: say so
 *   not_ready           a reseed before the league is over, or while a tie decides who qualifies: say so
 *   already_reverted    the change was undone already: say so and read the log again
 *   not_revertible      that kind of change cannot be undone from here: say so
 *
 * One helper so that every screen treats the reasons the same way: a screen passes what to do for each, and the helper
 * picks. A reason the app does not know (a newer server) goes to `onMessage` with the server's own sentence.
 */
import { isApiError } from '@/lib/api';

export type LeagueConflictKind = 'stale' | 'confirm_overwrite' | 'override_required' | 'message';

/** The reasons the server sends today. */
export type LeagueConflictReason =
  | 'stale'
  | 'confirm_overwrite'
  | 'override_required'
  | 'teams_locked'
  | 'not_ready'
  | 'already_reverted'
  | 'not_revertible';

/** A 409 of the league, read out of an `ApiError`. */
export interface LeagueConflict {
  kind: LeagueConflictKind;
  /** The server's `reason`; `stale` for a stale answer that carries none; an empty text when the server named none. */
  reason: string;
  /** The server's own sentence, written for the person. Never empty. */
  message: string;
  /** The `data` of the error: `{match_id}` for a stale match, `{current: {...}}` for `confirm_overwrite`, else `{}`. */
  data: Record<string, unknown>;
}

const FALLBACK_MESSAGE = 'That change needs another look. Check the league and try again.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads a league conflict out of an error, or returns null when the error is anything else (a 422, a 403, no network ...). */
export function leagueConflictOf(error: unknown): LeagueConflict | null {
  if (!isApiError(error) || error.status !== 409) return null;
  if (error.code !== 'stale' && error.code !== 'conflict') return null;

  const stale = error.code === 'stale' || error.reason === 'stale';
  const reason = stale ? 'stale' : (error.reason ?? '');
  const kind: LeagueConflictKind = stale
    ? 'stale'
    : reason === 'confirm_overwrite'
      ? 'confirm_overwrite'
      : reason === 'override_required'
        ? 'override_required'
        : 'message';

  const data = isRecord(error.extra.data) ? error.extra.data : {};
  return { kind, reason, message: error.message.trim() !== '' ? error.message : FALLBACK_MESSAGE, data };
}

export interface LeagueConflictHandlers {
  /** The match changed since the editor opened it. Reload it. */
  onStale?: (conflict: LeagueConflict) => void | Promise<void>;
  /** The match has a confirmed result. Ask, then send again with `confirm_overwrite: true`. */
  onConfirmOverwrite?: (conflict: LeagueConflict) => void | Promise<void>;
  /** The knockout has begun. Ask for a reason, then send again with `override_reason`. */
  onOverrideRequired?: (conflict: LeagueConflict) => void | Promise<void>;
  /**
   * Every other reason (`teams_locked`, `not_ready`, `already_reverted`, `not_revertible`, one the app does not know), and
   * the kinds above whose own handler is missing. Show `conflict.message`.
   */
  onMessage: (conflict: LeagueConflict) => void | Promise<void>;
}

/**
 * Runs the handler that fits a league conflict and resolves `true` when its work is done. Resolves `false`, and calls
 * nothing, when `error` is not a league conflict: the screen then treats it as any other failure (a 422 under its fields,
 * a 403, no connection). A handler's own failure is not caught here.
 */
export async function handleLeagueConflict(error: unknown, handlers: LeagueConflictHandlers): Promise<boolean> {
  const conflict = leagueConflictOf(error);
  if (conflict === null) return false;

  switch (conflict.kind) {
    case 'stale':
      await (handlers.onStale ?? handlers.onMessage)(conflict);
      break;
    case 'confirm_overwrite':
      await (handlers.onConfirmOverwrite ?? handlers.onMessage)(conflict);
      break;
    case 'override_required':
      await (handlers.onOverrideRequired ?? handlers.onMessage)(conflict);
      break;
    default:
      await handlers.onMessage(conflict);
  }
  return true;
}
