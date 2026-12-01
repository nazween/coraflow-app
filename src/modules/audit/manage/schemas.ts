/**
 * Schedules, assets, programmes, sessions, attendance and certifications (task C-APP-AUD-06).
 * Rows keep the website's keys. A row without an id is dropped. Forms are the website's fields.
 */
import { z } from 'zod';

import { toFlag, toId, toNumber } from '../schemas';

const text = z.unknown().optional().transform((value) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)));
const maybeText = z.unknown().optional().transform((value): string | null => (typeof value === 'string' && value !== '' ? value : null));
const num = z.unknown().optional().transform(toNumber);
const count = z.unknown().optional().transform((value) => toNumber(value) ?? 0);
const id = z.unknown().optional().transform(toId);
const flag = z.unknown().optional().transform(toFlag);

export const FREQUENCIES = ['daily', 'weekly', 'monthly'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const ASSET_CATEGORIES = ['equipment', 'facility', 'vehicle', 'it', 'other'] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_STATUSES = ['active', 'maintenance', 'retired'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

/** The website's `<option value>`s. "Service excellence" is stored as `Service`. */
export const PROGRAM_CATEGORIES = ['Safety', 'Compliance', 'Operational', 'Onboarding', 'Service', 'Other'] as const;
export type ProgramCategory = (typeof PROGRAM_CATEGORIES)[number];

export const SESSION_STATUSES = ['scheduled', 'completed', 'cancelled'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

function oneOf<const T extends readonly string[]>(allowed: T, fallback: T[number]) {
  return z.unknown().optional().transform((value): T[number] => (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T[number]) : fallback));
}

const NAME_MAX = 200;
const TEXT_MAX = 2000;
const NAME_REQUIRED = 'Enter a name.';
const NAME_LONG = `A name can have at most ${NAME_MAX} characters.`;
const TEXT_LONG = `This can have at most ${TEXT_MAX} characters.`;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function kept<T extends { id: number | null }>(raw: unknown, schema: z.ZodType<T>): (T & { id: number })[] {
  if (!Array.isArray(raw)) return [];
  const rows: (T & { id: number })[] = [];
  for (const item of raw) {
    const parsed = schema.safeParse(item);
    if (parsed.success && parsed.data.id !== null) rows.push(parsed.data as T & { id: number });
  }
  return rows;
}

// ---------------------------------------------------------------------------------------------------------
// Schedules
// ---------------------------------------------------------------------------------------------------------

const scheduleSchema = z.looseObject({
  id,
  template_id: id,
  title: text,
  frequency: oneOf(FREQUENCIES, 'daily'),
  day_of_week: num,
  day_of_month: num,
  time_of_day: maybeText,
  assigned_to: id,
  location_id: id,
  is_active: flag,
  next_due: maybeText,
  last_run: maybeText,
  created_at: maybeText,
  template_name: maybeText,
  assigned_name: maybeText,
  location_name: maybeText,
});

export type Schedule = z.output<typeof scheduleSchema> & { id: number };

export function parseSchedules(raw: unknown): Schedule[] {
  return kept(raw, scheduleSchema);
}

export const scheduleFormSchema = z
  .object({
    template_id: z.number().int().positive().nullable(),
    title: z.string().trim().max(NAME_MAX, `A title can have at most ${NAME_MAX} characters.`),
    frequency: z.enum(FREQUENCIES),
    time_of_day: z.string().trim().regex(TIME_RE, 'Enter a time as HH:MM.'),
    day_of_week: z.number().int().min(0).max(6),
    day_of_month: z.number().int().min(1).max(28),
    assigned_to: z.number().int().positive().nullable(),
    location_id: z.number().int().positive().nullable(),
    is_active: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.template_id === null) ctx.addIssue({ code: 'custom', path: ['template_id'], message: 'Choose a template.' });
  });

export type ScheduleFormValues = z.infer<typeof scheduleFormSchema>;

export const SCHEDULE_FIELDS = ['template_id', 'title', 'frequency', 'time_of_day', 'day_of_week', 'day_of_month', 'assigned_to', 'location_id', 'is_active'] as const;

/** The body of `save_schedule`. Day of week is sent only for weekly, day of month only for monthly. `is_active` is 1 or 0. */
export function schedulePayload(values: ScheduleFormValues, id?: number): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    template_id: values.template_id,
    title: values.title,
    frequency: values.frequency,
    time_of_day: values.time_of_day,
    day_of_week: values.frequency === 'weekly' ? values.day_of_week : null,
    day_of_month: values.frequency === 'monthly' ? values.day_of_month : null,
    assigned_to: values.assigned_to,
    location_id: values.location_id,
    is_active: values.is_active ? 1 : 0,
  };
  if (id !== undefined) payload.id = id;
  return payload;
}

