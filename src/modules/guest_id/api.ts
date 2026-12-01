/**
 * The calls of the Guest ID module (wave D plan section 5.7). Every path here starts with `/guest-id/`, and every call that
 * has a device secret sends it as the header `X-GuestId-Device` through the per-request `headers` option of the API client
 * (task D-APP-00). The secret is passed in by the caller (which read it from the secure store a moment ago) and is only ever
 * put into that header: never into a query key, an answer, a log or an error.
 *
 *   GET    /guest-id/devices/me             (header)  {status, email_verified, device}
 *   POST   /guest-id/devices                          {device_name} -> 201 {device, device_secret, requires_verification}
 *   POST   /guest-id/devices/verify         (header)  {code} -> {status, email_verified}
 *   DELETE /guest-id/devices/me             (header)  204: removes this phone's own unverified registration
 *   GET    /guest-id/guests?date=           (header)  the remote guest list
 *   GET    /guest-id/occupancy?date=        (header)  the remote occupancy
 *   GET    /guest-id/photos?date=all        (header)  the remote photo records
 *   GET    /guest-id/photo?path=            (header)  the image bytes: loaded by expo-image, see `photoSource`
 *
 * Registration sends no header: the phone has no secret yet, and an old one belongs to a registration that was refused.
 * Writes carry a new Idempotency-Key on every call (the client makes it).
 */
import { env } from '@/env';
import { api, authHeaders } from '@/lib/api';

import { DEVICE_HEADER, deviceHeaders } from './deviceSecret';
import {
  deviceStateSchema,
  parseGuests,
  parseOccupancy,
  parsePhotoRecords,
  registeredDeviceSchema,
  verifiedSchema,
  type DeviceState,
  type Guest,
  type Occupancy,
  type PhotoRecord,
  type RegisteredDevice,
  type Verified,
} from './schemas';

const DEVICES = '/guest-id/devices';
const MY_DEVICE = `${DEVICES}/me`;

/** What this phone's registration is, as the server sees it. With no secret the server answers `no_device`. */
export async function fetchMyDevice(secret: string | null, signal?: AbortSignal): Promise<DeviceState> {
  const result = await api.get<unknown>(MY_DEVICE, { signal, headers: deviceHeaders(MY_DEVICE, secret) });
  return deviceStateSchema.parse(result.data);
}

/**
 * Registers this phone: the server makes the device, e-mails a 6-digit code and answers the secret once. Throws a ZodError when
 * the answer has no secret (an idempotent replay answers none): the caller shows a "try again".
 */
export async function registerDevice(deviceName: string): Promise<RegisteredDevice> {
  const result = await api.post<unknown>(DEVICES, { device_name: deviceName });
  return registeredDeviceSchema.parse(result.data);
}

/** Sends the e-mailed code. A wrong code is a 422 on `code`; an old one a 409 `code_expired`; too many a 429. */
export async function verifyCode(secret: string, code: string): Promise<Verified> {
  const path = `${DEVICES}/verify`;
  const result = await api.post<unknown>(path, { code }, { headers: deviceHeaders(path, secret) });
  return verifiedSchema.parse(result.data);
}

/** Removes this phone's registration while it is pending and unverified ("Start again"). */
export async function removeMyDevice(secret: string): Promise<void> {
  await api.delete<null>(MY_DEVICE, { headers: deviceHeaders(MY_DEVICE, secret) });
}

/** The guests of the remote system on one day (`YYYY-MM-DD`). */
export async function fetchGuests(secret: string, date: string, signal?: AbortSignal): Promise<Guest[]> {
  const path = '/guest-id/guests';
  const result = await api.get<unknown>(path, { query: { date }, signal, headers: deviceHeaders(path, secret) });
  return parseGuests(result.data);
}

export async function fetchOccupancy(secret: string, date: string, signal?: AbortSignal): Promise<Occupancy> {
  const path = '/guest-id/occupancy';
  const result = await api.get<unknown>(path, { query: { date }, signal, headers: deviceHeaders(path, secret) });
  return parseOccupancy(result.data);
}

/** The photo records of every day, as the website asks for them (its guest cards look a photo up across days). */
export async function fetchPhotoRecords(secret: string, signal?: AbortSignal): Promise<PhotoRecord[]> {
  const path = '/guest-id/photos';
  const result = await api.get<unknown>(path, { query: { date: 'all' }, signal, headers: deviceHeaders(path, secret) });
  return parsePhotoRecords(result.data);
}

/** The absolute URL of one photo. The path is the one the photo records carry, encoded for a query string. */
export function photoUrl(filepath: string): string {
  return `${env.apiBase}/guest-id/photo?path=${encodeURIComponent(filepath)}`;
}

/**
 * The `source` of an `expo-image` for one photo: the URL and the headers of the person's own sign-in plus the device header.
 * The image is fetched by the image library, not by the API client, so the headers come from `authHeaders` (task D-APP-00,
 * which never lets the extra header replace Authorization). Show it with `cachePolicy="none"`: nothing may be kept on disk.
 */
export async function photoSource(secret: string, filepath: string): Promise<{ uri: string; headers: Record<string, string> }> {
  return {
    uri: photoUrl(filepath),
    headers: await authHeaders({ [DEVICE_HEADER]: secret }),
  };
}
