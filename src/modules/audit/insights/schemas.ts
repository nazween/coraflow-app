/**
 * Readers and write bodies for analytics, the activity log and settings (task C-APP-AUD-05).
 *
 * The gateway passes the website's JSON through (wave-C.md section 2.4). A secret key (its name contains key, secret,
 * token or password) is never kept: the gateway sends `<key>_set` instead, and a value that arrives anyway is dropped.
 * A save omits a secret the person did not type, and never sends a `<key>_set` marker back.
 */
import { parseActivityRows, parseAuditUsers, toId, toNumber, type ActivityRow, type AuditUser } from '../schemas';

const UNREADABLE = "We couldn't read that answer. Try again.";

/** The words that make a settings key a secret, the same list as the gateway. */
export const SECRET_NEEDLES = ['key', 'secret', 'token', 'password'] as const;

const MARKER = '_set';

/** The website's system form (`save_system_settings`). */
export const SYSTEM_KEYS = ['company_name', 'scoring_method'] as const;

/** Mail-server keys. The app does not edit them (AUD-80 to 82). */
export const MAIL_KEYS = ['smtp_host', 'smtp_port', 'smtp_encryption', 'smtp_username', 'smtp_password', 'from_name', 'from_email'] as const;

/** The four shared notification flags, as `ca_settings` stores them. */
export const NOTIF_SETTING_KEYS = ['notif_inspection_complete', 'notif_action_assigned', 'notif_action_overdue', 'notif_schedule_reminder'] as const;

/** The audit settings form: the keys the website stores that are not system, mail or notification flags. */
export const AUDIT_SETTING_KEYS = ['app_name', 'timezone', 'score_display', 'auto_fail_label', 'default_action_priority', 'action_due_days'] as const;

const HIDDEN_PLAIN = new Set<string>([...SYSTEM_KEYS, ...MAIL_KEYS, ...NOTIF_SETTING_KEYS]);

export const SCORE_DISPLAYS = ['percentage', 'points'] as const;
export const SCORING_METHODS = ['percentage', 'points'] as const;
export const ACTION_PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;

/** The website's analytics periods (`analytics.blade.php`). */
export const ANALYTICS_PERIODS = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
  { days: 365, label: 'This year' },
] as const;

/** The website's activity-log action filter, in the same order. */
export const ACTIVITY_ACTIONS = [
  { value: 'login', label: 'Login' },
  { value: 'logout', label: 'Logout' },
  { value: 'template_created', label: 'Template created' },
  { value: 'template_published', label: 'Template published' },
  { value: 'inspection_started', label: 'Inspection started' },
  { value: 'inspection_completed', label: 'Inspection completed' },
  { value: 'action_created', label: 'Action created' },
  { value: 'action_completed', label: 'Action completed' },
  { value: 'issue_reported', label: 'Issue reported' },
  { value: 'issue_resolved', label: 'Issue resolved' },
  { value: 'schedule_created', label: 'Schedule created' },
] as const;

/** Placeholders the website prints under an e-mail template body. */
export const EMAIL_PLACEHOLDERS = ['{inspection_title}', '{inspector_name}', '{location}', '{score}', '{date}', '{completed_at}'] as const;

/** How many activity rows one page holds (the website's dispatcher). */
export const ACTIVITY_PAGE_SIZE = 50;

export const NOTIFICATION_PREFS = [
  { name: 'inspection_complete', setting: 'notif_inspection_complete', label: 'Email when an inspection is completed' },
  { name: 'action_assigned', setting: 'notif_action_assigned', label: 'Email when an action is assigned to you' },
  { name: 'action_overdue', setting: 'notif_action_overdue', label: 'Email when an action becomes overdue' },
  { name: 'schedule_reminder', setting: 'notif_schedule_reminder', label: 'Send schedule reminders' },
] as const;

export type NotificationName = (typeof NOTIFICATION_PREFS)[number]['name'];
export type SettingsSectionId = 'locations' | 'audit' | 'system' | 'notifications' | 'users' | 'email';

export interface SettingsSection {
  id: SettingsSectionId;
  title: string;
  subtitle: string;
  /** False hides Save, Add, Rename and Delete. Users and roles are always read-only. */
  canWrite: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function listOf(data: unknown, name: string): unknown[] {
  const rows = asRecord(data)[name];
  return Array.isArray(rows) ? rows : [];
}

/** Whether a settings key names a secret. Wider than today's keys, matching the gateway. */
export function isSecretKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SECRET_NEEDLES.some((needle) => lower.includes(needle));
}

