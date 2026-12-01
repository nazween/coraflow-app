/**
 * The calls of the food safety module (wave-C.md section 6, `docs/coraflow-native/api-v1/fsms.md` in the portal).
 *
 * Food safety is a gateway over the website's one dispatcher, so there are four routes and a small union of actions:
 *
 *   GET  /fsms/bootstrap            the person, the outlets, every form definition, the unit types, the services and today
 *   GET  /fsms/read/{action}        one of the READ actions. The input is the query string; nested input (the values of
 *                                   `evaluate`) travels in one parameter, `input`, as base64url JSON
 *   POST /fsms/write/{action}       one of the WRITE actions; the Idempotency-Key is required (the client sends one)
 *   GET  /fsms/export               the CSV of a month (C-APP-FSMS-02)
 *
 * Answers keep the website's key names and date strings and are checked with the schemas of `schemas.ts` before a screen sees
 * them. A refusal arrives as 422 `validation_failed`, or 403 `forbidden`, with the website's own sentence: screens show it as it
 * comes (`error.message`).
 *
 * This file is the CORE of the module: C-APP-FSMS-02 imports `fsmsRead`, `fsmsWrite`, `fsmsBootstrap` and the unions below and
 * never edits it. The one write that may happen offline, `save_entry`, is never sent from a screen: it is an entry of the outbox
 * (`saveEntryEntry` builds it, kind `entry.save`), so a lost answer never adds a second line.
 */
import { api, type ApiResult, type QueryParams } from '@/lib/api';
import type { EnqueueInput } from '@/lib/outbox';
import type { ApiFetched } from '@/lib/query';

import {
  parseBoard,
  parseBootstrap,
  parseDayLog,
  parseEvaluation,
  parseRecord,
  parseSheet,
  type EntryValue,
  type Evaluation,
  type FsmsBoard,
  type FsmsBootstrap,
  type FsmsDayLog,
  type FsmsRecordAnswer,
  type FsmsSheet,
} from './schemas';

export const FSMS_MODULE = 'fsms';
export const BASE = '/fsms';

/** The outbox kind of a saved line (`<area>.<verb>`, plan wave-C.md section 3). The only write that may wait on the phone. */
export const ENTRY_SAVE_KIND = 'entry.save';

/** The READ allow-list of the gateway (wave-C.md section 6). */
export const FSMS_READ_ACTIONS = ['board', 'evaluate', 'record', 'day_log', 'report', 'sheet', 'settings_get', 'access_list'] as const;
export type FsmsReadAction = (typeof FSMS_READ_ACTIONS)[number];

/** The WRITE allow-list of the gateway (wave-C.md section 6). */
export const FSMS_WRITE_ACTIONS = ['save_entry', 'delete_entry', 'submit', 'verify', 'reject', 'reopen', 'settings_save', 'access_save'] as const;
export type FsmsWriteAction = (typeof FSMS_WRITE_ACTIONS)[number];

/** The values of a form as the person typed them: text for most fields, true or false for a tick, the ticked ids of a checklist. */
export type FormValues = Record<string, EntryValue | undefined>;

/**
 * The input of each read, as the website's `a_<action>` methods take it. `outlet_id` is an outlet the person works in; `date` is
 * `Y-m-d` (default today); `month` is `Y-m`. `evaluate` takes the values in `data`, which travels inside `input`.
 */
export interface FsmsReadParams {
  board: { outlet_id: number; date?: string };
  evaluate: {
    form: string;
    outlet_id: number;
    /** For a form of scope `unit`. */
    unit_id?: number | null;
    date?: string;
    /** The record the values belong to (the cleaning checklist counts the areas already ticked in it). */
    record_id?: number | null;
    data: FormValues;
  };
  record: { record_id: number };
  day_log: { outlet_id: number; date?: string };
  report: { outlet_id: number; month?: string };
  sheet: { outlet_id: number; tile: string; month?: string };
  settings_get: Record<string, never>;
  access_list: Record<string, never>;
}

