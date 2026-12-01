/**
 * The payloads of the Guest ID endpoints (wave D plan section 5.7) and the pure rules that turn them into rows.
 *
 * Two kinds of payload:
 *  - the caller's own device (`/guest-id/devices...`): the portal writes these, so the schemas are exact;
 *  - the guest data (`/guest-id/guests`, `occupancy`, `photos`): passed through from a remote system whose contract is not in
 *    this repository. The schemas are tolerant on purpose. Every field is optional, a value of the wrong type becomes
 *    "missing", a list that is not a list becomes an empty one, and the known alternative spellings of a key are all read
 *    (the website's page reads `departureDate`; the portal's own style is `departure_date`). A missing value shows as "—".
 *
 * Nothing here logs, and nothing keeps more of an answer than the fields the screens show.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// The device of this phone
// ---------------------------------------------------------------------------------------------------------

export const DEVICE_STATUSES = ['no_device', 'pending', 'approved', 'rejected', 'revoked'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** The longest phone name the server takes. */
export const DEVICE_NAME_MAX = 100;

const deviceRefSchema = z.object({
  id: z.coerce.number().int(),
  name: z.string().catch(''),
});

/** `GET /guest-id/devices/me`: what the server says about the phone that sent the device header. */
export const deviceStateSchema = z.object({
  status: z.enum(DEVICE_STATUSES),
  email_verified: z.boolean().catch(false),
  device: deviceRefSchema.nullable().catch(null),
});
export type DeviceState = z.infer<typeof deviceStateSchema>;

/**
 * `POST /guest-id/devices` (201). `device_secret` is the 64-character value the phone keeps in its secure store; it comes in
 * this one answer and nowhere else.
 */
export const registeredDeviceSchema = z.object({
  device: z.object({
    id: z.coerce.number().int(),
    name: z.string().catch(''),
    status: z.string().catch('pending'),
    email_verified: z.boolean().catch(false),
  }),
  device_secret: z.string().min(1),
  requires_verification: z.boolean().catch(true),
});
export type RegisteredDevice = z.infer<typeof registeredDeviceSchema>;

/** `POST /guest-id/devices/verify`. */
export const verifiedSchema = z.object({
  status: z.string().catch('pending'),
  email_verified: z.boolean().catch(true),
});
export type Verified = z.infer<typeof verifiedSchema>;

export const MESSAGE_NAME_REQUIRED = 'Enter a name for this phone.';
export const MESSAGE_NAME_TOO_LONG = `A phone name can have at most ${DEVICE_NAME_MAX} characters.`;

/** The one field of the registration form. Named as the server names it, so a 422 lands on the same input. */
export const registerFormSchema = z.object({
  device_name: z.string().trim().min(1, MESSAGE_NAME_REQUIRED).max(DEVICE_NAME_MAX, MESSAGE_NAME_TOO_LONG),
});
export type RegisterFormValues = z.infer<typeof registerFormSchema>;

// ---------------------------------------------------------------------------------------------------------
// Tolerant reading of the remote payloads
// ---------------------------------------------------------------------------------------------------------

/** A text, or a number written as one, or undefined for anything else (and for blank text). */
const loose = z.unknown().transform((value): string | undefined => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}).optional();

/** A number, or a number written as text ("85", "85%", "85.5"), or undefined. */
const looseNumber = z.unknown().transform((value): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace('%', '').trim();
  if (cleaned === '') return undefined;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : undefined;
}).optional();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const rawGuestSchema = z.object({
  room: loose,
  roomNo: loose,
  room_no: loose,
  roomNumber: loose,
  title: loose,
  firstName: loose,
  first_name: loose,
  first: loose,
  lastName: loose,
  last_name: loose,
  last: loose,
  name: loose,
  display_name: loose,
  displayName: loose,
  nationality: loose,
  arrivalDate: loose,
  arrival_date: loose,
  arrival: loose,
  departureDate: loose,
  departure_date: loose,
  departure: loose,
  vipCode: loose,
  vip_code: loose,
  vip: loose,
  status: loose,
  bookingRef: loose,
  booking_ref: loose,
  booking: loose,
  tourOperator: loose,
  tour_operator: loose,
  tour: loose,
  freedomCoach: loose,
  freedom_coach: loose,
});

/** One guest, reduced to what the screens show. A value the remote did not send is null. */
export interface Guest {
  room: string | null;
  /** "Title First Last", or the display name the remote sent; "" when it sent no name. */
  name: string;
  nationality: string | null;
  /** As the remote wrote them. `stayText` and `dayOf` read them. */
  arrival: string | null;
  departure: string | null;
  vip: string | null;
  status: string | null;
  booking: string | null;
  tour: string | null;
  coach: string | null;
}

function pick(...values: (string | undefined)[]): string | null {
  return values.find((value) => value !== undefined) ?? null;
}

