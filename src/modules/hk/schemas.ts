/**
 * What the housekeeping attendant endpoints answer, checked with zod before a screen sees it (plan section 9.2, wave C plan section 4,
 * portal `api-v1/hk.md`).
 *
 * The answers are read tolerantly. A room or a visit the app cannot make sense of (no room number, no id) is left out instead of
 * failing the whole answer; a missing flag is "no"; a missing count is 0. The `form` of a visit holds one counter per towel and item
 * of the catalog, and the catalog is the TV box's list, which changes, so no counter name is written down here: every numeric key of
 * `form` that is not one of the known sheet fields is a counter, and unknown extra keys never fail a parse.
 *
 * Notes keep the TV box's own camelCase key names (`authorName`, `movedFrom` ...): the TV board writes them and the app only shows them.
 */
import { z } from 'zod';

export const SLOTS = ['morning', 'evening'] as const;
export type Slot = (typeof SLOTS)[number];

export const OUTCOMES = ['in_progress', 'done', 'dnd', 'double_lock', 'refused', 'refused_items'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export type VisitState = 'draft' | 'completed';

/** The four things a room can end as without being serviced (the outcome chips). `refused` is Service refused. */
export const FLAG_KEYS = ['dnd', 'double_lock', 'refused', 'refused_items'] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];

export interface SlotState {
  open: boolean;
  /** The short sentence to show under the disabled buttons ("Morning service closed at 17:00"), or null. */
  reason: string | null;
}

/** The service window. The server's clock decides, never the phone's. Times are HH:MM at the resort. */
export interface Service {
  /** The service a room opens on: evening once the morning is locked or the day has ended. */
  slot: Slot;
  /** The service day, YYYY-MM-DD. */
  date: string;
  lock_time: string | null;
  evening_opens_at: string | null;
  service_day_end_time: string | null;
  service_day_ended: boolean;
  morning_locked: boolean;
  evening_open: boolean;
  slots: Record<Slot, SlotState>;
}

export interface CatalogEntry {
  key: string;
  label: string;
}

/** The counters of the sheet, in the TV box's order. */
export interface Catalog {
  towels: CatalogEntry[];
  items: CatalogEntry[];
}

export interface RoomInfo {
  /** The TV board's code: OCC, ARR, DEP, BTB or VAC. */
  status: string | null;
  /** "Occupied", "Arrival", "Departure", "Back-to-back" or "Vacant". */
  label: string | null;
  /** HH:MM */
  arrival: string | null;
  arrival_date: string | null;
  departure_date: string | null;
}

export interface Census {
  room: string;
  status: string | null;
  adults: number;
  children: number;
}

export interface Visit {
  /** The server's id. `null` only for a visit that exists on this phone alone, because its "in" is still queued. */
  id: number | null;
  room_no: string;
  state: VisitState;
  service_slot: Slot;
  visit_date: string;
  /** ISO 8601 with offset, or null. */
  in_at: string | null;
  out_at: string | null;
  /** HH:MM at the resort ('' when there is none): the server's `form.in_at` and `form.out_at`. */
  in_time: string;
  out_time: string;
  /** The TV board's status code the visit was opened with. */
  status: string | null;
  pax: number | null;
  /** The supervisor's comment. The attendant cannot write one (the portal does not take it). */
  comment: string | null;
  dnd: boolean;
  /** Service refused. */
  refused: boolean;
  double_lock: boolean;
  /** Refused: the guest refuses the service but may ask for some towels or items. */
  refused_items: boolean;
  beddings_change: boolean;
  /** One number per towel and item key of the catalog. */
  counters: Record<string, number>;
  auto_closed: boolean;
  auto_closed_at: string | null;
  /** "Closed automatically at 17:00", only on a Done service. */
  auto_closed_label: string | null;
  outcome: Outcome;
  /** The server's own word for the outcome. The app writes its own words (see `status.ts`). */
  label: string;
  sent_late: boolean;
  /** "Sent late (no signal)" or null. */
  sent_late_label: string | null;
  attendant: string | null;
  /** The caller logged it. */
  mine: boolean;
  /** An admin, or the attendant's own draft. */
  can_edit: boolean;
}

