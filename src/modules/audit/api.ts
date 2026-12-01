/**
 * The gateway client of CoraAudit (task C-APP-AUD-01). Every audit screen and every later audit task (runner, actions and issues,
 * templates, analytics and settings, schedules and training) talks to the portal through this file and never edits it.
 *
 * The portal exposes the website's one dispatcher (81 actions) through two routes and a file route, and changes nothing about it
 * (wave-C.md section 2.4 and 5, portal docs/coraflow-native/api-v1/audit.md):
 *
 *   GET  /audit/read/{action}    one of the 38 READ_ACTIONS; plain query parameters, or one `input` parameter that holds
 *                                base64url JSON for nested input
 *   POST /audit/write/{action}   one of the 37 WRITE_ACTIONS; a JSON body; an Idempotency-Key (the client adds one)
 *   POST /audit/upload           multipart: `file`, `type`, `inspection_id`, `question_id`, ...; 201 {url, photo_id}
 *
 * An action in neither list answers 404 on the server, and is a type error here: `auditRead` takes an `AuditReadAction` and
 * `auditWrite` an `AuditWriteAction`. The six actions of the website that the app does not have (`save_profile`, `change_password`,
 * `save_user`, `get_email_settings`, `save_email_settings`, `send_test_email`; parity rows AUD-74, 75, 76, 80, 81 and 82) are in
 * neither list.
 *
 * The answer is `{data, meta}`. `data` is the website's own JSON without its `status` key, with the website's key names (snake_case)
 * and the website's date texts; `meta` is `{tz, datetime_format}` (a documented deviation from plan section 5.3 for this module and
 * FSMS). Read dates through `./dates` with `zoneOf(meta)`. Parse `data` with the schemas of `./schemas`.
 */
import { api, type ApiResult, type QueryParams } from '@/lib/api';

export const AUDIT_MODULE = 'audit';
export const READ_PATH = '/audit/read';
export const WRITE_PATH = '/audit/write';
export const UPLOAD_PATH = '/audit/upload';

/** The 38 actions that `GET /audit/read/{action}` accepts, in the order of wave-C.md section 5. */
export const READ_ACTIONS = [
  'dashboard_stats',
  'get_templates',
  'get_template',
  'get_inspections',
  'get_inspection',
  'client_report',
  'get_actions',
  'get_action',
  'get_issues',
  'get_issue',
  'get_investigations',
  'get_investigation',
  'get_locations',
  'get_schedules',
  'get_upcoming_inspections',
  'get_analytics_summary',
  'get_score_trends',
  'get_template_performance',
  'get_location_performance',
  'get_section_performance',
  'get_flagged_items_summary',
  'get_most_used_items',
  'get_assets',
  'get_programs',
  'get_sessions',
  'get_session_attendance',
  'get_certifications',
  'get_users',
  'get_all_employees',
  'get_settings',
  'get_activity_log',
  'search',
  'get_portal_users',
  'get_system_settings',
  'get_roles',
  'get_email_templates',
  'get_email_template',
  'inspection_report_status',
] as const;

/** The 37 actions that `POST /audit/write/{action}` accepts, in the order of wave-C.md section 5. */
export const WRITE_ACTIONS = [
  'save_template',
  'publish_template',
  'delete_template',
  'create_inspection',
  'save_answer',
  'save_answers',
  'complete_inspection',
  'delete_inspection',
  'delete_inspection_photo',
  'save_annotated_photo',
  'save_signature',
  'save_action',
  'update_action_status',
  'add_action_comment',
  'delete_action',
  'save_issue',
  'resolve_issue',
  'delete_issue',
  'add_issue_comment',
  'save_investigation',
  'delete_investigation',
  'save_location',
  'delete_location',
  'save_schedule',
  'delete_schedule',
  'save_asset',
  'delete_asset',
  'save_program',
  'delete_program',
  'save_session',
  'save_attendance',
  'save_settings',
  'save_system_settings',
  'save_notification_prefs',
  'save_email_template',
  'delete_email_template',
  'send_inspection_report',
] as const;

export type AuditReadAction = (typeof READ_ACTIONS)[number];
export type AuditWriteAction = (typeof WRITE_ACTIONS)[number];

const READ_SET: ReadonlySet<string> = new Set(READ_ACTIONS);
const WRITE_SET: ReadonlySet<string> = new Set(WRITE_ACTIONS);

/** True when `name` is one of the 38 read actions. */
export function isReadAction(name: unknown): name is AuditReadAction {
  return typeof name === 'string' && READ_SET.has(name);
}

/** True when `name` is one of the 37 write actions. */
export function isWriteAction(name: unknown): name is AuditWriteAction {
  return typeof name === 'string' && WRITE_SET.has(name);
}