function toGuest(raw: z.infer<typeof rawGuestSchema>): Guest {
  const first = pick(raw.firstName, raw.first_name, raw.first);
  const last = pick(raw.lastName, raw.last_name, raw.last);
  const title = raw.title ?? null;
  const own = pick(raw.displayName, raw.display_name, raw.name);
  const composed = [title, first, last].filter((part): part is string => part !== null).join(' ');
  // First and last name make the full name, as the website builds it; otherwise the remote's own display name.
  const name = first !== null || last !== null ? composed : (own ?? composed);

  return {
    room: pick(raw.room, raw.roomNo, raw.room_no, raw.roomNumber),
    name,
    nationality: pick(raw.nationality),
    arrival: pick(raw.arrivalDate, raw.arrival_date, raw.arrival),
    departure: pick(raw.departureDate, raw.departure_date, raw.departure),
    vip: pick(raw.vipCode, raw.vip_code, raw.vip),
    status: pick(raw.status),
    booking: pick(raw.bookingRef, raw.booking_ref, raw.booking),
    tour: pick(raw.tourOperator, raw.tour_operator, raw.tour),
    coach: pick(raw.freedomCoach, raw.freedom_coach),
  };
}

/** The list inside a guests answer: a bare list, or `{guests: [...]}` as the website's page reads it. Anything else is empty. */
function listOf(data: unknown, key: string): unknown[] {
  if (Array.isArray(data)) return data;
  if (isRecord(data) && Array.isArray(data[key])) return data[key] as unknown[];
  return [];
}

/** Every guest of an answer. Entries that are not objects are dropped; nothing throws. */
export function parseGuests(data: unknown): Guest[] {
  const guests: Guest[] = [];
  for (const entry of listOf(data, 'guests')) {
    const parsed = rawGuestSchema.safeParse(entry);
    if (parsed.success) guests.push(toGuest(parsed.data));
  }
  return guests;
}

// ---------------------------------------------------------------------------------------------------------
// In-house rule, rooms, search
// ---------------------------------------------------------------------------------------------------------

/** "2026-11-22" from "2026-11-22" or "2026-11-22T10:00:00"; any other text is returned as it is. */
export function dayOf(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value;
}

/**
 * Who is in the house on `date`, as the website decides it: a guest who leaves on that day is not counted, and a guest who
 * is already CHECKED OUT is not counted for today or a later day (for a past day they were still in the house).
 */
export function inHouseOn(guests: readonly Guest[], date: string, today: string): Guest[] {
  return guests.filter((guest) => {
    if (dayOf(guest.departure) === date) return false;
    if (guest.status !== null && guest.status.trim().toUpperCase() === 'CHECKED OUT' && date >= today) return false;
    return true;
  });
}

/** One room with the people in it: what a row of the list shows. */
export interface RoomGroup {
  /** Unique in the list. */
  key: string;
  room: string | null;
  guests: Guest[];
  /** The people's names, in the order the remote sent them; empty names are left out. */
  names: string[];
  /** The highest VIP level of the room (the lowest number), as the remote wrote it. */
  vip: string | null;
  nationality: string | null;
  arrival: string | null;
  departure: string | null;
  tour: string | null;
  booking: string | null;
  coach: string | null;
}

const NO_VIP = 99;

function vipNumber(vip: string | null): number {
  const digits = vip === null ? '' : vip.replace(/\D/g, '');
  return digits === '' ? NO_VIP : Number.parseInt(digits, 10);
}

/** "VIP 1" from "1", "VIP1" or "vip 1"; "VIP" when the remote only says that the guest is one. */
export function vipLabel(vip: string | null): string | null {
  if (vip === null) return null;
  const rest = vip.replace(/^vip/i, '').trim();
  return rest === '' ? 'VIP' : `VIP ${rest}`;
}

/**
 * Groups the guests by room, as the website's cards do: the first non-empty value wins for the room's facts, and the room's VIP
 * level is the highest of its guests. A guest the remote gave no room is a room of their own (shown with "—"). Rooms are sorted
 * by their number ("2" before "10"); rooms without a number come last.
 */
