/**
 * What the portal sends for the signed-in person's own room, checked with zod before a screen sees it (wave C plan section 9,
 * parity row ACC-14; the portal's `docs/coraflow-native/api-v1/accommodation.md`, "GET /me/room"):
 *
 *   GET /me/room => {room: null | {id, block, room_number, label, capacity, notes, flag_label, captain_enabled,
 *                                   captain: {name, is_me} | null,
 *                                   roommates: [{name, department, is_captain, is_guest, is_me}],
 *                                   photos: [{id, url, uploaded_by_name, uploaded_at, expires_in_days}]}}
 *
 * `room` is null for a person without a room. `label` is the website's ("Room A-07 (Block A)"). `roommates` is everybody in the
 * room, the person themselves included; a roommate is a name and a department and nothing else (no staff id is sent). A guest
 * (no portal account) has `is_guest` and an empty department. `photos` are the ones that have not expired, newest first.
 *
 * The rules: the answer must be the contract (an object with `room`, and a room with its captain, its roommates and its photos),
 * or the load fails and the screen says so. A roommate without a name and a photo without a web address cannot be drawn, so
 * they are left out and the rest of the room shows. Text may be blank, null, missing or a number (blank becomes null), a mark
 * may be missing (it is then off), and a key the app does not know is ignored.
 */
import { z } from 'zod';

/** Text that may be missing, null, blank or a number: trimmed, and blank becomes null. */
const optionalText = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    const text = String(value).trim();
    return text === '' ? null : text;
  });

/** A name: text that says something. */
const name = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => value !== '', { message: 'A name is needed' });

/** An id, or anything else the server numbers, kept as text. */
const key = z.union([z.number(), z.string()]).transform(String);

/** A mark: true or false. The server writes a boolean; 1 and 0 are read the same way, anything else is off. */
const flag = z
  .union([z.boolean(), z.number()])
  .transform(Boolean)
  .catch(false);

/** How many share the room: a whole number of beds. Left out, it is unknown (null). */
const capacity = z
  .coerce.number()
  .int()
  .min(0)
  .nullish()
  .transform((value) => value ?? null);

/** A picture's address on the portal: http or https. Never a file on the phone, never a relative path. */
const webUrl = z.string().trim().refine((value) => /^https?:\/\/\S+$/i.test(value), { message: 'A photo needs a web address' });

/** A list of which only the rows that can be drawn are kept (an answer without the list is not the contract). */
function drawable<T extends z.ZodType>(row: T) {
  return z.array(z.unknown()).transform((rows): z.output<T>[] => {
    const kept: z.output<T>[] = [];
    for (const item of rows) {
      const parsed = row.safeParse(item);
      if (parsed.success) kept.push(parsed.data);
    }
    return kept;
  });
}

export const roommateSchema = z.object({
  name,
  department: optionalText,
  is_captain: flag,
  is_guest: flag,
  is_me: flag,
});
export type RoommateAnswer = z.infer<typeof roommateSchema>;

export const captainSchema = z.object({
  name,
  is_me: flag,
});
export type CaptainAnswer = z.infer<typeof captainSchema>;

export const roomPhotoSchema = z.object({
  id: key,
  url: webUrl,
  uploaded_by_name: optionalText,
  uploaded_at: optionalText,
  /** Whole days left, as the server counts them (rounded up, never below 0), or null when the server says nothing. */
  expires_in_days: z
    .coerce.number()
    .int()
    .min(0)
    .nullish()
    .transform((value) => value ?? null),
});
export type RoomPhotoAnswer = z.infer<typeof roomPhotoSchema>;

export const roomSchema = z
  .object({
    id: key,
    block: optionalText,
    room_number: optionalText,
    label: optionalText,
    capacity,
    notes: optionalText,
    flag_label: optionalText,
    /** False for a room of one or two beds and for an exempt room: such a room never has a captain. */
    captain_enabled: z.boolean().catch(true),
    captain: captainSchema.nullable(),
    roommates: drawable(roommateSchema),
    photos: drawable(roomPhotoSchema),
  })
  .refine((room) => (room.label ?? '') !== '' || (room.room_number ?? '') !== '', { message: 'A room needs a label or a number' });
export type RoomAnswer = z.infer<typeof roomSchema>;

/** GET /me/room. */
export const myRoomAnswerSchema = z.object({
  room: roomSchema.nullable(),
});
export type MyRoomAnswer = z.infer<typeof myRoomAnswerSchema>;
