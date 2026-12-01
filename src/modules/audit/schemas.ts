/**
 * What the audit gateway answers, checked with zod before a screen sees it (task C-APP-AUD-01). The shared entity schemas of the module
 * live here: the later audit tasks import them and add their own schemas in their own folders.
 *
 * The gateway is a pass-through (wave-C.md section 2.4): answers keep the website's key names, which are snake_case column names of the
 * `ca_*` tables, and its value shapes. Three things follow:
 *  - MySQL DECIMAL columns (`score`, `total_points`, `scoring_weight`, ...) arrive as numbers or as text ("85.50"); flag columns
 *    (`is_published`, `required`, `is_flagged`, ...) as 0 or 1. The readers below turn them into numbers and booleans.
 *  - Every schema is lenient about extra keys (`z.looseObject`: a key the app does not read is kept, not an error) and strict about the
 *    keys a screen uses: a row without its `id` is not a row, and is dropped from a list instead of failing the whole list.
 *  - A text, number or flag the app cannot read becomes the plainest value (an empty text, null, false) and never throws.
 *
 * Dates stay the website's texts ("Y-m-d H:i:s", "Y-m-d"); read them through `./dates` with the answer's `meta.tz`.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// Readers for loose values
// ---------------------------------------------------------------------------------------------------------

/** A number from a number or a numeric text; null for anything else (a missing value, "abc", NaN). */
export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** A whole number of at least 1 (a row id) from a number or a numeric text, or null. */
export function toId(value: unknown): number | null {
  const n = toNumber(value);
  return n !== null && Number.isInteger(n) && n >= 1 ? n : null;
}

/** A flag column: 1, "1", true and "true" are yes; everything else is no. */
export function toFlag(value: unknown): boolean {
  return value === 1 || value === true || value === '1' || value === 'true';
}

const num = z.unknown().optional().transform(toNumber);
const count = z.unknown().optional().transform((value) => toNumber(value) ?? 0);
const id = z.unknown().optional().transform(toId);
const flag = z.unknown().optional().transform(toFlag);
const text = z.unknown().optional().transform((value) => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value)));
const maybeText = z.unknown().optional().transform((value) => (typeof value === 'string' && value !== '' ? value : null));

/** A text of a known set, or the fallback for any other value (an unknown status shows as the plainest one). */
function oneOf<const T extends readonly string[]>(allowed: T, fallback: T[number]) {
  return z.unknown().optional().transform((value): T[number] => (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value : fallback));
}

// ---------------------------------------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------------------------------------

export const INSPECTION_STATUSES = ['in_progress', 'completed'] as const;
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number];

export const VILLA_SELECTIONS = ['BV', 'LV', 'BOTH'] as const;
export type VillaSelection = (typeof VILLA_SELECTIONS)[number];