// ---------------------------------------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------------------------------------

const assetSchema = z.looseObject({
  id,
  name: text,
  location_id: id,
  category: oneOf(ASSET_CATEGORIES, 'other'),
  serial_number: maybeText,
  status: oneOf(ASSET_STATUSES, 'active'),
  last_inspected: maybeText,
  next_inspection_due: maybeText,
  notes: maybeText,
  created_at: maybeText,
  location_name: maybeText,
});

export type Asset = z.output<typeof assetSchema> & { id: number };

export function parseAssets(raw: unknown): Asset[] {
  return kept(raw, assetSchema);
}

export const assetFormSchema = z
  .object({
    name: z.string().trim().min(1, NAME_REQUIRED).max(NAME_MAX, NAME_LONG),
    category: z.enum(ASSET_CATEGORIES),
    location_id: z.number().int().positive().nullable(),
    serial_number: z.string().trim().max(NAME_MAX, NAME_LONG),
    status: z.enum(ASSET_STATUSES),
    next_inspection_due: z.string().trim(),
    notes: z.string().trim().max(TEXT_MAX, TEXT_LONG),
  })
  .superRefine((values, ctx) => {
    if (values.next_inspection_due !== '' && !DAY_RE.test(values.next_inspection_due)) {
      ctx.addIssue({ code: 'custom', path: ['next_inspection_due'], message: 'Enter a date.' });
    }
  });

export type AssetFormValues = z.infer<typeof assetFormSchema>;

export const ASSET_FIELDS = ['name', 'category', 'location_id', 'serial_number', 'status', 'next_inspection_due', 'notes'] as const;

/** The body of `save_asset`. An empty place and an empty due date are null, as the dispatcher stores them. */
export function assetPayload(values: AssetFormValues, id?: number): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: values.name,
    category: values.category,
    location_id: values.location_id,
    serial_number: values.serial_number,
    status: values.status,
    next_inspection_due: values.next_inspection_due === '' ? null : values.next_inspection_due,
    notes: values.notes,
  };
  if (id !== undefined) payload.id = id;
  return payload;
}

// ---------------------------------------------------------------------------------------------------------
// Programmes, sessions, attendance, certifications
// ---------------------------------------------------------------------------------------------------------

const programSchema = z.looseObject({
  id,
  name: text,
  description: maybeText,
  category: oneOf(PROGRAM_CATEGORIES, 'Other'),
  duration_hours: num,
  is_mandatory: flag,
  created_by: id,
  created_at: maybeText,
  creator_name: maybeText,
  session_count: count,
});

export type Program = z.output<typeof programSchema> & { id: number };

export function parsePrograms(raw: unknown): Program[] {
  return kept(raw, programSchema);
}

/** The hours column is DECIMAL(5,1) on the server; a programme longer than this is a typing slip. */
const PROGRAM_HOURS_MAX = 1000;

export const programFormSchema = z
  .object({
    name: z.string().trim().min(1, NAME_REQUIRED).max(NAME_MAX, NAME_LONG),
    category: z.enum(PROGRAM_CATEGORIES),
    duration_hours: z.string().trim().max(8, 'Enter the hours, such as 2 or 1.5.'),
    description: z.string().trim().max(TEXT_MAX, TEXT_LONG),
    is_mandatory: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.duration_hours === '') return;
    const hours = Number(values.duration_hours);
    if (!Number.isFinite(hours) || hours <= 0) ctx.addIssue({ code: 'custom', path: ['duration_hours'], message: 'Enter the hours as a number above zero.' });
    else if (hours > PROGRAM_HOURS_MAX) ctx.addIssue({ code: 'custom', path: ['duration_hours'], message: `Enter at most ${PROGRAM_HOURS_MAX} hours.` });
  });

export type ProgramFormValues = z.infer<typeof programFormSchema>;