/** One entry of a room's thread, in the TV box's key names. `pending` is set by the app for a note that is not on the server yet. */
export interface Note {
  id: string;
  source: string;
  authorName: string;
  authorRole: string;
  body: string;
  at: string | null;
  /** HH:MM for display. */
  time: string | null;
  /** "28 Oct", only for a note of an earlier day. */
  day: string | null;
  movedFrom: string | null;
  stayStart: string | null;
  edited: boolean;
  pending?: boolean;
}

export interface Room {
  room_no: string;
  sort_order: number;
  info: RoomInfo;
  census: Census | null;
  visits: Record<Slot, Visit | null>;
  notes: Note[];
}

/** `?remind=` was given: the rooms of that service still not logged, the cut-off and whether it has passed. */
export interface Reminder {
  slot: Slot;
  rooms: string[];
  cutoff: string;
  closed: boolean;
}

/** `GET /housekeeping/rooms`. */
export interface RoomsData {
  date: string;
  service: Service;
  /** The TV box's room list could not be read: `rooms` is then empty. */
  allocation_error: boolean;
  rooms: Room[];
  /** The board day the notes are filed under. */
  note_date: string | null;
  catalog: Catalog;
  remind: Reminder | null;
}

/** `GET /housekeeping/visits`. */
export interface VisitsData {
  date: string;
  service: Service;
  rooms: string[];
  catalog: Catalog;
  /** Keyed "<room>:<slot>". */
  visits: Record<string, Visit>;
}

/** `GET /housekeeping/notes`. */
export interface NotesData {
  date: string | null;
  notes: Record<string, Note[]>;
}

