/**
 * What the admin side of food safety answers (reports, settings and access: C-APP-FSMS-02, parity rows FSMS-11 and FSMS-13 to FSMS-17),
 * checked with zod before a screen sees it, and the form schemas of the settings screens.
 *
 * The gateway passes the website's dispatcher through: key names are the website's own (snake_case), and the query builder's rows come
 * as they are (a tick is 0 or 1, and the row keeps its dates, which are left out here). Answers are read tolerantly: a row the app
 * cannot make sense of is left out instead of failing the whole answer, and an answer that is not the expected one is null.
 *
 * The forms refuse with the website's own sentences, so a person reads the same words whether the app or the server stops the save
 * (the server answers a refusal as one sentence, never as errors tied to fields).
 *
 * Reference: docs/coraflow-native/api-v1/fsms.md in the portal, and FsmsController (a_report, export, a_settings_get,
 * a_settings_save, a_access_list, a_access_save).
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// Words of the server that the app knows
// ---------------------------------------------------------------------------------------------------------

/** The sections of `settings_save` (the website's `switch`). */
export const SETTINGS_SECTIONS = ['outlet', 'unit', 'check_item', 'staff', 'limits', 'times'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** How often a cleaning area is done. */
export const CHECK_FREQUENCIES = ['D', 'W', 'M'] as const;
export type CheckFrequency = (typeof CHECK_FREQUENCIES)[number];

export const FREQUENCY_LABELS: Record<CheckFrequency, string> = { D: 'Daily', W: 'Weekly', M: 'Monthly' };

/** The role a person holds inside food safety. */
export type AccessRole = 'admin' | 'user';

/** The range the server takes a limit in. */
export const LIMIT_MIN = -60;
export const LIMIT_MAX = 1000;

// ---------------------------------------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------------------------------------

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const id = z.coerce.number().int();
const count = z.coerce.number().catch(0);
/** A tick that arrives as true, 1 or "1" (the query builder gives 0 and 1). A missing tick is "no". */
const tick = z
  .union([z.boolean(), z.number(), z.string()])
  .catch(false)
  .transform((value) => value === true || value === 1 || value === '1');
const stringList = z.array(z.string()).catch([]);

/** PHP writes an empty array where a map belongs: `[]` is read as `{}`. */
function emptyListIsMap(value: unknown): unknown {
  return Array.isArray(value) && value.length === 0 ? {} : value;
}

/** A list that must be a list: a row that does not fit is dropped, an answer without the list is not one. */
function strictList<T>(schema: z.ZodType<T>) {
  return z.array(z.unknown()).transform((rows) => {
    const kept: T[] = [];
    for (const row of rows) {
      const parsed = schema.safeParse(row);
      if (parsed.success) kept.push(parsed.data);
    }
    return kept;
  });
}

/** A list that reads as empty when the answer does not have it (a report with nothing of a kind). */
function lenientList<T>(schema: z.ZodType<T>) {
  return strictList(schema).catch([]);
}

// ---------------------------------------------------------------------------------------------------------
// Sentences of the server, for the forms
// ---------------------------------------------------------------------------------------------------------

export const OUTLET_NAME_REQUIRED = 'Outlet name is required';
export const ORDER_WHOLE_NUMBER = 'Order must be a whole number';
export const EQUIPMENT_NAME_REQUIRED = 'Equipment name is required';
export const CHOOSE_EQUIPMENT_KIND = 'Choose the kind of equipment';
export const CHOOSE_OUTLET = 'Choose an outlet';
export const AREA_NAME_REQUIRED = 'Area name is required';
export const CHOOSE_FREQUENCY = 'Choose daily, weekly or monthly';
export const NAME_REQUIRED = 'Name is required';

/** `FsmsController::times()` and `FsmsService::validTime()`: a time of day written `HH:MM`, 24 hours. */
export function isValidClock(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** The times of a text field, separated by commas or spaces, as the website splits them. Empty pieces are dropped. */
export function parseClockList(textValue: string): string[] {
  return textValue.split(/[\s,]+/).filter((token) => token !== '');
}

/** The first time of a text field that the server would refuse, or null when it would take them all. */
export function refusedClock(textValue: string): string | null {
  for (const token of parseClockList(textValue)) {
    if (!isValidClock(token)) return token;
  }
  return null;
}

export const notATime = (time: string): string => `${time} is not a time like 06:00`;
export const startNotATime = (label: string): string => `${label} start must be a time like 06:30`;
export const oneTimeAtLeast = (label: string): string => `${label}: give at least one time`;
export const limitNotANumber = (group: string, key: string): string => `${group} / ${key} must be a number`;

const LIMIT_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** The number a limit field holds, or null when the server would refuse it (not a number, or outside the range). */
export function limitNumber(textValue: string): number | null {
  const trimmed = textValue.trim();
  if (!LIMIT_TEXT.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= LIMIT_MIN && value <= LIMIT_MAX ? value : null;
}

export function isLimitText(textValue: string): boolean {
  return limitNumber(textValue) !== null;
}

// ---------------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------------

/** Limits by group and key: `{ chiller: { target: 4, op_limit: 8 } }`. */
export type Limits = Record<string, Record<string, number>>;

const settingsOutletSchema = z.object({
  id,
  name: text,
  sort_order: count,
  is_active: tick,
  /** The outlet-level form keys switched on for the outlet. */
  forms: stringList,
  /** The services the outlet runs. */
  services: stringList,
});
export type SettingsOutlet = z.infer<typeof settingsOutletSchema>;

const settingsUnitSchema = z.object({
  id,
  outlet_id: id,
  name: text,
  /** A key of the bootstrap's `unit_types`. */
  type: text,
  has_display: tick,
  /** Empty: the form's own check times are used. */
  check_times: stringList,
  is_active: tick,
});
export type SettingsUnit = z.infer<typeof settingsUnitSchema>;

const checkItemSchema = z.object({
  id,
  outlet_id: id,
  name: text,
  frequency: z.string().catch('D'),
  sort_order: count,
  is_active: tick,
});
export type CheckItem = z.infer<typeof checkItemSchema>;

const rosterMemberSchema = z.object({ id, outlet_id: id, name: text, is_active: tick });
export type RosterMember = z.infer<typeof rosterMemberSchema>;

/** The number of a limit as the server sends it (a number, or the text of a field it stored); anything else is left out. */
function limitValueOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') return Number.isFinite(Number(value)) ? Number(value) : null;
  return null;
}

/** Limits by group and key. A limit that is not a number is left out; a missing group is an empty one. */
const limitsSchema = z
  .preprocess(emptyListIsMap, z.record(z.string(), z.unknown()))
  .transform((groups) => {
    const out: Limits = {};
    for (const [group, raw] of Object.entries(groups)) {
      const clean: Record<string, number> = {};
      // PHP's empty array (`[]`) stands where an empty group belongs.
      const values: Record<string, unknown> = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
      for (const [key, value] of Object.entries(values)) {
        const number = limitValueOf(value);
        if (number !== null) clean[key] = number;
      }
      out[group] = clean;
    }
    return out;
  });
const clockMapSchema = z.preprocess(emptyListIsMap, z.record(z.string(), z.string()));
const formTimesSchema = z.preprocess(emptyListIsMap, z.record(z.string(), stringList));

const settingsSchema = z.object({
  outlets: strictList(settingsOutletSchema),
  units: strictList(settingsUnitSchema),
  check_items: strictList(checkItemSchema),
  staff: strictList(rosterMemberSchema),
  limits: limitsSchema,
  limit_defaults: limitsSchema,
  /** `{ breakfast: "06:30", lunch: "12:00", dinner: "18:30" }`. */
  service_times: clockMapSchema,
  /** The check times of every timed record form, by form key. */
  form_times: formTimesSchema,
});

export interface FsmsSettings {
  outlets: SettingsOutlet[];
  units: SettingsUnit[];
  check_items: CheckItem[];
  /** The hygiene roster: the kitchen team members (not portal users). */
  staff: RosterMember[];
  /** The limits in force. */
  limits: Limits;
  limit_defaults: Limits;
  service_times: Record<string, string>;
  form_times: Record<string, string[]>;
}

/** The answer of `settings_get`, or null when it is not one. */
export function parseSettings(raw: unknown): FsmsSettings | null {
  const parsed = settingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------------------------------------

const reportTileSchema = z.object({
  /** A tile key (`temp_log:u7`): what the month sheet takes. */
  key: z.string().min(1),
  title: text,
  subtitle: text,
  ref: text,
  form: z.string().min(1),
  expected: count,
  done: count,
  missed: count,
  deviations: count,
  late: count,
  /** A form kept as needed has no schedule, so it has no completion. */
  as_needed: tick,
});
export type FsmsReportTile = z.infer<typeof reportTileSchema>;

const missedCheckSchema = z.object({
  date: text,
  title: text,
  subtitle: text,
  check: text,
  /** A clock time, or null when the check was due by the end of a day, week or month. */
  due: optionalText,
  /** Missed, but the day is not over: it can still be done. */
  still_open: tick,
  cadence: text,
});
export type FsmsMissedCheck = z.infer<typeof missedCheckSchema>;

const reportDeviationSchema = z.object({
  date: text,
  title: text,
  subtitle: text,
  ref: text,
  /** The reading in one line. */
  summary: text,
  time: optionalText,
  corrective: optionalText,
  by: text,
});
export type FsmsReportDeviation = z.infer<typeof reportDeviationSchema>;

const reportPersonSchema = z.object({ id, name: text, entries: count, late: count, deviations: count });
export type FsmsReportPerson = z.infer<typeof reportPersonSchema>;

const reportTotalsSchema = z.object({
  expected: count,
  done: count,
  missed: count,
  deviations: count,
  late: count,
  done_on_schedule: count,
  /** A percentage, or null when nothing was expected. */
  completion: z.number().nullable().catch(null),
  entries: count,
  records: count,
  verified: count,
});
export type FsmsReportTotals = z.infer<typeof reportTotalsSchema>;

const reportSchema = z.object({
  /** The month's name, as the website writes it (`November 2026`). */
  month: text,
  /** The last day that was counted. */
  to: text,
  per: lenientList(reportTileSchema),
  missed: lenientList(missedCheckSchema),
  deviations: lenientList(reportDeviationSchema),
  people: lenientList(reportPersonSchema),
  totals: reportTotalsSchema,
});
export type FsmsReport = z.infer<typeof reportSchema>;

/** The answer of the `report` read (`{ report }`), or null when it is not one. */
export function parseReport(raw: unknown): FsmsReport | null {
  const parsed = z.object({ report: reportSchema }).safeParse(raw);
  return parsed.success ? parsed.data.report : null;
}

// ---------------------------------------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------------------------------------

const accessPersonSchema = z.object({
  /** `users.id`: what `access_save` takes. */
  id,
  name: text,
  /** The staff ID, as the people at the resort know it. */
  employee_no: optionalText,
  department: optionalText,
  position: optionalText,
  status: optionalText,
  /** A portal Admin or Super Admin: an FSMS admin whatever the FSMS role says. */
  portal_admin: tick,
  /** False for a person on the list who cannot open food safety yet. */
  has_access: tick,
  fsms_role: optionalText,
  can_verify: tick,
  /** The form keys the person fills in. */
  forms: stringList,
  /** The outlet ids the person works in; empty means every outlet. */
  outlets: strictList(id).catch([]),
});
export type AccessPerson = z.infer<typeof accessPersonSchema>;

/** The answer of the `access_list` read (`{ people }`), or null when it is not one. */
export function parseAccess(raw: unknown): AccessPerson[] | null {
  const parsed = z.object({ people: strictList(accessPersonSchema) }).safeParse(raw);
  return parsed.success ? parsed.data.people : null;
}

// ---------------------------------------------------------------------------------------------------------
// The forms of the settings screens
// ---------------------------------------------------------------------------------------------------------

const outletIdField = z.number().int().positive(CHOOSE_OUTLET);
const nameField = (sentence: string) => z.string().trim().min(1, sentence);

/** Adding an outlet: a name is all the website asks for. */
export const outletFormSchema = z.object({
  name: nameField(OUTLET_NAME_REQUIRED),
  /** The order the outlet is listed in; empty is 0. */
  order: z.string().refine((value) => /^-?\d{1,6}$/.test(value === '' ? '0' : value.trim()), ORDER_WHOLE_NUMBER),
});
export type OutletFormValues = z.infer<typeof outletFormSchema>;

/** A piece of equipment. `times` is the text of the check times field. */
export const unitFormSchema = z.object({
  outlet_id: outletIdField,
  name: nameField(EQUIPMENT_NAME_REQUIRED),
  type: nameField(CHOOSE_EQUIPMENT_KIND),
  display: z.boolean(),
  times: z.string().superRefine((value, ctx) => {
    const refused = refusedClock(value);
    if (refused !== null) ctx.addIssue({ code: 'custom', message: notATime(refused) });
  }),
  active: z.boolean(),
});
export type UnitFormValues = z.infer<typeof unitFormSchema>;

/** A cleaning area of the checklist. */
export const areaFormSchema = z.object({
  outlet_id: outletIdField,
  name: nameField(AREA_NAME_REQUIRED),
  frequency: z.string().refine((value) => (CHECK_FREQUENCIES as readonly string[]).includes(value), CHOOSE_FREQUENCY),
});
export type AreaFormValues = z.infer<typeof areaFormSchema>;

/** A team member of the hygiene roster. */
export const rosterFormSchema = z.object({ outlet_id: outletIdField, name: nameField(NAME_REQUIRED) });
export type RosterFormValues = z.infer<typeof rosterFormSchema>;

/** One limit field: `field` is the name the form knows it by (a colon, which is not a path to react-hook-form). */
export interface LimitField {
  field: string;
  group: string;
  key: string;
  /** "Target", "Minimum". */
  label: string;
  /** "°C", "%", "days", or empty. */
  unit: string;
  /** The limit in force. */
  value: number;
  /** What the FSMS record forms say. */
  defaultValue: number;
}

export const limitField = (group: string, key: string): string => `${group}:${key}`;

/** The limits as text fields: each one a number from -60 to 1000, refused with the server's sentence. */
export type LimitsFormValues = Record<string, string>;

export function limitsFormSchema(rows: readonly LimitField[]): z.ZodType<LimitsFormValues, LimitsFormValues> {
  const shape: Record<string, z.ZodString> = {};
  for (const row of rows) {
    shape[row.field] = z.string().refine(isLimitText, limitNotANumber(row.group, row.key));
  }
  // One text field per row: the object built from the rows holds exactly the values of the form.
  return z.object(shape) as unknown as z.ZodType<LimitsFormValues, LimitsFormValues>;
}

export interface NamedField {
  key: string;
  label: string;
}

/** The times screen: each service start is a time, each timed record form has at least one time, all of them times. */
export type TimesFormValues = Record<string, string>;

export function timesFormSchema(services: readonly NamedField[], forms: readonly NamedField[]): z.ZodType<TimesFormValues, TimesFormValues> {
  const shape: Record<string, z.ZodString> = {};
  for (const service of services) {
    shape[service.key] = z.string().trim().refine(isValidClock, startNotATime(service.label));
  }
  for (const form of forms) {
    shape[form.key] = z.string().superRefine((value, ctx) => {
      const refused = refusedClock(value);
      if (refused !== null) {
        ctx.addIssue({ code: 'custom', message: notATime(refused) });
        return;
      }
      if (parseClockList(value).length === 0) ctx.addIssue({ code: 'custom', message: oneTimeAtLeast(form.label) });
    });
  }
  return z.object(shape) as unknown as z.ZodType<TimesFormValues, TimesFormValues>;
}