export const PROGRAM_FIELDS = ['name', 'category', 'duration_hours', 'description', 'is_mandatory'] as const;

/** The body of `save_program`. `is_mandatory` is 1 or 0. An empty duration is null. */
export function programPayload(values: ProgramFormValues, id?: number): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: values.name,
    description: values.description,
    category: values.category,
    duration_hours: values.duration_hours === '' ? null : Number(values.duration_hours),
    is_mandatory: values.is_mandatory ? 1 : 0,
  };
  if (id !== undefined) payload.id = id;
  return payload;
}

const sessionSchema = z.looseObject({
  id,
  program_id: id,
  instructor: maybeText,
  scheduled_date: maybeText,
  location: maybeText,
  status: oneOf(SESSION_STATUSES, 'scheduled'),
  notes: maybeText,
  created_at: maybeText,
  program_name: maybeText,
  attendee_count: num,
});

export type Session = z.output<typeof sessionSchema> & { id: number };

export function parseSessions(raw: unknown): Session[] {
  return kept(raw, sessionSchema);
}

export const sessionFormSchema = z
  .object({
    program_id: z.number().int().positive().nullable(),
    instructor: z.string().trim().max(NAME_MAX, NAME_LONG),
    scheduled_day: z.string().trim(),
    scheduled_time: z.string().trim(),
    location: z.string().trim().max(NAME_MAX, NAME_LONG),
    notes: z.string().trim().max(TEXT_MAX, TEXT_LONG),
  })
  .superRefine((values, ctx) => {
    if (values.program_id === null) ctx.addIssue({ code: 'custom', path: ['program_id'], message: 'Choose a programme.' });
    if (values.scheduled_day !== '' && !DAY_RE.test(values.scheduled_day)) ctx.addIssue({ code: 'custom', path: ['scheduled_day'], message: 'Enter a date.' });
    if (values.scheduled_time !== '' && !TIME_RE.test(values.scheduled_time)) ctx.addIssue({ code: 'custom', path: ['scheduled_time'], message: 'Enter a time as HH:MM.' });
  });

export type SessionFormValues = z.infer<typeof sessionFormSchema>;

export const SESSION_FIELDS = ['program_id', 'instructor', 'scheduled_day', 'scheduled_time', 'location', 'notes'] as const;

/**
 * The body of `save_session`. The date is the website's `datetime-local` text (`YYYY-MM-DDTHH:MM`), or null when no day was chosen.
 * A 422 on `scheduled_date` is shown on the date field (`map` in the form).
 */
export function sessionPayload(values: SessionFormValues, id?: number): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    program_id: values.program_id,
    instructor: values.instructor,
    scheduled_date: values.scheduled_day === '' ? null : `${values.scheduled_day}T${values.scheduled_time === '' ? '09:00' : values.scheduled_time}`,
    location: values.location,
    notes: values.notes,
  };
  if (id !== undefined) payload.id = id;
  return payload;
}

const attendanceSchema = z.looseObject({
  id,
  session_id: id,
  user_id: id,
  status: text,
  score: num,
  certified_until: maybeText,
  created_at: maybeText,
  user_name: maybeText,
});

export type Attendance = z.output<typeof attendanceSchema> & { id: number; user_id: number };

export function parseAttendance(raw: unknown): Attendance[] {
  return kept(raw, attendanceSchema).filter((row): row is Attendance => row.user_id !== null);
}

const certificationSchema = z.looseObject({
  id,
  session_id: id,
  user_id: id,
  status: text,
  score: num,
  certified_until: maybeText,
  created_at: maybeText,
  program_name: maybeText,
  user_name: maybeText,
});

export type Certification = z.output<typeof certificationSchema> & { id: number };

export function parseCertifications(raw: unknown): Certification[] {
  return kept(raw, certificationSchema);
}

export interface AttendanceSave {
  sessionId: number;
  userId: number;
  status: 'attended' | 'absent';
  score: number | null;
  certifiedUntil: string | null;
}

/** The body of one `save_attendance` call: one person on one session. */
export function attendancePayload(mark: AttendanceSave): Record<string, unknown> {
  return {
    session_id: mark.sessionId,
    user_id: mark.userId,
    status: mark.status,
    score: mark.score,
    certified_until: mark.certifiedUntil,
  };
}
