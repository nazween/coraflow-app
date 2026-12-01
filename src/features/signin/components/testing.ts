/**
 * Helpers for the tests of the sign-in screens: errors as the API client throws them, and made-up people. Not
 * imported by the app.
 */
import { ApiError } from '@/lib/api';

/** A 422 with field messages, as the server answers a refused form. */
export function validationError(fields: Record<string, string[]>, extra: { reason?: string; extra?: Record<string, unknown> } = {}): ApiError {
  return new ApiError({
    status: 422,
    code: 'validation_failed',
    message: Object.values(fields)[0]?.[0] ?? 'The given data was invalid.',
    fields,
    reason: extra.reason ?? null,
    extra: extra.extra,
  });
}

/** A 429 with the wait the server asked for (Retry-After, in seconds). */
export function lockoutError(retryAfter: number | null): ApiError {
  return new ApiError({
    status: 429,
    code: 'rate_limited',
    message: 'Too many tries. Try again in 14 minutes.',
    retryAfter,
  });
}

/** The client's own "no answer arrived" error. */
export function networkError(): ApiError {
  return new ApiError({ status: 0, code: 'network', message: "Can't reach CoraFlow. Check your connection and try again." });
}

/** The answer of a good sign-in, for mocks of signInWithPassword and the others. */
export const FAKE_PERSON = {
  id: 7,
  staff_id: 'TEST0001',
  name: 'Test Person',
  role: 'Employee',
  department: null,
  position: null,
  avatar_url: '',
} as const;

export function fakeLoginResult(method: 'password' | 'pin' | 'otp_reset' = 'password', forced: 'first_login' | 'new_pin' | null = null) {
  return { user: FAKE_PERSON, forced, sharedDevice: false, method };
}
