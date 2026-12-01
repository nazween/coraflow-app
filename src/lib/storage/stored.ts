import { StorageError, slotOf } from './errors';
import { kv } from './kv';
import { createLock } from './lock';
import { secure } from './secure';

/**
 * Typed accessors for the values the app keeps between launches. Which store holds what:
 *
 *  - secure store: token, deviceSecret (one per staff id), lastStaffId, lastUserName, biometricEnabled,
 *    sharedMode, pendingLogouts (and the small list of staff ids that have a device secret)
 *  - key-value store, device-scoped: handoffDone (see kv.ts)
 *
 * What a wipe does to each of them is in wipe.ts.
 */

// ---------------------------------------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------------------------------------

/** A piece of text in the secure store. Setting an empty text clears the slot. */
function textSlot(name: string) {
  return {
    get: (): Promise<string | null> => secure.get(name),
    set: (value: string): Promise<void> => (value === '' ? secure.delete(name) : secure.set(name, value)),
    clear: (): Promise<void> => secure.delete(name),
  };
}

/** A yes/no flag in the secure store: written as "1", and absent means no. */
function flagSlot(name: string) {
  return {
    get: async (): Promise<boolean> => (await secure.get(name)) === '1',
    set: (on: boolean): Promise<void> => (on ? secure.set(name, '1') : secure.delete(name)),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Device secret: one per staff id
// ---------------------------------------------------------------------------------------------------------

const DEVICE_SECRET_PREFIX = 'deviceSecret.';
const DEVICE_SECRET_INDEX = 'deviceSecretIds';
const deviceSecretLock = createLock();

/** Staff ids are matched without regard to case ("sysadmin" and "SYSADMIN" are the same person) and spaces. */
function normaliseStaffId(staffId: string): string {
  const id = typeof staffId === 'string' ? staffId.trim().toUpperCase() : '';
  if (!/^[A-Z0-9._-]{1,64}$/.test(id)) {
    throw new StorageError({ area: 'secure', operation: 'validate', slot: slotOf(DEVICE_SECRET_PREFIX) }, 'Secure store refused an invalid staff id');
  }
  return id;
}

/**
 * The secure store cannot list its keys, so the staff ids that have a device secret are listed in one more
 * item. That is what lets a shared-device wipe delete every secret without knowing who used the phone.
 */
async function readSecretIds(): Promise<string[]> {
  const text = await secure.get(DEVICE_SECRET_INDEX);
  if (text === null) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string' && /^[A-Z0-9._-]{1,64}$/.test(id)) : [];
  } catch {
    return [];
  }
}

function writeSecretIds(ids: string[]): Promise<void> {
  return ids.length > 0 ? secure.set(DEVICE_SECRET_INDEX, JSON.stringify(ids)) : secure.delete(DEVICE_SECRET_INDEX);
}

const deviceSecret = {
  /** The secret the server gave this phone for the PIN of this staff id, or null. */
  async get(staffId: string): Promise<string | null> {
    return secure.get(DEVICE_SECRET_PREFIX + normaliseStaffId(staffId));
  },

  /** Setting an empty text clears the secret. */
  async set(staffId: string, secret: string): Promise<void> {
    const id = normaliseStaffId(staffId);
    if (secret === '') return deviceSecret.clear(id);
    return deviceSecretLock(async () => {
      // List the id first: an id without a secret is harmless, a secret without an id could never be wiped.
      const ids = await readSecretIds();
      if (!ids.includes(id)) await writeSecretIds([...ids, id]);
      await secure.set(DEVICE_SECRET_PREFIX + id, secret);
    });
  },

  async clear(staffId: string): Promise<void> {
    const id = normaliseStaffId(staffId);
    return deviceSecretLock(async () => {
      await secure.delete(DEVICE_SECRET_PREFIX + id);
      const ids = await readSecretIds();
      if (ids.includes(id)) await writeSecretIds(ids.filter((other) => other !== id));
    });
  },

  /**
   * Deletes every device secret (used by the shared-device wipe). A secret that cannot be deleted stays listed
   * so that the next wipe tries it again; the call then rejects, after it has handled all the others.
   */
  clearAll(): Promise<void> {
    return deviceSecretLock(async () => {
      const ids = await readSecretIds();
      const failed: string[] = [];
      for (const id of ids) {
        try {
          await secure.delete(DEVICE_SECRET_PREFIX + id);
        } catch {
          failed.push(id);
        }
      }
      await writeSecretIds(failed);
      if (failed.length > 0) {
        throw new StorageError({ area: 'secure', operation: 'delete', slot: slotOf(DEVICE_SECRET_PREFIX) });
      }
    });
  },
};

// ---------------------------------------------------------------------------------------------------------
// Pending logouts: sessions that ended while the phone was offline
// ---------------------------------------------------------------------------------------------------------

/** A session that ended on this phone but whose logout the server has not confirmed yet. */
export interface PendingLogout {
  /** The ended session's own bearer; the replay logs out with exactly this token and no other. */
  token: string;
  deviceId: string;
  /** Whatever id the auth core uses for the person (numeric user id or staff id). */
  userId: string | number;
  /** When the session ended: epoch milliseconds or an ISO-8601 text. The auth core decides what it means. */
  endedAt: string | number;
}

/** At most this many entries are kept; adding one more drops the oldest. */
export const MAX_PENDING_LOGOUTS = 5;

const PENDING_LOGOUTS = 'pendingLogouts';
const pendingLock = createLock();

/** The four known fields of a well-formed item, or null. Extra fields are dropped. */
function cleanEntry(value: unknown): PendingLogout | null {
  if (typeof value !== 'object' || value === null) return null;
  const { token, deviceId, userId, endedAt } = value as Record<string, unknown>;
  const userIdOk = (typeof userId === 'string' && userId !== '') || (typeof userId === 'number' && Number.isFinite(userId));
  const endedAtOk = (typeof endedAt === 'string' && endedAt !== '') || (typeof endedAt === 'number' && Number.isFinite(endedAt));
  if (typeof token !== 'string' || token === '' || typeof deviceId !== 'string' || !userIdOk || !endedAtOk) return null;
  return { token, deviceId, userId: userId as string | number, endedAt: endedAt as string | number };
}

/** Keeps one entry per token (the later one wins) and the newest MAX_PENDING_LOGOUTS of them, oldest first. */
function normaliseList(values: readonly unknown[]): PendingLogout[] {
  const byToken = new Map<string, PendingLogout>();
  for (const value of values) {
    const entry = cleanEntry(value);
    if (!entry) continue;
    byToken.delete(entry.token);
    byToken.set(entry.token, entry);
  }
  return [...byToken.values()].slice(-MAX_PENDING_LOGOUTS);
}

async function readPending(): Promise<PendingLogout[]> {
  const text = await secure.get(PENDING_LOGOUTS);
  if (text === null) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? normaliseList(parsed) : [];
  } catch {
    return [];
  }
}

