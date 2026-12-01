/**
 * The calls of the housekeeping module's attendant side (wave C plan section 4, parity rows HK-01 to HK-06). Paths are below `/api/v1`.
 *
 *   GET  /housekeeping/rooms?remind=      My rooms: service window, rooms with visits and notes, catalog
 *   GET  /housekeeping/visits             the light refresh of the visits (kept for the later boards; My rooms reads /rooms)
 *   GET  /housekeeping/notes?rooms=       the notes of the board day
 *   POST /housekeeping/visits/in          {room_no, slot}
 *   POST /housekeeping/visits/out         {visit_id | room_no + slot + date}
 *   POST /housekeeping/visits/save        the same address plus the whole sheet (Done)
 *   POST /housekeeping/visits/autosave    the same address plus the whole sheet (the card changed)
 *   POST /housekeeping/notes              {room_no, body, note_date}
 *
 * Reads go straight to the client. The writes are never posted from a screen: they go through `sendLiveFirst` (live.ts), which posts
 * at once when it can and keeps the write on the phone (the outbox) when it cannot. `client_uid`, `client_at` and `queued` are added
 * there; the functions below build only the rest of each body.
 */
import { api } from '@/lib/api';
import type { ApiFetched } from '@/lib/query';

import {
  catalogKeys,
  parseNotes,
  parseRooms,
  parseVisits,
  type Catalog,
  type NotesData,
  type RoomsData,
  type Slot,
  type Visit,
  type VisitsData,
} from './schemas';

export const HK_MODULE = 'hk';
export const BASE = '/housekeeping';

/** The outbox kinds of the module, declared once in the manifest (wave C plan section 4). */
export const KIND_IN = 'visit.in';
export const KIND_OUT = 'visit.out';
export const KIND_AUTOSAVE = 'visit.autosave';
export const KIND_SAVE = 'visit.save';
export const KIND_NOTE = 'note.add';
export const KIND_MINIBAR_SAVE = 'minibar.save';
export const KIND_MINIBAR_SECOND = 'minibar.second';

/** The kinds the attendant's My rooms screen writes. */
export type VisitKind = typeof KIND_IN | typeof KIND_OUT | typeof KIND_AUTOSAVE | typeof KIND_SAVE;
export type AttendantKind = VisitKind | typeof KIND_NOTE;

export const ATTENDANT_KINDS: readonly AttendantKind[] = [KIND_IN, KIND_OUT, KIND_AUTOSAVE, KIND_SAVE, KIND_NOTE];

/** Every kind of the module, the Minibar's two included. */
export const ALL_KINDS: readonly string[] = [...ATTENDANT_KINDS, KIND_MINIBAR_SAVE, KIND_MINIBAR_SECOND];

export const KIND_PATH: Record<AttendantKind, string> = {
  [KIND_IN]: `${BASE}/visits/in`,
  [KIND_OUT]: `${BASE}/visits/out`,
  [KIND_AUTOSAVE]: `${BASE}/visits/autosave`,
  [KIND_SAVE]: `${BASE}/visits/save`,
  [KIND_NOTE]: `${BASE}/notes`,
};

export function isAttendantKind(kind: string): kind is AttendantKind {
  return (ATTENDANT_KINDS as readonly string[]).includes(kind);
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

/** My rooms. `remind` is the slot of a log reminder the screen was opened from, or null. */
export async function fetchRooms(remind: Slot | null, signal: AbortSignal): Promise<ApiFetched<RoomsData>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/rooms`, { query: { remind: remind ?? undefined }, signal });
  return { data: parseRooms(data), meta };
}

/** The 30 second refresh of the web page: the service window and the visits of the rooms allocated now. */
export async function fetchVisits(signal: AbortSignal): Promise<ApiFetched<VisitsData>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/visits`, { signal });
  return { data: parseVisits(data), meta };
}

