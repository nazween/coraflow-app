/**
 * The payloads of the three Activity log endpoints (wave D plan section 5.10, API reference `api-v1/activity_log.md`).
 * Every answer goes through one of these mappers before a screen sees it.
 *
 * The two logs are old tables the website writes by itself. Their date column is free text (for example
 * "Mon, Nov 23, 2026 9:15 AM"), so `at` is kept exactly as the server sent it and is never parsed here. A column that is
 * empty arrives as null; a number sent as text (a phone number) is accepted.
 */
import { z } from 'zod';

/** A stored text column: text as it is, a number as its digits, and null for empty or missing. */
const storedText = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => {
    if (value === null || value === undefined) return null;
    const text = String(value);
    return text === '' ? null : text;
  });

/** A text the screen always shows something for: missing or null becomes the empty text. */
const textOrEmpty = z
  .string()
  .nullish()
  .transform((value) => value ?? '');

const rowId = z.coerce.number().int().positive();

/** One row of `GET /admin/activity-log`: who was updated or deleted. `role` and `action` are the stored words. */
export const userLogEntrySchema = z.object({
  id: rowId,
  user_name: storedText,
  email: storedText,
  phone_number: storedText,
  status: storedText,
  role: storedText,
  /** `Update` or `Delete`, as the website wrote it. */
  action: storedText,
  /** The stored date text, unchanged. */
  at: storedText,
});
export type UserLogEntry = z.infer<typeof userLogEntrySchema>;

/** One row of `GET /admin/signin-log`: a sign-in or sign-out. `staff_id` is the person's staff ID. */
export const signinLogEntrySchema = z.object({
  id: rowId,
  name: storedText,
  staff_id: storedText,
  /** "Has log in with PIN (app)" and the like, as written. */
  description: storedText,
  /** The stored date text, unchanged. */
  at: storedText,
});
export type SigninLogEntry = z.infer<typeof signinLogEntrySchema>;

/**
 * One line of a trail. `at_label` is the trail's own text ("10 Nov 2026, 10:13:39") and is what the screen shows. `at` is
 * the same moment as ISO 8601 with an offset, or null when the label could not be read; it is used for ordering only.
 */
export const trailEntrySchema = z.object({
  at: storedText,
  at_label: textOrEmpty,
  text: textOrEmpty,
});
export type TrailEntry = z.infer<typeof trailEntrySchema>;

export const userLogListSchema = z.array(userLogEntrySchema);
export const signinLogListSchema = z.array(signinLogEntrySchema);
export const trailAnswerSchema = z.object({ entries: z.array(trailEntrySchema) });

export function parseUserLog(data: unknown): UserLogEntry[] {
  return userLogListSchema.parse(data);
}

export function parseSigninLog(data: unknown): SigninLogEntry[] {
  return signinLogListSchema.parse(data);
}

/** The entries of `GET /admin/activity-trail/{type}/{id}`, in the order the server sent them. */
export function parseTrail(data: unknown): TrailEntry[] {
  return trailAnswerSchema.parse(data).entries;
}
