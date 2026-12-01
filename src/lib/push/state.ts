import { setPushStatus } from './status';
import type { RegisterResult } from './types';

/**
 * What the push layer remembers while the app runs. Nothing here is persisted (see records.ts for that).
 *
 * `generation` is the guard against a sign-out that happens in the middle of a registration: every step that
 * waits (permission, token, server call) checks that the generation is still the one it started with, and
 * stops quietly when it is not. unregisterForPush() and resetPushToken() raise it.
 */
interface PushState {
  generation: number;
  /** Who is signed in, as given to registerForPush. null after a sign-out. */
  userId: string | null;
  /** Removes the token-refresh listener. */
  refreshOff: (() => void) | null;
  /** Android: removes expo-notifications' push token listener (the refresh signal there, see register.ts). */
  pushTokenOff: (() => void) | null;
  /** Android: the debounce timer of a push token change that has not been registered yet. */
  pushTokenTimer: ReturnType<typeof setTimeout> | null;
  /** The FCM token of the last successful registration of this run, so that an echo of it is not re-registered. */
  registeredToken: string | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  /** Failures in a row since the last success. */
  retryFailures: number;
  /** Registrations run one after another through this chain (it never rejects). */
  tail: Promise<unknown>;
  /** The newest registration that has not finished, for de-duplicating identical calls. */
  pending: { key: string; generation: number; promise: Promise<RegisterResult> } | null;
  /** The "stale token" flag, kept in memory too in case the key-value store cannot be written. */
  staleInMemory: boolean;
  /** The Android channel the portal names in every push exists. */
  channelReady: boolean;
  /** The silent Android channel (`push-quiet`) exists. */
  quietChannelReady: boolean;
}

function initial(): PushState {
  return {
    generation: 0,
    userId: null,
    refreshOff: null,
    pushTokenOff: null,
    pushTokenTimer: null,
    registeredToken: null,
    retryTimer: null,
    retryFailures: 0,
    tail: Promise.resolve(),
    pending: null,
    staleInMemory: false,
    channelReady: false,
    quietChannelReady: false,
  };
}

export const state: PushState = initial();

export function clearRetryTimer(): void {
  if (state.retryTimer !== null) {
    clearTimeout(state.retryTimer);
    state.retryTimer = null;
  }
}

function callOff(off: (() => void) | null): void {
  if (off) {
    try {
      off();
    } catch {
      // The listener is gone either way.
    }
  }
}

/** Removes both token-change listeners (React Native Firebase's, and expo's on Android) and a pending debounce. */
export function removeRefreshListener(): void {
  const off = state.refreshOff;
  state.refreshOff = null;
  callOff(off);
  const pushTokenOff = state.pushTokenOff;
  state.pushTokenOff = null;
  callOff(pushTokenOff);
  if (state.pushTokenTimer !== null) {
    clearTimeout(state.pushTokenTimer);
    state.pushTokenTimer = null;
  }
}

/**
 * The person has gone (sign-out, "End shift") or the FCM token is being thrown away: nothing registered after
 * this point may count. Stops the retries and the refresh listener, forgets who was signed in and makes any
 * registration that is still running give up at its next step.
 */
export function suspendRegistration(): void {
  state.generation += 1;
  state.userId = null;
  state.registeredToken = null;
  state.retryFailures = 0;
  state.pending = null;
  clearRetryTimer();
  removeRefreshListener();
  setPushStatus('unknown');
}

/** For tests only: back to the state of a fresh launch. */
export function resetPushStateForTests(): void {
  clearRetryTimer();
  removeRefreshListener();
  Object.assign(state, initial());
  setPushStatus('unknown');
}