export function groupByRoom(guests: readonly Guest[]): RoomGroup[] {
  const groups = new Map<string, RoomGroup>();

  guests.forEach((guest, index) => {
    const key = guest.room !== null ? `room:${guest.room}` : `guest:${index}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        room: guest.room,
        guests: [],
        names: [],
        vip: guest.vip,
        nationality: guest.nationality,
        arrival: guest.arrival,
        departure: guest.departure,
        tour: guest.tour,
        booking: guest.booking,
        coach: guest.coach,
      };
      groups.set(key, group);
    } else {
      if (guest.vip !== null && vipNumber(guest.vip) < vipNumber(group.vip)) group.vip = guest.vip;
      group.vip ??= guest.vip;
      group.nationality ??= guest.nationality;
      group.arrival ??= guest.arrival;
      group.departure ??= guest.departure;
      group.tour ??= guest.tour;
      group.booking ??= guest.booking;
      group.coach ??= guest.coach;
    }
    group.guests.push(guest);
    if (guest.name !== '') group.names.push(guest.name);
  });

  return [...groups.values()].sort((a, b) => {
    if (a.room === null || b.room === null) return a.room === b.room ? 0 : a.room === null ? 1 : -1;
    return a.room.localeCompare(b.room, undefined, { numeric: true });
  });
}

/** Rooms whose number or any guest's name contains the text, letter case ignored. Blank text keeps every room. */
export function searchRooms(rooms: readonly RoomGroup[], query: string): RoomGroup[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...rooms];
  return rooms.filter(
    (room) =>
      (room.room ?? '').toLowerCase().includes(needle) || room.names.some((name) => name.toLowerCase().includes(needle)),
  );
}

// ---------------------------------------------------------------------------------------------------------
// Occupancy
// ---------------------------------------------------------------------------------------------------------

const rawOccupancySchema = z.object({
  occupancy: looseNumber,
  occupancy_pct: looseNumber,
  occupiedRooms: looseNumber,
  rooms_occupied: looseNumber,
  totalRooms: looseNumber,
  rooms_total: looseNumber,
  adults: looseNumber,
  children: looseNumber,
});

/** What the website falls back to when the remote does not say how many rooms there are. */
export const DEFAULT_TOTAL_ROOMS = 100;

export interface Occupancy {
  /** 0 to 100, or null when the remote did not say. */
  percent: number | null;
  rooms: number | null;
  total: number | null;
  adults: number | null;
  children: number | null;
}

export const EMPTY_OCCUPANCY: Occupancy = { percent: null, rooms: null, total: null, adults: null, children: null };

/** The occupancy of an answer. An answer that is not an object gives an occupancy with nothing in it. */
export function parseOccupancy(data: unknown): Occupancy {
  const parsed = rawOccupancySchema.safeParse(isRecord(data) ? data : {});
  if (!parsed.success) return EMPTY_OCCUPANCY;
  const raw = parsed.data;
  const rooms = raw.occupiedRooms ?? raw.rooms_occupied ?? null;
  return {
    percent: raw.occupancy ?? raw.occupancy_pct ?? null,
    rooms,
    total: raw.totalRooms ?? raw.rooms_total ?? (rooms !== null ? DEFAULT_TOTAL_ROOMS : null),
    adults: raw.adults ?? null,
    children: raw.children ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------------------------------------


const rawPhotoSchema = z.object({
  filepath: loose,
  room_no: loose,
  room: loose,
  guest_name: loose,
  name: loose,
});

/** One photo record, reduced to what finding a guest's photo needs. */
export interface PhotoRecord {
  /** The record's own key when the remote sent an object keyed "DATE_ROOM_NAME"; null for a list. */
  key: string | null;
  room: string;
  name: string;
  /** The path to ask `/guest-id/photo` for. */
  filepath: string;
}

/**
 * Reads the answer of `/guest-id/photos`: `{photos: {"DATE_ROOM_NAME": {...}}}` or `{photos: [{...}]}` as the website's page
 * does (a bare list is accepted too). A record with no file path is skipped; nothing throws.
 */
export function parsePhotoRecords(data: unknown): PhotoRecord[] {
  const source = isRecord(data) && 'photos' in data ? data.photos : data;
  const records: PhotoRecord[] = [];

  const add = (entry: unknown, key: string | null): void => {
    const parsed = rawPhotoSchema.safeParse(entry);
    if (!parsed.success || parsed.data.filepath === undefined) return;
    records.push({
      key,
      room: parsed.data.room_no ?? parsed.data.room ?? '',
      name: parsed.data.guest_name ?? parsed.data.name ?? '',
      filepath: parsed.data.filepath,
    });
  };

  if (Array.isArray(source)) {
    for (const entry of source) add(entry, null);
  } else if (isRecord(source)) {
    for (const [key, entry] of Object.entries(source)) add(entry, key);
  }
  return records;
}

/** Finds the file path of a guest's ID photo among the photo records. */
export interface PhotoIndex {
  /** How many records there are. */
  readonly size: number;
  /**
   * The photo of one guest, by the website's three rules in turn: the record of that day, room and name; then the same room and
   * name on any day (the newest record wins); then the same name in any room. Null when there is none.
   */
  find(date: string, room: string | null, name: string): string | null;
}

/** The lookup the guest sheet uses. A list has no date in it, so its records count as records of `date`, as on the website. */
export function buildPhotoIndex(records: readonly PhotoRecord[], date: string): PhotoIndex {
  const exact = new Map<string, string>();
  const byRoomName = new Map<string, string>();
  const byName = new Map<string, string>();

  for (const record of records) {
    exact.set(record.key ?? `${date}_${record.room}_${record.name}`, record.filepath);
    if (record.room !== '' && record.name !== '') {
      byRoomName.set(`${record.room}_${record.name}`, record.filepath);
      byName.set(record.name, record.filepath);
    }
  }

  return {
    size: records.length,
    find(on, room, name) {
      if (name === '') return null;
      const roomText = room ?? '';
      return (
        exact.get(`${on}_${roomText}_${name}`) ??
        (roomText !== '' ? byRoomName.get(`${roomText}_${name}`) : undefined) ??
        byName.get(name) ??
        null
      );
    },
  };
}
