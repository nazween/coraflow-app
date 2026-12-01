import { state } from './state';
import type { StoragePort } from './types';
import { fingerprint } from './util';

/**
 * What the push layer keeps in the key-value store (names follow the scope rules of src/lib/storage/kv.ts):
 *
 *  - `push.registration`     user-scoped. Which token, app version and person the server was last told about.
 *                            A sign-out wipe removes it with the rest of the person's data.
 *  - `device.push.staleToken` device-scoped (the "device." prefix). Set when the FCM token could not be deleted
 *                            at the end of a session. It must survive the wipe: that is the whole point.
 *  - `device.push.lastOpened` device-scoped. The notification the app last opened, so a launch from the same
 *                            old notification is not handled twice.
 */
export const REGISTRATION_KEY = 'push.registration';
export const STALE_TOKEN_KEY = 'device.push.staleToken';
export const LAST_OPENED_KEY = 'device.push.lastOpened';

/**
 * A registration this young is trusted and not repeated. After a week it is sent again, in case the server
 * switched the row off in the meantime (for example after a push to a dead token).
 */
export const REREGISTER_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredRegistration {
  /** Fingerprint of the token (the token itself is not kept). */
  fp: string;
  appVersion: string;
  userId: string;
  at: number;
}

export interface RegistrationFacts {
  token: string;
  appVersion: string;
  userId: string;
}

function isStored(value: unknown): value is StoredRegistration {
  const v = value as Partial<StoredRegistration> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.fp === 'string' &&
    typeof v.appVersion === 'string' &&
    typeof v.userId === 'string' &&
    typeof v.at === 'number'
  );
}

/** True when the server was last told exactly these facts, recently enough. */
export async function matchesLastRegistration(storage: StoragePort, facts: RegistrationFacts, now: number): Promise<boolean> {
  const last = await storage.get<unknown>(REGISTRATION_KEY);
  if (!isStored(last)) return false;
  if (now - last.at >= REREGISTER_AFTER_MS || now < last.at) return false;
  return last.fp === fingerprint(facts.token) && last.appVersion === facts.appVersion && last.userId === facts.userId;
}

/** Remembers a successful registration. A storage failure only costs one repeated call later. */
export async function rememberRegistration(storage: StoragePort, facts: RegistrationFacts, now: number): Promise<void> {
  const record: StoredRegistration = {
    fp: fingerprint(facts.token),
    appVersion: facts.appVersion,
    userId: facts.userId,
    at: now,
  };
  try {
    await storage.set(REGISTRATION_KEY, record);
  } catch {
    // Not fatal: the next launch registers once more.
  }
}

export async function forgetRegistration(storage: StoragePort): Promise<void> {
  try {
    await storage.remove(REGISTRATION_KEY);
  } catch {
    // Not fatal: the wipe at sign-out removes it too, and the token fingerprint no longer matches after a reset.
  }
}

export async function isTokenStale(storage: StoragePort): Promise<boolean> {
  if (state.staleInMemory) return true;
  return (await storage.get<unknown>(STALE_TOKEN_KEY)) === true;
}

export async function markTokenStale(storage: StoragePort): Promise<void> {
  state.staleInMemory = true;
  try {
    await storage.set(STALE_TOKEN_KEY, true);
  } catch {
    // The in-memory flag still protects this run.
  }
}

export async function clearTokenStale(storage: StoragePort): Promise<void> {
  state.staleInMemory = false;
  try {
    await storage.remove(STALE_TOKEN_KEY);
  } catch {
    // A flag that stays set only costs one more delete.
  }
}