/** A `<key>_set` marker. The key that remains is the secret's name. */
export function isSecretMarker(key: string): boolean {
  return key.endsWith(MARKER) && isSecretKey(key);
}

export function secretBase(marker: string): string {
  return marker.slice(0, -MARKER.length);
}

/** A stored secret: anything but null or a blank string (the gateway's rule). */
export function isStoredSecret(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
}

/** A flag the website stores as 1, 0, true or "1". */
export function isOn(value: unknown): boolean {
  return value === 1 || value === true || value === '1' || value === 'true';
}

/** What the screen says for a secret. The value itself is never this text. */
export function secretStatus(set: boolean): 'Set' | 'Not set' {
  return set ? 'Set' : 'Not set';
}

// ---------------------------------------------------------------------------------------------------------
// Settings map
// ---------------------------------------------------------------------------------------------------------

export interface SettingsMap {
  /** Plain values, as text. A secret is never copied here. */
  values: Record<string, string>;
  /** Secret name to whether a value is stored. The value is not kept. */
  secrets: Record<string, boolean>;
}

/**
 * `data` of `get_settings` or `get_system_settings`. A raw secret is dropped, even when the gateway failed to mask it,
 * and a `<key>_set` marker wins over that raw value.
 */
export function parseSettings(data: unknown): SettingsMap {
  const settings = asRecord(asRecord(data).settings);
  const values: Record<string, string> = {};
  const leaked: Record<string, boolean> = {};
  const markers: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (isSecretMarker(key)) {
      markers[secretBase(key)] = isOn(value);
      continue;
    }
    if (isSecretKey(key)) {
      leaked[key] = isStoredSecret(value);
      continue;
    }
    values[key] = asText(value);
  }
  return { values, secrets: { ...leaked, ...markers } };
}

/** The plain keys the audit settings form shows: the known ones, then any other plain key that is not hidden. */
export function auditFormValues(map: SettingsMap): Record<string, string> {
  const values: Record<string, string> = {};
  for (const key of AUDIT_SETTING_KEYS) values[key] = map.values[key] ?? '';
  for (const [key, value] of Object.entries(map.values)) {
    if (!HIDDEN_PLAIN.has(key) && values[key] === undefined) values[key] = value;
  }
  return values;
}

/** Secrets the audit settings form may replace. Mail-server secrets stay on the website. */
export function visibleSecrets(map: SettingsMap): string[] {
  return Object.keys(map.secrets)
    .filter((key) => !(MAIL_KEYS as readonly string[]).includes(key))
    .sort();
}

/**
 * The body of `save_settings`. `values` are the plain fields the form is showing, including edits. A secret is included
 * only when `edits` holds a non-blank new value. Markers and blank secrets are omitted, so a stored secret stays, and
 * a secret is never copied out of the map the screen read.
 */
export function settingsPayload(values: Record<string, string>, edits: Record<string, string>): { settings: Record<string, string> } {
  const settings: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    if (isSecretKey(key) || isSecretMarker(key)) continue;
    settings[key] = value;
  }
  for (const [key, typed] of Object.entries(edits)) {
    if (!isSecretKey(key) || isSecretMarker(key)) continue;
    if (typeof typed === 'string' && typed.trim() !== '') settings[key] = typed;
  }
  return { settings };
}

/** The body of `save_system_settings`: the two fields of the website's system form, and nothing else. */
export function systemPayload(values: { company_name: string; scoring_method: string }): { company_name: string; scoring_method: string } {
  return { company_name: values.company_name, scoring_method: values.scoring_method };
}

/**
 * The four flags as the server reads them. A flag with no stored row is on: the legacy mailer sends while the row is
 * missing (`isNotifEnabled`), and the website's boxes start ticked. A stored '0' stays off.
 */
export function notificationPrefs(map: SettingsMap): Record<NotificationName, boolean> {
  const prefs = {} as Record<NotificationName, boolean>;
  for (const pref of NOTIFICATION_PREFS) {
    const stored: unknown = map.values[pref.setting];
    prefs[pref.name] = stored === undefined || stored === null ? true : isOn(stored);
  }
  return prefs;
}