/** The notes of the board day. An attendant always gets their own rooms; `rooms` only narrows an admin's answer. */
export async function fetchNotes(rooms: readonly string[] | undefined, signal: AbortSignal): Promise<ApiFetched<NotesData>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/notes`, {
    query: { rooms: rooms && rooms.length > 0 ? rooms.join(',') : undefined },
    signal,
  });
  return { data: parseNotes(data), meta };
}

// ---------------------------------------------------------------------------------------------------------
// The sheet and the body of each write
// ---------------------------------------------------------------------------------------------------------

/** What the attendant fills in on a card: the four outcomes, Beddings changed and one count per towel and item. */
export interface Sheet {
  dnd: boolean;
  /** Service refused. */
  refused: boolean;
  double_lock: boolean;
  /** Refused: counters stay open. */
  refused_items: boolean;
  beddings_change: boolean;
  counters: Record<string, number>;
}

export const EMPTY_SHEET: Sheet = Object.freeze({
  dnd: false,
  refused: false,
  double_lock: false,
  refused_items: false,
  beddings_change: false,
  counters: Object.freeze({}) as Record<string, number>,
});

/** The sheet a visit holds now (a room with no visit has an empty one). */
export function sheetOf(visit: Visit | null): Sheet {
  if (!visit) return { ...EMPTY_SHEET, counters: {} };
  return {
    dnd: visit.dnd,
    refused: visit.refused,
    double_lock: visit.double_lock,
    refused_items: visit.refused_items,
    beddings_change: visit.beddings_change,
    counters: { ...visit.counters },
  };
}

/**
 * The sheet as the server reads it: the four flags, `beddings_change`, and one integer for EVERY key of the catalog (the server saves a
 * missing key as 0, so the whole sheet is always sent). The supervisor's comment, the TV status and the guest count are not the
 * attendant's to set and are never sent.
 */
export function sheetBody(sheet: Sheet, catalog: Catalog): Record<string, unknown> {
  const body: Record<string, unknown> = {
    dnd: sheet.dnd,
    refused: sheet.refused,
    double_lock: sheet.double_lock,
    refused_items: sheet.refused_items,
    beddings_change: sheet.beddings_change,
  };
  for (const key of catalogKeys(catalog)) {
    const value = sheet.counters[key];
    body[key] = typeof value === 'number' && value > 0 ? Math.floor(value) : 0;
  }
  return body;
}

/** `{room_no, slot}`: the body of "Room in". */
export function inBody(roomNo: string, slot: Slot): Record<string, unknown> {
  return { room_no: roomNo, slot };
}

/**
 * The calendar day of an ISO 8601 time in its own offset (`2026-11-24T09:12:03+05:00` -> `2026-11-24`), or null. This is how the portal
 * reads the day of a queued action's tap time (`HousekeepingService::tappedAt`).
 */
export function dayOf(iso: string | null | undefined): string | null {
  return typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null;
}

/**
 * Names the visit an action is about. By `visit_id` when the server knows the visit; by `room_no` + `slot` + `date` while its "in" is
 * still queued on this phone (the phone does not have an id yet).
 *
 * The `date` of a visit that exists only on this phone is the day its Room in was TAPPED (the portal opens a queued "in" on the day of
 * its tap time), never the day of the cached rooms answer: that answer can be of an earlier day (it is kept for 24 hours), and a
 * follow-up addressed to that day would not find the visit. `date` is the fallback for a visit the phone has not even laid over yet:
 * callers pass the day of the "in" they have just sent.
 */
export function addressOf(visit: Visit | null, roomNo: string, slot: Slot, date: string): Record<string, unknown> {
  if (visit && typeof visit.id === 'number' && visit.id > 0) return { visit_id: visit.id };
  const address: Record<string, unknown> = { room_no: roomNo, slot };
  const day = visit?.visit_date || date;
  if (day) address.date = day;
  return address;
}

/** `{room_no, body, note_date}`. `note_date` is the board day of the last answer; it matters for a queued note. */
export function noteBody(roomNo: string, text: string, noteDate: string | null): Record<string, unknown> {
  const body: Record<string, unknown> = { room_no: roomNo, body: text.trim() };
  if (noteDate) body.note_date = noteDate;
  return body;
}
