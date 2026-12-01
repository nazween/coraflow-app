/**
 * What the activity endpoints answer, checked with zod before a screen sees it, and the form of an activity (wave B plan 3.5).
 *
 * The answers are read tolerantly: a row the app cannot make sense of (no id, no title, no start) is left out of a list instead
 * of failing the whole list, a missing flag is "no", and a missing `can` means the person may do nothing with the record.
 *
 * The form is the whole of POST and PATCH: title (120), the day, "All day", the two times, place, notes and "Track attendance".
 * A timed activity with no start time starts at 09:00 (the server's own default); the end may stay empty.
 */
import { z } from 'zod';

import { combineIso, formatTime, isValidYmd, parseTime, toIso, ymd, fromYmd, MVT_OFFSET } from '@/features/datetime';
import type { Person } from '@/features/workflow';

import { firstDayOf, lastDayOf } from './month';
import type { Activity, ActivityBody, ActivityFormValues } from './types';

export const TITLE_MAX = 120;
export const LOCATION_MAX = 255;
export const DESCRIPTION_MAX = 10000;
/** The start of a timed activity whose form left the start empty. The server uses the same time. */
export const DEFAULT_START_TIME = '09:00';

// ---------------------------------------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------------------------------------

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);

const personSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  department: optionalText,
  position: optionalText,
  avatar_url: optionalText,
});

const canSchema = z.object({ manage: flag, mark_attendance: flag }).catch({ manage: false, mark_attendance: false });

const activitySchema = z.object({
  id: z.coerce.number().int().positive(),
  title: z.string().min(1),
  description: optionalText,
  location: optionalText,
  is_all_day: flag,
  start_at: z.string().refine((value) => ymd(value) !== '', 'not a moment'),
  end_at: z
    .string()
    .nullable()
    .catch(null)
    .transform((value) => (value && ymd(value) !== '' ? value : null)),
  track_attendance: flag,
  created_by: personSchema.nullable().catch(null),
  participants_count: z.coerce.number().int().min(0).optional().catch(undefined),
  can: canSchema,
});

function blankToNull(value: string | null): string | null {
  return value === null || value.trim() === '' ? null : value.trim();
}

/** One activity from an answer, or null when it cannot be read. */
export function parseActivity(data: unknown): Activity | null {
  const parsed = activitySchema.safeParse(data);
  if (!parsed.success) return null;
  const row = parsed.data;
  const creator = row.created_by && row.created_by.staff_id.trim() !== '' ? (row.created_by as Person) : null;
  const activity: Activity = {
    id: row.id,
    title: row.title,
    description: blankToNull(row.description),
    location: blankToNull(row.location),
    is_all_day: row.is_all_day,
    start_at: row.start_at,
    end_at: row.end_at,
    track_attendance: row.track_attendance,
    created_by: creator,
    can: row.can,
  };
  if (row.participants_count !== undefined) activity.participants_count = row.participants_count;
  return activity;
}

