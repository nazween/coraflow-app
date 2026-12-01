import { isApiError } from '@/lib/api';

/**
 * Waits before the next try after a failed registration: 5 s, 30 s, 2 min, then 10 min every time. A success, a
 * sign-out and a denied permission all stop the retries.
 */
export const PUSH_RETRY_DELAYS_MS: readonly number[] = [5_000, 30_000, 120_000, 600_000];

/** The wait after `failures` failed tries in a row (0 = the first failure). */
export function retryDelayFor(failures: number): number {
  const index = Math.min(Math.max(0, Math.floor(failures)), PUSH_RETRY_DELAYS_MS.length - 1);
  return PUSH_RETRY_DELAYS_MS[index];
}

/**
 * Whether trying again later can help. A token failure can pass (Play services or APNs may be slow), and so can
 * no connection, a timeout, 408, 429 and any 5xx. A 401, 403, 404, 409, 422 or 426 repeats on every try, so it
 * is not retried: the auth core and the shell deal with those.
 */
export function isRetryableFailure(error: unknown): boolean {
  if (!isApiError(error)) return true;
  if (error.status === 0) return error.code !== 'aborted';
  return error.status === 408 || error.status === 429 || error.status >= 500;
}