/** The body of `save_entry`: one line of a form. `entry_id` changes a line; changing a recorded value needs a `reason`. */
export interface SaveEntryBody {
  form: string;
  outlet_id: number;
  /** For a form of scope `unit`. */
  unit_id?: number | null;
  /** For a form of cadence `service`: `breakfast`, `lunch` or `dinner`. */
  service?: string | null;
  /** `Y-m-d`; the server turns it into the period's own date. */
  date: string;
  data: FormValues;
  /** At least 4 characters when the reading is a deviation. */
  corrective_action?: string;
  /** To change a line of the record. */
  entry_id?: number | null;
  /** At least 3 characters, when a value that was already recorded changes. */
  reason?: string;
}

/** The body of each write. The settings and access bodies are the second task's (`section`, `item`, `user_id` ...). */
export interface FsmsWriteBody {
  save_entry: SaveEntryBody;
  delete_entry: { entry_id: number; reason: string };
  submit: { record_id: number };
  verify: { record_id: number };
  reject: { record_id: number; reason: string };
  reopen: { record_id: number; reason: string };
  settings_save: { section: string } & Record<string, unknown>;
  access_save: { user_id: number } & Record<string, unknown>;
}

export interface FsmsCallOptions {
  signal?: AbortSignal;
}

export interface FsmsWriteOptions extends FsmsCallOptions {
  /** The key to send as Idempotency-Key; a new uuid v4 is made when it is not given. */
  idempotencyKey?: string;
}

const UNREADABLE = "We couldn't read that answer. Try again.";

// ---------------------------------------------------------------------------------------------------------
// base64url JSON (the `input` parameter)
// ---------------------------------------------------------------------------------------------------------

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The UTF-8 bytes of a text (a value typed by a person may hold any letter). Lone surrogates become U+FFFD. */
function utf8Bytes(value: string): number[] {
  const bytes: number[] = [];
  for (let index = 0; index < value.length; index += 1) {
    let point = value.charCodeAt(index);
    if (point >= 0xd800 && point <= 0xdbff && index + 1 < value.length) {
      const low = value.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        point = 0x10000 + ((point - 0xd800) << 10) + (low - 0xdc00);
        index += 1;
      }
    }
    if (point >= 0xd800 && point <= 0xdfff) point = 0xfffd;
    if (point < 0x80) bytes.push(point);
    else if (point < 0x800) bytes.push(0xc0 | (point >> 6), 0x80 | (point & 0x3f));
    else if (point < 0x10000) bytes.push(0xe0 | (point >> 12), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f));
    else bytes.push(0xf0 | (point >> 18), 0x80 | ((point >> 12) & 0x3f), 0x80 | ((point >> 6) & 0x3f), 0x80 | (point & 0x3f));
  }
  return bytes;
}

/** `value` as JSON, in UTF-8, in base64url with no padding: what the gateway reads from `input`. */
export function encodeInput(value: unknown): string {
  const bytes = utf8Bytes(JSON.stringify(value));
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    out += ALPHABET[a >> 2];
    out += ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)];
    if (b !== undefined) out += ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)];
    if (c !== undefined) out += ALPHABET[c & 63];
  }
  return out;
}

/** Whether a value belongs in the query string as it is (text, number, tick), or must travel in `input`. */
function isScalar(value: unknown): value is string | number | boolean | null | undefined {
  return value === null || value === undefined || typeof value !== 'object';
}

/**
 * Splits the input of a read: text, numbers and ticks stay plain query parameters (`outlet_id=2&date=2026-11-22`), anything nested
 * (the values of `evaluate`) goes into one `input` parameter as base64url JSON, which the gateway merges over the others.
 */
export function readQuery(params: object): QueryParams {
  const query: QueryParams = {};
  const nested: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (isScalar(value)) query[key] = value;
    else nested[key] = value;
  }
  if (Object.keys(nested).length > 0) query.input = encodeInput(nested);
  return query;
}

// ---------------------------------------------------------------------------------------------------------
// The calls
// ---------------------------------------------------------------------------------------------------------

/**
 * One READ action: `GET /fsms/read/{action}`. The answer is the website's JSON without its `status` key, in `data`, with
 * `meta: {tz, datetime_format}`. It is returned as it came (`unknown`): read it with a schema.
 */
