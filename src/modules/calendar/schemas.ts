/**
 * What the calendar endpoints answer, checked with zod before a screen sees it, and the form of an entry (wave B plan 3.8).
 *
 * The answers are read tolerantly: a row the app cannot make sense of (no id, no title, no start) is left out of a list instead
 * of failing the whole list, an end that is missing or before the start is the start, a colour that is not `#RRGGBB` is the
 * default blue, and a missing `can` means the person may do nothing with the record.
 *
 * The form is the whole of POST and PATCH. The server holds all of it to one rule: title, description and place are required,
 * 1 to 255 characters and not only spaces; the start and the end are moments, the end not before the start; the colour is
 * `#RRGGBB`. The form says the same, so a 422 is rare.
 */
import { z } from 'zod';

import { combineIso, fromEpochMs, toEpochMs, toIso, toMvt, ymd } from '@/features/datetime';

import { DEFAULT_COLOR, isHexColor, normalizeColor } from './colors';
import type { CalendarEntry, EntryBody, EntryFormValues, EntryPatch } from './types';

/** The longest title, description and place the server takes. */
export const TEXT_MAX = 255;
/** A new entry starts at 09:00 and lasts an hour, until the person chooses otherwise. */
export const DEFAULT_START_TIME = '09:00';
export const DEFAULT_END_TIME = '10:00';
const HOUR_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------------------------------------

const flag = z.boolean().catch(false);
const text = z.string().nullable().catch('');

const canSchema = z.object({ manage: flag }).catch({ manage: false });

const entrySchema = z.object({
  id: z.coerce.number().int().positive(),
  // The website's update checks nothing, so a title can be blank there: the entry still shows, as "(No title)".
  title: z.string().nullable().catch(''),
  description: text,
  location: text,
  starts_at: z.string().refine((value) => ymd(value) !== '', 'not a moment'),
  ends_at: z.string().nullable().catch(null),
  color: z.string().nullable().catch(null),
  can: canSchema,
  created_by_name: z.string().nullable().optional().catch(undefined),
  status: z.string().nullable().optional().catch(undefined),
});

/** One entry from an answer, or null when it cannot be read. */
export function parseEntry(data: unknown): CalendarEntry | null {
  const parsed = entrySchema.safeParse(data);
  if (!parsed.success) return null;
  const row = parsed.data;
  const endsOk = row.ends_at !== null && ymd(row.ends_at) !== '' && toEpochMs(row.ends_at) >= toEpochMs(row.starts_at);
  const entry: CalendarEntry = {
    id: row.id,
    title: row.title ?? '',
    description: (row.description ?? '').trim(),
    location: (row.location ?? '').trim(),
    starts_at: row.starts_at,
    ends_at: endsOk ? (row.ends_at as string) : row.starts_at,
    color: normalizeColor(row.color),
    can: row.can,
  };
  if (typeof row.created_by_name === 'string' && row.created_by_name.trim() !== '') entry.created_by_name = row.created_by_name.trim();
  else if (row.created_by_name === null) entry.created_by_name = null;
  if (typeof row.status === 'string' || row.status === null) entry.status = row.status;
  return entry;
}

