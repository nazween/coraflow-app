/**
 * The session: who is signed in, and every way a session starts and ends.
 *
 *  - `reduceSession` is the state machine: a pure function from (state, event) to the next state.
 *  - `useSessionStore` (zustand) holds the state; `useSession`, `useMe`, `useSessionStatus` read it.
 *  - The actions (signInWithPassword, signInWithPin, acceptLogin, completeFirstLoginPassword, chooseNewPin,
 *    signOut, endShift, refreshMe, lockApp, unlockApp, replayPendingLogouts) talk to the server through
 *    ./api.ts, keep the token and the PIN secrets in the secure store (src/lib/storage) and move the state.
 *  - `bootSession`, `attachAuthListeners` and `handleAppState` are what AuthProvider calls; they are plain
 *    functions so that they can be tested without React.
 *
 * Rules this file keeps (plan section 2 rows 1 and 4):
 *  - A 401 signs out locally: no logout call (the token is dead), the push token is reset, user data is wiped.
 *  - Ending a session online deletes this phone's push row and logs the token out (5 s each), then wipes.
 *    If the logout did not succeed, the ended session's own token is parked in the secure pendingLogouts slot
 *    BEFORE the wipe and logged out later with that token (replayPendingLogouts). A parked token is never sent
 *    with anyone else's bearer and never emits an auth event, so it cannot sign the next person out.
 *  - Nothing here logs a token, a PIN, a password or a device secret.
 */
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';

import { ApiError, apiEvents, isApiError } from '@/lib/api';
import { getDeviceId, getDeviceInfo } from '@/lib/device';
import { getOutbox } from '@/lib/outbox/instance';
import { kv, registerWipeHook, stored, wipeUserData, type PendingLogout } from '@/lib/storage';

import {
  deleteDevice,
  getMe,
  parseLoginPayload,
  parseMe,
  postFirstLoginPassword,
  postLogin,
  postLogout,
  postNewPin,
  postPinLogin,
} from './api';
import {
  isBiometricEnabled,
  resetUnlockFailures,
  shouldLock,
  unlockWithBiometrics,
  type UnlockResult,
} from './lock';
import {
  isIdleExpired,
  isPhoneSharedMode,
  isSharedDevice,
  loadSharedMode,
  setSessionShared,
  sharedIdleLimitMs,
  subscribeShared,
} from './shared';
import type {
  AuthConfig,
  ForcedState,
  LoginPayload,
  LoginResult,
  Me,
  PinProfile,
  SessionCore,
  SessionEvent,
  SessionStatus,
  SignInMethod,
  SignOutReason,
  SignOutResult,
} from './types';

// ---------------------------------------------------------------------------------------------------------
// The state machine
// ---------------------------------------------------------------------------------------------------------

export const INITIAL_SESSION: SessionCore = {
  status: 'booting',
  user: null,
  userId: null,
  me: null,
  forced: null,
  shared: false,
  method: null,
  signOutReason: null,
};

/** The status of a session that is open and not locked. */
function statusFor(forced: ForcedState): SessionStatus {
  if (forced === 'first_login') return 'forced:first_login';
  if (forced === 'new_pin') return 'forced:new_pin';
  return 'signedIn';
}

/** True while somebody is signed in (open, forced or locked). */
export function hasSession(state: Pick<SessionCore, 'status'>): boolean {
  return state.status !== 'booting' && state.status !== 'signedOut';
}

/**
 * Pure transitions. An event that does not fit the state (a late answer after sign-out, an unlock when nothing
 * is locked) returns the same object, so nothing re-renders.
 *
 *   booting  --booted--> signedOut | locked | forced:* | signedIn
 *   any      --loggedIn--> forced:* | signedIn
 *   any      --signedOut--> signedOut
 *   open     --locked--> locked            (not on a shared phone)
 *   locked   --unlocked--> forced:* | signedIn
 *   open     --meLoaded / forcedChanged--> forced:* | signedIn   (a locked app stays locked)
 */
export function reduceSession(state: SessionCore, event: SessionEvent): SessionCore {
  switch (event.type) {
    case 'booted': {
      if (state.status !== 'booting') return state;
      if (!event.signedIn) return { ...INITIAL_SESSION, status: 'signedOut', shared: event.shared };
      return {
        ...state,
        status: event.locked && !event.shared ? 'locked' : statusFor(event.forced),
        user: event.user ?? event.me?.user ?? null,
        userId: event.userId ?? event.user?.id ?? event.me?.user.id ?? null,
        me: event.me,
        forced: event.forced,
        shared: event.shared,
        method: null,
        signOutReason: null,
      };
    }

    case 'loggedIn':
      return {
        status: statusFor(event.forced),
        user: event.user,
        userId: event.user.id,
        me: event.me,
        forced: event.forced,
        shared: event.shared,
        method: event.method,
        signOutReason: null,
      };

    case 'meLoaded': {
      if (!hasSession(state)) return state;
      const stayLocked = state.status === 'locked' && !event.shared;
      return {
        ...state,
        status: stayLocked ? 'locked' : statusFor(event.me.forced),
        user: event.me.user,
        userId: event.me.user.id,
        me: event.me,
        forced: event.me.forced,
        shared: event.shared,
      };
    }

    case 'forcedChanged': {
      if (!hasSession(state)) return state;
      const status = state.status === 'locked' ? 'locked' : statusFor(event.forced);
      if (state.forced === event.forced && state.status === status) return state;
      return { ...state, forced: event.forced, status };
    }

    case 'sharedChanged': {
      if (state.shared === event.shared) return state;
      // The lock never applies to a shared phone: a lock that was up comes down.
      const status = event.shared && state.status === 'locked' ? statusFor(state.forced) : state.status;
      return { ...state, shared: event.shared, status };
    }

    case 'locked': {
      const open = state.status === 'signedIn' || state.status === 'forced:first_login' || state.status === 'forced:new_pin';
      if (!open || state.shared) return state;
      return { ...state, status: 'locked' };
    }

    case 'unlocked':
      return state.status === 'locked' ? { ...state, status: statusFor(state.forced) } : state;

    case 'signedOut':
      return { ...INITIAL_SESSION, status: 'signedOut', shared: event.shared, signOutReason: event.reason };

    case 'reasonCleared':
      return state.signOutReason === null ? state : { ...state, signOutReason: null };
  }
}