/** A list of activities from an answer: the rows that can be read, in the order sent. */
export function parseActivities(data: unknown): Activity[] {
  if (!Array.isArray(data)) return [];
  const rows: Activity[] = [];
  for (const item of data) {
    const row = parseActivity(item);
    if (row) rows.push(row);
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

export const FORM_FIELDS = [
  'title',
  'date',
  'is_all_day',
  'start_time',
  'end_time',
  'location',
  'description',
  'track_attendance',
] as const;

export const END_BEFORE_START = "The end can't be before the start.";

const timeText = z
  .string()
  .refine((value) => value === '' || parseTime(value) !== null, 'Enter a time such as 09:00.');

/** The form's rules, the same as the server's (`ActivityController::form`), so a 422 is rare. */
export const activityFormSchema = z
  .object({
    title: z
      .string()
      .refine((value) => value.trim() !== '', 'Enter a title.')
      .refine((value) => value.trim().length <= TITLE_MAX, `Keep the title to ${TITLE_MAX} characters.`),
    date: z.string().refine((value) => isValidYmd(value), 'Choose a day.'),
    is_all_day: z.boolean(),
    start_time: timeText,
    end_time: timeText,
    location: z.string().max(LOCATION_MAX, `Keep the place to ${LOCATION_MAX} characters.`),
    description: z.string().max(DESCRIPTION_MAX, `Keep the notes to ${DESCRIPTION_MAX} characters.`),
    track_attendance: z.boolean(),
  })
  .superRefine((values, context) => {
    if (values.is_all_day || values.end_time === '') return;
    const start = parseTime(values.start_time === '' ? DEFAULT_START_TIME : values.start_time);
    const end = parseTime(values.end_time);
    if (start && end && end.hh * 60 + end.mm < start.hh * 60 + start.mm) {
      context.addIssue({ code: 'custom', path: ['end_time'], message: END_BEFORE_START });
    }
  });

/** A new activity's form, on `date` (today when it is not a day). Timed, no times typed, attendance not tracked. */
export function emptyFormValues(date: string): ActivityFormValues {
  return {
    title: '',
    date: isValidYmd(date) ? date : '',
    is_all_day: false,
    start_time: '',
    end_time: '',
    location: '',
    description: '',
    track_attendance: false,
  };
}

/**
 * The form of an existing activity. The day is the Maldives day of the start. The times are those of the start and of the
 * end when the end is on the same day (a form holds one day: an end on a later day cannot be shown, so it stays empty).
 */
export function activityToFormValues(activity: Activity): ActivityFormValues {
  const day = firstDayOf(activity);
  const timed = !activity.is_all_day;
  const sameDayEnd = timed && activity.end_at !== null && ymd(activity.end_at) === day;
  return {
    title: activity.title,
    date: day,
    is_all_day: activity.is_all_day,
    start_time: timed ? formatTime(activity.start_at) : '',
    end_time: sameDayEnd ? formatTime(activity.end_at) : '',
    location: activity.location ?? '',
    description: activity.description ?? '',
    track_attendance: activity.track_attendance,
  };
}

/** True when the form cannot show the whole activity: it runs over more than one day, so saving makes it a single day. */
export function spansSeveralDays(activity: Activity): boolean {
  return lastDayOf(activity) !== firstDayOf(activity);
}

/**
 * True when a timed activity's end is on another day than its start, so the form (which holds one day) cannot show it and a
 * save clears it. This includes an end at exactly midnight of the next day (22:00 to 00:00), which `spansSeveralDays` counts
 * as one day. The web calendar's drag and resize can make such a record.
 */
export function formDropsEnd(activity: Activity): boolean {
  return !activity.is_all_day && activity.end_at !== null && ymd(activity.end_at) !== firstDayOf(activity);
}

/**
 * The body of POST and PATCH: the whole form, with empty texts left out (the server clears a field that is not sent). An
 * all-day activity sends no times. A timed one always sends its start (09:00 when the form left it empty) and the end only
 * when one was typed.
 */
export function buildBody(values: ActivityFormValues): ActivityBody {
  const body: ActivityBody = {
    title: values.title.trim(),
    date: values.date,
    is_all_day: values.is_all_day,
    track_attendance: values.track_attendance,
  };
  if (!values.is_all_day) {
    body.start_time = values.start_time === '' ? DEFAULT_START_TIME : values.start_time;
    if (values.end_time !== '') body.end_time = values.end_time;
  }
  const location = values.location.trim();
  if (location !== '') body.location = location;
  const description = values.description.trim();
  if (description !== '') body.description = description;
  return body;
}

/** The start and the end the server stores for a body: the same calculation as the server's, for the optimistic change. */
export function momentsOf(body: Pick<ActivityBody, 'date' | 'is_all_day' | 'start_time' | 'end_time'>): { start_at: string; end_at: string | null } {
  const day = fromYmd(body.date);
  if (!day) return { start_at: '', end_at: null };
  if (body.is_all_day) {
    return { start_at: `${body.date}T00:00:00${MVT_OFFSET}`, end_at: `${body.date}T23:59:59${MVT_OFFSET}` };
  }
  const start = combineIso(body.date, body.start_time ?? DEFAULT_START_TIME) ?? toIso({ ...day, hh: 9, mm: 0 });
  const end = body.end_time ? combineIso(body.date, body.end_time) : null;
  return { start_at: start, end_at: end };
}

/** The activity a body makes of `base`, before the server has answered. Keeps the id, the creator and the rights. */
export function applyBody(base: Activity, body: ActivityBody): Activity {
  const { start_at, end_at } = momentsOf(body);
  return {
    ...base,
    title: body.title,
    description: body.description ?? null,
    location: body.location ?? null,
    is_all_day: body.is_all_day,
    start_at: start_at === '' ? base.start_at : start_at,
    end_at,
    track_attendance: body.track_attendance,
  };
}
