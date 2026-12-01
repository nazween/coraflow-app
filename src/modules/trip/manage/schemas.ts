/**
 * Part 2 of the trip module: the form's schema and values, the bodies the writes send, and tolerant readers for what the
 * endpoints answer (wave B plan 3.3).
 *
 * The readers never throw. A row the app cannot make sense of is left out; a missing flag is "no"; a missing number is 0.
 * Nothing here keeps or logs a name.
 */
import { z } from 'zod';

import { compareMoments, toIso, toMvt } from '@/features/datetime';
import type { OutboxError } from '@/lib/outbox';
import type { Person } from '@/features/workflow';

import { parseTripDetail } from '../schemas';
import type { Trip } from '../types';
import {
  EDIT_STATUSES,
  NOTIFY_CHANNELS,
  VISIBILITIES,
  type CreateBody,
  type CreateResult,
  type EditStatus,
  type ImportSummary,
  type Rejection,
  type RollCall,
  type RollCallBody,
  type RollCallGuest,
  type RollCallStaff,
  type TripFormValues,
  type UpdateBody,
  type Visibility,
} from './types';

/** The limits the server enforces (`TripInput`), and the largest number of places the stepper offers. */
export const NAME_MAX = 255;
export const LOCATION_MAX = 255;
export const DEPARTMENT_MAX = 255;
export const GUEST_NAME_MAX = 255;
export const ORGANIZATION_MAX = 255;
export const PLACES_MIN = 1;
/** The server takes up to 100 000; a stepper that goes higher than this is of no use to anybody. */
export const PLACES_MAX = 1000;
export const DEFAULT_PLACES = 10;
/** The people file the server reads: csv or txt, at most 2 MB, the first 500 lines. */
export const CSV_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_MAX_LINES = 500;

export const RETURN_BEFORE_LEAVE = "The return can't be before the departure.";

export interface FormSchemaOptions {
  /** The people already on the trip (staff and guests): the places may not be set below this when they are changed. Edit only. */
  minPlaces?: number;
  /** The places the trip has now. Left as they are, they are never refused, even above the people (an over-full trip can be edited). */
  currentPlaces?: number;
}

/**
 * The trip form's schema. The return must not be before the departure (a moment later is fine; the server says the same), both
 * moments must be readable, a department trip names its department, and on an edit the places may not go below the people on
 * the trip.
 */
export function makeTripFormSchema(options: FormSchemaOptions = {}) {
  const minPlaces = Math.max(PLACES_MIN, options.minPlaces ?? 0);
  return z
    .object({
      name: z.string().trim().min(1, 'Enter a name for the trip.').max(NAME_MAX, `Use ${NAME_MAX} letters or fewer.`),
      departure_at: z.string().min(1, 'Choose when the trip leaves.'),
      return_at: z.string().min(1, 'Choose when the trip returns.'),
      location: z.string().trim().min(1, 'Enter where the trip goes.').max(LOCATION_MAX, `Use ${LOCATION_MAX} letters or fewer.`),
      max_participants: z
        .number({ message: 'Enter the number of places.' })
        .int('Enter a whole number of places.')
        .min(PLACES_MIN, 'The trip needs at least one place.')
        .max(PLACES_MAX, `Use ${PLACES_MAX} places or fewer.`),
      visibility: z.enum(VISIBILITIES),
      for_department: z.boolean(),
      department: z.string().trim().max(DEPARTMENT_MAX, `Use ${DEPARTMENT_MAX} letters or fewer.`),
      notify: z.boolean(),
      notify_channel: z.enum(NOTIFY_CHANNELS),
      status: z.enum(EDIT_STATUSES),
    })
    .superRefine((values, ctx) => {
      const out = values.departure_at === '' ? null : toMvt(values.departure_at);
      const back = values.return_at === '' ? null : toMvt(values.return_at);
      if (values.departure_at !== '' && !out) ctx.addIssue({ code: 'custom', path: ['departure_at'], message: 'Choose a real date and time.' });
      if (values.return_at !== '' && !back) ctx.addIssue({ code: 'custom', path: ['return_at'], message: 'Choose a real date and time.' });
      if (out && back && compareMoments(back, out) < 0) ctx.addIssue({ code: 'custom', path: ['return_at'], message: RETURN_BEFORE_LEAVE });
      if (values.for_department && values.department.trim() === '') {
        ctx.addIssue({ code: 'custom', path: ['department'], message: 'Choose the department.' });
      }
      // A number the field's own rule has refused (0, a fraction) already has its message: this one is for the people on the trip.
      const plausible = Number.isInteger(values.max_participants) && values.max_participants >= PLACES_MIN;
      if (plausible && options.minPlaces !== undefined && values.max_participants !== options.currentPlaces && values.max_participants < minPlaces) {
        ctx.addIssue({
          code: 'custom',
          path: ['max_participants'],
          message: `${minPlaces} ${minPlaces === 1 ? 'person is' : 'people are'} on this trip, so it needs at least ${minPlaces} ${minPlaces === 1 ? 'place' : 'places'}.`,
        });
      }
    });
}