// ---------------------------------------------------------------------------------------------------------
// The store and its selectors
// ---------------------------------------------------------------------------------------------------------

export interface SessionStore extends SessionCore {
  /** True while signOut or endShift is working (network calls and the wipe take a moment). */
  ending: boolean;
  dispatch(event: SessionEvent): void;
}

export const useSessionStore = create<SessionStore>()((set) => ({
  ...INITIAL_SESSION,
  ending: false,
  dispatch: (event) =>
    set((current) => {
      const next = reduceSession(current, event);
      return next === current ? current : next;
    }),
}));

/** The state as plain data, for code outside React. */
export function getSession(): SessionStore {
  return useSessionStore.getState();
}

function dispatch(event: SessionEvent): void {
  useSessionStore.getState().dispatch(event);
}

/** The whole session. Re-renders when any of these fields change. */
export function useSession(): SessionCore & { ending: boolean } {
  return useSessionStore(
    useShallow((s) => ({
      status: s.status,
      user: s.user,
      userId: s.userId,
      me: s.me,
      forced: s.forced,
      shared: s.shared,
      method: s.method,
      signOutReason: s.signOutReason,
      ending: s.ending,
    })),
  );
}

/** What GET /me last said (or the cached copy), or null. */
export function useMe(): Me | null {
  return useSessionStore((s) => s.me);
}

export function useSessionStatus(): SessionStatus {
  return useSessionStore((s) => s.status);
}

/** True when the phone counts as shared (switched, or the session's token is shared). Also true while signed out. */
export function useIsSharedDevice(): boolean {
  return useSessionStore((s) => s.shared);
}

// ---------------------------------------------------------------------------------------------------------
// Configuration the shell passes in
// ---------------------------------------------------------------------------------------------------------

const DEFAULT_CONFIG: AuthConfig = {
  resetPushToken: () => undefined,
  unregisterPush: () => undefined,
  isOnline: () => true,
  subscribeOnline: () => () => undefined,
  pendingOutboxCount: async () => (await getOutbox()?.pendingCount()) ?? 0,
  sharedIdleHours: null,
  now: () => Date.now(),
};

let config: AuthConfig = { ...DEFAULT_CONFIG };

/**
 * The shell passes what the auth core may not import itself: `resetPushToken` and optionally `unregisterPush`
 * (src/lib/push), the connectivity signal, the outbox's pending count and the idle limit from settings. Calls merge; `undefined` is ignored.
 */
export function configureAuth(partial: Partial<AuthConfig>): void {
  const next = { ...config };
  for (const [key, value] of Object.entries(partial)) {
    if (value !== undefined) (next as Record<string, unknown>)[key] = value;
  }
  const onlineChanged = next.subscribeOnline !== config.subscribeOnline;
  config = next;
  if (onlineChanged && attached) watchConnection();
}

// ---------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------

/** Closing a session waits at most this long for each call to the server (plan: 5 s cap each). */
export const END_CALL_TIMEOUT_MS = 5_000;
/** A little more than the client's own time limit, for a request that never reports back. */
const END_CALL_CAP_MS = 5_500;

/** A parked logout older than this is dropped without being sent (the token has idled out by then). */
export const PENDING_LOGOUT_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;

/** After a sign-in, /me is awaited at most this long; a slower answer arrives in the background. */
export const ME_WAIT_AFTER_LOGIN_MS = 3_000;

/** A sign-in call waits at most this long for parked logouts to be sent first. */
export const REPLAY_BEFORE_SIGNIN_MS = 4_000;

/** 403 answers within this window cause one refresh of /me. */
export const FORBIDDEN_REFRESH_DELAY_MS = 1_000;

const KV_ME = 'auth.me';
const KV_SESSION = 'auth.session';
const KV_ACTIVE_AT = 'auth.activeAt';
const KV_INSTALLED = 'device.installed';

const TIMED_OUT = Symbol('auth.timedOut');

/** The promise's answer, or TIMED_OUT when it takes longer than `ms`. The promise itself carries on. */
async function waitAtMost<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Like waitAtMost, but a slow promise becomes a "timeout" ApiError. */
async function capped<T>(promise: Promise<T>, ms: number): Promise<T> {
  const outcome = await waitAtMost(promise, ms);
  if (outcome === TIMED_OUT) throw new ApiError({ status: 0, code: 'timeout', message: 'The server took too long to answer.' });
  return outcome;
}

/** Logs that something could not be kept, with a fixed sentence: never a value. */
function warn(what: string): void {
  console.warn(`[auth] ${what}`);
}

function settle<T>(promise: Promise<T>): Promise<T | undefined> {
  return promise.catch(() => undefined);
}

// ---------------------------------------------------------------------------------------------------------
// The token in memory
// ---------------------------------------------------------------------------------------------------------

// undefined = not read yet; null = nobody. The API client reads the token for every request, so it comes from
// memory; the secure store is only read once, at the first need.
let memoryToken: string | null | undefined;

/** The bearer of the current session, or null. Pass this to configureApi({ getToken }). */
export async function getSessionToken(): Promise<string | null> {
  if (memoryToken !== undefined) return memoryToken;
  let fromStore: string | null;
  try {
    fromStore = await stored.token.get();
  } catch {
    // "Could not read" is not "nobody": nothing is cached, so the next call reads the store again.
    return null;
  }
  if (memoryToken === undefined) memoryToken = fromStore;
  return memoryToken;
}

// Bumped whenever a session starts or ends, so that an answer that arrives later can tell it is out of date.
let epoch = 0;

/**
 * True when work started for `forEpoch` must not write anything any more: a newer session started, or the
 * session is being ended right now (the wipe may be running, and a late write would bring data back).
 */
function isStale(forEpoch: number): boolean {
  return epoch !== forEpoch || getSession().ending;
}

// Whether the end that is running (or ran last) keeps the PIN secrets and the last person.
let lastEndKeptSecrets = true;