export const ACTION_STATUSES = ['open', 'in_progress', 'on_hold', 'completed'] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** The question types of the template builder (audit.md note 6). `section_header` and `instruction` have no answer. */
export const QUESTION_TYPES = [
  'yes_no_na',
  'text',
  'number',
  'date',
  'datetime',
  'checkbox',
  'checkbox_timed',
  'dropdown',
  'slider',
  'photo',
  'signature',
  'snagging',
  'snagging_choice',
  'section_header',
  'instruction',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** The template the website treats as the villa snagging walk: it asks which villa(s) before it starts. */
export const SNAGGING_TEMPLATE_NAME = 'Snagging';

// ---------------------------------------------------------------------------------------------------------
// Inspections
// ---------------------------------------------------------------------------------------------------------

const inspectionShape = {
  id,
  template_id: id,
  template_version: num,
  title: text,
  inspector_id: id,
  inspector_name: maybeText,
  location_id: id,
  location_name: maybeText,
  template_name: maybeText,
  villa_selection: z.unknown().optional().transform((value): VillaSelection | null => (typeof value === 'string' && (VILLA_SELECTIONS as readonly string[]).includes(value) ? (value as VillaSelection) : null)),
  status: oneOf(INSPECTION_STATUSES, 'in_progress'),
  score: num,
  total_points: num,
  earned_points: num,
  started_at: maybeText,
  completed_at: maybeText,
  duration_seconds: num,
  notes: maybeText,
  snagging_item_count: num,
};

const inspectionSummarySchema = z.looseObject(inspectionShape);

/** One inspection of a list (dashboard, get_inspections): the row with its template, inspector and location names. */
export type InspectionSummary = z.output<typeof inspectionSummarySchema> & { id: number };

/** One inspection of a list, or null when the row is not one (no id). */
export function parseInspectionSummary(raw: unknown): InspectionSummary | null {
  const parsed = inspectionSummarySchema.safeParse(raw);
  return parsed.success && parsed.data.id !== null ? (parsed.data as InspectionSummary) : null;
}

/** The inspections of a list answer; a row that is not one is dropped. */
export function parseInspectionSummaries(raw: unknown): InspectionSummary[] {
  if (!Array.isArray(raw)) return [];
  const rows: InspectionSummary[] = [];
  for (const item of raw) {
    const row = parseInspectionSummary(item);
    if (row) rows.push(row);
  }
  return rows;
}

const photoSchema = z.looseObject({
  id,
  answer_id: id,
  inspection_id: id,
  question_id: id,
  file_path: text,
  caption: maybeText,
  created_at: maybeText,
});

const answerSchema = z.looseObject({
  id,
  inspection_id: id,
  question_id: id,
  section_id: id,
  answer_value: z.unknown().optional().transform((value) => (typeof value === 'string' ? value : null)),
  score: num,
  is_flagged: flag,
  notes: maybeText,
  created_at: maybeText,
});

/** `options_json` and `logic_json` are decoded JSON (an object, or null). An empty object arrives as `[]` (audit.md, The answer). */
const looseJson = z.unknown().optional().transform((value): Record<string, unknown> | null => {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.length === 0 ? null : { items: value };
  return typeof value === 'object' ? (value as Record<string, unknown>) : null;
});

const questionSchema = z.looseObject({
  id,
  section_id: id,
  type: text,
  label: text,
  required: flag,
  scoring_weight: num,
  auto_fail: flag,
  logic_json: looseJson,
  options_json: looseJson,
  sort_order: count,
  answer: z.unknown().optional().transform((value) => {
    const parsed = answerSchema.safeParse(value);
    return parsed.success && value !== null ? parsed.data : null;
  }),
  answer_value: z.unknown().optional().transform((value) => (typeof value === 'string' ? value : null)),
  answer_score: num,
  answer_notes: maybeText,
  is_flagged: flag,
  photos: z.unknown().optional().transform((value) => listOf(value, photoSchema)),
});

const sectionSchema = z.looseObject({
  id,
  template_id: id,
  name: text,
  sort_order: count,
  repeat_enabled: flag,
  questions: z.unknown().optional().transform((value) => listOf(value, questionSchema)),
});

const signatureSchema = z.looseObject({
  id,
  inspection_id: id,
  signer_name: maybeText,
  signer_role: maybeText,
  file_path: text,
  signed_at: maybeText,
});

const linkedActionSchema = z.looseObject({
  id,
  answer_id: id,
  title: text,
  status: oneOf(ACTION_STATUSES, 'open'),
  priority: oneOf(PRIORITIES, 'medium'),
  assigned_to: id,
});

const inspectionSchema = z.looseObject({
  ...inspectionShape,
  latitude: num,
  longitude: num,
  sections: z.unknown().optional().transform((value) => listOf(value, sectionSchema)),
  signatures: z.unknown().optional().transform((value) => listOf(value, signatureSchema)),
  actions: z.unknown().optional().transform((value) => listOf(value, linkedActionSchema)),
  template_question_count: count,
  stale_answer_count: count,
});

/** The rows of a list that read as `schema`, in order; a row without an id is not a row. */
function listOf<S extends z.ZodType<{ id: number | null }>>(raw: unknown, schema: S): z.output<S>[] {
  if (!Array.isArray(raw)) return [];
  const rows: z.output<S>[] = [];
  for (const item of raw) {
    const parsed = schema.safeParse(item);
    if (parsed.success && parsed.data.id !== null) rows.push(parsed.data);
  }
  return rows;
}

export type InspectionPhoto = z.output<typeof photoSchema> & { id: number };
export type InspectionAnswer = z.output<typeof answerSchema>;
export type InspectionQuestion = z.output<typeof questionSchema> & { id: number };
export type InspectionSection = z.output<typeof sectionSchema> & { id: number };
export type InspectionSignature = z.output<typeof signatureSchema> & { id: number };
export type LinkedAction = z.output<typeof linkedActionSchema> & { id: number };

/** An inspection with everything the runner and the report need (`data.inspection` of get_inspection, audit.md "get_inspection nesting"). */
export type Inspection = z.output<typeof inspectionSchema> & { id: number };

/** `data.inspection` of get_inspection, or null when it is not an inspection. */
export function parseInspection(raw: unknown): Inspection | null {
  const parsed = inspectionSchema.safeParse(raw);
  return parsed.success && parsed.data.id !== null ? (parsed.data as Inspection) : null;
}

// ---------------------------------------------------------------------------------------------------------
// Templates, actions, issues
// ---------------------------------------------------------------------------------------------------------

const templateSummarySchema = z.looseObject({
  id,
  name: text,
  description: maybeText,
  category: maybeText,
  icon_color: maybeText,
  created_by: id,
  creator_name: maybeText,
  is_published: flag,
  is_archived: flag,
  version: count,
  scoring_enabled: flag,
  auto_fail_enabled: flag,
  section_count: count,
  question_count: count,
  created_at: maybeText,
  updated_at: maybeText,
});

/** One template of get_templates: the row with its creator and its section and question counts. */
export type TemplateSummary = z.output<typeof templateSummarySchema> & { id: number };

export function parseTemplateSummary(raw: unknown): TemplateSummary | null {
  const parsed = templateSummarySchema.safeParse(raw);
  return parsed.success && parsed.data.id !== null ? (parsed.data as TemplateSummary) : null;
}

export function parseTemplateSummaries(raw: unknown): TemplateSummary[] {
  return listOf(raw, templateSummarySchema) as TemplateSummary[];
}

const actionSummarySchema = z.looseObject({
  id,
  inspection_id: id,
  answer_id: id,
  title: text,
  description: maybeText,
  priority: oneOf(PRIORITIES, 'medium'),
  status: oneOf(ACTION_STATUSES, 'open'),
  assigned_to: id,
  assigned_name: maybeText,
  due_date: maybeText,
  completed_at: maybeText,
  created_by: id,
  creator_name: maybeText,
  created_at: maybeText,
});

/** One corrective action of get_actions. `answer_id` is a question id (audit.md note 4). */
export type ActionSummary = z.output<typeof actionSummarySchema> & { id: number };

export function parseActionSummary(raw: unknown): ActionSummary | null {
  const parsed = actionSummarySchema.safeParse(raw);
  return parsed.success && parsed.data.id !== null ? (parsed.data as ActionSummary) : null;
}

export function parseActionSummaries(raw: unknown): ActionSummary[] {
  return listOf(raw, actionSummarySchema) as ActionSummary[];
}

const issueSummarySchema = z.looseObject({
  id,
  title: text,
  description: maybeText,
  category: maybeText,
  priority: oneOf(PRIORITIES, 'medium'),
  status: text,
  location_id: id,
  location_name: maybeText,
  reported_by: id,
  reporter_name: maybeText,
  assigned_to: id,
  assigned_name: maybeText,
  due_date: maybeText,
  created_at: maybeText,
  resolved_at: maybeText,
});

/** One issue of get_issues. `status` is the website's own word (`open`, `in_progress`, `resolved`, ...). */
export type IssueSummary = z.output<typeof issueSummarySchema> & { id: number };

export function parseIssueSummary(raw: unknown): IssueSummary | null {
  const parsed = issueSummarySchema.safeParse(raw);
  return parsed.success && parsed.data.id !== null ? (parsed.data as IssueSummary) : null;
}

export function parseIssueSummaries(raw: unknown): IssueSummary[] {
  return listOf(raw, issueSummarySchema) as IssueSummary[];
}

// ---------------------------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------------------------

const auditUserSchema = z.looseObject({
  id,
  /** The staff ID (`users.user_id`). */
  user_id: text,
  name: text,
  email: maybeText,
  department: maybeText,
  position: maybeText,
  role_name: maybeText,
  audit_role: maybeText,
  audit_management: flag,
  avatar: maybeText,
  status: maybeText,
  audit_role_label: maybeText,
});

/** A person with an audit role (get_users): `id` is `users.id`, which every audit write that names a person takes. */
export type AuditUser = z.output<typeof auditUserSchema> & { id: number };

export function parseAuditUsers(raw: unknown): AuditUser[] {
  return listOf(raw, auditUserSchema) as AuditUser[];
}

const auditEmployeeSchema = z.looseObject({ id, name: text, department: maybeText });

/** Anybody who is not Inactive (get_all_employees). The gateway sends no staff ID for them. */
export type AuditEmployee = z.output<typeof auditEmployeeSchema> & { id: number };

export function parseAuditEmployees(raw: unknown): AuditEmployee[] {
  return listOf(raw, auditEmployeeSchema) as AuditEmployee[];
}

// ---------------------------------------------------------------------------------------------------------
// The dashboard and what it holds
// ---------------------------------------------------------------------------------------------------------

const activitySchema = z.looseObject({
  id,
  user_id: id,
  user_name: maybeText,
  action: text,
  resource_type: maybeText,
  resource_id: id,
  created_at: maybeText,
});

/**
 * One row of the activity log. The `details_json` and `ip_address` columns are dropped from it: other staff members' addresses and log
 * details must never reach the query cache, which this module writes to disk. A screen that needs `details_json` reads it from the raw row.
 */
export type ActivityRow = z.output<typeof activitySchema> & { id: number };

/** The columns of an activity row that never leave the parser. */
const PRIVATE_ACTIVITY_KEYS = ['ip_address', 'details_json'] as const;

export function parseActivityRows(raw: unknown): ActivityRow[] {
  return (listOf(raw, activitySchema) as ActivityRow[]).map((row) => {
    const kept: Record<string, unknown> = { ...row };
    for (const key of PRIVATE_ACTIVITY_KEYS) delete kept[key];
    return kept as ActivityRow;
  });
}

/** The dashboard as a screen reads it. `recentByTemplate` keeps the family keys the server sends, in its order. */
export interface Dashboard {
  inspectionsThisMonth: number;
  /** The average score of the inspections completed this month, a percentage with one decimal; 0 when there are none. */
  avgScore: number;
  openActions: number;
  activeTemplates: number;
  recentInspections: InspectionSummary[];
  /** Template family key (`snagging`, `mod`, `minibar_checklist`, ...) to its recent inspections. */
  recentByTemplate: Record<string, InspectionSummary[]>;
  recentActivity: ActivityRow[];
}

/** `data` of dashboard_stats as a `Dashboard`; every number is 0 and every list empty for what is missing. */
export function parseDashboard(raw: unknown): Dashboard {
  const data = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const families: Record<string, InspectionSummary[]> = {};
  const byTemplate = data.recent_by_template;
  if (typeof byTemplate === 'object' && byTemplate !== null && !Array.isArray(byTemplate)) {
    for (const [key, rows] of Object.entries(byTemplate)) families[key] = parseInspectionSummaries(rows);
  }
  return {
    inspectionsThisMonth: toNumber(data.inspections_this_month) ?? 0,
    avgScore: toNumber(data.avg_score) ?? 0,
    openActions: toNumber(data.open_actions) ?? 0,
    activeTemplates: toNumber(data.active_templates) ?? 0,
    recentInspections: parseInspectionSummaries(data.recent_inspections),
    recentByTemplate: families,
    recentActivity: parseActivityRows(data.recent_activity),
  };
}

const upcomingSchema = z.looseObject({
  id,
  template_id: id,
  title: maybeText,
  frequency: maybeText,
  assigned_to: id,
  assigned_name: maybeText,
  location_id: id,
  location_name: maybeText,
  template_name: maybeText,
  next_due: maybeText,
  last_run: maybeText,
  is_active: flag,
});

/** A schedule that is due soon (get_upcoming_inspections). */
export type UpcomingInspection = z.output<typeof upcomingSchema> & { id: number };

export function parseUpcoming(raw: unknown): UpcomingInspection[] {
  return listOf(raw, upcomingSchema) as UpcomingInspection[];
}

const locationSchema = z.looseObject({
  id,
  name: text,
  parent_id: id,
  type: maybeText,
  sort_order: count,
  is_active: flag,
});

/** A place an inspection can be about (get_locations). */
export type AuditLocation = z.output<typeof locationSchema> & { id: number };

export function parseLocations(raw: unknown): AuditLocation[] {
  return listOf(raw, locationSchema) as AuditLocation[];
}

// ---------------------------------------------------------------------------------------------------------
// Search and answers of single writes
// ---------------------------------------------------------------------------------------------------------

export const SEARCH_KINDS = ['inspection', 'action', 'template'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** One hit of `search`: the website's `{type, title, subtitle, url}`. The `url` is an address on the website (audit.md note 11). */
export interface SearchResult {
  type: SearchKind;
  title: string;
  subtitle: string;
  url: string;
}

/** The hits of a search answer. A hit of a kind the app does not know, or with no title or address, is dropped. */
export function parseSearchResults(raw: unknown): SearchResult[] {
  if (!Array.isArray(raw)) return [];
  const hits: SearchResult[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Record<string, unknown>;
    const type = row.type;
    if (typeof type !== 'string' || !(SEARCH_KINDS as readonly string[]).includes(type)) continue;
    if (typeof row.title !== 'string' || row.title === '' || typeof row.url !== 'string' || row.url === '') continue;
    hits.push({ type: type as SearchKind, title: row.title, subtitle: typeof row.subtitle === 'string' ? row.subtitle : '', url: row.url });
  }
  return hits;
}

/**
 * The answer of create_inspection: `{id}` for a new inspection, or `{existing_id, title, started_at, message}` when this person already
 * has one of that template in progress (HTTP 200; audit.md note 3). Either way `inspectionId` is the one to open.
 */
export interface CreatedInspection {
  inspectionId: number;
  /** True when no new inspection was made: the person's own one in progress is opened. */
  existing: boolean;
  /** The server's sentence for an existing one ("You already have an active inspection for this template"). */
  message: string | null;
}

export function parseCreatedInspection(raw: unknown): CreatedInspection | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const data = raw as Record<string, unknown>;
  const fresh = toId(data.id);
  if (fresh !== null) return { inspectionId: fresh, existing: false, message: null };
  const existing = toId(data.existing_id);
  if (existing !== null) return { inspectionId: existing, existing: true, message: typeof data.message === 'string' && data.message !== '' ? data.message : null };
  return null;
}