/** The form of a new trip: nothing chosen yet, open to everybody, announced by e-mail when "Tell staff" is switched on. */
export function emptyFormValues(): TripFormValues {
  return {
    name: '',
    departure_at: '',
    return_at: '',
    location: '',
    max_participants: DEFAULT_PLACES,
    visibility: 'Public',
    for_department: false,
    department: '',
    notify: false,
    notify_channel: 'email',
    status: 'Open',
  };
}

function visibilityOf(value: string): Visibility {
  return value.trim().toLowerCase() === 'private' ? 'Private' : 'Public';
}

/** The status in the words of the control. A status the app does not know is shown as Closed (the safe reading). */
export function editStatusOf(status: Trip['status']): EditStatus {
  if (status === 'open') return 'Open';
  if (status === 'cancelled') return 'Cancelled';
  return 'Closed';
}

/** A moment as the form holds it: ISO with +05:00 in Maldives time, or '' when there is none or it cannot be read. */
function momentText(iso: string | null): string {
  const parts = iso === null ? null : toMvt(iso);
  return parts ? toIso(parts) : '';
}

/** The form of an existing trip. */
export function tripToFormValues(trip: Trip): TripFormValues {
  return {
    name: trip.name,
    departure_at: momentText(trip.departure_at),
    return_at: momentText(trip.return_at),
    location: trip.location ?? '',
    max_participants: trip.max_participants,
    visibility: visibilityOf(trip.visibility),
    for_department: trip.department !== null && trip.department !== '',
    department: trip.department ?? '',
    notify: false,
    notify_channel: 'email',
    status: editStatusOf(trip.status),
  };
}

/** The body of `POST /trips` for a form. A department, "Tell staff" and its channel are sent only when they are switched on. */
export function buildCreateBody(values: TripFormValues): CreateBody {
  const body: CreateBody = {
    name: values.name.trim(),
    departure_at: values.departure_at,
    return_at: values.return_at,
    location: values.location.trim(),
    max_participants: values.max_participants,
    visibility: values.visibility,
  };
  if (values.for_department && values.department.trim() !== '') body.department = values.department.trim();
  if (values.notify) {
    body.notify = true;
    body.notify_channel = values.notify_channel;
  }
  return body;
}

function sameMoment(a: string, b: string): boolean {
  const x = toMvt(a);
  const y = toMvt(b);
  return x !== null && y !== null && compareMoments(x, y) === 0;
}

/**
 * The body of `PATCH /trips/{id}`: only what the person changed against the trip as the form opened. Sending the rest would be
 * harmless but would put the values this phone had over another manager's change. An empty object means there is nothing to save.
 */
