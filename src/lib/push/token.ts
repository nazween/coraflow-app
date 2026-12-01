import { resolveDeps } from './native';
import { clearTokenStale, forgetRegistration, isTokenStale, markTokenStale } from './records';
import { suspendRegistration } from './state';
import { PushError } from './types';
import type { PushDeps, ResetResult } from './types';
import { withTimeout } from './util';

/** deleteToken() gets this long, in resetPushToken and when a stale token is deleted before a new one is asked for. */
export const DELETE_TOKEN_CAP_MS = 5_000;

/** getToken() asks Google's servers, so it gets longer. */
export const GET_TOKEN_CAP_MS = 20_000;

/** iOS hands the APNs token out a moment after registerDeviceForRemoteMessages: wait up to 10 s, in 500 ms steps. */
export const APNS_POLL_MS = 500;
export const APNS_POLL_TRIES = 20;

/** Anything a native call threw, as a PushError with a fixed message (a native message is never passed on). */
function asPushError(error: unknown): PushError {
  return error instanceof PushError ? error : new PushError('token_failed', 'The FCM token call failed');
}

async function waitForApnsToken(deps: PushDeps): Promise<void> {
  for (let attempt = 0; attempt < APNS_POLL_TRIES; attempt += 1) {
    let apns: string | null = null;
    try {
      apns = await deps.messaging.getAPNSToken();
    } catch {
      apns = null;
    }
    if (typeof apns === 'string' && apns !== '') return;
    if (attempt < APNS_POLL_TRIES - 1) await deps.sleep(APNS_POLL_MS);
  }
  throw new PushError('apns_token_missing', 'iOS has not handed out an APNs token');
}

/**
 * The FCM token of this phone, on both platforms.
 *
 *  1. When the "stale token" flag is set (a sign-out could not delete the previous person's token), the token is
 *     deleted first. If that fails again no token is asked for and this throws, so the old token string can never
 *     reach the next person's registration.
 *  2. iOS only: registerDeviceForRemoteMessages(), then wait until the APNs token exists. Without it getToken()
 *     fails on iOS.
 *  3. getToken().
 *
 * Throws PushError. The message never holds a token.
 */
export async function getFcmToken(overrides?: Partial<PushDeps>): Promise<string> {
  const deps = resolveDeps(overrides);

  if (await isTokenStale(deps.storage)) {
    try {
      await withTimeout(deps.messaging.deleteToken(), DELETE_TOKEN_CAP_MS);
    } catch {
      throw new PushError('stale_token_delete_failed', 'The stale FCM token could not be deleted');
    }
    await clearTokenStale(deps.storage);
  }

  try {
    if (deps.platform === 'ios') {
      await withTimeout(deps.messaging.registerDeviceForRemoteMessages(), GET_TOKEN_CAP_MS);
      await waitForApnsToken(deps);
    }
    const token = await withTimeout(deps.messaging.getToken(), GET_TOKEN_CAP_MS);
    if (typeof token !== 'string' || token === '') throw new PushError('token_empty', 'Firebase returned no token');
    return token;
  } catch (error) {
    throw asPushError(error);
  }
}

/**
 * Throws away this phone's FCM token, so that the next person on a shared phone never registers the previous
 * person's token string (plan section 8). The shell passes this to the auth core for "End shift" and sign-out.
 *
 *  - Stops everything that could register the old person: retries, the token-refresh listener and a registration
 *    that is still running. After this call the phone is not registered; registerForPush() starts again.
 *  - Forgets the last registration.
 *  - Calls deleteToken() (5 s cap). When that fails, for example offline, it sets the "stale token" flag. The flag
 *    lives in the device-scoped part of the key-value store, so the wipe at sign-out keeps it, and the next
 *    getFcmToken() deletes before it asks for a token.
 *
 * Never throws.
 */
export async function resetPushToken(overrides?: Partial<PushDeps>): Promise<ResetResult> {
  const deps = resolveDeps(overrides);
  suspendRegistration();
  await forgetRegistration(deps.storage);
  try {
    await withTimeout(deps.messaging.deleteToken(), DELETE_TOKEN_CAP_MS);
  } catch {
    await markTokenStale(deps.storage);
    return { ok: false, stale: true };
  }
  await clearTokenStale(deps.storage);
  return { ok: true, stale: false };
}