/** All four flags, every time: a flag the body leaves out is stored as 0. */
export function notificationPayload(prefs: Record<NotificationName, boolean>): Record<NotificationName, 0 | 1> {
  return {
    inspection_complete: prefs.inspection_complete ? 1 : 0,
    action_assigned: prefs.action_assigned ? 1 : 0,
    action_overdue: prefs.action_overdue ? 1 : 0,
    schedule_reminder: prefs.schedule_reminder ? 1 : 0,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------------------------------------

export interface AnalyticsSummary {
  days: number;
  inspectionsCount: number;
  avgScore: number;
  openActions: number;
  openIssues: number;
  prevInspectionsCount: number;
  prevAvgScore: number;
  prevOpenActions: number;
  actionsByStatus: { open: number; inProgress: number; completed: number; overdue: number };
}

export interface ScorePoint {
  label: string;
  avgScore: number;
  count: number;
}

export interface PerformanceRow {
  name: string;
  avgScore: number;
  count: number;
}

export type SectionTrend = 'up' | 'down' | 'flat';

export interface SectionPerformance {
  name: string;
  count: number;
  currentScore: number | null;
  previousScore: number | null;
  trend: SectionTrend;
}

export interface FlaggedCounts {
  total: number;
  completed: number;
  open: number;
  inProgress: number;
  onHold: number;
  noAction: number;
}

export interface FlaggedItem {
  answerId: number | null;
  inspectionId: number | null;
  question: string;
  section: string;
  location: string | null;
  status: string;
  actionId: number | null;
  completedAt: string | null;
}

export interface FlaggedSummary {
  counts: FlaggedCounts;
  items: FlaggedItem[];
}

export interface MostUsedItem {
  label: string;
  total: number;
  /** Counts lined up with `MostUsed.dates`. */
  perDate: number[];
}

export interface MostUsed {
  skipped: boolean;
  templateName: string | null;
  totalInspections: number;
  maxCell: number;
  dates: string[];
  items: MostUsedItem[];
}

function countOf(value: unknown): number {
  return toNumber(value) ?? 0;
}

function scoreOf(value: unknown): number {
  return toNumber(value) ?? 0;
}

function labelOf(value: unknown, fallback: string): string {
  const text = asText(value).trim();
  return text === '' ? fallback : text;
}

/** `data` of `get_analytics_summary`. Missing numbers are 0. */
export function parseAnalyticsSummary(data: unknown): AnalyticsSummary {
  const row = asRecord(data);
  const actions = asRecord(row.actions_by_status);
  return {
    days: countOf(row.days) || 30,
    inspectionsCount: countOf(row.inspections_count),
    avgScore: scoreOf(row.avg_score),
    openActions: countOf(row.open_actions),
    openIssues: countOf(row.open_issues),
    prevInspectionsCount: countOf(row.prev_inspections_count),
    prevAvgScore: scoreOf(row.prev_avg_score),
    prevOpenActions: countOf(row.prev_open_actions),
    actionsByStatus: {
      open: countOf(actions.open),
      inProgress: countOf(actions.in_progress),
      completed: countOf(actions.completed),
      overdue: countOf(actions.overdue),
    },
  };
}

function points(data: unknown): Record<string, unknown>[] {
  const rows = asRecord(data).data;
  if (!Array.isArray(rows)) return [];
  return rows.filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null);
}

/** `data` of `get_score_trends`: `{data: [{label, avg_score, count}]}`. */
export function parseScoreTrends(data: unknown): ScorePoint[] {
  return points(data).map((row, index) => ({
    label: labelOf(row.label, `Point ${index + 1}`),
    avgScore: scoreOf(row.avg_score),
    count: countOf(row.count),
  }));
}

function performance(data: unknown): PerformanceRow[] {
  return points(data).map((row, index) => ({
    name: labelOf(row.name, `Row ${index + 1}`),
    avgScore: scoreOf(row.avg_score),
    count: countOf(row.count),
  }));
}

/** `data` of `get_template_performance`. */
export function parseTemplatePerformance(data: unknown): PerformanceRow[] {
  return performance(data);
}

/** `data` of `get_location_performance`. */
export function parseLocationPerformance(data: unknown): PerformanceRow[] {
  return performance(data);
}

function trendOf(value: unknown): SectionTrend {
  return value === 'up' || value === 'down' || value === 'flat' ? value : 'flat';
}

/** `data` of `get_section_performance`. */
export function parseSectionPerformance(data: unknown): SectionPerformance[] {
  return points(data).map((row, index) => ({
    name: labelOf(row.name, `Section ${index + 1}`),
    count: countOf(row.count),
    currentScore: toNumber(row.current_score),
    previousScore: toNumber(row.previous_score),
    trend: trendOf(row.trend),
  }));
}

/** `data` of `get_flagged_items_summary`. */
export function parseFlaggedItems(data: unknown): FlaggedSummary {
  const row = asRecord(data);
  const counts = asRecord(row.counts);
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    counts: {
      total: countOf(counts.total),
      completed: countOf(counts.completed),
      open: countOf(counts.open),
      inProgress: countOf(counts.in_progress),
      onHold: countOf(counts.on_hold),
      noAction: countOf(counts.no_action),
    },
    items: items
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item) => ({
        answerId: toId(item.answer_id),
        inspectionId: toId(item.inspection_id),
        question: labelOf(item.question, 'Flagged item'),
        section: asText(item.section),
        location: asText(item.location).trim() === '' ? null : asText(item.location),
        status: labelOf(item.status, 'open'),
        actionId: toId(item.action_id),
        completedAt: asText(item.completed_at).trim() === '' ? null : asText(item.completed_at),
      })),
  };
}

