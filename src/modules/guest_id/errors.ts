/**
 * How the Guest ID screens read a failed call. The portal says what is wrong with the phone's registration in the `reason` of a
 * 403 (`device_required`, `device_pending`, `device_revoked`), and the other refusals of this module in the `reason` of a 409
 * (`device_limit`, `code_expired`, `not_removable`) or in the status (429, 502). These helpers keep that reading in one place.
 */
import { isApiError } from '@/lib/api';

import type { DeviceState } from './schemas';

/** The 403 reasons that mean "this phone's registration is not good (any more)". */
export const REFUSALS = ['device_required', 'device_pending', 'device_revoked'] as const;
export type Refusal = (typeof REFUSALS)[number];

/** The refusal a 403 carries, or null for any other error. */
export function refusalOf(error: unknown): Refusal | null {
  if (!isApiError(error) || error.status !== 403) return null;
  const reason = error.reason ?? '';
  return (REFUSALS as readonly string[]).includes(reason) ? (reason as Refusal) : null;
}

/**
 * The device state a refusal stands for, so that the screen can return to the matching state at once instead of waiting for
 * another answer: waiting for approval, refused, or not registered.
 */
export function stateAfterRefusal(refusal: Refusal, previous: DeviceState | undefined): DeviceState {
  const device = previous?.device ?? null;
  if (refusal === 'device_pending') return { status: 'pending', email_verified: true, device };
  if (refusal === 'device_revoked') return { status: 'revoked', email_verified: true, device };
  return { status: 'no_device', email_verified: false, device: null };
}

/** The remote Guest ID service did not answer: the portal says 502 `upstream_failed`. */
export function isUpstreamDown(error: unknown): boolean {
  return isApiError(error) && (error.status === 502 || error.code === 'upstream_failed');
}

/** The person already holds two phones (409, reason `device_limit`). */
export function isDeviceLimit(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && error.reason === 'device_limit';
}

/** The emailed code is too old (409, reason `code_expired`). */
export function isCodeExpired(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && error.reason === 'code_expired';
}

/** Too many tries: the portal limits wrong codes and registrations. */
export function isTooManyTries(error: unknown): boolean {
  return isApiError(error) && error.status === 429;
}

/** 403 `shared_device`: the portal refuses to register a phone that is shared. */
export function isSharedRefusal(error: unknown): boolean {
  return isApiError(error) && error.status === 403 && error.reason === 'shared_device';
}

export const MESSAGE_CODE_LOCKED = 'Too many tries. Wait 10 minutes.';

export const MESSAGE_DEVICE_LIMIT =
  'You can use Guest ID on two phones, and you already have two. Ask an Admin to reject or revoke one, then try again.';

export const MESSAGE_UPSTREAM_TITLE = 'Guest ID is not answering right now';

export const MESSAGE_SHARED = 'Guest ID is not available on a shared phone';

/** "Too many tries. Wait 12 minutes." from the server's Retry-After, or "Wait a while" when it did not say. */
export function tooManyRegistrationsSentence(error: unknown): string {
  const seconds = isApiError(error) ? error.retryAfter : null;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return 'Too many tries. Wait a while and try again.';
  }
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Too many tries. Wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}
