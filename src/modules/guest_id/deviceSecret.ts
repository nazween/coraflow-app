/**
 * The Guest ID device secret: the 64-character value the portal gives this phone when it is registered, and the proof the
 * phone sends in the header `X-GuestId-Device` (decision D14). It is what the website keeps in a one-year cookie.
 *
 * It lives only in the secure store, under `guestIdDevice.<STAFFID>`, one per staff ID. That keeps it across an ordinary
 * sign-out (the website's cookie does the same) and it is useless without that person's own sign-in: the server accepts it
 * only for the person it was issued to.
 *
 * Rules this file keeps:
 *  - It is read from the secure store at the moment of a request, so it is not held by a query key, a cached answer or a
 *    long-lived closure.
 *  - It is never logged and never put in an error: a failed read or write throws the secure store's own `StorageError`,
 *    which holds no value.
 *  - The header is added only to requests whose path starts with `/guest-id/`, by `deviceHeaders`.
 */
import { secure } from '@/lib/storage';

/** The header the portal reads. */
export const DEVICE_HEADER = 'X-GuestId-Device';

const PREFIX = 'guestIdDevice.';

/** The paths that may carry the header. */
export const DEVICE_PATH_PREFIX = '/guest-id/';

/**
 * The secure-store name for a staff ID: trimmed and upper-cased (staff IDs are matched without regard to case), and only the
 * characters the secure store allows. Null for an ID that cannot be a name, so nothing is stored under a made-up key.
 */
export function secretName(staffId: string | null | undefined): string | null {
  const id = typeof staffId === 'string' ? staffId.trim().toUpperCase() : '';
  return /^[A-Z0-9._-]{1,64}$/.test(id) ? `${PREFIX}${id}` : null;
}

/** The secret of this person's phone registration, or null when there is none. Throws a StorageError when the store fails. */
export async function getDeviceSecret(staffId: string | null | undefined): Promise<string | null> {
  const name = secretName(staffId);
  if (name === null) return null;
  const value = await secure.get(name);
  return value !== null && value !== '' ? value : null;
}

/** Keeps the secret of a new registration. Throws a StorageError when the store fails. */
export async function setDeviceSecret(staffId: string | null | undefined, secret: string): Promise<void> {
  const name = secretName(staffId);
  if (name === null || secret === '') throw new TypeError('A device secret needs a staff ID and a value.');
  await secure.set(name, secret);
}

/** Forgets the secret (a removed registration). Forgetting one that is not there is not an error. */
export async function clearDeviceSecret(staffId: string | null | undefined): Promise<void> {
  const name = secretName(staffId);
  if (name === null) return;
  await secure.delete(name);
}

/**
 * The extra headers of one request: the device header for a `/guest-id/` path when there is a secret, nothing otherwise.
 * Every call of this module goes through it, so the secret can never leave on another request.
 */
export function deviceHeaders(path: string, secret: string | null | undefined): Record<string, string> | undefined {
  if (!secret || !path.startsWith(DEVICE_PATH_PREFIX)) return undefined;
  return { [DEVICE_HEADER]: secret };
}