function perDateOf(value: unknown, dates: string[]): number[] {
  if (Array.isArray(value)) return dates.map((_, index) => countOf(value[index]));
  const record = asRecord(value);
  return dates.map((date) => countOf(record[date]));
}

/** `data` of `get_most_used_items`. `skipped` is true when no template was sent. */
export function parseMostUsedItems(data: unknown): MostUsed {
  const row = asRecord(data);
  // The server sends one date per inspection (a day can repeat), but `per_date` has one count per distinct day, in the
  // order the days first appear. The dates are reduced the same way so that each count sits beside its own day.
  const listed = Array.isArray(row.dates) ? row.dates.map((date, index) => labelOf(date, `Date ${index + 1}`)) : [];
  const dates = [...new Set(listed)];
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    skipped: row.skipped === true,
    templateName: asText(row.template_name).trim() === '' ? null : asText(row.template_name),
    totalInspections: countOf(row.total_inspections),
    maxCell: countOf(row.max_cell),
    dates,
    items: items
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .map((item, index) => ({
        label: labelOf(item.label, `Item ${index + 1}`),
        total: countOf(item.total),
        perDate: perDateOf(item.per_date, dates),
      })),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Activity, people, roles, e-mail templates, locations
// ---------------------------------------------------------------------------------------------------------

export interface ActivityFilters {
  userId: number | null;
  actionType: string;
  dateFrom: string;
  dateTo: string;
  page: number;
}

export interface ActivityPage {
  logs: ActivityRow[];
  page: number;
  /**
   * True when another page may exist. Uses `pages` when the server sends it. Otherwise a page shorter than 50 is the
   * end, and a full page may have a next one. The screen drops Next if that next page comes back empty.
   */
  hasMore: boolean;
}

/**
 * `data` of `get_activity_log`. The v1 dispatcher ignores `date_from` and `date_to` (audit.md lists user, action and
 * page only) and the website renders the page it returns, so rows are not dropped here.
 */
export function parseActivityPage(data: unknown): ActivityPage {
  const row = asRecord(data);
  const raw = listOf(data, 'logs');
  const logs = parseActivityRows(raw);
  const page = Math.max(1, Math.trunc(countOf(row.page) || 1));
  const pages = toNumber(row.pages);
  const hasMore = pages !== null ? page < pages : raw.length >= ACTIVITY_PAGE_SIZE;
  return { logs, page, hasMore };
}

export interface AuditRole {
  name: string;
  label: string;
  description: string;
  permissions: string[];
  readOnly: string[];
  editable: boolean;
}

export interface RolesAnswer {
  roles: AuditRole[];
  availablePermissions: string[];
}

function words(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

/** `data` of `get_roles`. */
export function parseRoles(data: unknown): RolesAnswer {
  const row = asRecord(data);
  const roles = Array.isArray(row.roles) ? row.roles : [];
  return {
    roles: roles
      .filter((role): role is Record<string, unknown> => typeof role === 'object' && role !== null)
      .map((role) => {
        const name = labelOf(role.name, 'role');
        return {
          name,
          label: labelOf(role.label, name),
          description: asText(role.description),
          permissions: words(role.permissions),
          readOnly: words(role.read_only),
          editable: role.editable !== false,
        };
      }),
    availablePermissions: words(row.available_permissions),
  };
}

/** `data.users` of `get_portal_users` (and `get_users`). A row without an id is dropped. */
export function parsePortalUsers(data: unknown): AuditUser[] {
  return parseAuditUsers(listOf(data, 'users'));
}

export interface EmailTemplate {
  id: number;
  templateId: number | null;
  name: string;
  recipients: string;
  subject: string;
  body: string;
  templateName: string | null;
}

export function parseEmailTemplate(raw: unknown): EmailTemplate | null {
  const row = asRecord(raw);
  const id = toId(row.id);
  if (id === null) return null;
  const templateName = asText(row.template_name).trim();
  return {
    id,
    templateId: toId(row.template_id),
    name: asText(row.name),
    recipients: asText(row.recipients),
    subject: asText(row.subject),
    body: asText(row.body),
    templateName: templateName === '' ? null : templateName,
  };
}

/** `data` of `get_email_templates`. */
export function parseEmailTemplates(data: unknown): EmailTemplate[] {
  return listOf(data, 'templates').map(parseEmailTemplate).filter((row): row is EmailTemplate => row !== null);
}

/** `data` of `get_email_template`. Null when the template is missing from the answer. */
export function parseEmailTemplateAnswer(data: unknown): EmailTemplate | null {
  return parseEmailTemplate(asRecord(data).template);
}

export interface LocationDraft {
  id?: number;
  name: string;
  sortOrder: string;
  parentId: number | null;
  type: string | null;
}

/**
 * The body of `save_location`. `parent_id` is always sent: the dispatcher writes null when the key is missing, which
 * would detach a child place on a rename. `type` is sent only when the place already has one.
 */
export function locationPayload(draft: LocationDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: draft.name.trim(),
    sort_order: toNumber(draft.sortOrder) ?? 0,
    parent_id: draft.parentId,
  };
  if (draft.id !== undefined) body.id = draft.id;
  if (draft.type) body.type = draft.type;
  return body;
}

export interface EmailDraft {
  templateId: string;
  name: string;
  recipients: string;
  subject: string;
  body: string;
}

/** The body of `save_email_template`. `id` is sent only when editing. */
export function emailTemplatePayload(draft: EmailDraft, id: number | null): Record<string, unknown> {
  const body: Record<string, unknown> = {
    template_id: toId(draft.templateId) ?? 0,
    name: draft.name.trim(),
    recipients: draft.recipients.trim(),
    subject: draft.subject.trim(),
    body: draft.body.trim(),
  };
  if (id !== null) body.id = id;
  return body;
}

/**
 * Which settings sections a person sees. Locations, audit settings, notifications and e-mail templates need only
 * `audit.access` (their reads ask for nothing). System settings and users need `audit.settings`. Writes on locations,
 * audit settings, system settings and e-mail templates need `audit.settings`. Notification switches are for every
 * audit user. Users and roles stay read-only.
 */
export function settingsSections(caps: { access: boolean; settings: boolean }): SettingsSection[] {
  if (!caps.access) return [];
  const sections: SettingsSection[] = [
    { id: 'locations', title: 'Locations', subtitle: 'Places an inspection can be about', canWrite: caps.settings },
    { id: 'audit', title: 'Audit settings', subtitle: 'App name, scores and action defaults', canWrite: caps.settings },
  ];
  if (caps.settings) {
    sections.push({ id: 'system', title: 'System settings', subtitle: 'Company name and scoring', canWrite: true });
  }
  sections.push({ id: 'notifications', title: 'Notification preferences', subtitle: 'Shared by every audit user', canWrite: true });
  if (caps.settings) {
    sections.push({ id: 'users', title: 'Users and roles', subtitle: 'Who can use CoraAudit, and what each role may do', canWrite: false });
  }
  sections.push({ id: 'email', title: 'Email templates', subtitle: 'Messages sent with an inspection report', canWrite: caps.settings });
  return sections;
}

/** The first message of a 422 field, for a control that is not a react-hook-form input. */
export function fieldMessage(error: unknown, names: readonly string[]): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const fields = (error as { fields?: unknown }).fields;
  if (typeof fields !== 'object' || fields === null) return null;
  const record = fields as Record<string, unknown>;
  for (const name of names) {
    const value = record[name];
    const text = typeof value === 'string' ? value : Array.isArray(value) ? value.find((line) => typeof line === 'string' && line.trim() !== '') : undefined;
    if (typeof text === 'string' && text.trim() !== '') return text.trim();
  }
  return null;
}

export { UNREADABLE };
