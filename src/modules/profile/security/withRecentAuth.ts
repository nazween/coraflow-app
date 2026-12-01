/**
 * The password check of the sensitive writes (wave A plan 3.4: "every write first calls `RecentFullAuth::require`").
 *
 * Within 15 minutes of a full sign-in the server asks for nothing. Past that it answers 403 `forbidden` with the reason
 * `recent_auth_required`, and wants the SAME call again with the person's password in `current_password`. `withRecentAuth` wraps
 * one such call:
 *
 *   const result = await withRecentAuth((password) => setPin(input, password), prompt.ask);
 *
 *  1. The call runs without a password.
 *  2. If the server asks for one, `ask` opens the password sheet. The sheet runs the call again with what the person typed, and
 *     stays open while it does: a wrong password shows the server's sentence in the sheet and lets the person type again, a lockout
 *     shows the wait, and anything else (a rule of the PIN, a taken Apple account, a lost connection) closes the sheet and reaches
 *     the caller as that error. Closing the sheet reaches the caller as `RecentAuthCancelled`, which is not a failure to report.
 *  3. The sheet asks once for a call. The password lives in the sheet's own field and in the one retry that is in flight; it is
 *     never kept after the call, not in state, not in a log, and not in the next call.
 *
 * Nothing here knows which route it is: a PUT, a DELETE (the password goes in its body) and a POST all follow the same steps.
 */
import { isApiError } from '@/lib/api';

import { RECENT_AUTH_REASON } from './schemas';

/** The person closed the password sheet without confirming. The write did not happen; nothing is shown. */
export class RecentAuthCancelled extends Error {
  constructor() {
    super('The password was not confirmed.');
    this.name = 'RecentAuthCancelled';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isRecentAuthCancelled(error: unknown): error is RecentAuthCancelled {
  return error instanceof RecentAuthCancelled || (error instanceof Error && error.name === 'RecentAuthCancelled');
}

/** True for the 403 that asks for the password again. */
export function needsRecentAuth(error: unknown): boolean {
  return isApiError(error) && error.status === 403 && error.reason === RECENT_AUTH_REASON;
}

/** One more run of the call, with the typed password. */
export type Retry<T> = (password: string) => Promise<T>;

/**
 * Opens the password sheet and settles with what `retry` settles with once the person has confirmed, or rejects with
 * `RecentAuthCancelled` when the sheet is closed. It is the `ask` of `usePasswordPrompt`.
 */
export type PasswordAsker = <T>(retry: Retry<T>) => Promise<T>;

/**
 * Runs `call`, and when the server asks for the password again, runs it once more through `ask` with the password added.
 * Every other error is the caller's.
 */
export async function withRecentAuth<T>(call: (currentPassword?: string) => Promise<T>, ask: PasswordAsker): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (!needsRecentAuth(error)) throw error;
    return ask((password) => call(password));
  }
}
