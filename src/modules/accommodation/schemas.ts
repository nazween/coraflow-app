/**
 * The payloads of the Accommodation endpoints (wave C plan section 9) and the rules of the module's forms. The server stays
 * the authority: its own sentences are what the screen shows when it refuses something. Every answer is read through a schema
 * here, so a screen only ever sees the types below.
 *
 * The web calls the role "captain" on the page and "leader" in its code. The server's keys say `is_captain` and the app says
 * captain everywhere.
 */
import { z } from 'zod';

// --- limits (the web's own validation rules) ----------------------------------------------------------------------------

/** The fewest and most beds ("share") a room can have. */
export const CAPACITY_MIN = 1;
export const CAPACITY_MAX = 10;
/** The longest room number, note, flag and external guest name the server takes. */
export const ROOM_NUMBER_MAX = 20;
export const NOTES_MAX = 255;
export const FLAG_MAX = 50;
export const GUEST_NAME_MAX = 100;
/** A range of new rooms: numbers from 1 to 200. */
export const RANGE_MIN = 1;
export const RANGE_MAX = 200;
/** The largest photo the server takes (5 MB) and the kinds it takes. A picked photo is always a JPEG after it is shrunk. */
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** The blocks of the resort, and the share each block usually has, for an answer that leaves them out. */
export const DEFAULT_BLOCKS = ['A', 'B', 'C'] as const;
export const DEFAULT_CAPACITIES: Readonly<Record<string, number>> = { A: 3, B: 4, C: 2 };

/** The quick labels of the web's flag dialog. */
export const FLAG_PRESETS = ['Needs maintenance', 'Deep cleaning', 'Pest control', 'Under renovation'] as const;

// --- answers ------------------------------------------------------------------------------------------------------------

/** A whole number from the server; a number sent as text ("12") is accepted too. */
const whole = z.coerce.number().int();
const count = z.coerce.number().int().min(0).catch(0);
/** Text that is always a string: a missing or null value is the empty string. */
const text = z.string().nullish().transform((value) => value ?? '');
/** Text that is null when there is none (a blank note is no note). */
const optionalText = z.string().nullish().transform((value) => (value !== undefined && value !== null && value.trim() !== '' ? value : null));
const flagOf = z.boolean().nullish().transform((value) => value === true);

/** One person (or external guest) in a room. A guest has no staff ID and no department. */
export const occupantSchema = z.object({
  assignment_id: whole,
  staff_id: text,
  name: z.string().nullish().transform((value) => (value && value.trim() !== '' ? value : 'Unknown')),
  department: text,
  is_captain: flagOf,
  is_guest: flagOf,
});
export type Occupant = z.infer<typeof occupantSchema>;

/** One photo of a room. `uploaded_at` is an ISO 8601 time with offset (or null when the server did not say). */
export const roomPhotoSchema = z.object({
  id: whole,
  url: z.string(),
  uploaded_by_name: optionalText,
  uploaded_at: optionalText,
  expires_in_days: z.coerce.number().int().min(0).catch(0),
});
export type RoomPhoto = z.infer<typeof roomPhotoSchema>;

const listOf = <T extends z.ZodType>(item: T) => z.array(item).nullish().transform((value) => value ?? []);

/** One room with who lives in it and its photos. */
export const roomSchema = z.object({
  id: whole,
  block: z.string(),
  room_number: z.string(),
  /** The server's own name for the room ("Room B-12 (Block B)"). The screens use `room_number` and say the block themselves. */
  label: text,
  capacity: whole,
  notes: optionalText,
  captain_exempt: flagOf,
  captain_enabled: flagOf,
  flag_label: optionalText,
  occupants: listOf(occupantSchema),
  photos: listOf(roomPhotoSchema),
});
export type Room = z.infer<typeof roomSchema>;

export const blockStatsSchema = z.object({ rooms: count, beds: count, occupied: count });
export type BlockStats = z.infer<typeof blockStatsSchema>;

/** The answer of `GET /accommodation`: every block, room, occupant and photo. */
export const overviewSchema = z.object({
  blocks: z
    .array(z.string())
    .nullish()
    .transform((value) => (value && value.length > 0 ? value : [...DEFAULT_BLOCKS])),
  defaults: z
    .record(z.string(), z.coerce.number().int())
    .nullish()
    .transform((value) => value ?? {}),
  stats: z
    .record(z.string(), blockStatsSchema)
    .nullish()
    .transform((value) => value ?? {}),
  rooms: listOf(roomSchema),
});
export type Overview = z.infer<typeof overviewSchema>;

