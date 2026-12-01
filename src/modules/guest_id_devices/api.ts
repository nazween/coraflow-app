/**
 * The calls of the Guest ID devices module (wave D plan section 5.7, GID-07 to GID-10). All four need
 * `guest_id_devices.access`; the portal refuses anyone else with a 403. None of them carries the device header: this is the
 * Admin's own business, not a Guest ID data request.
 *
 *   GET  /admin/guest-id/devices                  [device]   pending first, then approved, rejected, revoked; not paged
 *   POST /admin/guest-id/devices/{id}/approve     device     409 not_pending | email_not_verified
 *   POST /admin/guest-id/devices/{id}/reject      device     409 not_pending
 *   POST /admin/guest-id/devices/{id}/revoke      device     409 not_approved
 *
 * Writes carry a new Idempotency-Key on every call (the client makes it).
 */
import { api, isApiError } from '@/lib/api';

import { deviceListSchema, deviceSchema, type GuestDevice } from './schemas';

const BASE = '/admin/guest-id/devices';

/** Every device, in the order the portal sends them. */
export async function fetchDevices(signal?: AbortSignal): Promise<GuestDevice[]> {
  const result = await api.get<unknown>(BASE, { signal });
  return deviceListSchema.parse(result.data);
}

export type DeviceAction = 'approve' | 'reject' | 'revoke';

/** Approves, rejects or revokes one device and answers it as it is now. */
export async function changeDevice(id: number, action: DeviceAction): Promise<GuestDevice> {
  const result = await api.post<unknown>(`${BASE}/${id}/${action}`);
  return deviceSchema.parse(result.data);
}

/** The state of the device is not what the action needs (409): someone else acted first, or the e-mail was never verified. */
export function isStateConflict(error: unknown): boolean {
  return isApiError(error) && error.status === 409;
}

/** The reason of a 409, for example `email_not_verified`. */
export function conflictReason(error: unknown): string | null {
  return isApiError(error) && error.status === 409 ? error.reason : null;
}
