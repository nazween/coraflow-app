/**
 * What the food safety endpoints answer, checked with zod before a screen sees it (plan section 6 of wave-C.md, and
 * `docs/coraflow-native/api-v1/fsms.md` in the portal).
 *
 * The gateway is a pass-through of the website's dispatcher: key names are the website's own (snake_case), dates are `Y-m-d`,
 * times `HH:MM`, and PHP's empty list `[]` stands where an empty object would (a form with no schedule, an entry with no
 * values). Answers are read tolerantly: a tile or a line the app cannot make sense of is left out instead of failing the whole
 * board, an unknown status or field kind is kept as the server sent it, and a missing flag is "no".
 *
 * This file is the CORE of the module. The reports, settings and access screens (C-APP-FSMS-02) import it and never edit it:
 * their own answers (`report`, `settings_get`, `access_list`) are read by the schemas of their own folder.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// Words of the server that the app knows
// ---------------------------------------------------------------------------------------------------------

/** The kinds of field `FsmsForms` defines. A kind that is not in this list is drawn as a plain text field. */
export const FIELD_KINDS = ['time', 'number', 'text', 'select', 'bool', 'date', 'checklist', 'staff'] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];

/** The flag of a reading. */
export const FLAGS = ['ok', 'warning', 'deviation'] as const;
export type Flag = (typeof FLAGS)[number];

/** The status of one expected check, and the state of a whole tile (the worst of its checks and flags). */
export const SLOT_STATUSES = ['ok', 'warning', 'deviation', 'due', 'overdue', 'missed', 'upcoming'] as const;
export const TILE_STATES = ['overdue', 'due', 'deviation', 'warning', 'ok', 'missed', 'upcoming', 'none'] as const;

/** The status of a record. */
export const RECORD_STATUSES = ['open', 'submitted', 'verified', 'rejected'] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

/** What the history of a record can say. */
export const HISTORY_ACTIONS = [
  'created',
  'entry_added',
  'entry_updated',
  'entry_deleted',
  'submitted',
  'rejected',
  'verified',
  'reopened',
] as const;

// ---------------------------------------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------------------------------------

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);
const id = z.coerce.number().int();
const optionalId = z.coerce.number().int().nullable().catch(null);

/** PHP writes an empty array where a map belongs: `[]` is read as `{}`. */
function emptyListIsMap(value: unknown): unknown {
  return Array.isArray(value) && value.length === 0 ? {} : value;
}

/** A list in which a row that does not fit is dropped instead of failing the answer. */
function lenientList<T>(schema: z.ZodType<T>) {
  return z
    .array(z.unknown())
    .catch([])
    .transform((rows) => {
      const kept: T[] = [];
      for (const row of rows) {
        const parsed = schema.safeParse(row);
        if (parsed.success) kept.push(parsed.data);
      }
      return kept;
    });
}

const labelMap = z.preprocess(emptyListIsMap, z.record(z.string(), z.string())).catch({} as Record<string, string>);

// ---------------------------------------------------------------------------------------------------------
// Form definitions
// ---------------------------------------------------------------------------------------------------------

const fieldSchema = z.object({
  name: z.string().min(1),
  label: text,
  /** One of FIELD_KINDS, or a kind the app does not know (drawn as text). */
  type: z.string().catch('text'),
  unit: z.string().optional().catch(undefined),
  step: z.coerce.number().optional().catch(undefined),
  required: flag,
  /** `later`: may be left empty and filled in afterwards (an edit that only fills it needs no reason). */
  fill: z.string().optional().catch(undefined),
  /** `has_display` or `no_display`: a dishwasher field that applies only to a machine with or without a display. */
  when: z.string().optional().catch(undefined),
  help: z.string().optional().catch(undefined),
  /** The time field may be filled with the current time. */
  now: z.boolean().optional().catch(undefined),
  /** A select's value to label map. */
  options: z.preprocess(emptyListIsMap, z.record(z.string(), z.string())).optional().catch(undefined),
});
export type FieldDef = z.infer<typeof fieldSchema>;

const scheduleSchema = z
  .object({
    times: z.array(z.string()).optional().catch(undefined),
    /** A number, or the word `roster` (one check per active team member). */
    count: z.union([z.number(), z.string()]).optional().catch(undefined),
  })
  .catch({});
export type Schedule = z.infer<typeof scheduleSchema>;

const formSchema = z.object({
  type: z.string().min(1),
  label: text,
  short: text,
  ref: text,
  group: text,
  icon: text,
  /** `unit` (one tile per piece of equipment) or `outlet`. */
  scope: z.string().catch('outlet'),
  unit_types: z.array(z.string()).catch([]),
  /** `day`, `service`, `week` or `month`. */
  cadence: z.string().catch('day'),
  schedule: scheduleSchema,
  slot_labels: z.array(z.string()).catch([]),
  time_field: optionalText,
  fields: lenientList(fieldSchema),
  summary: z.array(z.string()).catch([]),
  rule: text,
});
export type FormDef = z.infer<typeof formSchema>;