// ---------------------------------------------------------------------------------------------------------
// What a session remembers on disk (personal phones only, except a few flags)
// ---------------------------------------------------------------------------------------------------------

interface SessionMeta {
  userId: number;
  /** The session's own token is shared. */
  shared: boolean;
}

function parseMeta(value: unknown): SessionMeta | null {
  if (typeof value !== 'object' || value === null) return null;
  const { userId, shared } = value as Record<string, unknown>;
  if (typeof userId !== 'number' || !Number.isFinite(userId)) return null;
  return { userId, shared: shared === true };
}

async function dropCachedMe(): Promise<void> {
  try {
    await kv.remove(KV_ME);
  } catch {
    // Nothing to do: the next wipe clears it.
  }
}

/**
 * Writes the small things a reopened app needs: who and whether the token is shared, and (personal phones
 * only) the copy of /me. If the session ended while the write was under way, the copy is removed again, so a
 * finished session never leaves its capabilities for the next person.
 */
async function persistSession(forEpoch: number, userId: number, tokenShared: boolean, me: Me | null): Promise<void> {
  if (isStale(forEpoch)) return;
  try {
    await kv.set(KV_SESSION, { userId, shared: tokenShared } satisfies SessionMeta);
    if (me && !isSharedDevice()) {
      // The e-mail address is not needed to open the app offline, so it is not kept on disk.
      await kv.set(KV_ME, { ...me, user: { ...me.user, email: null } });
    } else {
      await kv.remove(KV_ME);
    }
  } catch {
    // The app still works; it only cannot open offline next time.
  }
  if (isStale(forEpoch)) {
    await dropCachedMe();
    try {
      await kv.remove(KV_SESSION);
    } catch {
      // see above
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------------------------------------

/**
 * The device secret this phone holds for a staff id, to send with a full sign-in so that the server replaces
 * this phone's trust row instead of adding one. Without an argument it is the secret of the person who signed
 * in last (the passkey, Google and Apple sign-ins do not know the staff id before the call). Null when there is
 * none, or the store cannot be read.
 */
export async function currentDeviceSecret(staffId?: string): Promise<string | null> {
  try {
    const typed = staffId?.trim();
    const id = typed ? typed : await stored.lastStaffId.get();
    if (!id) return null;
    return await stored.deviceSecret.get(id);
  } catch {
    return null;
  }
}

/** The person to show on the PIN screen: the last person to sign in, when this phone holds their PIN secret. */
export async function getPinProfile(): Promise<PinProfile | null> {
  if (isSharedDevice()) return null;
  try {
    const staffId = await stored.lastStaffId.get();
    if (!staffId || !(await stored.deviceSecret.get(staffId))) return null;
    return { staffId, name: await stored.lastUserName.get() };
  } catch {
    return null;
  }
}

function pinUnavailable(): ApiError {
  return new ApiError({
    status: 422,
    code: 'validation_failed',
    reason: 'pin_unavailable',
    message: "PIN isn't set up for this ID on this phone. Sign in with your password.",
  });
}

async function deviceBody() {
  return { ...(await getDeviceInfo()), shared: isPhoneSharedMode() };
}

/** Sends parked logouts first (they must not wait for the person), but never makes a sign-in wait long. */
async function replayBeforeSignIn(): Promise<void> {
  await settle(waitAtMost(replayPendingLogouts(), REPLAY_BEFORE_SIGNIN_MS));
}

/**
 * Sign in with a staff id and password (parity AUTH-01). Resolves with who signed in and what must happen next.
 * Fails with an ApiError: 422 `fields.user_id` for wrong credentials or an inactive account, 429 with
 * `retryAfter` when the person is locked out, network and timeout errors as they are.
 */
export async function signInWithPassword(input: { staffId: string; password: string }): Promise<LoginResult> {
  const staffId = input.staffId.trim();
  await replayBeforeSignIn();
  const [device, secret] = await Promise.all([deviceBody(), currentDeviceSecret(staffId)]);
  const payload = await postLogin({
    user_id: staffId,
    password: input.password,
    ...(secret ? { device_secret: secret } : {}),
    device,
  });
  return acceptLogin(payload, 'password');
}

/**
 * Sign in with a PIN on a phone that holds the person's device secret (parity AUTH-02). Fails with an ApiError
 * the screen maps: 422 reason `pin_unavailable` (also raised here when the phone holds no secret or is shared),
 * 422 `fields.pin` with `extra.tries_left`, 409 reason `pin_locked`.
 */
export async function signInWithPin(input: { staffId: string; pin: string }): Promise<LoginResult> {
  const staffId = input.staffId.trim();
  if (isSharedDevice()) throw pinUnavailable();
  const secret = await currentDeviceSecret(staffId);
  if (!secret) throw pinUnavailable();
  await replayBeforeSignIn();
  const payload = await postPinLogin({ user_id: staffId, pin: input.pin, device_secret: secret, device: await deviceBody() });
  return acceptLogin(payload, 'pin');
}

/** Keeps what the next launch needs after a sign-in: the device secret under the staff id, who signed in last. */
async function remember(payload: LoginPayload): Promise<void> {
  const { staff_id: staffId, name } = payload.user;
  if (payload.device_secret) {
    try {
      await stored.deviceSecret.set(staffId, payload.device_secret);
    } catch {
      warn('The device secret could not be kept; the PIN will not work on this phone.');
    }
  }
  try {
    await stored.lastStaffId.set(staffId);
    await stored.lastUserName.set(name);
  } catch {
    warn('The last person could not be remembered.');
  }
}

/** /me for a token, without changing any state. Null for anything that goes wrong or is out of date. */
async function loadMe(token: string, forEpoch: number): Promise<Me | null> {
  let me: Me;
  try {
    me = await getMe();
  } catch {
    return null;
  }
  return epoch === forEpoch && memoryToken === token ? me : null;
}

/**
 * Finishes a sign-in: keeps the token in the secure store, the device secret under the staff id, the last
 * person's id and name; reads /me (capabilities come only from there); and moves the state to forced or
 * signedIn. The password and PIN sign-ins end here, and so do the passkey, Google, Apple, recovery and
 * hand-off tasks, which pass the payload they got and their own `method`.
 *
 * A session that is still open belongs to someone else (or is stale): it is parked for a later logout and
 * wiped first, so the new person never sees it.
 */
export async function acceptLogin(rawPayload: LoginPayload, method: SignInMethod): Promise<LoginResult> {
  const payload = parseLoginPayload(rawPayload);
  if (!payload) {
    throw new ApiError({ status: 500, code: 'server_error', message: 'The server sent an answer the app could not read.' });
  }

  if (hasSession(getSession())) {
    await endSession({ reason: null, mode: 'parked', keepDeviceSecrets: !isSharedDevice() });
  }

  const startEpoch = ++epoch;
  try {
    await stored.token.set(payload.token);
  } catch (error) {
    // The token cannot be kept, so the session could never be reopened: do not leave it alive on the server.
    void settle(postLogout({ token: payload.token, timeoutMs: END_CALL_TIMEOUT_MS }));
    throw error;
  }
  memoryToken = payload.token;
  setSessionShared(payload.shared_device);
  await remember(payload);

  const meAnswer = await waitAtMost(loadMe(payload.token, startEpoch), ME_WAIT_AFTER_LOGIN_MS);
  if (epoch !== startEpoch) {
    throw new ApiError({ status: 0, code: 'aborted', message: 'The sign-in was replaced by a newer one.' });
  }
  const me = meAnswer === TIMED_OUT ? null : meAnswer;
  if (me) setSessionShared(me.shared_device);

  const forced = me ? me.forced : payload.forced;
  dispatch({ type: 'loggedIn', user: payload.user, me, forced, shared: isSharedDevice(), method });
  await persistSession(startEpoch, payload.user.id, payload.shared_device, me);
  await rememberActivity();
  resetUnlockFailures();

  // A slow /me still arrives; it fills the capabilities in when it does.
  if (!me) void refreshMe();

  return { user: payload.user, forced, sharedDevice: isSharedDevice(), method };
}

// ---------------------------------------------------------------------------------------------------------
// /me
// ---------------------------------------------------------------------------------------------------------

let refreshing: { epoch: number; promise: Promise<Me | null> } | null = null;

async function runRefresh(forEpoch: number): Promise<Me | null> {
  const token = await getSessionToken();
  if (!token || isStale(forEpoch)) return null;
  const me = await loadMe(token, forEpoch);
  // An answer that lands while the session is being ended is dropped: the wipe may already have run.
  if (!me || isStale(forEpoch)) return null;

  const previousName = getSession().user?.name;
  setSessionShared(me.shared_device);
  dispatch({ type: 'meLoaded', me, shared: isSharedDevice() });
  void persistSession(forEpoch, me.user.id, me.shared_device, me);
  if (me.user.name !== previousName) void rememberName(forEpoch, me.user.name);
  return me;
}

/** Keeps the name for the PIN screen, and takes it back out if an end that wipes it started meanwhile. */
async function rememberName(forEpoch: number, name: string): Promise<void> {
  if (isStale(forEpoch)) return;
  await settle(stored.lastUserName.set(name));
  if (isStale(forEpoch) && !lastEndKeptSecrets) await settle(stored.lastUserName.clear());
}

/**
 * Reads GET /me again: capabilities, forced step, shared flag, sign-in state. Calls made at the same time share
 * one request. Resolves with the new `me`, or null when there is no session or the call failed (the cached
 * copy then stays). It never throws; a 401 is handled through the "auth:expired" event.
 */
export function refreshMe(): Promise<Me | null> {
  if (refreshing && refreshing.epoch === epoch) return refreshing.promise;
  const forEpoch = epoch;
  const promise = runRefresh(forEpoch).finally(() => {
    if (refreshing?.promise === promise) refreshing = null;
  });
  refreshing = { epoch: forEpoch, promise };
  return promise;
}

// ---------------------------------------------------------------------------------------------------------
// Forced flows
// ---------------------------------------------------------------------------------------------------------

/**
 * Parity AUTH-08: the new password after a first sign-in or an admin reset. Resolves with what is still
 * pending (`new_pin` or null) and has already moved the state there. A 422 carries `fields.password` or
 * `fields.current_password`.
 */
export async function completeFirstLoginPassword(input: {
  currentPassword: string;
  password: string;
  passwordConfirmation: string;
}): Promise<ForcedState> {
  let forced: ForcedState;
  try {
    forced = await postFirstLoginPassword({
      current_password: input.currentPassword,
      password: input.password,
      password_confirmation: input.passwordConfirmation,
    });
  } catch (error) {
    if (isApiError(error) && error.status === 409 && error.code === 'conflict' && error.reason === 'first_login_not_required') {
      // Already done (an earlier try whose answer was lost): ask the server what is left.
      const me = await refreshMe();
      return me ? me.forced : getSession().forced;
    }
    throw error;
  }
  dispatch({ type: 'forcedChanged', forced });
  void refreshMe();
  return forced;
}

/**
 * Parity AUTH-09: the new PIN after a lock or reset. Sends this phone's device secret so the server replaces
 * it, keeps the new secret under the staff id, and moves the state on. A replayed answer (no data) counts as
 * success: /me is read again and the next password sign-in brings a secret. A 403 with reason
 * `recent_auth_required` is thrown as it is: ask for the password and call again with `currentPassword`.
 */
export async function chooseNewPin(input: { pin: string; pinConfirmation: string; currentPassword?: string }): Promise<ForcedState> {
  const open = getSession();
  const staffId = open.user?.staff_id ?? open.me?.user.staff_id ?? (await settle(stored.lastStaffId.get())) ?? undefined;
  const secret = await currentDeviceSecret(staffId);
  let answer;
  try {
    answer = await postNewPin({
      pin: input.pin,
      pin_confirmation: input.pinConfirmation,
      ...(secret ? { device_secret: secret } : {}),
      ...(input.currentPassword ? { current_password: input.currentPassword } : {}),
    });
  } catch (error) {
    if (isApiError(error) && error.status === 409 && error.code === 'conflict' && error.reason === 'pin_not_required') {
      const me = await refreshMe();
      return me ? me.forced : getSession().forced;
    }
    throw error;
  }

  if (answer.device_secret && staffId) {
    try {
      await stored.deviceSecret.set(staffId, answer.device_secret);
    } catch {
      warn('The new device secret could not be kept; the PIN will not work on this phone.');
    }
  }
  if (answer.replayed) {
    const me = await refreshMe();
    return me ? me.forced : getSession().forced;
  }
  dispatch({ type: 'forcedChanged', forced: answer.forced });
  void refreshMe();
  return answer.forced;
}

// ---------------------------------------------------------------------------------------------------------
// Ending a session
// ---------------------------------------------------------------------------------------------------------

interface EndOptions {
  reason: SignOutReason | null;
  /**
   *  - server: delete this phone's push row and log the token out (parked when that did not work)
   *  - parked: skip the server now, park the token for a later logout
   *  - dead  : the token is already invalid (a 401): nothing to send and nothing to park
   */
  mode: 'server' | 'parked' | 'dead';
  /** false on a shared phone: the device secrets and the last person are wiped too. */
  keepDeviceSecrets: boolean;
  /** Who the session belongs to, when the state does not know it yet (an end that runs during the boot). */
  userId?: number;
}

let ending: Promise<void> | null = null;

function setEnding(on: boolean): void {
  useSessionStore.setState({ ending: on });
}

const DEVICE_ID_RULE = /^[A-Za-z0-9_-]{1,64}$/;

/** The push side of ending a session: the shell's cleanup and the FCM token reset, each capped at 5 s. */
async function resetPush(token: string | null): Promise<void> {
  const run = async (task: () => unknown) => {
    try {
      await capped(Promise.resolve(task()), END_CALL_CAP_MS);
    } catch {
      // The push task owns its own failures; a stuck push token must never keep a person signed in.
    }
  };
  await Promise.all([run(() => config.unregisterPush({ token })), run(() => config.resetPushToken())]);
}

/**
 * True when an error is a real answer of the portal: JSON, with an HTTP status. An HTML page from a proxy, a
 * WAF challenge or a captive portal (reason `not_json`) says nothing about the token.
 */
function isPortalAnswer(error: ApiError): boolean {
  return error.status >= 400 && error.reason !== 'not_json';
}

/** DELETE /devices/{id}, then POST /auth/logout, 5 s each. True when the token is gone from the server (also on a 401). */
async function logoutOnline(ended: PendingLogout): Promise<boolean> {
  if (DEVICE_ID_RULE.test(ended.deviceId)) {
    await settle(capped(deleteDevice(ended.deviceId, { token: ended.token, timeoutMs: END_CALL_TIMEOUT_MS }), END_CALL_CAP_MS));
  }
  try {
    await capped(postLogout({ token: ended.token, timeoutMs: END_CALL_TIMEOUT_MS }), END_CALL_CAP_MS);
    return true;
  } catch (error) {
    return isApiError(error) && error.status === 401 && isPortalAnswer(error);
  }
}

async function runEnd(options: EndOptions): Promise<void> {
  lastEndKeptSecrets = options.keepDeviceSecrets;
  // A /me refresh that the 403 timer would start now could only write data back after the wipe.
  if (forbiddenTimer) {
    clearTimeout(forbiddenTimer);
    forbiddenTimer = null;
  }
  const token = await getSessionToken();
  const state = getSession();
  const deviceId = (await settle(getDeviceId())) ?? 'unknown';
  const ended: PendingLogout | null = token
    ? { token, deviceId, userId: state.userId ?? state.user?.id ?? options.userId ?? 'unknown', endedAt: config.now() }
    : null;

  let serverDone = options.mode === 'dead' || ended === null;
  const work: Promise<unknown>[] = [resetPush(token)];
  if (options.mode === 'server' && ended && config.isOnline()) {
    work.push(
      logoutOnline(ended).then((done) => {
        serverDone = done;
      }),
    );
  }
  await Promise.all(work);

  // BEFORE the wipe: after it the token would be gone and the session could never be ended on the server.
  if (!serverDone && ended) {
    try {
      await stored.pendingLogouts.add(ended);
    } catch {
      warn('A session that ended offline could not be saved for a later logout.');
    }
  }

  // A rejection means the token could not be removed: the session is not over, so nothing below runs.
  await wipeUserData({ keepDeviceSecrets: options.keepDeviceSecrets });

  epoch += 1;
  memoryToken = null;
  refreshing = null;
  if (forbiddenTimer) {
    clearTimeout(forbiddenTimer);
    forbiddenTimer = null;
  }
  setSessionShared(false);
  resetUnlockFailures();
  dispatch({ type: 'signedOut', reason: options.reason, shared: isSharedDevice() });
}

/** One end at a time: a 401 that arrives during "End shift" joins it. */
function endSession(options: EndOptions): Promise<void> {
  if (ending) return ending;
  setEnding(true);
  const run = runEnd(options).finally(() => {
    if (ending === run) ending = null;
    setEnding(false);
  });
  ending = run;
  return run;
}

/** Writes of the signed-in person that are still waiting in the outbox. 0 when it cannot be told. */
export async function getPendingOutboxCount(): Promise<number> {
  try {
    const count = Number(await config.pendingOutboxCount());
    return Number.isFinite(count) && count > 0 ? count : 0;
  } catch {
    return 0;
  }
}

/**
 * Parity AUTH-11: sign out. Online: this phone's push row is deleted and the token logged out (5 s each), then
 * user data is wiped (the PIN secrets stay on a personal phone). If the logout did not succeed the ended
 * session is parked in the secure store first and logged out later with its own token. The push token is
 * reset in every case.
 *
 * With writes still waiting in the outbox it does nothing and resolves "needs_confirmation": ask the person,
 * then call again with `force: true`. Rejects if the wipe could not remove the token (still signed in).
 */
export async function signOut(options: { force?: boolean; reason?: SignOutReason } = {}): Promise<SignOutResult> {
  if (!hasSession(getSession()) && !ending) return 'signed_out';
  if (!options.force && !ending && (await getPendingOutboxCount()) > 0) return 'needs_confirmation';
  await endSession({ reason: options.reason ?? 'user', mode: 'server', keepDeviceSecrets: !isSharedDevice() });
  return 'signed_out';
}

/**
 * "End shift" on a shared phone: like signOut, but it never asks (the screen confirms first) and it always
 * wipes the device secrets and the last person too, also when the phone is offline. Offline, the ended session
 * is parked and logged out with its own token when the connection returns.
 */
export async function endShift(): Promise<'signed_out'> {
  if (!hasSession(getSession()) && !ending) return 'signed_out';
  await endSession({ reason: 'end_shift', mode: 'server', keepDeviceSecrets: false });
  return 'signed_out';
}

// ---------------------------------------------------------------------------------------------------------
// Parked logouts
// ---------------------------------------------------------------------------------------------------------

function endedAtMs(entry: PendingLogout): number | null {
  if (typeof entry.endedAt === 'number') return Number.isFinite(entry.endedAt) ? entry.endedAt : null;
  const parsed = Date.parse(entry.endedAt);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * What to do with a parked entry after a failed logout: drop it, or keep it for the next try (and whether to
 * stop trying the others for now). Only a real portal answer that the token is gone (a JSON 401) drops it;
 * everything else keeps it, and the 60-day age limit bounds how long it stays.
 */
function replayOutcome(error: unknown): { drop: boolean; stop: boolean } {
  if (!isApiError(error)) return { drop: false, stop: true };
  // No answer, or an answer that did not come from the portal (an HTML page from a proxy or a WAF, also with
  // a 200, 401 or 403 status): nothing is known about the token, and the next entries would meet the same.
  if (!isPortalAnswer(error)) return { drop: false, stop: true };
  if (error.status === 401) return { drop: true, stop: false };
  // Busy, or the route or the client is refused as a whole (v1 switched off in a rollback, an old app).
  if (error.status === 403 || error.status === 404 || error.status === 426 || error.status === 429 || error.status >= 500) {
    return { drop: false, stop: true };
  }
  // Any other refusal concerns this entry only: keep it, and try the next one.
  return { drop: false, stop: false };
}

let replaying: Promise<void> | null = null;

async function runReplay(): Promise<void> {
  if (!config.isOnline()) return;
  const entries = await stored.pendingLogouts.get();
  const current = memoryToken;
  for (const entry of entries) {
    const endedAt = endedAtMs(entry);
    if (endedAt === null || config.now() - endedAt > PENDING_LOGOUT_MAX_AGE_MS) {
      await settle(stored.pendingLogouts.remove(entry.token));
      continue;
    }
    if (entry.token === current) continue; // Never: this is the live session, not an ended one.
    try {
      // The ended session's OWN bearer, and silent: a 401 here must never sign the current person out.
      await capped(postLogout({ token: entry.token, timeoutMs: END_CALL_TIMEOUT_MS }), END_CALL_CAP_MS);
      await settle(stored.pendingLogouts.remove(entry.token));
    } catch (error) {
      const outcome = replayOutcome(error);
      if (outcome.drop) await settle(stored.pendingLogouts.remove(entry.token));
      if (outcome.stop) return;
    }
  }
}

/**
 * Sends POST /auth/logout for every session that ended while the phone could not reach the server. Each one
 * is sent with its own bearer. An entry is dropped on 204 or a JSON 401 from the portal, and kept on anything
 * else (network error, timeout, an HTML page from a proxy, 403, 404, 429, 5xx...). Entries older than 60 days
 * are dropped unsent. Run it at
 * launch, when the connection returns and before every sign-in call (this file does the last two). Calls made
 * at the same time share one run. It never rejects.
 */
export function replayPendingLogouts(): Promise<void> {
  if (!replaying) {
    replaying = runReplay()
      .catch(() => undefined)
      .finally(() => {
        replaying = null;
      });
  }
  return replaying;
}

// ---------------------------------------------------------------------------------------------------------
// The lock
// ---------------------------------------------------------------------------------------------------------

/** Puts the lock screen up (ignored for a shared phone, or when nobody is signed in). */
export function lockApp(): void {
  resetUnlockFailures();
  dispatch({ type: 'locked' });
}

/** Asks the phone for Face ID or a fingerprint and, on success, takes the lock down. */
export async function unlockApp(): Promise<UnlockResult> {
  const result = await unlockWithBiometrics();
  if (result.status === 'success') dispatch({ type: 'unlocked' });
  return result;
}

// ---------------------------------------------------------------------------------------------------------
// Launch
// ---------------------------------------------------------------------------------------------------------

async function rememberActivity(): Promise<void> {
  const forEpoch = epoch;
  if (!isSharedDevice() || isStale(forEpoch)) return;
  try {
    await kv.set(KV_ACTIVE_AT, config.now());
    // An end that started meanwhile wipes the key-value store: take the time back out if it landed after.
    if (isStale(forEpoch)) await kv.remove(KV_ACTIVE_AT);
  } catch {
    // The server's own idle limit still applies.
  }
}

/**
 * A token in the Keychain with no trace of this install in the key-value store can only be left over from an
 * earlier install (iOS keeps the Keychain when an app is deleted). It is parked for a logout and wiped; on a
 * personal phone the PIN secrets stay, so the person signs in again with the PIN.
 */
async function dropLeftoverSession(token: string): Promise<boolean> {
  const deviceId = (await settle(getDeviceId())) ?? 'unknown';
  await settle(stored.pendingLogouts.add({ token, deviceId, userId: 'unknown', endedAt: config.now() }));
  try {
    await wipeUserData({ keepDeviceSecrets: !isSharedDevice() });
    return true;
  } catch {
    return false;
  }
}

// True after the secure store could not be read at launch (an iOS item before the first unlock after a
// restart, for example). "Could not read" is not "nobody": the next foreground or bootSession() reads again.
let tokenUnreadable = false;

/** Lands on the sign-in screen, unless a sign-in started while the launch was reading (it owns the state). */
function bootSignedOut(bootEpoch: number, reason: SignOutReason | null = null): void {
  if (epoch !== bootEpoch) return;
  memoryToken = null;
  if (reason) dispatch({ type: 'signedOut', reason, shared: isSharedDevice() });
  else dispatch({ type: 'booted', signedIn: false, shared: isSharedDevice() });
}

/** The launch once the stored token is known: the install check, then the first state. */
async function bootFrom(readToken: string | null, bootEpoch: number): Promise<void> {
  let token = readToken;

  // First launch of this install? The marker is a device-scoped key that no wipe clears. It alone decides:
  // the device id is created by the first API request, which may run before this point.
  if ((await kv.get<boolean>(KV_INSTALLED)) !== true) {
    let reinstall = false;
    if (token !== null && (await dropLeftoverSession(token))) {
      token = null;
      reinstall = true;
    }
    try {
      await kv.set(KV_INSTALLED, true);
    } catch {
      // Without the marker the next launch only repeats this check.
    }
    if (reinstall) {
      bootSignedOut(bootEpoch, 'reinstall');
      void replayPendingLogouts();
      return;
    }
  }

  if (token === null) {
    bootSignedOut(bootEpoch);
    void replayPendingLogouts();
    return;
  }

  // A sign-in that finished while the launch was reading owns the session (and the stored token) now.
  if (epoch !== bootEpoch) return;
  memoryToken = token;
  const meta = parseMeta(await kv.get<unknown>(KV_SESSION));
  let me = parseMe(await kv.get<unknown>(KV_ME));
  if (me && meta && me.user.id !== meta.userId) me = null;
  setSessionShared(meta?.shared ?? me?.shared_device ?? false);
  const shared = isSharedDevice();
  if (shared) {
    me = null; // The copy of /me is for personal phones only.
    void dropCachedMe();
  }

  const locked = shouldLock({
    now: config.now(),
    backgroundedAt: null, // a cold start
    biometricEnabled: await isBiometricEnabled(),
    shared,
  });
  if (epoch !== bootEpoch) return;
  const booted: SessionEvent = {
    type: 'booted',
    signedIn: true,
    user: me?.user ?? null,
    userId: me?.user.id ?? meta?.userId ?? null,
    me,
    forced: me?.forced ?? null,
    shared,
    locked,
  };

  // A shared phone left alone for longer than the limit while the app was closed: the previous person's
  // session is never shown. The state stays "booting" until the end's "signedOut" is the first one the UI sees.
  if (shared) {
    const activeAt = await kv.get<number>(KV_ACTIVE_AT);
    if (isIdleExpired({ now: config.now(), since: activeAt, limitMs: sharedIdleLimitMs(config.sharedIdleHours) })) {
      try {
        await endSession({ reason: 'idle', mode: 'server', keepDeviceSecrets: false, userId: meta?.userId });
        return;
      } catch {
        // The token could not be removed, so the session is not over: open it, and the server's own idle
        // limit answers the next call with a 401.
        warn('Idle sign-out did not finish.');
      }
    }
  }

  if (epoch !== bootEpoch) return;
  dispatch(booted);
  void refreshMe();
  void replayPendingLogouts();
}

async function runBoot(): Promise<void> {
  await loadSharedMode();
  const bootEpoch = epoch;

  let token: string | null;
  try {
    token = await stored.token.get();
  } catch {
    tokenUnreadable = true;
    bootSignedOut(bootEpoch);
    void replayPendingLogouts();
    return;
  }
  await bootFrom(token, bootEpoch);
}

/**
 * After a launch that could not read the secure store: reads it again and, when a token is there and nobody
 * signed in meanwhile, opens the stored session as a launch would.
 */
async function retryUnreadableToken(): Promise<void> {
  if (!tokenUnreadable) return;
  const startEpoch = epoch;
  let token: string | null;
  try {
    token = await stored.token.get();
  } catch {
    return; // still locked: the next foreground tries again
  }
  tokenUnreadable = false;
  const state = getSession();
  if (epoch !== startEpoch || state.status !== 'signedOut' || state.ending || memoryToken) return;
  useSessionStore.setState({ status: 'booting' });
  try {
    await bootFrom(token, startEpoch);
  } catch {
    bootSignedOut(startEpoch);
  }
}

let booting: Promise<void> | null = null;

/**
 * Reads the stored token and decides the first state: signedOut, locked (cold start on a personal phone with
 * the lock on), forced:* or signedIn, from the cached `me` when there is one. /me is then read in the
 * background. Safe to call twice: the second call joins the first. When the launch could not read the secure
 * store, a later call reads it again.
 */
export function bootSession(): Promise<void> {
  if (!booting) {
    booting = runBoot().catch(() => {
      // Storage failed in a way nothing can recover from: the sign-in screen is the safe place to land.
      if (getSession().status === 'booting') {
        memoryToken = null;
        dispatch({ type: 'booted', signedIn: false, shared: isSharedDevice() });
      }
    });
  } else if (tokenUnreadable) {
    booting = booting.then(retryUnreadableToken).catch(() => undefined);
  }
  return booting;
}

// ---------------------------------------------------------------------------------------------------------
// Events: api, app state, connection
// ---------------------------------------------------------------------------------------------------------

const EXPIRY_REASONS: readonly SignOutReason[] = ['unauthenticated', 'account_inactive', 'password_changed', 'token_idle'];

function reasonFromCode(code: string): SignOutReason {
  return (EXPIRY_REASONS as readonly string[]).includes(code) ? (code as SignOutReason) : 'unauthenticated';
}

/** "auth:expired": the server no longer accepts the token. Sign out locally: no logout call, nothing to park. */
function onExpired(code: string): void {
  const state = getSession();
  // While booting there is no session yet; the boot reads /me once it has one, and a 401 then arrives here.
  if (!hasSession(state) || state.ending) return;
  void resetAndEnd(reasonFromCode(code));
}

async function resetAndEnd(reason: SignOutReason): Promise<void> {
  try {
    await endSession({ reason, mode: 'dead', keepDeviceSecrets: !isSharedDevice() });
  } catch {
    warn('Signing out after a 401 did not finish; it will be tried again on the next answer.');
  }
}

/** "auth:forced": every call answers 409 until the person finishes the step. */
function onForced(code: string): void {
  const state = getSession();
  if (!hasSession(state) || state.ending) return;
  if (code === 'first_login' || code === 'new_pin') dispatch({ type: 'forcedChanged', forced: code });
}

let forbiddenTimer: ReturnType<typeof setTimeout> | null = null;

/** "auth:forbidden": maybe the person's rights changed. One refresh of /me for a burst of 403 answers. */
function onForbidden(reason: string | null): void {
  if (reason === 'recent_auth_required') return; // asks for a password, not a new /me
  const state = getSession();
  if (!hasSession(state) || state.ending || forbiddenTimer) return;
  forbiddenTimer = setTimeout(() => {
    forbiddenTimer = null;
    void refreshMe();
  }, FORBIDDEN_REFRESH_DELAY_MS);
}

let backgroundedAt: number | null = null;

/**
 * The app moved between active, inactive and background. Going to the background is noted; coming back checks
 * the idle limit (shared phone: sign out) and the lock rule (personal phone: lock after 60 s away).
 */
export async function handleAppState(next: string): Promise<void> {
  const now = config.now();
  if (next === 'background') {
    backgroundedAt = now;
    if (hasSession(getSession())) await rememberActivity();
    return;
  }
  if (next !== 'active') return;

  const away = backgroundedAt;
  backgroundedAt = null;
  if (tokenUnreadable) {
    // The launch could not read the secure store (started before the first unlock): try again now.
    await bootSession();
    return;
  }
  if (away === null) return; // never left, or only passed through "inactive"
  const state = getSession();
  if (!hasSession(state) || state.ending) return;

  if (isSharedDevice()) {
    if (isIdleExpired({ now, since: away, limitMs: sharedIdleLimitMs(config.sharedIdleHours) })) {
      await endSession({ reason: 'idle', mode: 'server', keepDeviceSecrets: false }).catch(() =>
        warn('Idle sign-out did not finish.'),
      );
    }
    return;
  }

  if (shouldLock({ now, backgroundedAt: away, biometricEnabled: await isBiometricEnabled(), shared: false })) lockApp();
  void replayPendingLogouts();
}

let attached = false;
let detachers: (() => void)[] = [];
let stopWatchingConnection: (() => void) | null = null;

// The last connection state heard, across subscriptions: a new subscription (NetInfo calls a new listener at
// once) must not replay the parked logouts again when nothing changed.
let lastOnline: boolean | null = null;

function watchConnection(): void {
  stopWatchingConnection?.();
  stopWatchingConnection = config.subscribeOnline((online) => {
    const cameBack = online && lastOnline !== true;
    lastOnline = online;
    if (cameBack) void replayPendingLogouts();
  });
}

/**
 * Starts listening: API events (401, forced, 403), shared-mode changes, the connection coming back. Registers
 * the auth core's wipe hook with src/lib/storage. Returns the function that stops it all. AuthProvider calls
 * this once.
 */
export function attachAuthListeners(): () => void {
  if (attached) return () => undefined;
  attached = true;
  detachers = [
    apiEvents.on('auth:expired', (payload) => onExpired(payload.code)),
    apiEvents.on('auth:forced', (payload) => onForced(payload.code)),
    apiEvents.on('auth:forbidden', (payload) => onForbidden(payload.reason)),
    subscribeShared((shared) => {
      dispatch({ type: 'sharedChanged', shared });
      if (shared) void dropCachedMe();
    }),
    // Whatever clears the user's data (this file, or another task's call) also ends the in-memory session.
    registerWipeHook('auth', () => {
      const state = getSession();
      if (state.ending) return; // endSession finishes its own state once the wipe has succeeded
      memoryToken = null;
      refreshing = null;
      resetUnlockFailures();
      if (hasSession(state)) {
        epoch += 1;
        setSessionShared(false);
        dispatch({ type: 'signedOut', reason: null, shared: isSharedDevice() });
      }
    }),
  ];
  watchConnection();
  return () => {
    attached = false;
    for (const stop of detachers) stop();
    detachers = [];
    stopWatchingConnection?.();
    stopWatchingConnection = null;
    if (forbiddenTimer) {
      clearTimeout(forbiddenTimer);
      forbiddenTimer = null;
    }
  };
}

/** Takes the reason of the last sign-out off the screen (the sign-in screen calls it once it has shown it). */
export function clearSignOutReason(): void {
  dispatch({ type: 'reasonCleared' });
}

// ---------------------------------------------------------------------------------------------------------
// The launch hand-off flag (F-APP-19)
// ---------------------------------------------------------------------------------------------------------

/**
 * Has the launch hand-off from the old wrapper already run on this install? The flag is device-scoped: no
 * sign-out and no "End shift" clears it, only deleting the app does.
 */
export async function hasHandoffRun(): Promise<boolean> {
  try {
    return await stored.handoffDone.get();
  } catch {
    return false;
  }
}

/** Records that the hand-off ran (whether it signed anyone in or not). */
export function markHandoffRun(): Promise<void> {
  return stored.handoffDone.set(true);
}

// ---------------------------------------------------------------------------------------------------------
// The namespace the other sign-in tasks import
// ---------------------------------------------------------------------------------------------------------

/** `session.acceptLogin(payload, method)` and the rest, for code that prefers one object. */
export const session = {
  getState: getSession,
  getToken: getSessionToken,
  acceptLogin,
  signInWithPassword,
  signInWithPin,
  completeFirstLoginPassword,
  chooseNewPin,
  signOut,
  endShift,
  refreshMe,
  lockApp,
  unlockApp,
  replayPendingLogouts,
  currentDeviceSecret,
  clearSignOutReason,
};

/** For tests: puts every piece of in-memory state back to a fresh start. */
export function resetAuthForTests(): void {
  detachers.forEach((stop) => stop());
  detachers = [];
  stopWatchingConnection?.();
  stopWatchingConnection = null;
  attached = false;
  if (forbiddenTimer) clearTimeout(forbiddenTimer);
  forbiddenTimer = null;
  config = { ...DEFAULT_CONFIG };
  memoryToken = undefined;
  epoch = 0;
  refreshing = null;
  ending = null;
  replaying = null;
  booting = null;
  backgroundedAt = null;
  tokenUnreadable = false;
  lastOnline = null;
  lastEndKeptSecrets = true;
  resetUnlockFailures();
  useSessionStore.setState({ ...INITIAL_SESSION, ending: false });
}