function writePending(list: PendingLogout[]): Promise<void> {
  return list.length > 0 ? secure.set(PENDING_LOGOUTS, JSON.stringify(list)) : secure.delete(PENDING_LOGOUTS);
}

const pendingLogouts = {
  /** The entries, oldest first. Unreadable stored text gives an empty list. */
  get(): Promise<PendingLogout[]> {
    return readPending();
  },

  /** Adds an entry (or replaces the one with the same token) and drops the oldest beyond the limit. */
  add(entry: PendingLogout): Promise<void> {
    const clean = cleanEntry(entry);
    if (!clean) {
      return Promise.reject(new StorageError({ area: 'secure', operation: 'validate', slot: PENDING_LOGOUTS }));
    }
    return pendingLock(async () => writePending(normaliseList([...(await readPending()), clean])));
  },

  /** Removes the entry with this token. Only the auth core calls this, after the server confirmed the logout. */
  remove(token: string): Promise<void> {
    return pendingLock(async () => {
      const list = await readPending();
      const rest = list.filter((entry) => entry.token !== token);
      if (rest.length !== list.length) await writePending(rest);
    });
  },

  /** Replaces the whole list (the auth core writes back the entries it kept after a replay). */
  replace(entries: readonly PendingLogout[]): Promise<void> {
    return pendingLock(async () => writePending(normaliseList(entries)));
  },
};

// ---------------------------------------------------------------------------------------------------------
// The accessors
// ---------------------------------------------------------------------------------------------------------

export const stored = {
  /** The bearer of the signed-in session. Removed by every wipe. */
  token: textSlot('token'),
  /** The PIN device secret of each staff id. Survives a normal sign-out; removed by wipeUserData({keepDeviceSecrets: false}). */
  deviceSecret,
  /** Who last signed in on this phone, for the PIN screen. Kept like the device secret. */
  lastStaffId: textSlot('lastStaffId'),
  lastUserName: textSlot('lastUserName'),
  /** The person asked for the biometric lock on this phone. A device setting: no wipe touches it. */
  biometricEnabled: flagSlot('biometricEnabled'),
  /** The phone is switched to shared-device mode. A device setting: no wipe touches it. */
  sharedMode: flagSlot('sharedMode'),
  /** The launch hand-off has been tried on this install. Device-scoped key-value item. */
  handoffDone: {
    get: async (): Promise<boolean> => (await kv.get<boolean>('handoffDone')) === true,
    set: (done: boolean): Promise<void> => kv.set('handoffDone', done),
  },
  /** Sessions that ended offline and still have to be logged out on the server. No wipe touches it. */
  pendingLogouts,
};
