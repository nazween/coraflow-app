import { isApiError } from '@/lib/api';

import { clearBadge } from './badge';
import { ensureAndroidChannel } from './channels';
import { resolveDeps } from './native';
import { forgetRegistration, matchesLastRegistration, rememberRegistration } from './records';
import { isRetryableFailure, retryDelayFor } from './retry';
import { clearRetryTimer, state, suspendRegistration } from './state';
import { getPushStatus, setPushStatus } from './status';
import { getFcmToken } from './token';
import { PushError } from './types';
import type {
  PermissionState,
  PushDeps,
  RegisterInput,
  RegisterResult,
  UnregisterOptions,
  UnregisterResult,
} from './types';
import { withTimeout } from './util';

/**
 * Android: a push token change waits this long before it registers, so the echo expo-notifications sends right
 * after the listener is added (it replays the last token it knows) and a burst of changes cost one registration.
 */
export const PUSH_TOKEN_DEBOUNCE_MS = 2_000;

/** The DELETE at sign-out gets this long, once. */
export const UNREGISTER_CAP_MS = 5_000;

/** A registration still running at sign-out is given this long to finish, so that the DELETE comes after its PUT. */
export const IN_FLIGHT_WAIT_MS = 3_000;

function outcome(status: RegisterResult['status'], extra: Partial<RegisterResult> = {}): RegisterResult {
  return { status, registered: false, skipped: false, retryInMs: null, errorCode: null, ...extra };
}

/** A code for the result and the screens. Never the message of a native error, which could hold anything. */
function errorCodeOf(error: unknown): string {
  if (isApiError(error)) return error.code;
  if (error instanceof PushError) return error.code;
  return 'error';
}

async function resolvePermission(deps: PushDeps, ask: boolean): Promise<PermissionState> {
  // Android 13 and later only show the permission prompt once a channel exists.
  await ensureAndroidChannel(deps);
  let permission = await deps.notifications.getPermission();
  // Only a person who has never been asked is prompted. A person who said no is not asked again on every launch;
  // they can switch it on in the system settings and the next registerForPush() call notices.
  if (permission === 'undetermined' && ask) permission = await deps.notifications.requestPermission();
  return permission;
}

function ensureRefreshListener(deps: PushDeps): void {
  if (state.refreshOff === null) {
    try {
      state.refreshOff = deps.messaging.onTokenRefresh(() => {
        const userId = state.userId;
        if (userId === null) return;
        // The token changed, so the skip rule will not match: this registers the new one.
        void startAttempt(deps, userId, false);
      });
    } catch {
      // Without the listener a refreshed token is picked up at the next launch or foreground call.
    }
  }
  if (deps.platform === 'android') ensurePushTokenListener(deps);
}

/**
 * Android only. plugins/with-android-push-owner.js removes React Native Firebase's messaging service, so its
 * onTokenRefresh never fires there. expo-notifications' ExpoFirebaseMessagingService still gets onNewToken, and its
 * push token on Android is the same FCM registration token, so its listener stands in: a token that differs from
 * the one registered last re-runs the registration below (debounced, see PUSH_TOKEN_DEBOUNCE_MS). iOS keeps
 * onTokenRefresh alone.
 */
function ensurePushTokenListener(deps: PushDeps): void {
  if (state.pushTokenOff !== null) return;
  try {
    const subscription = deps.notifications.addPushTokenListener((token) => {
      if (state.userId === null) return;
      // The replay of the token just registered (expo sends it when the listener is added): nothing to do.
      if (token === state.registeredToken) return;
      if (state.pushTokenTimer !== null) clearTimeout(state.pushTokenTimer);
      const generation = state.generation;
      state.pushTokenTimer = setTimeout(() => {
        state.pushTokenTimer = null;
        const userId = state.userId;
        if (userId === null || generation !== state.generation) return;
        void startAttempt(deps, userId, false);
      }, PUSH_TOKEN_DEBOUNCE_MS);
    });
    state.pushTokenOff = () => subscription.remove();
  } catch {
    // Without the listener a changed token is picked up at the next launch or foreground call.
  }
}

function scheduleRetry(deps: PushDeps, userId: string, generation: number): number {
  clearRetryTimer();
  const delay = retryDelayFor(state.retryFailures);
  state.retryFailures += 1;
  state.retryTimer = setTimeout(() => {
    state.retryTimer = null;
    if (generation !== state.generation || state.userId !== userId) return;
    void startAttempt(deps, userId, false);
  }, delay);
  return delay;
}