// ---------------------------------------------------------------------------------------------------------
// Entries, tiles, records
// ---------------------------------------------------------------------------------------------------------

/** A value of an entry as the server stores it: text, a number, a tick, or the ids of a checklist. */
export type EntryValue = string | number | boolean | number[] | null;

const entrySchema = z.object({
  id,
  data: z.preprocess(emptyListIsMap, z.record(z.string(), z.unknown())).catch({} as Record<string, unknown>),
  flag: z.string().catch('ok'),
  corrective_action: optionalText,
  check_time: optionalText,
  is_late: flag,
  by: text,
  by_id: id.catch(0),
  entered_at: text,
  entered_on: text,
  edited: flag,
  edited_by: optionalText,
  summary: text,
});
export type FsmsEntry = z.infer<typeof entrySchema>;

const slotSchema = z.object({
  label: text,
  time: optionalText,
  member: optionalId,
  /** `ok`, `warning`, `deviation` once done, else `due`, `overdue`, `missed` or `upcoming`. */
  status: z.string().catch('upcoming'),
  entry_id: optionalId,
});
export type FsmsSlot = z.infer<typeof slotSchema>;

const tileRecordSchema = z.object({
  id,
  status: z.string().catch('open'),
  verified_by: optionalText,
  verified_at: optionalText,
  submitted_by: optionalText,
  reject_reason: optionalText,
});
export type TileRecord = z.infer<typeof tileRecordSchema>;

const tileSchema = z.object({
  /** `<form>:u<unit id>`, `<form>:s<service>` or the form key. It is what `sheet` takes as `tile`. */
  key: z.string().min(1),
  form: z.string().min(1),
  title: text,
  subtitle: text,
  group: text,
  icon: text,
  ref: text,
  cadence: z.string().catch('day'),
  unit_id: optionalId,
  unit_type: optionalText,
  has_display: z.boolean().nullable().catch(null),
  service: optionalText,
  /** The period's own date: the Monday of a weekly form, the 1st of a monthly one. */
  date: text,
  period_end: text,
  record: tileRecordSchema.nullable().catch(null),
  slots: lenientList(slotSchema),
  entries: lenientList(entrySchema),
  state: z.string().catch('none'),
  as_needed: flag,
  can_enter: flag,
});
export type FsmsTile = z.infer<typeof tileSchema>;

const checklistItemSchema = z.object({
  id,
  name: text,
  /** `D`, `W` or `M`. */
  frequency: z.string().catch('D'),
  due: z.boolean().catch(true),
});
export type ChecklistItem = z.infer<typeof checklistItemSchema>;

const staffSchema = z.object({ id, name: text });
export type StaffMember = z.infer<typeof staffSchema>;

const outletSchema = z.object({ id, name: text });
export type Outlet = z.infer<typeof outletSchema>;

const serviceTimesSchema = z
  .preprocess(emptyListIsMap, z.record(z.string(), z.string()))
  .catch({} as Record<string, string>);

// ---------------------------------------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------------------------------------

const bootstrapSchema = z.object({
  me: z.object({
    id: id.catch(0),
    name: text,
    is_admin: flag,
    can_verify: flag,
    /** The form keys the person may fill in (every form for an FSMS admin). */
    forms: z.array(z.string()).catch([]),
    /** The outlet ids the person works in, or null for every outlet. */
    outlets: z.array(id).nullable().catch(null),
  }),
  outlets: lenientList(outletSchema),
  /** Every form, keyed by form key. */
  forms: z.preprocess(emptyListIsMap, z.record(z.string(), z.unknown())).catch({} as Record<string, unknown>),
  unit_types: labelMap,
  services: labelMap,
  today: text,
});

export interface FsmsMe {
  id: number;
  name: string;
  is_admin: boolean;
  can_verify: boolean;
  forms: string[];
  outlets: number[] | null;
}

export interface FsmsBootstrap {
  me: FsmsMe;
  outlets: Outlet[];
  forms: Record<string, FormDef>;
  unit_types: Record<string, string>;
  services: Record<string, string>;
  today: string;
}

/** The answer of `GET /fsms/bootstrap`, or null when it is not one. A form definition that does not parse is left out. */
export function parseBootstrap(raw: unknown): FsmsBootstrap | null {
  const parsed = bootstrapSchema.safeParse(raw);
  if (!parsed.success) return null;
  const forms: Record<string, FormDef> = {};
  for (const [key, value] of Object.entries(parsed.data.forms)) {
    const form = formSchema.safeParse(value && typeof value === 'object' ? { type: key, ...(value as object) } : value);
    if (form.success) forms[key] = form.data;
  }
  return { ...parsed.data, forms };
}