export function fsmsRead<A extends FsmsReadAction>(action: A, params: FsmsReadParams[A], options: FsmsCallOptions = {}): Promise<ApiResult<unknown>> {
  return api.get<unknown>(`${BASE}/read/${action}`, { query: readQuery(params), signal: options.signal });
}

/**
 * One WRITE action: `POST /fsms/write/{action}`. Every write carries an Idempotency-Key (the client makes one when none is given),
 * and a replay of the same key answers the first answer. An action that answers only `ok` has `{}` as its data. Only `save_entry`
 * may wait on the phone, and then it goes through the outbox (`saveEntryEntry`), not through here.
 */
export function fsmsWrite<A extends FsmsWriteAction>(action: A, body: FsmsWriteBody[A], options: FsmsWriteOptions = {}): Promise<ApiResult<unknown>> {
  return api.post<unknown>(`${BASE}/write/${action}`, body, { signal: options.signal, idempotencyKey: options.idempotencyKey });
}

/** `GET /fsms/bootstrap`, read: the person, the outlets, every form definition, the unit types, the services and today. */
export async function fsmsBootstrap(options: FsmsCallOptions = {}): Promise<ApiFetched<FsmsBootstrap>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/bootstrap`, { signal: options.signal });
  const bootstrap = parseBootstrap(data);
  if (!bootstrap) throw new Error(UNREADABLE);
  return { data: bootstrap, meta };
}

export async function fetchBoard(outletId: number, date: string, signal?: AbortSignal): Promise<ApiFetched<FsmsBoard>> {
  const { data, meta } = await fsmsRead('board', { outlet_id: outletId, date }, { signal });
  const board = parseBoard(data);
  if (!board) throw new Error(UNREADABLE);
  return { data: board, meta };
}

export async function fetchRecord(recordId: number, signal?: AbortSignal): Promise<ApiFetched<FsmsRecordAnswer>> {
  const { data, meta } = await fsmsRead('record', { record_id: recordId }, { signal });
  const record = parseRecord(data);
  if (!record) throw new Error(UNREADABLE);
  return { data: record, meta };
}

export async function fetchDayLog(outletId: number, date: string, signal?: AbortSignal): Promise<ApiFetched<FsmsDayLog>> {
  const { data, meta } = await fsmsRead('day_log', { outlet_id: outletId, date }, { signal });
  const log = parseDayLog(data);
  if (!log) throw new Error(UNREADABLE);
  return { data: log, meta };
}

export async function fetchSheet(outletId: number, tile: string, month: string, signal?: AbortSignal): Promise<ApiFetched<FsmsSheet>> {
  const { data, meta } = await fsmsRead('sheet', { outlet_id: outletId, tile, month }, { signal });
  const sheet = parseSheet(data);
  if (!sheet) throw new Error(UNREADABLE);
  return { data: sheet, meta };
}

/** What the server thinks of the values typed so far: the flag, the explaining lines and a blocking sentence. */
export async function evaluateValues(params: FsmsReadParams['evaluate'], signal?: AbortSignal): Promise<Evaluation> {
  const { data } = await fsmsRead('evaluate', params, { signal });
  const verdict = parseEvaluation(data);
  if (!verdict) throw new Error(UNREADABLE);
  return verdict;
}

// ---------------------------------------------------------------------------------------------------------
// Writes, as outbox entries and as direct calls
// ---------------------------------------------------------------------------------------------------------

/** The outbox entry of a saved line: POST /fsms/write/save_entry. The entry id is its Idempotency-Key. */
export function saveEntryEntry(body: SaveEntryBody): EnqueueInput {
  return { module: FSMS_MODULE, kind: ENTRY_SAVE_KIND, method: 'POST', path: `${BASE}/write/save_entry`, body };
}

export const deleteEntry = (entryId: number, reason: string) => fsmsWrite('delete_entry', { entry_id: entryId, reason });
export const submitRecord = (recordId: number) => fsmsWrite('submit', { record_id: recordId });
export const verifyRecord = (recordId: number) => fsmsWrite('verify', { record_id: recordId });
export const rejectRecord = (recordId: number, reason: string) => fsmsWrite('reject', { record_id: recordId, reason });
export const reopenRecord = (recordId: number, reason: string) => fsmsWrite('reopen', { record_id: recordId, reason });