// ---------------------------------------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------------------------------------

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);
const slotSchema = z.enum(SLOTS);
const roomNumber = z.union([z.string(), z.number()]).transform((value) => String(value));

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asCount(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

// ---------------------------------------------------------------------------------------------------------
// The visit
// ---------------------------------------------------------------------------------------------------------

/** The keys of `visit.form` that are not counters. Every other numeric key of `form` is the count of a towel or item. */
const SHEET_KEYS: ReadonlySet<string> = new Set([
  'in_at',
  'out_at',
  'pax',
  'arr_time',
  'status',
  'dnd',
  'refused',
  'double_lock',
  'refused_items',
  'comment',
  'beddings_change',
]);

const visitSchema = z.object({
  id: z.coerce.number().int().positive(),
  room_no: roomNumber,
  state: z.enum(['draft', 'completed']).catch('draft'),
  service_slot: slotSchema,
  visit_date: text,
  in_at: optionalText,
  out_at: optionalText,
  status: optionalText,
  pax: z.coerce.number().nullable().catch(null),
  comment: optionalText,
  dnd: flag,
  refused: flag,
  double_lock: flag,
  refused_items: flag,
  auto_closed: flag,
  auto_closed_at: optionalText,
  auto_closed_label: optionalText,
  outcome: z.enum(OUTCOMES).optional().catch(undefined),
  label: text,
  sent_late: flag,
  sent_late_label: optionalText,
  attendant: optionalText,
  mine: flag,
  can_edit: flag,
  form: z.record(z.string(), z.unknown()).catch({}),
});

/** The outcome the server works out (`HkVisit::outcome`): Service refused, Double lock, DND and Refused beat Done. */
export function outcomeOf(flags: { dnd: boolean; refused: boolean; double_lock: boolean; refused_items: boolean }, state: VisitState): Outcome {
  if (flags.refused) return 'refused';
  if (flags.double_lock) return 'double_lock';
  if (flags.dnd) return 'dnd';
  if (flags.refused_items) return 'refused_items';
  return state === 'completed' ? 'done' : 'in_progress';
}

/** One visit from an answer, or null when it is not one. */
export function parseVisit(raw: unknown): Visit | null {
  const parsed = visitSchema.safeParse(raw);
  if (!parsed.success) return null;
  const v = parsed.data;
  const form = v.form;
  const counters: Record<string, number> = {};
  for (const [key, value] of Object.entries(form)) {
    if (!SHEET_KEYS.has(key) && (typeof value === 'number' || typeof value === 'string')) counters[key] = asCount(value);
  }
  const flags = { dnd: v.dnd, refused: v.refused, double_lock: v.double_lock, refused_items: v.refused_items };
  return {
    id: v.id,
    room_no: v.room_no,
    state: v.state,
    service_slot: v.service_slot,
    visit_date: v.visit_date,
    in_at: v.in_at,
    out_at: v.out_at,
    in_time: typeof form.in_at === 'string' ? form.in_at : '',
    out_time: typeof form.out_at === 'string' ? form.out_at : '',
    status: v.status,
    pax: v.pax,
    comment: v.comment,
    ...flags,
    beddings_change: form.beddings_change === true,
    counters,
    auto_closed: v.auto_closed,
    auto_closed_at: v.auto_closed_at,
    auto_closed_label: v.auto_closed_label,
    outcome: v.outcome ?? outcomeOf(flags, v.state),
    label: v.label,
    sent_late: v.sent_late,
    sent_late_label: v.sent_late_label,
    attendant: v.attendant,
    mine: v.mine,
    can_edit: v.can_edit,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Service, catalog, notes, rooms
// ---------------------------------------------------------------------------------------------------------

const slotStateSchema = z
  .object({ open: z.boolean().catch(true), reason: optionalText })
  .catch({ open: true, reason: null });

const serviceSchema = z.object({
  slot: slotSchema.catch('morning'),
  date: text,
  lock_time: optionalText,
  evening_opens_at: optionalText,
  service_day_end_time: optionalText,
  service_day_ended: flag,
  morning_locked: flag,
  evening_open: flag,
  slots: z
    .object({ morning: slotStateSchema, evening: slotStateSchema })
    .catch({ morning: { open: true, reason: null }, evening: { open: true, reason: null } }),
});

/** The service window of an answer. Missing parts fall back to "open", and the server still refuses what is closed. */
export function parseService(raw: unknown): Service {
  const parsed = serviceSchema.safeParse(isObject(raw) ? raw : {});
  if (parsed.success) return parsed.data;
  return {
    slot: 'morning',
    date: '',
    lock_time: null,
    evening_opens_at: null,
    service_day_end_time: null,
    service_day_ended: false,
    morning_locked: false,
    evening_open: false,
    slots: { morning: { open: true, reason: null }, evening: { open: true, reason: null } },
  };
}

const catalogEntrySchema = z.object({ key: z.string().min(1), label: z.string().catch('') });

function catalogEntries(raw: unknown): CatalogEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: CatalogEntry[] = [];
  for (const row of raw) {
    const parsed = catalogEntrySchema.safeParse(row);
    if (parsed.success) out.push({ key: parsed.data.key, label: parsed.data.label || parsed.data.key });
  }
  return out;
}

export function parseCatalog(raw: unknown): Catalog {
  const body = isObject(raw) ? raw : {};
  return { towels: catalogEntries(body.towels), items: catalogEntries(body.items) };
}

/** Every counter key of the catalog, towels first. */
export function catalogKeys(catalog: Catalog): string[] {
  return [...catalog.towels, ...catalog.items].map((entry) => entry.key);
}

const noteSchema = z.object({
  id: z.union([z.string(), z.number()]).transform((value) => String(value)),
  source: text,
  authorName: text,
  authorRole: text,
  body: text,
  at: optionalText,
  time: optionalText,
  day: optionalText,
  movedFrom: z.union([z.string(), z.number()]).nullable().transform((value) => (value === null ? null : String(value))).catch(null),
  stayStart: optionalText,
  edited: flag,
});

export function parseNote(raw: unknown): Note | null {
  const parsed = noteSchema.safeParse(raw);
  if (!parsed.success || parsed.data.body === '') return null;
  return parsed.data;
}

export function parseNoteList(raw: unknown): Note[] {
  if (!Array.isArray(raw)) return [];
  const notes: Note[] = [];
  for (const row of raw) {
    const note = parseNote(row);
    if (note) notes.push(note);
  }
  return notes;
}

const infoSchema = z.object({
  status: optionalText,
  label: optionalText,
  arrival: optionalText,
  arrival_date: optionalText,
  departure_date: optionalText,
});

const EMPTY_INFO: RoomInfo = { status: null, label: null, arrival: null, arrival_date: null, departure_date: null };

const censusSchema = z.object({
  room: roomNumber,
  status: optionalText,
  adults: z.unknown().transform(asCount),
  children: z.unknown().transform(asCount),
});

function parseCensus(raw: unknown): Census | null {
  const parsed = censusSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function parseRoom(raw: unknown): Room | null {
  if (!isObject(raw)) return null;
  const roomNo = roomNumber.safeParse(raw.room_no);
  if (!roomNo.success || roomNo.data === '') return null;
  const visits = isObject(raw.visits) ? raw.visits : {};
  const info = infoSchema.safeParse(raw.info);
  const sort = Number(raw.sort_order);
  return {
    room_no: roomNo.data,
    sort_order: Number.isFinite(sort) ? sort : 0,
    info: info.success ? info.data : EMPTY_INFO,
    census: parseCensus(raw.census),
    visits: { morning: parseVisit(visits.morning), evening: parseVisit(visits.evening) },
    notes: parseNoteList(raw.notes),
  };
}

const reminderSchema = z.object({
  slot: slotSchema,
  rooms: z.array(z.union([z.string(), z.number()]).transform((value) => String(value))).catch([]),
  cutoff: text,
  closed: flag,
});

function parseReminder(raw: unknown): Reminder | null {
  const parsed = reminderSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** `GET /housekeeping/rooms`. Rooms are kept in the server's order (`sort_order`, then as sent). */
export function parseRooms(raw: unknown): RoomsData {
  const body = isObject(raw) ? raw : {};
  const service = parseService(body.service);
  const rooms: Room[] = [];
  if (Array.isArray(body.rooms)) {
    for (const row of body.rooms) {
      const room = parseRoom(row);
      if (room) rooms.push(room);
    }
  }
  return {
    date: typeof body.date === 'string' && body.date !== '' ? body.date : service.date,
    service,
    allocation_error: body.allocation_error === true,
    rooms,
    note_date: typeof body.note_date === 'string' ? body.note_date : null,
    catalog: parseCatalog(body.catalog),
    remind: parseReminder(body.remind),
  };
}

/** `GET /housekeeping/visits`. `visits` is an object keyed "<room>:<slot>"; an empty one may arrive as `[]`. */
export function parseVisits(raw: unknown): VisitsData {
  const body = isObject(raw) ? raw : {};
  const service = parseService(body.service);
  const visits: Record<string, Visit> = {};
  if (isObject(body.visits)) {
    for (const [key, value] of Object.entries(body.visits)) {
      const visit = parseVisit(value);
      if (visit) visits[key] = visit;
    }
  }
  return {
    date: typeof body.date === 'string' && body.date !== '' ? body.date : service.date,
    service,
    rooms: Array.isArray(body.rooms) ? body.rooms.map((room) => String(room)) : [],
    catalog: parseCatalog(body.catalog),
    visits,
  };
}

/** `GET /housekeeping/notes`: `notes` is an object keyed by room, `{}` (or `[]`) when there are no rooms. */
export function parseNotes(raw: unknown): NotesData {
  const body = isObject(raw) ? raw : {};
  const notes: Record<string, Note[]> = {};
  if (isObject(body.notes)) {
    for (const [room, list] of Object.entries(body.notes)) notes[room] = parseNoteList(list);
  }
  return { date: typeof body.date === 'string' ? body.date : null, notes };
}

// ---------------------------------------------------------------------------------------------------------
// What the writes answer
// ---------------------------------------------------------------------------------------------------------

/** The answer of in, out, save and autosave: `{visit, duplicate?, ...}`. `hasVisit` tells a `visit: null` (reset since) from a missing key. */
export interface VisitAnswer {
  visit: Visit | null;
  hasVisit: boolean;
  duplicate: boolean;
}

export function parseVisitAnswer(raw: unknown): VisitAnswer {
  const body = isObject(raw) ? raw : {};
  const hasVisit = Object.prototype.hasOwnProperty.call(body, 'visit');
  return { visit: hasVisit ? parseVisit(body.visit) : null, hasVisit, duplicate: body.duplicate === true };
}

/** The answer of adding a note: the new note, the room's whole thread for the board day, and the board day. */
export interface NoteAnswer {
  note: Note | null;
  notes: Note[] | null;
  date: string | null;
  duplicate: boolean;
}

export function parseNoteAnswer(raw: unknown): NoteAnswer {
  const body = isObject(raw) ? raw : {};
  return {
    note: parseNote(body.note),
    notes: Array.isArray(body.notes) ? parseNoteList(body.notes) : null,
    date: typeof body.date === 'string' ? body.date : null,
    duplicate: body.duplicate === true,
  };
}