async function attempt(deps: PushDeps, userId: string, askPermission: boolean, generation: number): Promise<RegisterResult> {
  const gone = () => generation !== state.generation;
  const aborted = () => outcome(getPushStatus(), { errorCode: 'aborted' });

  try {
    if (gone()) return aborted();
    if (getPushStatus() !== 'registered') setPushStatus('registering');

    const permission = await resolvePermission(deps, askPermission);
    if (gone()) return aborted();
    if (permission === 'denied') {
      // A normal state, not an error: no retry loop. A later registerForPush() re-reads the permission.
      clearRetryTimer();
      state.retryFailures = 0;
      setPushStatus('denied');
      return outcome('denied');
    }
    if (permission === 'undetermined') {
      // Asking was not allowed (a silent call) and the person has not been asked yet.
      clearRetryTimer();
      setPushStatus('unknown');
      return outcome('unknown');
    }

    const token = await getFcmToken(deps);
    if (gone()) return aborted();

    const info = await deps.device.getDeviceInfo();
    const facts = { token, appVersion: info.app_version, userId };

    if (await matchesLastRegistration(deps.storage, facts, deps.now())) {
      if (gone()) return aborted();
      clearRetryTimer();
      state.retryFailures = 0;
      state.registeredToken = token;
      ensureRefreshListener(deps);
      setPushStatus('registered');
      return outcome('registered', { registered: true, skipped: true });
    }

    await deps.devices.putDevice(info.id, {
      push_token: token,
      platform: info.platform,
      provider: 'fcm',
      app_version: info.app_version,
      os_version: info.os_version,
    });
    if (gone()) return aborted();

    await rememberRegistration(deps.storage, facts, deps.now());
    clearRetryTimer();
    state.retryFailures = 0;
    state.registeredToken = token;
    ensureRefreshListener(deps);
    setPushStatus('registered');
    return outcome('registered', { registered: true });
  } catch (error) {
    if (gone()) return aborted();
    setPushStatus('failed');
    const retryInMs = isRetryableFailure(error) ? scheduleRetry(deps, userId, generation) : null;
    return outcome('failed', { retryInMs, errorCode: errorCodeOf(error) });
  }
}

/**
 * Registrations run one after another, so a refresh that arrives during a registration waits for it. A second
 * identical call while one is waiting or running gets the same answer instead of a second run.
 */
function startAttempt(deps: PushDeps, userId: string, askPermission: boolean): Promise<RegisterResult> {
  const generation = state.generation;
  const key = `${userId}|${askPermission ? 'ask' : 'silent'}`;
  const pending = state.pending;
  if (pending && pending.key === key && pending.generation === generation) return pending.promise;

  const promise = state.tail.then(() => attempt(deps, userId, askPermission, generation));
  const entry = { key, generation, promise };
  state.pending = entry;
  state.tail = promise;
  void promise.then(() => {
    if (state.pending === entry) state.pending = null;
  });
  return promise;
}

/**
 * Registers this phone for push, once per sign-in and again whenever something changed. Call it after sign-in,
 * and again on app start and on every return to the foreground (it is cheap when nothing changed).
 *
 *  1. Permission: reads it, and shows the system prompt only when the person has never been asked (and
 *     `askPermission` is not false). Denied is a normal state: pushStatus 'denied', no retry loop.
 *  2. The FCM token from React Native Firebase on both platforms (see getFcmToken).
 *  3. PUT /api/v1/devices/{deviceId} {push_token, platform, provider: "fcm", app_version, os_version}, skipped when
 *     token, app version and person match the last successful registration (and it is under a week old).
 *  4. Starts listening for token refreshes, which register again (React Native Firebase's onTokenRefresh, plus on
 *     Android expo-notifications' push token listener, debounced).
 *
 * A failure that can pass (token trouble, no connection, 5xx, 429) retries after 5 s, 30 s, 2 min and then every
 * 10 min until it works or the person signs out. Never throws.
 */
export function registerForPush(input: RegisterInput, overrides?: Partial<PushDeps>): Promise<RegisterResult> {
  const userId = String(input.userId ?? '').trim();
  if (userId === '') return Promise.resolve(outcome('failed', { errorCode: 'no_user' }));
  const deps = resolveDeps(overrides);
  state.userId = userId;
  // A fresh call replaces a retry that was only waiting for its turn.
  clearRetryTimer();
  return startAttempt(deps, userId, input.askPermission !== false);
}

/**
 * Sign-out: asks the server to switch this phone's push row off, and clears what the person left on the phone.
 *
 * It calls DELETE /api/v1/devices/{deviceId} ONCE with a 5 s cap and NEVER queues a retry. A later retry would
 * carry the NEXT person's token and switch off the wrong row (or sign that person out on a 401). When the call
 * fails, the auth core's pending-logout replay, sent with the ended session's own token, switches the row off on
 * the server instead.
 *
 * Also stops the retries and the refresh listener, forgets the last registration, clears the app icon badge and
 * removes the notifications still in the tray (they belong to the person who left). Call it BEFORE the token is
 * wiped, or pass the ended session's token as `bearer`. Pair it with resetPushToken(). Never throws.
 */
export async function unregisterForPush(options: UnregisterOptions = {}, overrides?: Partial<PushDeps>): Promise<UnregisterResult> {
  const deps = resolveDeps(overrides);
  const running = state.tail;
  suspendRegistration();

  // Let a registration that is still running finish its PUT first, so the DELETE lands after it.
  try {
    await withTimeout(running, IN_FLIGHT_WAIT_MS);
  } catch {
    // Too slow: go on.
  }

  await forgetRegistration(deps.storage);

  const cleanup = Promise.allSettled([
    withTimeout(clearBadge(deps), UNREGISTER_CAP_MS),
    withTimeout(
      Promise.resolve().then(() => deps.notifications.dismissAllNotifications()),
      UNREGISTER_CAP_MS,
    ),
  ]);

  let result: UnregisterResult;
  try {
    const deviceId = await deps.device.getDeviceId();
    await withTimeout(
      deps.devices.deleteDevice(deviceId, { bearer: options.bearer ?? undefined, timeoutMs: UNREGISTER_CAP_MS }),
      UNREGISTER_CAP_MS,
    );
    result = { ok: true, errorCode: null };
  } catch (error) {
    // Not retried, not queued: see above.
    result = { ok: false, errorCode: errorCodeOf(error) };
  }
  await cleanup;
  return result;
}