/** What the gateway adds to every answer: the zone and the format of its date texts. */
export interface AuditMeta {
  tz?: string;
  datetime_format?: string;
  [key: string]: unknown;
}

/** The answer of every gateway call: the website's own JSON in `data`, and `{tz, datetime_format}` in `meta`. */
export type AuditAnswer<T> = ApiResult<T, AuditMeta>;

/** A value of a read parameter. Objects and arrays are nested input and travel in the `input` parameter. */
export type AuditParamValue = string | number | boolean | null | undefined | AuditParamValue[] | { [key: string]: AuditParamValue };

/** The input of a read: flat values go in the query string, nested ones (objects, arrays) in `input`. */
export type AuditParams = { [key: string]: AuditParamValue };

// ---------------------------------------------------------------------------------------------------------
// base64url JSON
// ---------------------------------------------------------------------------------------------------------

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The UTF-8 bytes of a text. A lone surrogate becomes U+FFFD, as every encoder does. */
function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (const ch of text) {
    let cp = ch.codePointAt(0) ?? 0xfffd;
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) {
      bytes.push(cp);
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

/** Base64 with `-` and `_` for `+` and `/` and no padding, of the UTF-8 bytes of the text. */
export function base64UrlEncode(text: string): string {
  const bytes = utf8Bytes(text);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += ALPHABET[a >> 2];
    out += ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) out += ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) out += ALPHABET[c & 63];
  }
  return out;
}

/** The `input` parameter for a JSON object: its JSON text as base64url. */
export function encodeInput(value: object): string {
  return base64UrlEncode(JSON.stringify(value));
}

function isNested(value: AuditParamValue): value is AuditParamValue[] | { [key: string]: AuditParamValue } {
  return typeof value === 'object' && value !== null;
}

/**
 * Splits the parameters of a read: the flat ones become the query string (booleans as 1 and 0, left out when undefined or null),
 * the nested ones (objects and arrays) are packed into `input`. The gateway merges `input` over the query parameters.
 */
export function readQuery(params: AuditParams | undefined): QueryParams {
  const query: QueryParams = {};
  const nested: Record<string, AuditParamValue> = {};
  for (const [name, value] of Object.entries(params ?? {})) {
    if (value === undefined || value === null) continue;
    if (isNested(value)) nested[name] = value;
    else query[name] = value;
  }
  if (Object.keys(nested).length > 0) query.input = encodeInput(nested);
  return query;
}

// ---------------------------------------------------------------------------------------------------------
// The three calls
// ---------------------------------------------------------------------------------------------------------

export interface AuditReadOptions {
  /** Pass the query's signal on, so that a read that leaves the screen is cancelled. */
  signal?: AbortSignal;
}

export interface AuditWriteOptions {
  /**
   * The Idempotency-Key. Left out, the client makes a new one. A screen that may send the same write again after a lost answer
   * (a form's Save) keeps one key for the attempt.
   */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

/** `GET /audit/read/{action}`: one of the 38 reads. `T` is the shape of `data`; check it with a schema from `./schemas`. */
export function auditRead<T = unknown>(action: AuditReadAction, params?: AuditParams, options: AuditReadOptions = {}): Promise<AuditAnswer<T>> {
  return api.get<T, AuditMeta>(`${READ_PATH}/${action}`, { query: readQuery(params), signal: options.signal });
}

/** `POST /audit/write/{action}`: one of the 37 writes, with a JSON body. A write that answers only "ok" gives `data: {}`. */
export function auditWrite<T = unknown>(action: AuditWriteAction, body?: object, options: AuditWriteOptions = {}): Promise<AuditAnswer<T>> {
  return api.post<T, AuditMeta>(`${WRITE_PATH}/${action}`, body ?? {}, { idempotencyKey: options.idempotencyKey, signal: options.signal });
}

/** What `POST /audit/upload` answers: the address of the stored file, and the id of the new row (null for types without one). */
export interface AuditUploadResult {
  url: string;
  photo_id: number | null;
}

/** The `type` field of an upload. */
export type AuditUploadType = 'inspection_photo' | 'action_photo' | 'issue_photo' | 'signature' | 'evidence' | 'photo';

/**
 * `POST /audit/upload`: one multipart form with the file in `file` and the text fields `type`, `inspection_id`, `question_id`,
 * `answer_id`, `issue_id` and `caption`. 201 with `{url, photo_id}`; a file of up to 10 MB (JPG, PNG, GIF, WebP, PDF).
 * Photos of an inspection that may go out later are queued instead (`photoUploadEntry` in `./outbox`).
 */
export function auditUpload(form: FormData, options: AuditWriteOptions = {}): Promise<AuditAnswer<AuditUploadResult>> {
  return api.upload<AuditUploadResult, AuditMeta>(UPLOAD_PATH, form, { idempotencyKey: options.idempotencyKey, signal: options.signal });
}