/** A list of entries from an answer: the rows that can be read, in the order sent. */
export function parseEntries(data: unknown): CalendarEntry[] {
  if (!Array.isArray(data)) return [];
  const rows: CalendarEntry[] = [];
  for (const item of data) {
    const row = parseEntry(item);
    if (row) rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

export const FORM_FIELDS = ['title', 'description', 'location', 'starts_at', 'ends_at', 'color'] as const;

export const END_BEFORE_START = "The end can't be before the start.";

function momentOf(value: string): boolean {
  return value.trim() !== '' && ymd(value) !== '';
}

const WORDS = [
  ['title', 'title'],
  ['description', 'description'],
  ['location', 'place'],
] as const;

/**
 * The form's rules, the same as the server's, so a 422 is rare. For an edit, pass the entry as it was opened: an edit sends only
 * the fields that were changed, so a text the website left blank or too long (the website checks nothing on update) does not stop
 * the person from changing something else. A text that was changed is held to the rule.
 */
export function entryFormSchemaFor(stored?: CalendarEntry) {
  return z
    .object({
      title: z.string(),
      description: z.string(),
      location: z.string(),
      starts_at: z.string().refine(momentOf, 'Choose when it starts.'),
      ends_at: z.string().refine(momentOf, 'Choose when it ends.'),
      color: z.string().refine(isHexColor, 'Choose a colour.'),
    })
    .superRefine((values, context) => {
      for (const [field, what] of WORDS) {
        const text = values[field].trim();
        if (stored && text === stored[field].trim()) continue;
        if (text === '') context.addIssue({ code: 'custom', path: [field], message: `Enter a ${what}.` });
        else if (text.length > TEXT_MAX) context.addIssue({ code: 'custom', path: [field], message: `Keep the ${what} to ${TEXT_MAX} characters.` });
      }
      if (!momentOf(values.starts_at) || !momentOf(values.ends_at)) return;
      if (toEpochMs(values.ends_at) < toEpochMs(values.starts_at)) {
        context.addIssue({ code: 'custom', path: ['ends_at'], message: END_BEFORE_START });
      }
    });
}

/** The rules of a new entry: every text is required. */
export const entryFormSchema = entryFormSchemaFor();

/** A new entry's form on `date`: 09:00 to 10:00 in the default blue. `date` is `YYYY-MM-DD`; with anything else the moments stay empty. */
export function emptyFormValues(date: string): EntryFormValues {
  return {
    title: '',
    description: '',
    location: '',
    starts_at: combineIso(date, DEFAULT_START_TIME) ?? '',
    ends_at: combineIso(date, DEFAULT_END_TIME) ?? '',
    color: DEFAULT_COLOR,
  };
}

/** The form of an existing entry. */
export function entryToFormValues(entry: CalendarEntry): EntryFormValues {
  return {
    title: entry.title,
    description: entry.description,
    location: entry.location,
    starts_at: entry.starts_at,
    ends_at: entry.ends_at,
    color: normalizeColor(entry.color),
  };
}

/**
 * The end that goes with a new start. Moving the start moves the end with it and keeps the length the entry had, as a calendar
 * does; with no usable old moments the entry lasts an hour. This is what keeps "the end is not before the start" true while the
 * person is still choosing the start.
 */
export function endFollowingStart(oldStart: string, oldEnd: string, newStart: string): string {
  if (!momentOf(newStart)) return oldEnd;
  const keep =
    momentOf(oldStart) && momentOf(oldEnd) && toEpochMs(oldEnd) >= toEpochMs(oldStart) ? toEpochMs(oldEnd) - toEpochMs(oldStart) : HOUR_MS;
  const parts = fromEpochMs(toEpochMs(newStart) + keep);
  return parts ? toIso(parts) : oldEnd;
}

/** The body of POST and PATCH: the whole form, texts trimmed, the two moments written in resort time. */
export function buildBody(values: EntryFormValues): EntryBody {
  const moment = (value: string) => {
    const parts = toMvt(value);
    return parts ? toIso(parts) : value;
  };
  return {
    title: values.title.trim(),
    description: values.description.trim(),
    location: values.location.trim(),
    starts_at: moment(values.starts_at),
    ends_at: moment(values.ends_at),
    color: normalizeColor(values.color),
  };
}

/**
 * What the person changed: the fields of the built body whose value differs from the entry as it was opened. An edit sends only
 * these, so it never puts back a field that somebody else changed meanwhile. Empty when nothing changed.
 */
export function changedFields(entry: CalendarEntry, values: EntryFormValues): EntryPatch {
  const body = buildBody(values);
  const before = buildBody(entryToFormValues(entry));
  const patch: EntryPatch = {};
  for (const field of FORM_FIELDS) {
    if (field === 'starts_at' || field === 'ends_at') {
      if (toEpochMs(body[field]) !== toEpochMs(before[field])) patch[field] = body[field];
    } else if (body[field] !== before[field]) {
      patch[field] = body[field];
    }
  }
  return patch;
}

/** The entry a body or a patch makes of `base`, before the server has answered. Keeps the id, who made it and the rights. */
export function applyBody(base: CalendarEntry, body: EntryPatch): CalendarEntry {
  return { ...base, ...body };
}
