/**
 * The payloads of the Guest ID devices endpoints (wave D plan section 5.7, rows GID-07 to GID-10). The portal writes these, so
 * the schemas are exact about the keys that matter (id, name, status) and forgiving about the rest.
 *
 * The answers never carry the device's secret or the e-mailed code, so nothing here could show one.
 */
import { z } from 'zod';

export const DEVICE_STATUSES = ['pending', 'approved', 'rejected', 'revoked'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

const text = z.string().nullable().catch(null);

const ownerSchema = z.object({
  id: z.coerce.number().int(),
  staff_id: z.string().catch(''),
  name: z.string().catch(''),
  department: text,
  role: text,
});

const approverSchema = z.object({
  id: z.coerce.number().int(),
  name: z.string().catch(''),
});

/** One row of `GET /admin/guest-id/devices`, and the answer of approve, reject and revoke. */
export const deviceSchema = z.object({
  id: z.coerce.number().int(),
  device_name: z.string().catch(''),
  status: z.enum(DEVICE_STATUSES),
  email_verified: z.boolean().catch(false),
  created_at: text,
  approved_at: text,
  last_used_at: text,
  user: ownerSchema.nullable().catch(null),
  approved_by: approverSchema.nullable().catch(null),
});
export type GuestDevice = z.infer<typeof deviceSchema>;

export const deviceListSchema = z.array(deviceSchema);

/** The sections of the screen, in the order they are shown. */
export const SECTIONS = [
  { key: 'pending', title: 'Pending', statuses: ['pending'] },
  { key: 'approved', title: 'Approved', statuses: ['approved'] },
  { key: 'closed', title: 'Rejected and revoked', statuses: ['rejected', 'revoked'] },
] as const satisfies readonly { key: string; title: string; statuses: readonly DeviceStatus[] }[];

export type SectionKey = (typeof SECTIONS)[number]['key'];

/** The devices of each section, in the order the portal sent them (pending first, newest first inside a status). */
export function groupDevices(devices: readonly GuestDevice[]): { key: SectionKey; title: string; devices: GuestDevice[] }[] {
  return SECTIONS.map((section) => ({
    key: section.key,
    title: section.title,
    devices: devices.filter((device) => (section.statuses as readonly DeviceStatus[]).includes(device.status)),
  })).filter((section) => section.devices.length > 0);
}

/** "Test Person 01 · Test Kitchen": the owner and the department, "—" for what the portal did not say. */
export function ownerLine(device: GuestDevice): string {
  const name = device.user?.name?.trim();
  const department = device.user?.department?.trim();
  return `${name ? name : '—'} · ${department ? department : '—'}`;
}
