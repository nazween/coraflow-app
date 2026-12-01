/**
 * What the trip endpoints answer, checked with zod before a screen sees it (wave B plan 3.3).
 *
 * The answers are read tolerantly. A trip the app cannot make sense of (no id, no name) is left out of a list instead of failing
 * the whole list; a status the app does not know becomes `closed` (which hides every action); a missing flag is "no"; the seats
 * left are worked out from the counts when the server leaves them out. A date that is not an ISO text becomes null, and the
 * screens then show a dash.
 */
import { z } from 'zod';

import type { Person } from '@/features/workflow';

import {
  TRIP_STATUSES,
  type Trip,
  type TripActivityEntry,
  type TripCan,
  type TripDetail,
  type TripGuest,
  type TripParticipants,
  type TripStaff,
  type TripStatus,
} from './types';

const NO_CAN: TripCan = { join: false, leave: false, manage: false, roll_call: false };

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);
/** A whole number that is never negative; anything else is 0. */
const count = z.coerce.number().int().min(0).catch(0);

const personSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  department: optionalText,
  position: optionalText,
  avatar_url: optionalText,
});

const canSchema = z
  .object({ join: flag, leave: flag, manage: flag, roll_call: flag })
  .catch(NO_CAN);

/** A status the app knows, or `closed`. */
export function normalizeStatus(value: unknown): TripStatus {
  const status = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (TRIP_STATUSES as readonly string[]).includes(status) ? (status as TripStatus) : 'closed';
}

/** An ISO text, or null. The text itself is kept: the screens read it through the Maldives time helpers. */
const isoOrNull = z
  .string()
  .nullish()
  .transform((value) => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  });

const tripShape = {
  id: z.coerce.number().int().positive(),
  name: z.string().trim().min(1),
  departure_at: isoOrNull,
  return_at: isoOrNull,
  location: z
    .string()
    .nullish()
    .transform((value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null)),
  max_participants: count,
  participants_count: count,
  seats_left: z.coerce.number().int().min(0).optional().catch(undefined),
  status: z.unknown().transform(normalizeStatus),
  visibility: z.string().catch('Private'),
  department: optionalText,
  created_by: personSchema.nullable().catch(null),
  departed: flag,
  returned: flag,
  joined: flag,
  can: canSchema,
  public_url: z
    .string()
    .optional()
    .catch(undefined),
};

const tripSchema = z.object(tripShape);

const staffSchema = z.object({
  person: personSchema,
  present_out: z.boolean().optional().catch(undefined),
  present_back: z.boolean().optional().catch(undefined),
});

const guestSchema = z.object({
  id: z.coerce.number().int(),
  name: text,
  organization: optionalText,
  contact_number: z.string().nullable().optional().catch(undefined),
  present_out: z.boolean().optional().catch(undefined),
  present_back: z.boolean().optional().catch(undefined),
});

const activitySchema = z.object({
  at: isoOrNull,
  at_label: optionalText,
  text,
});

type TripAnswer = z.infer<typeof tripSchema>;

function toTrip(answer: TripAnswer): Trip {
  const seatsLeft = answer.seats_left ?? Math.max(0, answer.max_participants - answer.participants_count);
  const trip: Trip = {
    id: answer.id,
    name: answer.name,
    departure_at: answer.departure_at,
    return_at: answer.return_at,
    location: answer.location,
    max_participants: answer.max_participants,
    participants_count: answer.participants_count,
    seats_left: seatsLeft,
    status: answer.status,
    visibility: answer.visibility,
    department: answer.department,
    created_by: answer.created_by,
    departed: answer.departed,
    returned: answer.returned,
    joined: answer.joined,
    can: answer.can,
  };
  if (answer.public_url !== undefined && answer.public_url !== '') trip.public_url = answer.public_url;
  return trip;
}

/** One trip of a list, or null when it cannot be read. */
export function parseTrip(raw: unknown): Trip | null {
  const parsed = tripSchema.safeParse(raw);
  return parsed.success ? toTrip(parsed.data) : null;
}

/** The trips of a list answer. A row that cannot be read is left out; anything that is not a list is an empty list. */
export function parseTrips(raw: unknown): Trip[] {
  if (!Array.isArray(raw)) return [];
  const trips: Trip[] = [];
  for (const row of raw) {
    const trip = parseTrip(row);
    if (trip) trips.push(trip);
  }
  return trips;
}

function staffOf(raw: unknown): TripStaff[] {
  if (!Array.isArray(raw)) return [];
  const list: TripStaff[] = [];
  for (const row of raw) {
    const parsed = staffSchema.safeParse(row);
    if (!parsed.success || parsed.data.person.staff_id === '') continue;
    const entry: TripStaff = { person: parsed.data.person as Person };
    if (parsed.data.present_out !== undefined) entry.present_out = parsed.data.present_out;
    if (parsed.data.present_back !== undefined) entry.present_back = parsed.data.present_back;
    list.push(entry);
  }
  return list;
}

function guestsOf(raw: unknown): TripGuest[] {
  if (!Array.isArray(raw)) return [];
  const list: TripGuest[] = [];
  for (const row of raw) {
    const parsed = guestSchema.safeParse(row);
    if (!parsed.success || parsed.data.name.trim() === '') continue;
    const guest: TripGuest = { id: parsed.data.id, name: parsed.data.name.trim(), organization: parsed.data.organization };
    if (parsed.data.contact_number !== undefined) guest.contact_number = parsed.data.contact_number;
    if (parsed.data.present_out !== undefined) guest.present_out = parsed.data.present_out;
    if (parsed.data.present_back !== undefined) guest.present_back = parsed.data.present_back;
    list.push(guest);
  }
  return list;
}

function activityOf(raw: unknown): TripActivityEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list: TripActivityEntry[] = [];
  for (const row of raw) {
    const parsed = activitySchema.safeParse(row);
    if (parsed.success && parsed.data.text.trim() !== '') list.push(parsed.data);
  }
  return list;
}

/** One trip with the people on it, or null when the trip itself cannot be read. */
export function parseTripDetail(raw: unknown): TripDetail | null {
  const trip = parseTrip(raw);
  if (!trip) return null;
  const body = raw as Record<string, unknown>;
  const detail: TripDetail = { ...trip, staff: staffOf(body.staff), third_party: guestsOf(body.third_party) };
  // `activity` is present only for the role Admin: a missing key stays missing, so the screen shows no section.
  const activity = activityOf(body.activity);
  if (activity !== undefined) detail.activity = activity;
  return detail;
}

/** The answer of GET /trips/{id}/participants. A person with no staff ID and a guest with no name are left out. */
export function parseParticipants(raw: unknown): TripParticipants {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const staff = staffOf(body.staff).map(({ person }) => ({ person }));
  const guests = guestsOf(body.third_party).map(({ id, name, organization }) => ({ id, name, organization }));
  const total = z.coerce.number().int().min(0).catch(staff.length + guests.length).parse(body.total);
  const max = z.coerce.number().int().min(0).catch(0).parse(body.max);
  return { staff, third_party: guests, total, max };
}