const boardSchema = z.object({
  date: text,
  today: text,
  /** The resort's clock, `HH:MM`. */
  now: text,
  tiles: lenientList(tileSchema),
  checklist: lenientList(checklistItemSchema),
  staff: lenientList(staffSchema),
  service_times: serviceTimesSchema,
});
export type FsmsBoard = z.infer<typeof boardSchema>;

/** The answer of the `board` read, or null when it is not one. */
export function parseBoard(raw: unknown): FsmsBoard | null {
  const parsed = boardSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const historySchema = z.object({
  action: z.string().catch(''),
  by: text,
  /** The website's display text, `22 Nov 10:40`. */
  at: text,
  entry_id: optionalId,
  /** Ready-to-show sentences. */
  lines: z.array(z.string()).catch([]),
});
export type HistoryItem = z.infer<typeof historySchema>;

const recordSchema = z.object({
  id,
  status: z.string().catch('open'),
  form: text,
  date: text,
  service: optionalText,
  unit: optionalText,
  outlet: text,
  verified_by: optionalText,
  verified_at: optionalText,
  submitted_by: optionalText,
  reject_reason: optionalText,
});
export type FsmsRecord = z.infer<typeof recordSchema>;

const recordAnswerSchema = z.object({
  record: recordSchema,
  entries: lenientList(entrySchema),
  history: lenientList(historySchema),
  can_verify: flag,
  can_reopen: flag,
  can_submit: flag,
});
export type FsmsRecordAnswer = z.infer<typeof recordAnswerSchema>;

/** The answer of the `record` read, or null when it is not one. */
export function parseRecord(raw: unknown): FsmsRecordAnswer | null {
  const parsed = recordAnswerSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const dayLogRowSchema = entrySchema.extend({
  record_id: id,
  title: text,
  subtitle: text,
  ref: text,
  sort: text,
});
export type DayLogRow = z.infer<typeof dayLogRowSchema>;

const dayLogSchema = z.object({ rows: lenientList(dayLogRowSchema) });
export type FsmsDayLog = z.infer<typeof dayLogSchema>;

/** The answer of the `day_log` read, or null when it is not one. */
export function parseDayLog(raw: unknown): FsmsDayLog | null {
  const parsed = dayLogSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const sheetRowSchema = z.object({
  date: text,
  day: z.coerce.number().catch(0),
  slots: lenientList(slotSchema),
  entries: lenientList(entrySchema),
  record: tileRecordSchema.nullable().catch(null),
  future: flag,
});
export type SheetRow = z.infer<typeof sheetRowSchema>;

const sheetSchema = z.object({
  sheet: z.object({
    title: text,
    fields: lenientList(fieldSchema),
    outlet: text,
    /** The month's name, `November 2026`. */
    month: text,
    rows: lenientList(sheetRowSchema),
    slot_labels: z.array(z.string()).catch([]),
    slot_times: z.array(z.string().nullable()).catch([]),
  }),
});
export type FsmsSheet = z.infer<typeof sheetSchema>['sheet'];

/** The answer of the `sheet` read, or null when it is not one. */
export function parseSheet(raw: unknown): FsmsSheet | null {
  const parsed = sheetSchema.safeParse(raw);
  return parsed.success ? parsed.data.sheet : null;
}

const evaluationSchema = z.object({
  flag: z.string().catch('ok'),
  messages: z.array(z.string()).catch([]),
  /** A sentence when the form cannot be saved as it stands, else null. */
  blocking: optionalText,
});
export type Evaluation = z.infer<typeof evaluationSchema>;

/** The answer of the `evaluate` read, or null when it is not one. */
export function parseEvaluation(raw: unknown): Evaluation | null {
  const parsed = evaluationSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const saveResultSchema = z.object({
  entry_id: optionalId,
  record_id: optionalId,
  flag: z.string().catch('ok'),
  messages: z.array(z.string()).catch([]),
  unchanged: flag,
});
export type SaveResult = z.infer<typeof saveResultSchema>;

/** The answer of `save_entry`, or null when it is not one. */
export function parseSaveResult(raw: unknown): SaveResult | null {
  const parsed = saveResultSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The two checks of a reason: the server wants three characters for a change, a deviation's corrective action four. */
export const REASON_MIN = 3;
export const CORRECTIVE_MIN = 4;
export const REASON_MAX = 300;

/** Whether `value` is one of the kinds the app draws itself. */
export function isFieldKind(value: unknown): value is FieldKind {
  return (FIELD_KINDS as readonly unknown[]).includes(value);
}