export function buildUpdateBody(values: TripFormValues, initial: TripFormValues): UpdateBody {
  const body: UpdateBody = {};
  if (values.name.trim() !== initial.name.trim()) body.name = values.name.trim();
  if (!sameMoment(values.departure_at, initial.departure_at)) body.departure_at = values.departure_at;
  if (!sameMoment(values.return_at, initial.return_at)) body.return_at = values.return_at;
  if (values.location.trim() !== initial.location.trim()) body.location = values.location.trim();
  if (values.max_participants !== initial.max_participants) body.max_participants = values.max_participants;
  if (values.status !== initial.status) body.status = values.status;
  if (values.visibility !== initial.visibility) body.visibility = values.visibility;
  return body;
}

/** The names of the form's inputs the server may put a message under (the others are shown as a toast). */
export const FORM_FIELDS = [
  'name',
  'departure_at',
  'return_at',
  'location',
  'max_participants',
  'visibility',
  'department',
  'notify',
  'notify_channel',
  'status',
] as const;

// ---------------------------------------------------------------------------------------------------------
// The guest sheet
// ---------------------------------------------------------------------------------------------------------

export interface GuestInput {
  name: string;
  organization: string;
}

/** A refusal of the guest sheet, or null. */
export function guestProblem(input: GuestInput): { name?: string; organization?: string } | null {
  const problem: { name?: string; organization?: string } = {};
  if (input.name.trim() === '') problem.name = "Enter the guest's name.";
  else if (input.name.trim().length > GUEST_NAME_MAX) problem.name = `Use ${GUEST_NAME_MAX} letters or fewer.`;
  if (input.organization.trim().length > ORGANIZATION_MAX) problem.organization = `Use ${ORGANIZATION_MAX} letters or fewer.`;
  return Object.keys(problem).length > 0 ? problem : null;
}

// ---------------------------------------------------------------------------------------------------------
// Readers
// ---------------------------------------------------------------------------------------------------------

const count = z.coerce.number().int().min(0).catch(0);
const text = z.string().catch('');

/** A person as the API sends one, or null when it has no staff ID. */
export function parsePerson(raw: unknown): Person | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const row = raw as Record<string, unknown>;
  const staffId = typeof row.staff_id === 'string' ? row.staff_id.trim() : '';
  if (staffId === '') return null;
  const optional = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value : null);
  return {
    id: typeof row.id === 'number' ? row.id : null,
    staff_id: staffId,
    name: typeof row.name === 'string' && row.name.trim() !== '' ? row.name : staffId,
    department: optional(row.department),
    position: optional(row.position),
    avatar_url: optional(row.avatar_url),
  };
}

/** The answer of `GET /trips/{id}/candidates`. */
export function parseCandidates(raw: unknown): Person[] {
  if (!Array.isArray(raw)) return [];
  const people: Person[] = [];
  for (const row of raw) {
    const person = parsePerson(row);
    if (person) people.push(person);
  }
  return people;
}

/** The summary of a people file. Anything that is not one reads as no summary. */
export function parseImportSummary(raw: unknown): ImportSummary | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const list = Array.isArray(row.unmatched_list) ? row.unmatched_list.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '') : [];
  return {
    total_rows: count.parse(row.total_rows),
    added: count.parse(row.added),
    unmatched: count.parse(row.unmatched),
    duplicates: count.parse(row.duplicates),
    skipped_full: count.parse(row.skipped_full),
    unmatched_list: list,
  };
}

/** The answer of `POST /trips`. The trip may be missing from a damaged answer: the lists then simply ask again. */
export function parseCreateResult(raw: unknown): CreateResult {
  const row = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    trip: parseTripDetail(row.trip),
    import: parseImportSummary(row.import),
    existed: row.existed === true,
  };
}

const rollStaffSchema = z.object({
  person: z.unknown(),
  present_out: z.boolean().catch(false),
  present_back: z.boolean().catch(false),
});

const rollGuestSchema = z.object({
  id: z.coerce.number().int(),
  name: text,
  organization: z.string().nullable().catch(null),
  present_out: z.boolean().catch(false),
  present_back: z.boolean().catch(false),
});

