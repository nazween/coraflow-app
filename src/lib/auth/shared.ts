/**
 * Shared-device mode: one phone, many people (the gate phone). The phone counts as shared when either
 *
 *  - the person switched the phone to shared mode (a setting of the phone, kept in the secure store), or
 *  - the session's own token is shared (`shared_device` in the sign-in answer and in /me: the security account).
 *
 * What shared mode changes (master plan section 2 row 4 and the brief): no biometric lock, no query
 * persistence, no PIN sign-in, device secrets wiped at the end of every shift, and a sign-out after the idle
 * limit. This file only answers "is it shared?" and keeps the idle rule; the other parts are in lock.ts,
 * src/lib/query, session.ts and the sign-in screens.
 *
 * It imports nothing from the rest of the auth core, so every other file may import it.
 */
import { stored } from '@/lib/storage';

/** Hours a shared phone may sit unused before it signs itself out (plan section 5.8). */
export const DEFAULT_SHARED_IDLE_HOURS = 12;

const HOUR_MS = 60 * 60 * 1000;

let phoneShared = false;
let sessionShared = false;
let phoneLoaded = false;
let phoneLoading: Promise<boolean> | null = null;
const listeners = new Set<(shared: boolean) => void>();

function notify(before: boolean): void {
  const after = isSharedDevice();
  if (after === before) return;
  for (const listener of [...listeners]) {
    try {
      listener(after);
    } catch {
      // A listener bug must not stop the others.
    }
  }
}

/** True when the phone counts as shared. Synchronous: the query persister and the lock read it on every call. */
export function isSharedDevice(): boolean {
  return phoneShared || sessionShared;
}

/** True when the person switched the phone itself to shared mode. This is what a sign-in sends as device.shared. */
export function isPhoneSharedMode(): boolean {
  return phoneShared;
}

/** True when the current session's token is shared. */
export function isSessionShared(): boolean {
  return sessionShared;
}

/**
 * Reads the phone's setting once from the secure store. The boot calls it before anything that depends on
 * `isSharedDevice()`. A store that cannot be read counts as "not switched".
 */
export function loadSharedMode(): Promise<boolean> {
  if (phoneLoaded) return Promise.resolve(phoneShared);
  if (!phoneLoading) {
    phoneLoading = stored.sharedMode
      .get()
      .catch(() => false)
      .then((on) => {
        const before = isSharedDevice();
        // A setSharedMode() that ran while the read was under way is newer than what was read.
        if (!phoneLoaded) phoneShared = on;
        phoneLoaded = true;
        notify(before);
        return phoneShared;
      })
      .finally(() => {
        phoneLoading = null;
      });
  }
  return phoneLoading;
}

/** Switches the phone to or from shared mode. It is kept in the secure store, so it survives a restart. */
export async function setSharedMode(on: boolean): Promise<void> {
  await stored.sharedMode.set(on);
  const before = isSharedDevice();
  phoneShared = on;
  phoneLoaded = true;
  notify(before);
}

/** For session.ts: the shared flag of the session's own token. */
export function setSessionShared(on: boolean): void {
  const before = isSharedDevice();
  sessionShared = on;
  notify(before);
}

/** Calls the listener when `isSharedDevice()` changes. Returns a function that stops it. */
export function subscribeShared(listener: (shared: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The idle limit in milliseconds: the hours from settings when they are a positive number, else 12. */
export function sharedIdleLimitMs(hours?: number | null): number {
  const valid = typeof hours === 'number' && Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SHARED_IDLE_HOURS;
  return valid * HOUR_MS;
}

/**
 * True when a shared phone has been idle for the whole limit or longer. `since` is when it was last in use
 * (epoch milliseconds); unknown means "not idle", because nothing says it was. A clock that moved backwards
 * (now before since) is not idle either: the server's own idle limit still applies.
 */
export function isIdleExpired(input: { now: number; since: number | null; limitMs: number }): boolean {
  if (input.since === null || !Number.isFinite(input.since)) return false;
  return input.now - input.since >= input.limitMs;
}

/** For tests: forgets what was read and set. */
export function resetSharedForTests(): void {
  phoneShared = false;
  sessionShared = false;
  phoneLoaded = false;
  phoneLoading = null;
  listeners.clear();
}
