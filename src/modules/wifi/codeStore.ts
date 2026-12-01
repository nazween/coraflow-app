/**
 * The last WiFi code kept on this phone, so that it can be read without a connection (wave A plan D14, acceptance 8).
 *
 * Rules this file keeps:
 *  - It lives only in the secure store (Keychain or Keystore), under `wifi.code.<STAFFID>`: one item for each person, never
 *    in the query cache, never in AsyncStorage, never in a query key.
 *  - It is written only on a personal phone. In shared-device mode (the gate phone) nothing is written, nothing is read, and
 *    anything found is removed.
 *  - Signing out removes it: the module registers a wipe hook at load, which runs after every sign-out, 401 wipe and End shift.
 *    The secure store cannot list its keys and the token is gone by the time the hook runs, so the names written are listed
 *    in a small index item (`wifi.codes`), and the hook deletes every item on that list.
 *  - A failed read or write is a StorageError without a value; here it is swallowed, because a screen that cannot keep the
 *    code on the phone still shows the live one. Nothing here logs the code.
 */
import { isSharedDevice } from '@/lib/auth/shared';
import { registerWipeHook, secure } from '@/lib/storage';

import { savedCodeSchema } from './schemas';

/** What is kept for one person. */
export interface SavedCode {
  /** The unbroken code. */
  code: string;
  /** The two words and the digits, or [code]. */
  parts: string[];
  rotatedAt: string | null;
  /** When it was written (epoch milliseconds): "your code as saved at 09:12". */
  savedAt: number;
}

const PREFIX = 'wifi.code.';
const INDEX_NAME = 'wifi.codes';

/** The secure-store name for a staff ID: trimmed and upper-cased, and only the characters the secure store allows. */
export function savedCodeName(staffId: string | null | undefined): string | null {
  const id = typeof staffId === 'string' ? staffId.trim().toUpperCase() : '';
  return /^[A-Z0-9._-]{1,64}$/.test(id) ? `${PREFIX}${id}` : null;
}

async function readIndex(): Promise<string[]> {
  try {
    const raw = await secure.get(INDEX_NAME);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === 'string' && name.startsWith(PREFIX)) : [];
  } catch {
    return [];
  }
}

async function writeIndex(names: readonly string[]): Promise<void> {
  if (names.length === 0) await secure.delete(INDEX_NAME);
  else await secure.set(INDEX_NAME, JSON.stringify(names));
}

/** The code kept for this person, or null (none, shared phone, unreadable or not the shape this app writes). */
export async function readSavedCode(staffId: string | null | undefined): Promise<SavedCode | null> {
  const name = savedCodeName(staffId);
  if (name === null || isSharedDevice()) return null;
  try {
    const raw = await secure.get(name);
    if (raw === null) return null;
    const parsed = savedCodeSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const { code, parts, rotatedAt, savedAt } = parsed.data;
    return { code, parts: parts.join('') === code ? parts : [code], rotatedAt, savedAt };
  } catch {
    return null;
  }
}

/**
 * Keeps the code for this person. Answers true when it was written. On a shared phone nothing is written (and what is found
 * for this person is removed); an unusable staff ID or a store that fails answers false.
 */
export async function writeSavedCode(staffId: string | null | undefined, saved: SavedCode): Promise<boolean> {
  const name = savedCodeName(staffId);
  if (name === null) return false;
  if (isSharedDevice()) {
    await clearSavedCode(staffId);
    return false;
  }
  try {
    // The index first: a name on the list with nothing behind it is harmless, an item that is not on the list would survive a wipe.
    const names = await readIndex();
    if (!names.includes(name)) await writeIndex([...names, name]);
    await secure.set(
      name,
      JSON.stringify({ v: 1, code: saved.code, parts: saved.parts, rotatedAt: saved.rotatedAt, savedAt: saved.savedAt }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Forgets this person's code (they have none any more). */
export async function clearSavedCode(staffId: string | null | undefined): Promise<void> {
  const name = savedCodeName(staffId);
  if (name === null) return;
  try {
    await secure.delete(name);
    const names = await readIndex();
    if (names.includes(name)) await writeIndex(names.filter((item) => item !== name));
  } catch {
    // Nothing to do: the next wipe tries again from the index.
  }
}

/** Forgets every code kept on this phone. This is what the sign-out wipe runs. It never throws. */
export async function clearAllSavedCodes(): Promise<void> {
  const names = await readIndex();
  for (const name of names) {
    try {
      await secure.delete(name);
    } catch {
      // Keep going: one item that cannot be removed must not leave the others behind.
    }
  }
  try {
    await secure.delete(INDEX_NAME);
  } catch {
    // The index holds names, not codes.
  }
}

/** The name the sign-out wipe hook is registered under. */
export const WIPE_HOOK_NAME = 'wifi.code';

// At load: removed after every sign-out, 401 wipe and End shift (the same name replaces the earlier hook, so a reload adds nothing).
registerWipeHook(WIPE_HOOK_NAME, () => clearAllSavedCodes());