/** The answer of `GET` and `POST /trips/{id}/roll-call`. */
export function parseRollCall(raw: unknown): RollCall {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const staff: RollCallStaff[] = [];
  if (Array.isArray(body.staff)) {
    for (const row of body.staff) {
      const parsed = rollStaffSchema.safeParse(row);
      const person = parsed.success ? parsePerson(parsed.data.person) : null;
      if (parsed.success && person) staff.push({ person, present_out: parsed.data.present_out, present_back: parsed.data.present_back });
    }
  }
  const guests: RollCallGuest[] = [];
  if (Array.isArray(body.third_party)) {
    for (const row of body.third_party) {
      const parsed = rollGuestSchema.safeParse(row);
      if (parsed.success && parsed.data.name.trim() !== '') guests.push({ ...parsed.data, name: parsed.data.name.trim() });
    }
  }
  return { staff, third_party: guests };
}

/** The department names of `GET /hr/departments` (only the names are used). */
export function parseDepartmentNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const names: string[] = [];
  for (const row of raw) {
    const name = typeof row === 'object' && row !== null ? (row as Record<string, unknown>).name : undefined;
    if (typeof name === 'string' && name.trim() !== '' && !names.includes(name.trim())) names.push(name.trim());
  }
  return names.sort((a, b) => a.localeCompare(b));
}

/** The pieces of a refusal of the outbox, in the shape the screens use. */
export function rejectionOf(error: OutboxError): Rejection {
  return {
    status: error.status ?? 0,
    code: error.code ?? '',
    reason: error.reason ?? null,
    message: typeof error.message === 'string' ? error.message.trim() : '',
    fields: error.fields ?? {},
  };
}

// ---------------------------------------------------------------------------------------------------------
// The roll call body
// ---------------------------------------------------------------------------------------------------------

/** The key of a person in a set of marks. */
export const staffMarkKey = (staffId: string): string => `s:${staffId}`;
/** The key of a guest in a set of marks. */
export const guestMarkKey = (id: number): string => `g:${id}`;

export type MarkMap = Record<string, boolean>;

/** The marks the server holds for one direction. */
export function serverMarks(roll: RollCall | undefined, mode: 'depart' | 'return'): MarkMap {
  const marks: MarkMap = {};
  if (!roll) return marks;
  for (const entry of roll.staff) marks[staffMarkKey(entry.person.staff_id)] = mode === 'depart' ? entry.present_out : entry.present_back;
  for (const guest of roll.third_party) marks[guestMarkKey(guest.id)] = mode === 'depart' ? guest.present_out : guest.present_back;
  return marks;
}

/** What `POST /trips/{id}/roll-call` sends: every person of the list with the mark they have now. */
export function buildRollCallBody(roll: RollCall, mode: 'depart' | 'return', marks: MarkMap): RollCallBody {
  return {
    mode,
    staff: roll.staff.map((entry) => ({ staff_id: entry.person.staff_id, present: marks[staffMarkKey(entry.person.staff_id)] === true })),
    third_party: roll.third_party.map((guest) => ({ id: guest.id, present: marks[guestMarkKey(guest.id)] === true })),
  };
}

/** The marks a queued roll call body holds (it is what the screen shows until the server has answered). */
export function marksOfBody(body: unknown): { mode: 'depart' | 'return'; marks: MarkMap } | null {
  if (typeof body !== 'object' || body === null) return null;
  const row = body as Partial<RollCallBody>;
  if (row.mode !== 'depart' && row.mode !== 'return') return null;
  const marks: MarkMap = {};
  for (const entry of Array.isArray(row.staff) ? row.staff : []) {
    if (entry && typeof entry.staff_id === 'string') marks[staffMarkKey(entry.staff_id)] = entry.present === true;
  }
  for (const entry of Array.isArray(row.third_party) ? row.third_party : []) {
    if (entry && typeof entry.id === 'number') marks[guestMarkKey(entry.id)] = entry.present === true;
  }
  return { mode: row.mode, marks };
}