/** One person the manager can put in a room. `current_room` is the server's name for where they live now (null: nowhere). */
export const assignableUserSchema = z.object({
  id: whole,
  staff_id: z.string(),
  name: z.string(),
  department: optionalText,
  position: optionalText,
  current_room: optionalText,
  current_room_id: z.coerce.number().int().nullish().transform((value) => value ?? null),
});
export type AssignableUser = z.infer<typeof assignableUserSchema>;

/** What the picker hands back: a person of the workflow kit plus where they live now, so that a move can be named. */
export interface Candidate {
  id: number;
  staff_id: string;
  name: string;
  department: string | null;
  position: string | null;
  avatar_url?: string | null;
  /** The room the person lives in now (null: none), as the server named it, and its id. */
  current_room: string | null;
  current_room_id: number | null;
}

/** The answer of a write that changes one room: the server's sentence and the room as it is now (null after a delete). */
export const roomAnswerSchema = z.object({
  message: text,
  room: roomSchema.nullish().transform((value) => value ?? null),
});
export type RoomAnswer = z.infer<typeof roomAnswerSchema>;

/** The answer of New room: one room or a range. Both spellings of the answer (`room`, `rooms`) are read as a list. */
export const createdAnswerSchema = z
  .object({
    message: text,
    room: roomSchema.nullish().transform((value) => value ?? null),
    rooms: listOf(roomSchema),
  })
  .transform((value) => ({ message: value.message, rooms: value.rooms.length > 0 ? value.rooms : value.room ? [value.room] : [] }));
export type CreatedAnswer = z.infer<typeof createdAnswerSchema>;

/** The answer of Rotate captains: only the sentence. */
export const messageAnswerSchema = z.object({ message: text });
export type MessageAnswer = z.infer<typeof messageAnswerSchema>;

export function parseOverview(data: unknown): Overview {
  return overviewSchema.parse(data);
}

export function parseAssignableUsers(data: unknown): AssignableUser[] {
  return z.array(assignableUserSchema).parse(data ?? []);
}

export function parseRoomAnswer(data: unknown): RoomAnswer {
  return roomAnswerSchema.parse(data ?? {});
}

export function parseCreatedAnswer(data: unknown): CreatedAnswer {
  return createdAnswerSchema.parse(data ?? {});
}

export function parseMessageAnswer(data: unknown): MessageAnswer {
  return messageAnswerSchema.parse(data ?? {});
}

// --- forms --------------------------------------------------------------------------------------------------------------

export const MESSAGE_ROOM_NUMBER_REQUIRED = 'Enter a room number.';
export const MESSAGE_ROOM_NUMBER_TOO_LONG = `A room number can have at most ${ROOM_NUMBER_MAX} characters.`;
export const MESSAGE_NOTES_TOO_LONG = `Notes can have at most ${NOTES_MAX} characters.`;
export const MESSAGE_FLAG_TOO_LONG = `A flag can have at most ${FLAG_MAX} characters.`;
export const MESSAGE_GUEST_REQUIRED = "Enter the guest's name.";
export const MESSAGE_GUEST_TOO_LONG = `A name can have at most ${GUEST_NAME_MAX} characters.`;
export const MESSAGE_CAPACITY = `Choose between ${CAPACITY_MIN} and ${CAPACITY_MAX} beds.`;
export const MESSAGE_RANGE_NUMBER = `Use a whole number from ${RANGE_MIN} to ${RANGE_MAX}.`;
export const MESSAGE_RANGE_ORDER = 'The last number must be the same as the first or higher.';

/** The flag sheet: one label. Empty means "remove the flag". */
export const flagFormSchema = z.object({
  flag_label: z.string().trim().max(FLAG_MAX, MESSAGE_FLAG_TOO_LONG),
});
export type FlagFormValues = z.infer<typeof flagFormSchema>;

