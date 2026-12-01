/**
 * Turns what a failed call throws into what a sign-in screen shows: sentences under the fields (the server's 422
 * `fields`, mapped to the form's own names) and one sentence for the form as a whole.
 *
 * A screen never needs to look at status codes. It keeps the typed values whatever happens, so a lost connection
 * or a lockout never costs the person their typing.
 */
import { isApiError } from '@/lib/api';

export interface ErrorView {
  /** The first message for each form field the server named. */
  fields: Record<string, string>;
  /** A sentence about the form as a whole (lockout, no connection, an answer for no particular field), or null. */
  banner: string | null;
}

const GENERIC = 'Something went wrong. Please try again.';

/** "1 minute", "14 minutes", "20 seconds": the wait from Retry-After, rounded up to whole minutes from a minute on. */
export function waitText(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'a moment';
  if (seconds < 60) {
    const whole = Math.ceil(seconds);
    return `${whole} ${whole === 1 ? 'second' : 'seconds'}`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/** The wait the server asked for, in seconds: the Retry-After header, else the `retry_after` of the error body. */
export function retryAfterSeconds(error: { retryAfter: number | null; extra: Record<string, unknown> }): number | null {
  if (typeof error.retryAfter === 'number' && error.retryAfter > 0) return error.retryAfter;
  const fromBody = error.extra.retry_after;
  return typeof fromBody === 'number' && fromBody > 0 ? fromBody : null;
}

/** "Too many tries. Try again in 14 minutes." (the server's own sentence when it gave no wait). */
export function lockoutSentence(error: { message: string; retryAfter: number | null; extra: Record<string, unknown> }): string {
  const wait = retryAfterSeconds(error);
  return wait === null ? error.message : `Too many tries. Try again in ${waitText(wait)}.`;
}

/** "Wrong PIN. 3 tries left." from the 422 the server answers a wrong PIN with (`extra.tries_left`). */
export function wrongPinSentence(error: { extra: Record<string, unknown> }): string {
  const left = error.extra.tries_left;
  if (typeof left !== 'number' || !Number.isFinite(left)) return 'Wrong PIN.';
  return `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`;
}

/**
 * @param fieldMap server field name to the form's field name: `{ user_id: 'staffId', password: 'password' }`.
 *   A server field that is not in the map is shown as the banner, so no refusal is ever swallowed.
 */
export function describeError(error: unknown, fieldMap: Readonly<Record<string, string>> = {}): ErrorView {
  if (!isApiError(error)) return { fields: {}, banner: GENERIC };
  // The person (or a newer sign-in) cancelled it: nothing to say.
  if (error.isAborted()) return { fields: {}, banner: null };

  if (error.status === 429) return { fields: {}, banner: lockoutSentence(error) };

  if (error.status === 422 && Object.keys(error.fields).length > 0) {
    const fields: Record<string, string> = {};
    let banner: string | null = null;
    for (const [name, messages] of Object.entries(error.fields)) {
      const target = fieldMap[name];
      if (target) fields[target] ??= messages[0];
      else banner ??= messages[0];
    }
    return { fields, banner };
  }

  return { fields: {}, banner: error.message.trim() !== '' ? error.message : GENERIC };
}