/** The external guest sheet: a name, as the server trims and checks it. */
export const guestFormSchema = z.object({
  guest_name: z.string().trim().min(1, MESSAGE_GUEST_REQUIRED).max(GUEST_NAME_MAX, MESSAGE_GUEST_TOO_LONG),
});
export type GuestFormValues = z.infer<typeof guestFormSchema>;

/** The edit sheet: number, beds, notes and the captain exemption, as the web's edit dialog has them. */
export const roomFormSchema = z.object({
  room_number: z.string().trim().min(1, MESSAGE_ROOM_NUMBER_REQUIRED).max(ROOM_NUMBER_MAX, MESSAGE_ROOM_NUMBER_TOO_LONG),
  capacity: z.number().int(MESSAGE_CAPACITY).min(CAPACITY_MIN, MESSAGE_CAPACITY).max(CAPACITY_MAX, MESSAGE_CAPACITY),
  notes: z.string().trim().max(NOTES_MAX, MESSAGE_NOTES_TOO_LONG),
  captain_exempt: z.boolean(),
});
export type RoomFormValues = z.infer<typeof roomFormSchema>;

const rangeNumber = z
  .string()
  .trim()
  .regex(/^\d+$/, MESSAGE_RANGE_NUMBER)
  .refine((value) => {
    const n = Number(value);
    return n >= RANGE_MIN && n <= RANGE_MAX;
  }, MESSAGE_RANGE_NUMBER);

/** The New room form: one room (a number) or a range (from, to) in a block. */
export const newRoomFormSchema = z
  .object({
    block: z.string().min(1),
    mode: z.enum(['single', 'range']),
    room_number: z.string().trim().max(ROOM_NUMBER_MAX, MESSAGE_ROOM_NUMBER_TOO_LONG),
    bulk_from: z.string(),
    bulk_to: z.string(),
    capacity: z.number().int(MESSAGE_CAPACITY).min(CAPACITY_MIN, MESSAGE_CAPACITY).max(CAPACITY_MAX, MESSAGE_CAPACITY),
    notes: z.string().trim().max(NOTES_MAX, MESSAGE_NOTES_TOO_LONG),
  })
  .superRefine((values, ctx) => {
    if (values.mode === 'single') {
      if (values.room_number === '') ctx.addIssue({ code: 'custom', path: ['room_number'], message: MESSAGE_ROOM_NUMBER_REQUIRED });
      return;
    }
    const from = rangeNumber.safeParse(values.bulk_from);
    const to = rangeNumber.safeParse(values.bulk_to);
    if (!from.success) ctx.addIssue({ code: 'custom', path: ['bulk_from'], message: MESSAGE_RANGE_NUMBER });
    if (!to.success) ctx.addIssue({ code: 'custom', path: ['bulk_to'], message: MESSAGE_RANGE_NUMBER });
    if (from.success && to.success && Number(to.data) < Number(from.data)) {
      ctx.addIssue({ code: 'custom', path: ['bulk_to'], message: MESSAGE_RANGE_ORDER });
    }
  });
export type NewRoomFormValues = z.infer<typeof newRoomFormSchema>;

/** What `POST /accommodation/rooms` is sent: one room (`room_number`) or a range (`bulk_from` and `bulk_to`). */
export type CreateRoomBody =
  | { block: string; capacity: number; room_number: string; notes?: string }
  | { block: string; capacity: number; bulk_from: number; bulk_to: number; notes?: string };

/** The request body for a checked New room form. A blank note is left out. */
export function createRoomBody(values: NewRoomFormValues): CreateRoomBody {
  const notes = values.notes.trim();
  const common = { block: values.block, capacity: values.capacity, ...(notes !== '' ? { notes } : {}) };
  if (values.mode === 'range') {
    return { ...common, bulk_from: Number(values.bulk_from), bulk_to: Number(values.bulk_to) };
  }
  return { ...common, room_number: values.room_number.trim() };
}

/** The request body of Edit: a blank note is sent as null, so that it clears the note. */
export function updateRoomBody(values: RoomFormValues): {
  room_number: string;
  capacity: number;
  notes: string | null;
  captain_exempt: boolean;
} {
  const notes = values.notes.trim();
  return {
    room_number: values.room_number.trim(),
    capacity: values.capacity,
    notes: notes !== '' ? notes : null,
    captain_exempt: values.captain_exempt,
  };
}
