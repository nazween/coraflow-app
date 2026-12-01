/**
 * What the housekeeping admin endpoints answer (wave C plan section 4, parity rows HK-12 to HK-18, HK-21 to HK-23; portal
 * `api-v1/hk-admin.md`), checked before a screen sees it, and the pure mappers the screens draw from.
 *
 * The answers are read tolerantly, like the attendant side (`../schemas.ts`): a missing flag is "no", a missing count is 0, a visit or a
 * person the app cannot make sense of is left out instead of failing the whole answer, and unknown extra keys never fail a parse. The
 * rooms board is nested per room (`rooms[].info`, `.census`, `.visits`, `.notes`, `.minibar`), as the committed backend sends it.
 *
 * No phone number, e-mail or anything else of a person is ever kept: the cards say only whether a person has one.
 */
import { addDays, isValidYmd, ymd } from '@/features/datetime';
import { z } from 'zod';

import type { IconName } from '@/ui';

import type { Census, FlagKey, Note, Outcome, RoomInfo, Slot, Visit } from '../schemas';
import { FLAG_KEYS, parseNoteList, parseVisit } from '../schemas';
import { pickedChip } from '../rooms/status';

/** The two services of a day, as the core names them. The admin screens and their hooks take the type from here. */
export type { Slot } from '../schemas';

// ---------------------------------------------------------------------------------------------------------
// Small readers
// ---------------------------------------------------------------------------------------------------------

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asCount(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '') : [];
}

/** A map of key to count. The portal sends an empty one as `[]`. */
function countMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) out[key] = asCount(item);
  }
  return out;
}

/** A map of key to text. */
function textMap(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (isObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      const text = textOrNull(item);
      if (text !== null) out[key] = text;
    }
  }
  return out;
}

/** A whole number (an id or a count that may be 0), or null. */
function intOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'string' && /^\d{1,18}$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
}

/** Room numbers as text; a number is read as its digits. */
function roomList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter((item) => item !== '') : [];
}

/** "HH:MM" (seconds are dropped), or "" for no time. */
function timeText(value: unknown): string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d/.test(value) ? value.slice(0, 5) : '';
}

/** A day, "YYYY-MM-DD", or "". */
function dayText(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
}

/** The words of a TV box key ("water_bottle") when the answer sends no label: "Water bottle". */
export function humanizeKey(key: string): string {
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words === '' ? '' : words.charAt(0).toUpperCase() + words.slice(1);
}

// ---------------------------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------------------------

/** A person as the shared `PersonRef` sends one (the same shape as the people picker of the workflow kit). */
export interface Person {
  /** users.id; null for someone who is not a portal user. */
  id: number | null;
  staff_id: string;
  name: string;
  avatar_url: string | null;
  department: string | null;
}

/** A person, or null when the answer names nobody. Only the five keys above are kept. */
export function parsePerson(raw: unknown): Person | null {
  if (!isObject(raw)) return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name === '') return null;
  const staffId = typeof raw.staff_id === 'string' || typeof raw.staff_id === 'number' ? String(raw.staff_id) : '';
  return {
    id: intOrNull(raw.id),
    staff_id: staffId,
    name,
    avatar_url: textOrNull(raw.avatar_url),
    department: textOrNull(raw.department),
  };
}

function parsePeople(raw: unknown): Person[] {
  return Array.isArray(raw) ? raw.map(parsePerson).filter((person): person is Person => person !== null) : [];
}

// ---------------------------------------------------------------------------------------------------------
// The dashboard (HK-12)
// ---------------------------------------------------------------------------------------------------------

export interface Summary {
  total: number;
  completed: number;
  in_progress: number;
  dnd: number;
  double_lock: number;
  /** Service refused. */
  refused: number;
  /** Refused: the counters stay open. */
  refused_items: number;
  /** Every service that was not done: DND, Double lock, Service refused and Refused. */
  dnd_refused: number;
}

export function parseSummary(raw: unknown): Summary {
  const body = isObject(raw) ? raw : {};
  const count = (key: string) => asCount(body[key]);
  const dnd = count('dnd');
  const double_lock = count('double_lock');
  const refused = count('refused');
  const refused_items = count('refused_items');
  return {
    total: count('total'),
    completed: count('completed'),
    in_progress: count('in_progress'),
    dnd,
    double_lock,
    refused,
    refused_items,
    // The server counts these itself; when it leaves the count out, the four are added here.
    dnd_refused: body.dnd_refused === undefined || body.dnd_refused === null ? dnd + double_lock + refused + refused_items : count('dnd_refused'),
  };
}

/** How many services were not done (DND, Double lock, Service refused, Refused). */
export function notServiced(summary: Summary): number {
  return summary.dnd_refused;
}

export interface Quantity {
  label: string;
  qty: number;
}

export interface VisitActivity {
  /** The outcome's own sentence, or null. */
  note: string | null;
  /** "Still open", "Closed automatically at 17:00" or "Closed by the attendant". */
  closed: string;
  handed_over: { towels: Quantity[]; items: Quantity[]; beddings: boolean };
  /** "12 min", null while there is no exit. */
  duration_label: string | null;
  last_changed_at: string | null;
  last_changed_by: Person | null;
}

/** A visit as the admin endpoints send it: the attendant's `Visit` plus what the admin boards show. */
export interface AdminVisit extends Visit {
  /** Always a number: the admin endpoints only send visits the server knows. */
  id: number;
  sort_order: number;
  /** "Bath towel x2, Hand towel x3", null when nothing was handed over. */
  handed_over: string | null;
  /** Who logged it (`attendant` is the display name only). */
  logged_by: Person | null;
  /** "What the attendant did". Only the editor's copy of a visit carries it. */
  activity: VisitActivity | null;
}

function parseQuantities(raw: unknown): Quantity[] {
  if (!Array.isArray(raw)) return [];
  const out: Quantity[] = [];
  for (const row of raw) {
    if (isObject(row) && typeof row.label === 'string') out.push({ label: row.label, qty: asCount(row.qty) });
  }
  return out;
}

/**
 * What one second refill handed out. The Minibar report sends it as a map of the item's label to how many went out
 * (`{Chips: 1}`), unlike the activity block, which sends a list; a list of `{label, qty}` is read as well. The portal lists only what
 * went out, so a count that is not a positive whole number is left out.
 */
function refillQuantities(raw: unknown): Quantity[] {
  const rows: Quantity[] = Array.isArray(raw)
    ? parseQuantities(raw)
    : Object.entries(isObject(raw) ? raw : {}).map(([label, value]) => ({ label, qty: asCount(value) }));
  return rows.filter((row) => row.qty > 0);
}

export function parseAdminVisit(raw: unknown): AdminVisit | null {
  const visit = parseVisit(raw);
  if (!visit || visit.id === null || !isObject(raw)) return null;
  const activity = isObject(raw.activity)
    ? {
        note: textOrNull(raw.activity.note),
        closed: typeof raw.activity.closed === 'string' ? raw.activity.closed : '',
        handed_over: {
          towels: parseQuantities(isObject(raw.activity.handed_over) ? raw.activity.handed_over.towels : null),
          items: parseQuantities(isObject(raw.activity.handed_over) ? raw.activity.handed_over.items : null),
          beddings: isObject(raw.activity.handed_over) && raw.activity.handed_over.beddings === true,
        },
        duration_label: textOrNull(raw.activity.duration_label),
        last_changed_at: textOrNull(raw.activity.last_changed_at),
        last_changed_by: parsePerson(raw.activity.last_changed_by),
      }
    : null;
  return {
    ...visit,
    id: visit.id,
    sort_order: asCount(raw.sort_order),
    handed_over: textOrNull(raw.handed_over),
    logged_by: parsePerson(raw.logged_by),
    activity,
  };
}

export interface RolloverNotice {
  /** The day the TV board is still on. */
  board_date: string;
  /** "Wednesday 25 November". */
  board_label: string;
  reminder_time: string;
  /** "Tuesday 24 November 22:41 by <name>", or null. */
  last_rollover: string | null;
}

export interface Dashboard {
  date: string;
  summary: Summary;
  /** Room order of the TV board, the morning before the evening. */
  visits: AdminVisit[];
  /** The banner "Day rollover is overdue", or null. */
  rollover_notice: RolloverNotice | null;
}

export function parseDashboard(raw: unknown): Dashboard {
  const body = isObject(raw) ? raw : {};
  const rollover = isObject(body.rollover_notice) ? body.rollover_notice : null;
  return {
    date: dayText(body.date),
    summary: parseSummary(body.summary),
    visits: Array.isArray(body.visits) ? body.visits.map(parseAdminVisit).filter((visit): visit is AdminVisit => visit !== null) : [],
    rollover_notice:
      rollover && typeof rollover.board_label === 'string' && rollover.board_label.trim() !== ''
        ? {
            board_date: dayText(rollover.board_date),
            board_label: rollover.board_label.trim(),
            reminder_time: timeText(rollover.reminder_time),
            last_rollover: textOrNull(rollover.last_rollover),
          }
        : null,
  };
}

export type WidgetKey = 'done' | 'in_progress' | 'not_serviced' | 'total';

/** One count card of the dashboard: one number, one label, one caption (ADDITIONS.md section 3). */
export interface CountWidget {
  /** Also the status filter of the rooms board the card opens. */
  key: WidgetKey;
  label: string;
  value: number;
  caption: string;
}

/**
 * The four count widgets, in the order of the website's summary cards. A zero gets a positive caption (ADDITIONS.md section 3.6:
 * "a zero is information, so the card stays"); otherwise the caption says what the number counts.
 */
export function dashboardWidgets(summary: Summary): CountWidget[] {
  const visits = (n: number) => `${n} ${n === 1 ? 'visit' : 'visits'}`;
  const notDone = notServiced(summary);
  return [
    { key: 'done', label: 'Done', value: summary.completed, caption: summary.completed === 0 ? 'no service done yet' : `of ${visits(summary.total)}` },
    { key: 'in_progress', label: 'In progress', value: summary.in_progress, caption: summary.in_progress === 0 ? 'none being serviced' : 'started, not finished' },
    { key: 'not_serviced', label: 'Not serviced', value: notDone, caption: notDone === 0 ? 'every service was done' : 'DND, lock or refused' },
    { key: 'total', label: 'Total', value: summary.total, caption: summary.total === 0 ? 'no visits yet' : 'visits on this day' },
  ];
}

/** One room of the dashboard's list, with the services it has a visit for. */
export interface RoomGroup {
  room_no: string;
  /** The TV board's status code the room's first visit was opened with (ARR, VAC, OCC, DEP, BTB), or null. */
  status: string | null;
  pax: number | null;
  services: Record<Slot, AdminVisit | null>;
}

/** Groups a day's visits by room, in the server's order; a service with no visit is null ("To do"). */
export function groupVisitsByRoom(visits: readonly AdminVisit[]): RoomGroup[] {
  const groups: RoomGroup[] = [];
  const byRoom = new Map<string, RoomGroup>();
  for (const visit of visits) {
    let group = byRoom.get(visit.room_no);
    if (!group) {
      group = { room_no: visit.room_no, status: null, pax: null, services: { morning: null, evening: null } };
      byRoom.set(visit.room_no, group);
      groups.push(group);
    }
    if (group.services[visit.service_slot]) continue;
    group.services[visit.service_slot] = visit;
    if (group.status === null && visit.status !== null) group.status = visit.status;
    if (group.pax === null && visit.pax !== null) group.pax = visit.pax;
  }
  return groups;
}

/** The status codes of the TV board and their words (the portal's `HousekeepingService::STATUS_LABELS`). */
export const ROOM_STATUS_LABELS: Readonly<Record<string, string>> = {
  ARR: 'Arrival',
  VAC: 'Vacant',
  OCC: 'Occupied',
  DEP: 'Departure',
  BTB: 'Back-to-back',
};

/** The word for a room's status code, or null when the board sent none or one the app does not know. */
export function roomStatusLabel(code: unknown): string | null {
  return typeof code === 'string' ? (ROOM_STATUS_LABELS[code.toUpperCase()] ?? null) : null;
}

/** "2 Adults / 1 Child", "1 Adult", or null when nobody is in the room. */
export function guestsText(census: Pick<Census, 'adults' | 'children'> | null): string | null {
  if (!census || census.adults + census.children <= 0) return null;
  const adults = `${census.adults} ${census.adults === 1 ? 'Adult' : 'Adults'}`;
  return census.children > 0 ? `${adults} / ${census.children} ${census.children === 1 ? 'Child' : 'Children'}` : adults;
}

/** The second line of a visit row: who logged it, when they were in, and what was handed over. */
export function serviceLine(visit: AdminVisit): string {
  const parts = [
    visit.attendant ?? 'Unknown attendant',
    visit.in_time ? (visit.out_time ? `${visit.in_time} to ${visit.out_time}` : `in at ${visit.in_time}`) : null,
    visit.handed_over ?? (visit.outcome === 'done' ? 'Nothing handed over' : null),
  ];
  return parts.filter((part): part is string => part !== null).join(' · ');
}

/** The banner's sentence: the TV board is still on an earlier day, and a supervisor must roll it over. */
export function rolloverMessage(notice: RolloverNotice): string {
  const sentence = `The TV board still shows ${notice.board_label}, so this morning's services are not on it. A supervisor must press Day rollover in the TV admin.`;
  return notice.last_rollover ? `${sentence} Last rollover: ${notice.last_rollover}.` : sentence;
}

/** The day `days` later (earlier when negative), or null for a day that is not a real one. */
export function shiftDay(date: string | null | undefined, days: number): string | null {
  return isValidYmd(date) ? ymd(addDays(date, days)) : null;
}

// ---------------------------------------------------------------------------------------------------------
// The team and the two reminder cards (HK-13, HK-21, HK-23)
// ---------------------------------------------------------------------------------------------------------

export interface Attendant extends Person {
  /** `portal_admin`, `housekeeping_admin`, `minibar_attendant` or `attendant`. */
  role: string;
  role_label: string;
  area: string | null;
  supervisor: string | null;
  rooms: string[];
}

export type GatewayStateName = 'connected' | 'not_connected' | 'unknown';

export interface GatewayState {
  state: GatewayStateName;
  /** "WhatsApp gateway: connected". */
  label: string;
  note: string | null;
}

const GATEWAY_LABELS: Record<GatewayStateName, string> = {
  connected: 'WhatsApp gateway: connected',
  not_connected: 'WhatsApp gateway: not connected',
  unknown: 'WhatsApp gateway: unknown',
};

/** A person the rollover card may tick. */
export interface RolloverRecipient extends Person {
  /** "Housekeeping Admin" or "Portal Admin". */
  role: string;
  has_phone: boolean;
}

export interface RolloverLast {
  date: string;
  date_label: string;
  /** `pending`, `sent`, `failed`, `skipped` or `cancelled`. */
  status: string;
  reason: string | null;
  /** The names of the people the reminder could not reach for want of a number. */
  no_phone: string[];
  messages: number;
  counts: Record<string, number>;
}

export interface RolloverCard {
  enabled: boolean;
  /** "HH:MM": the TV setting "Remind to roll over at". */
  reminder_time: string;
  recipients: Person[];
  /** Who the picker offers: the only people a save is accepted for. */
  pickable: RolloverRecipient[];
  /** What was cached already; `GET reminders/gateway` asks for the state. */
  gateway: GatewayState | null;
  last: RolloverLast | null;
}

export type LogKind = 'log_morning' | 'summary_morning' | 'log_evening' | 'summary_evening';

export const LOG_KINDS: readonly LogKind[] = ['log_morning', 'summary_morning', 'log_evening', 'summary_evening'];

export const LOG_KIND_LABELS: Record<LogKind, string> = {
  log_morning: 'Morning reminder',
  summary_morning: 'Morning summary',
  log_evening: 'Evening reminder',
  summary_evening: 'Evening summary',
};

export interface LogSent {
  date: string;
  status: string;
  reason: string | null;
  sent: number;
}

/** A person the log card may tick. */
export interface LogRecipient extends Person {
  position: string;
  has_push: boolean;
}

export interface LogCard {
  enabled: boolean;
  times: Record<Slot, { reminder: string; cutoff: string }>;
  recipients: Person[];
  pickable: LogRecipient[];
  last: Record<LogKind, LogSent | null>;
}

export interface Attendants {
  attendants: Attendant[];
  /** The TV box could not be read: portal access is shown, assignments may be incomplete. */
  allocation_error: boolean;
  reminder_card: RolloverCard | null;
  log_reminder_card: LogCard | null;
}

export function parseGateway(raw: unknown): GatewayState | null {
  if (!isObject(raw) || typeof raw.state !== 'string' || raw.state === '') return null;
  const state: GatewayStateName = raw.state === 'connected' || raw.state === 'not_connected' ? raw.state : 'unknown';
  return { state, label: textOrNull(raw.label) ?? GATEWAY_LABELS[state], note: textOrNull(raw.note) };
}

function parseLogSent(raw: unknown): LogSent | null {
  if (!isObject(raw)) return null;
  return { date: dayText(raw.date), status: typeof raw.status === 'string' ? raw.status : '', reason: textOrNull(raw.reason), sent: asCount(raw.sent) };
}

/** The people a card's picker offers, each with what the card says about them. A row without a name is left out. */
function parsePickable<T>(raw: unknown, extra: (row: Record<string, unknown>) => T): (Person & T)[] {
  const out: (Person & T)[] = [];
  for (const row of Array.isArray(raw) ? raw : []) {
    const person = parsePerson(row);
    if (person && isObject(row)) out.push({ ...person, ...extra(row) });
  }
  return out;
}

export function parseAttendants(raw: unknown): Attendants {
  const body = isObject(raw) ? raw : {};
  const attendants: Attendant[] = [];
  if (Array.isArray(body.attendants)) {
    for (const row of body.attendants) {
      const person = parsePerson(row);
      if (!person || !isObject(row)) continue;
      attendants.push({
        ...person,
        role: typeof row.role === 'string' ? row.role : '',
        role_label: textOrNull(row.role_label) ?? '',
        area: textOrNull(row.area),
        supervisor: textOrNull(row.supervisor),
        rooms: roomList(row.rooms),
      });
    }
  }
  const rollover = isObject(body.reminder_card) ? body.reminder_card : null;
  const log = isObject(body.log_reminder_card) ? body.log_reminder_card : null;
  return {
    attendants,
    allocation_error: body.allocation_error === true,
    reminder_card: rollover
      ? {
          enabled: rollover.enabled === true,
          reminder_time: timeText(rollover.reminder_time),
          recipients: parsePeople(rollover.recipients),
          pickable: parsePickable<RolloverRecipientExtra>(rollover.pickable, (row) => ({ role: textOrNull(row.role) ?? '', has_phone: row.has_phone === true })),
          gateway: parseGateway(rollover.gateway),
          last: isObject(rollover.last) ? parseRolloverLast(rollover.last) : null,
        }
      : null,
    log_reminder_card: log
      ? {
          enabled: log.enabled === true,
          times: { morning: parseTimes(isObject(log.times) ? log.times.morning : null), evening: parseTimes(isObject(log.times) ? log.times.evening : null) },
          recipients: parsePeople(log.recipients),
          pickable: parsePickable<LogRecipientExtra>(log.pickable, (row) => ({ position: textOrNull(row.position) ?? '', has_push: row.has_push === true })),
          last: parseLogLast(log.last),
        }
      : null,
  };
}

/** What the rollover card says next to a person it offers. */
export type RolloverRecipientExtra = Pick<RolloverRecipient, 'role' | 'has_phone'>;

/** What the log card says next to a person it offers. */
export type LogRecipientExtra = Pick<LogRecipient, 'position' | 'has_push'>;

function parseTimes(raw: unknown): { reminder: string; cutoff: string } {
  const row = isObject(raw) ? raw : {};
  return { reminder: timeText(row.reminder), cutoff: timeText(row.cutoff) };
}

function parseRolloverLast(raw: Record<string, unknown>): RolloverLast {
  return {
    date: dayText(raw.date),
    date_label: typeof raw.date_label === 'string' ? raw.date_label : '',
    status: typeof raw.status === 'string' ? raw.status : '',
    reason: textOrNull(raw.reason),
    no_phone: textList(raw.no_phone),
    messages: asCount(raw.messages),
    counts: countMap(raw.counts),
  };
}

function parseLogLast(raw: unknown): Record<LogKind, LogSent | null> {
  const body = isObject(raw) ? raw : {};
  return {
    log_morning: parseLogSent(body.log_morning),
    summary_morning: parseLogSent(body.summary_morning),
    log_evening: parseLogSent(body.log_evening),
    summary_evening: parseLogSent(body.summary_evening),
  };
}

/** The body of `PUT reminders`: the switch and the whole list of the people ticked. */
export interface ReminderBody {
  enabled: boolean;
  user_ids: number[];
}

export function reminderBody(enabled: boolean, userIds: readonly number[]): ReminderBody {
  return { enabled, user_ids: [...userIds] };
}

/** The body of `PUT log-reminders`. */
export interface LogReminderBody {
  log_enabled: boolean;
  log_user_ids: number[];
}

export function logReminderBody(enabled: boolean, userIds: readonly number[]): LogReminderBody {
  return { log_enabled: enabled, log_user_ids: [...userIds] };
}

export interface RefusedRecipient {
  /** Null when the id is not one of the people the screen knows. */
  person: Person | null;
  message: string;
}

/**
 * The people the server refused in a reminder save: a 422 names them by their place in the sent list
 * (`fields["user_ids.<n>"]`, "Choose recipients from the list."). Nothing is saved then; the card shows each sentence under the
 * person it is about.
 */
export function refusedRecipients(error: unknown, field: 'user_ids' | 'log_user_ids', sent: readonly number[], people: readonly Person[]): RefusedRecipient[] {
  const fields = typeof error === 'object' && error !== null ? (error as { fields?: unknown }).fields : null;
  if (!isObject(fields)) return [];
  const out: RefusedRecipient[] = [];
  const pattern = new RegExp(`^${field}\\.(\\d+)$`);
  for (const [name, messages] of Object.entries(fields)) {
    const match = pattern.exec(name);
    const message = Array.isArray(messages) ? messages.find((item) => typeof item === 'string' && item.trim() !== '') : undefined;
    if (!match || typeof message !== 'string') continue;
    const id = sent[Number(match[1])];
    out.push({ person: people.find((person) => person.id === id) ?? null, message });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// The rooms board (HK-14)
// ---------------------------------------------------------------------------------------------------------

export interface Allocation {
  name: string;
  staff_id: string | null;
  area: string | null;
  supervisor: string | null;
  rooms: string[];
}

export interface MinibarArea {
  area: string;
  area_label: string;
  /** The id of the Minibar card. */
  card: string;
  /** `refilled`, `already`, `dnd`, `doublelock` or `refused`; null while nobody has saved the card. */
  status: string | null;
  status_label: string | null;
  items: Quantity[];
  first_total: number;
  second_open: boolean;
  second_items: Quantity[] | null;
  second_total: number;
  total: number;
  /** "HH:MM", or null. */
  saved_at: string | null;
  second_saved_at: string | null;
}

export interface RoomMinibar {
  /** The strongest outcome of the room's areas, or null while nothing is saved. */
  status: string | null;
  label: string | null;
  complete: boolean;
  second: boolean;
  second_open: boolean;
  first_total: number;
  second_total: number;
  total: number;
  areas: MinibarArea[];
}

export interface BoardRoom {
  room_no: string;
  sort_order: number;
  info: RoomInfo;
  census: Census | null;
  /** Whoever logged them (with who, as a person); null where there is no visit. */
  visits: Record<Slot, AdminVisit | null>;
  /** The room's thread of the board day, oldest first. */
  notes: Note[];
  /** The old overwrite-style comment, or null. */
  earlier_comment: string | null;
  minibar: RoomMinibar;
}

export interface RoomsBoard {
  date: string;
  allocation_error: boolean;
  note_date: string | null;
  summary: Summary;
  /** Every room, in the TV board's order. */
  rooms: BoardRoom[];
  allocation: Allocation[];
}

const EMPTY_INFO: RoomInfo = { status: null, label: null, arrival: null, arrival_date: null, departure_date: null };

function parseBoardRoom(raw: unknown): BoardRoom | null {
  if (!isObject(raw) || raw.room_no === undefined || raw.room_no === null || String(raw.room_no) === '') return null;
  const visitsRaw = isObject(raw.visits) ? raw.visits : {};
  const census = isObject(raw.census) ? { room: String(raw.room_no), status: textOrNull(raw.census.status), adults: asCount(raw.census.adults), children: asCount(raw.census.children) } : null;
  const minibar = isObject(raw.minibar) ? raw.minibar : {};
  const areas: MinibarArea[] = [];
  for (const row of Array.isArray(minibar.areas) ? minibar.areas : []) {
    if (!isObject(row)) continue;
    areas.push({
      area: typeof row.area === 'string' ? row.area : '',
      area_label: textOrNull(row.area_label) ?? '',
      card: typeof row.card === 'string' || typeof row.card === 'number' ? String(row.card) : '',
      status: textOrNull(row.status),
      status_label: textOrNull(row.status_label),
      items: parseQuantities(row.items),
      first_total: asCount(row.first_total),
      second_open: row.second_open === true,
      second_items: Array.isArray(row.second_items) ? parseQuantities(row.second_items) : null,
      second_total: asCount(row.second_total),
      total: asCount(row.total),
      saved_at: timeText(row.saved_at),
      second_saved_at: timeText(row.second_saved_at),
    });
  }
  return {
    room_no: String(raw.room_no),
    sort_order: asCount(raw.sort_order),
    info: isObject(raw.info)
      ? { status: textOrNull(raw.info.status), label: textOrNull(raw.info.label), arrival: timeText(raw.info.arrival), arrival_date: dayText(raw.info.arrival_date), departure_date: dayText(raw.info.departure_date) }
      : EMPTY_INFO,
    census,
    visits: { morning: parseAdminVisit(visitsRaw.morning), evening: parseAdminVisit(visitsRaw.evening) },
    notes: parseNoteList(raw.notes),
    earlier_comment: textOrNull(raw.earlier_comment),
    minibar: {
      status: textOrNull(minibar.status),
      label: textOrNull(minibar.label),
      complete: minibar.complete === true,
      second: minibar.second === true,
      second_open: minibar.second_open === true,
      first_total: asCount(minibar.first_total),
      second_total: asCount(minibar.second_total),
      total: asCount(minibar.total),
      areas,
    },
  };
}

export function parseRoomsBoard(raw: unknown): RoomsBoard {
  const body = isObject(raw) ? raw : {};
  const allocation: Allocation[] = [];
  for (const row of Array.isArray(body.allocation) ? body.allocation : []) {
    if (!isObject(row)) continue;
    allocation.push({
      name: textOrNull(row.name) ?? '',
      staff_id: textOrNull(row.staff_id),
      area: textOrNull(row.area),
      supervisor: textOrNull(row.supervisor),
      rooms: roomList(row.rooms),
    });
  }
  return {
    date: dayText(body.date),
    allocation_error: body.allocation_error === true,
    note_date: dayText(body.note_date) || null,
    summary: parseSummary(body.summary),
    rooms: Array.isArray(body.rooms) ? body.rooms.map(parseBoardRoom).filter((room): room is BoardRoom => room !== null) : [],
    allocation,
  };
}

export type StatusFilter = 'all' | 'to_do' | 'in_progress' | 'done' | 'not_serviced';

/** The status filter of the rooms board. "Not serviced" is any of the four outcomes without a service. */
export const STATUS_FILTERS: readonly { value: StatusFilter; label: string; icon?: IconName }[] = [
  { value: 'all', label: 'All' },
  { value: 'to_do', label: 'To do', icon: 'circle-dash' },
  { value: 'in_progress', label: 'In progress', icon: 'clock' },
  { value: 'done', label: 'Done', icon: 'check' },
  { value: 'not_serviced', label: 'Not serviced', icon: 'moon' },
];

const NO_SERVICE: readonly Outcome[] = ['dnd', 'double_lock', 'refused', 'refused_items'];

/** What a route's `?status=` means; anything else is no filter. */
export function statusFilterOf(value: unknown): StatusFilter {
  return STATUS_FILTERS.find((filter) => filter.value === value)?.value ?? 'all';
}

/** The outcomes of a room's two services; null where nobody has started. */
export function roomOutcomes(room: Pick<BoardRoom, 'visits'>): (Outcome | null)[] {
  return [room.visits.morning, room.visits.evening].map((visit) => (visit ? visit.outcome : null));
}

/** A room matches a status filter when either of its services has that status. */
export function roomMatchesStatus(room: Pick<BoardRoom, 'visits'>, filter: StatusFilter): boolean {
  const outcomes = roomOutcomes(room);
  if (filter === 'all') return true;
  if (filter === 'to_do') return outcomes.includes(null);
  if (filter === 'not_serviced') return outcomes.some((outcome) => outcome !== null && NO_SERVICE.includes(outcome));
  return outcomes.includes(filter);
}

export interface RoomFilter {
  status: StatusFilter;
  /** An attendant's name, or null for everyone. */
  attendant: string | null;
}

export interface AttendantOption {
  name: string;
  /** How many rooms of the board match this attendant. */
  rooms: number;
}

/** Who is allocated each room of the board, by name. */
function allocationIndex(allocation: readonly Pick<Allocation, 'name' | 'rooms'>[]): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const row of allocation) {
    if (row.name === '') continue;
    let rooms = index.get(row.name);
    if (!rooms) index.set(row.name, (rooms = new Set()));
    for (const room of row.rooms) rooms.add(room);
  }
  return index;
}

/** The names a room is logged or allocated under. */
function roomAttendants(room: Pick<BoardRoom, 'room_no' | 'visits'>, index: Map<string, Set<string>>): Set<string> {
  const names = new Set<string>();
  for (const visit of [room.visits.morning, room.visits.evening]) {
    if (visit?.attendant) names.add(visit.attendant);
  }
  for (const [name, rooms] of index) if (rooms.has(room.room_no)) names.add(name);
  return names;
}

/**
 * The attendants the board's filter offers, by name, with how many rooms are theirs: everyone who logged a service of a room, and
 * everyone the TV board allocated rooms to. The board names an attendant by name only, so two people with the same name are one choice.
 */
export function attendantOptions(rooms: readonly BoardRoom[], allocation: readonly Pick<Allocation, 'name' | 'rooms'>[]): AttendantOption[] {
  const index = allocationIndex(allocation);
  const counts = new Map<string, number>();
  for (const room of rooms) {
    for (const name of roomAttendants(room, index)) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].map(([name, count]) => ({ name, rooms: count })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The rooms of the board that pass both filters, in the board's order. */
export function filterRooms(rooms: readonly BoardRoom[], filter: RoomFilter, allocation: readonly Pick<Allocation, 'name' | 'rooms'>[] = []): BoardRoom[] {
  const index = allocationIndex(allocation);
  return rooms.filter((room) => roomMatchesStatus(room, filter.status) && (filter.attendant === null || roomAttendants(room, index).has(filter.attendant)));
}

/**
 * The people the attendant filter offers, by name, with the staff id the board knows for each (the allocation's, or the id of the portal
 * user who logged a service). A person the TV board names by name only gets a negative id of their own, so a picker can still tell two
 * of them apart.
 */
export function attendantPeople(rooms: readonly BoardRoom[], allocation: readonly Pick<Allocation, 'name' | 'staff_id'>[]): Person[] {
  const byName = new Map<string, { id: number | null; staff_id: string; name: string }>();
  const add = (name: string, staffId: string, id: number | null) => {
    const known = byName.get(name);
    if (known) {
      if (known.staff_id === '') known.staff_id = staffId;
      if (known.id === null) known.id = id;
    } else {
      byName.set(name, { id, staff_id: staffId, name });
    }
  };
  for (const row of allocation) {
    if (row.name !== '') add(row.name, row.staff_id ?? '', null);
  }
  for (const room of rooms) {
    for (const visit of [room.visits.morning, room.visits.evening]) {
      if (visit?.attendant) add(visit.attendant, visit.logged_by?.staff_id ?? '', visit.logged_by?.id ?? null);
    }
  }
  let next = -1;
  return [...byName.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((person) => ({ ...person, id: person.id ?? next--, avatar_url: null, department: null }));
}

// ---------------------------------------------------------------------------------------------------------
// The visit editor (HK-15, HK-16)
// ---------------------------------------------------------------------------------------------------------

export interface VisitForm {
  /** ARR, VAC, OCC, DEP or BTB; '' when the visit has none. */
  status: string;
  pax: number | null;
  /** "HH:MM", or '' for none. */
  arr_time: string;
  in_at: string;
  out_at: string;
  dnd: boolean;
  refused: boolean;
  double_lock: boolean;
  refused_items: boolean;
  comment: string | null;
}

/** The editor's `form`: what its inputs start from. No time and no count arrive as ''. */
export function parseVisitForm(raw: unknown): VisitForm {
  const body = isObject(raw) ? raw : {};
  return {
    status: typeof body.status === 'string' ? body.status : '',
    pax: intOrNull(body.pax),
    arr_time: timeText(body.arr_time),
    in_at: timeText(body.in_at),
    out_at: timeText(body.out_at),
    dnd: body.dnd === true,
    refused: body.refused === true,
    double_lock: body.double_lock === true,
    refused_items: body.refused_items === true,
    comment: textOrNull(body.comment),
  };
}

/** One of the two services of the editor's day. */
export interface SlotVisit {
  id: number;
  service_slot: Slot;
  outcome: string;
  label: string;
  attendant: string | null;
  in_at: string | null;
  handed_over: string | null;
}

/** A service Reset may take back. */
export interface ResetTarget {
  id: number;
  slot: string;
  /** "Morning" or "Evening". */
  label: string;
  outcome_label: string;
  /** The current service of the day (the evening once the morning lock has passed). */
  current: boolean;
}

export interface Editor {
  /** Null when the answer does not name a visit the app can edit. */
  visit: AdminVisit | null;
  form: VisitForm;
  /** The two services of this room on this day; the other one is one tap away. */
  slots: Record<Slot, SlotVisit | null>;
  reset_targets: ResetTarget[];
  /** The id to preselect. */
  reset_selected: number;
  /** A sentence when the current service has no visit yet, or null. */
  reset_note: string | null;
}

function parseSlotVisit(raw: unknown): SlotVisit | null {
  if (!isObject(raw)) return null;
  const id = intOrNull(raw.id);
  if (id === null) return null;
  const slot: Slot = raw.service_slot === 'evening' ? 'evening' : 'morning';
  return {
    id,
    service_slot: slot,
    outcome: typeof raw.outcome === 'string' ? raw.outcome : '',
    label: textOrNull(raw.label) ?? '',
    attendant: textOrNull(raw.attendant),
    in_at: textOrNull(raw.in_at),
    handed_over: textOrNull(raw.handed_over),
  };
}

export function parseEditor(raw: unknown): Editor {
  const body = isObject(raw) ? raw : {};
  const targets: ResetTarget[] = [];
  for (const row of Array.isArray(body.reset_targets) ? body.reset_targets : []) {
    if (!isObject(row)) continue;
    const id = intOrNull(row.id);
    if (id === null) continue;
    targets.push({
      id,
      slot: typeof row.slot === 'string' ? row.slot : '',
      label: textOrNull(row.label) ?? '',
      outcome_label: textOrNull(row.outcome_label) ?? '',
      current: row.current === true,
    });
  }
  return {
    visit: parseAdminVisit(body.visit),
    form: parseVisitForm(body.form),
    slots: { morning: parseSlotVisit(isObject(body.slots) ? body.slots.morning : null), evening: parseSlotVisit(isObject(body.slots) ? body.slots.evening : null) },
    reset_targets: targets,
    reset_selected: intOrNull(body.reset_selected) ?? 0,
    reset_note: textOrNull(body.reset_note),
  };
}

/** The room statuses the editor offers, in the order of the website's list. */
export const VISIT_STATUSES = ['ARR', 'VAC', 'OCC', 'DEP', 'BTB'] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

/** Their words, as the chips of the editor show them. */
export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  ARR: 'Arrival',
  VAC: 'Vacant',
  OCC: 'Occupied',
  DEP: 'Departure',
  BTB: 'Back-to-back',
};

export function isVisitStatus(value: unknown): value is VisitStatus {
  return (VISIT_STATUSES as readonly unknown[]).includes(value);
}

export const OUTCOME_LABELS: Record<FlagKey, string> = {
  dnd: 'Do not disturb',
  double_lock: 'Double lock',
  refused: 'Service refused',
  refused_items: 'Refused',
};

/** What the editor's inputs hold: times are "HH:MM" or '' for none, pax is digits or '', the outcome is one flag or ''. */
export interface VisitFormValues {
  status: string;
  pax: string;
  arr_time: string;
  in_at: string;
  out_at: string;
  outcome: FlagKey | '';
  comment: string;
}

export function formValues(form: VisitForm): VisitFormValues {
  return {
    status: form.status,
    pax: form.pax === null ? '' : String(form.pax),
    arr_time: form.arr_time,
    in_at: form.in_at,
    out_at: form.out_at,
    outcome: pickedChip(form) ?? '',
    comment: form.comment ?? '',
  };
}

/** The body of `PUT visits/{id}`: only the fields that changed. A field that is left out is never read as "unticked". */
export interface VisitPatch {
  status?: VisitStatus;
  pax?: number | null;
  arr_time?: string | null;
  in_at?: string;
  out_at?: string | null;
  dnd?: boolean;
  refused?: boolean;
  double_lock?: boolean;
  refused_items?: boolean;
  comment?: string | null;
}

/**
 * What an admin changed, as the website's editor works it out: a field goes to the server only when its value differs from the stored
 * one (a number and its text read the same, and "none" is the same as an empty box). The four outcomes are one choice: the flag that
 * is now picked is sent as true and each other that was ticked before as false.
 */
export function visitDiff(values: VisitFormValues, stored: VisitForm): VisitPatch {
  const body: VisitPatch = {};
  if (values.status !== stored.status && isVisitStatus(values.status)) body.status = values.status;
  const pax = values.pax.trim() === '' ? null : Number(values.pax);
  if (pax !== stored.pax) body.pax = pax;
  const arrival = values.arr_time || null;
  if (arrival !== (stored.arr_time || null)) body.arr_time = arrival;
  if (values.in_at !== stored.in_at) body.in_at = values.in_at;
  const exit = values.out_at || null;
  if (exit !== (stored.out_at || null)) body.out_at = exit;
  for (const key of FLAG_KEYS) {
    const next = values.outcome === key;
    if (next !== stored[key]) body[key] = next;
  }
  const comment = values.comment.trim() === '' ? null : values.comment;
  if (comment !== (stored.comment ?? null)) body.comment = comment;
  return body;
}

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

/** None of the four outcomes, or one of them: the core's four flags, with "none" in front. */
const OUTCOME_CHOICES = ['', ...FLAG_KEYS] as readonly ['', ...typeof FLAG_KEYS];

/**
 * The editor's rules, as zod (react-hook-form's resolver). Its shape is exactly `VisitFormValues`. The server's own rules still apply on
 * top of these. The callbacks say they return a boolean, so the types stay the plain strings and the flag of the form.
 */
export const visitFormSchema = z.object({
  status: z.string().refine((value: string): boolean => value === '' || isVisitStatus(value), 'Choose a room status.'),
  pax: z
    .string()
    .refine((value: string): boolean => value === '' || /^\d{1,5}$/.test(value), 'Enter a number, or leave it empty.')
    .refine((value: string): boolean => value === '' || Number(value) <= 65535, 'Pax can be at most 65535.'),
  arr_time: z.string().refine((value: string): boolean => value === '' || TIME_OF_DAY.test(value), 'Use HH:MM, for example 09:30.'),
  in_at: z.string().regex(TIME_OF_DAY, 'Give the entry time.'),
  out_at: z.string().refine((value: string): boolean => value === '' || TIME_OF_DAY.test(value), 'Use HH:MM, for example 09:30.'),
  outcome: z.enum(OUTCOME_CHOICES, { error: 'Choose one outcome, or none.' }),
  comment: z.string().max(5000, 'The comment can be at most 5000 characters.'),
});

export const RESET_REASON_MIN = 3;
export const RESET_REASON_MAX = 200;

/** The reason as the server stores it: whitespace collapsed and trimmed. */
export function collapseReason(reason: string): string {
  return reason.trim().replace(/\s+/g, ' ');
}

/** Why a reset reason cannot be sent, or null when it can. */
export function resetReasonError(reason: string): string | null {
  const text = collapseReason(reason);
  if (text.length < RESET_REASON_MIN) return 'Give a reason of at least 3 characters.';
  if (text.length > RESET_REASON_MAX) return 'The reason can be at most 200 characters.';
  return null;
}

/** The answer of `POST visits/{id}/reset`. */
export interface ResetAnswer {
  reset: boolean;
  /** The day of the visit: the dashboard to go back to. */
  date: string;
}

/** The answer of `PUT visits/{id}`: the visit as stored, and the form its editor starts from again. */
export interface VisitSaved {
  visit: AdminVisit | null;
  form: VisitForm;
}

// ---------------------------------------------------------------------------------------------------------
// Log status (HK-22)
// ---------------------------------------------------------------------------------------------------------

export type LogRoomState = 'logged' | 'open' | 'never' | 'auto';

export interface LogRoom {
  room_no: string;
  state: LogRoomState;
  /** Opens the visit in the editor; null when there is no visit. */
  visit_id: number | null;
}

export interface LogAttendant {
  /** users.id; null for an attendant of the TV box who is not a portal user. */
  id: number | null;
  staff_id: string | null;
  name: string;
  rooms: LogRoom[];
  logged: number;
  total: number;
}

export interface LogCounts {
  logged: number;
  open: number;
  never: number;
  auto: number;
  total: number;
}

export interface LogStatus {
  date: string;
  slot: Slot;
  /** "HH:MM": before it the figures are live, after it final. */
  cutoff: string;
  is_final: boolean;
  /** Null when the day's room list is not available (it comes from the TV board). */
  status: { counts: LogCounts; attendants: LogAttendant[] } | null;
}

const LOG_STATES: readonly LogRoomState[] = ['logged', 'open', 'never', 'auto'];

export function parseLogStatus(raw: unknown): LogStatus {
  const body = isObject(raw) ? raw : {};
  const status = isObject(body.status) ? body.status : null;
  const attendants: LogAttendant[] = [];
  if (status && Array.isArray(status.attendants)) {
    for (const row of status.attendants) {
      if (!isObject(row) || typeof row.name !== 'string' || row.name.trim() === '') continue;
      const rooms: LogRoom[] = [];
      for (const room of Array.isArray(row.rooms) ? row.rooms : []) {
        if (!isObject(room) || room.room_no === undefined || room.room_no === null) continue;
        rooms.push({ room_no: String(room.room_no), state: (LOG_STATES as readonly unknown[]).includes(room.state) ? (room.state as LogRoomState) : 'never', visit_id: intOrNull(room.visit_id) });
      }
      attendants.push({
        id: intOrNull(row.id),
        staff_id: textOrNull(row.staff_id),
        name: row.name.trim(),
        rooms,
        logged: asCount(row.logged),
        total: asCount(row.total),
      });
    }
  }
  const counts = status && isObject(status.counts) ? status.counts : {};
  return {
    date: dayText(body.date),
    slot: body.slot === 'evening' ? 'evening' : 'morning',
    cutoff: timeText(body.cutoff),
    is_final: body.is_final === true,
    status: status
      ? {
          counts: { logged: asCount(counts.logged), open: asCount(counts.open), never: asCount(counts.never), auto: asCount(counts.auto), total: asCount(counts.total) },
          attendants,
        }
      : null,
  };
}

/** The rooms of one attendant that are not logged yet, in the board's order. */
export function roomsToLog(attendant: Pick<LogAttendant, 'rooms'>): LogRoom[] {
  return attendant.rooms.filter((room) => room.state !== 'logged');
}

/** The sentence of a room's state, as the website's chip says it in its title. */
export function logRoomTitle(room: Pick<LogRoom, 'state'>, cutoff: string): string {
  if (room.state === 'never') return 'Never logged';
  if (room.state === 'open') return "I'm in pressed, not finished";
  return cutoff ? `Closed automatically at ${cutoff}` : 'Closed automatically';
}

/** "Closes at 17:00. Live: rooms are shown as they are now." or "Closed at 17:00: this is the final summary." */
export function logStatusSentence(status: Pick<LogStatus, 'cutoff' | 'is_final'>): string {
  return status.is_final ? `Closed at ${status.cutoff}: this is the final summary.` : `Closes at ${status.cutoff}. Live: rooms are shown as they are now.`;
}

// ---------------------------------------------------------------------------------------------------------
// The two reports (HK-17, HK-18)
// ---------------------------------------------------------------------------------------------------------

export type ReportKind = 'housekeeping' | 'minibar';

export interface ReportRange {
  from: string | null;
  to: string | null;
  /** The Minibar report only: one room, or null for every room. */
  room: string | null;
}

export interface ReportCounts {
  done: number;
  dnd: number;
  double_lock: number;
  /** Service refused. */
  service_refused: number;
  /** Refused. */
  refused: number;
  towels: Record<string, number>;
  items: Record<string, number>;
}

export interface ReportDay extends ReportCounts {
  date: string;
}

export interface ReportAttendant {
  id: number | null;
  staff_id: string | null;
  name: string;
  done: number;
}

export interface HousekeepingReport {
  kind: 'housekeeping';
  days: ReportDay[];
  days_listed: boolean;
  totals: ReportCounts;
  attendants: ReportAttendant[];
  /** Counter key to its label. */
  labels: Record<string, string>;
}

export interface MinibarRoom {
  id: string;
  label: string;
  /** Item key to the quantity that went out. */
  items: Record<string, number>;
  total: number;
  first_total: number;
  second_total: number;
  second_refills: number;
}

export interface SecondRefill {
  date: string;
  id: string;
  label: string;
  /** What the refill handed out, each item by its label: "Chips x1". Empty when the list says nothing went out. */
  items: Quantity[];
  total: number;
  by: string | null;
  /** "HH:MM", or null. */
  at: string | null;
}

export interface MinibarReport {
  kind: 'minibar';
  from: string;
  to: string;
  room: string | null;
  /** Every item of the Minibar list (by key), 0 when none went out. */
  items: Record<string, number>;
  rooms: MinibarRoom[];
  total: number;
  first_total: number;
  second_total: number;
  second_refills: number;
  second_list: SecondRefill[];
}

export interface Reports {
  moved: boolean;
  /** The address of Housekeeping Command, or null until it is configured. */
  command_url: string | null;
  /** The read-only summary. It is optional: the owner may drop it on the server (decision D4). */
  report: HousekeepingReport | MinibarReport | null;
}

function parseReportCounts(raw: unknown): ReportCounts {
  const body = isObject(raw) ? raw : {};
  return {
    done: asCount(body.done),
    dnd: asCount(body.dnd),
    double_lock: asCount(body.double_lock),
    service_refused: asCount(body.service_refused),
    refused: asCount(body.refused),
    towels: countMap(body.towels),
    items: countMap(body.items),
  };
}

export function parseReports(kind: ReportKind, raw: unknown): Reports {
  const body = isObject(raw) ? raw : {};
  const report = isObject(body.report) ? body.report : null;
  let parsed: HousekeepingReport | MinibarReport | null = null;
  if (report && kind === 'housekeeping') {
    parsed = {
      kind: 'housekeeping',
      days: (Array.isArray(report.days) ? report.days : []).filter(isObject).map((day) => ({ ...parseReportCounts(day), date: dayText(day.date) })),
      days_listed: report.days_listed === true,
      totals: parseReportCounts(report.totals),
      attendants: (Array.isArray(report.attendants) ? report.attendants : []).flatMap((row) => {
        const person = parsePerson(row);
        return person && isObject(row) ? [{ ...person, done: asCount(row.done) }] : [];
      }),
      labels: textMap(report.labels),
    };
  } else if (report) {
    const second_list: SecondRefill[] = [];
    for (const row of Array.isArray(report.second_list) ? report.second_list : []) {
      if (!isObject(row)) continue;
      second_list.push({
        date: dayText(row.date),
        id: typeof row.id === 'string' || typeof row.id === 'number' ? String(row.id) : '',
        label: textOrNull(row.label) ?? '',
        items: refillQuantities(row.items),
        total: asCount(row.total),
        by: textOrNull(row.by),
        at: timeText(row.at),
      });
    }
    parsed = {
      kind: 'minibar',
      from: dayText(report.from),
      to: dayText(report.to),
      room: textOrNull(report.room),
      items: countMap(report.items),
      rooms: (Array.isArray(report.rooms) ? report.rooms : []).filter(isObject).map((room) => ({
        id: typeof room.id === 'string' || typeof room.id === 'number' ? String(room.id) : '',
        label: textOrNull(room.label) ?? '',
        items: countMap(room.items),
        total: asCount(room.total),
        first_total: asCount(room.first_total),
        second_total: asCount(room.second_total),
        second_refills: asCount(room.second_refills),
      })),
      total: asCount(report.total),
      first_total: asCount(report.first_total),
      second_total: asCount(report.second_total),
      second_refills: asCount(report.second_refills),
      second_list,
    };
  }
  return { moved: body.moved === true, command_url: textOrNull(body.command_url), report: parsed };
}

export const REPORT_MAX_DAYS = 31;

/** Why a report range cannot be asked for, or null when it can: both ends must be days, the start may not be after the end, and the
 * range holds at most 31 days (both ends counted), as on the server. */
export function reportRangeError(range: Pick<ReportRange, 'from' | 'to'>): string | null {
  if (!isDay(range.from) || !isDay(range.to)) return 'Pick both dates.';
  const days = Math.round((Date.UTC(...parts(range.to)) - Date.UTC(...parts(range.from))) / 86_400_000);
  if (days < 0) return 'The start must be on or before the end.';
  if (days + 1 > REPORT_MAX_DAYS) return 'A report covers at most 31 days.';
  return null;
}

/** The range form's own rule: both ends or neither (neither is the server's default, the service day), then the server's. */
export function reportDraftError(range: Pick<ReportRange, 'from' | 'to'>): string | null {
  if ((range.from === null) !== (range.to === null)) return 'Pick both dates.';
  return range.from === null || range.to === null ? null : reportRangeError(range);
}

function isDay(value: unknown): value is string {
  return typeof value === 'string' && isValidYmd(value);
}

function parts(day: string): [number, number, number] {
  const [y, m, d] = day.split('-').map(Number);
  return [y, m - 1, d];
}

/** An address the browser may open: a web address (http or https) and nothing else. */
export function safeCommandUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const value = url.trim();
  if (value === '' || /[\s\u0000-\u001f]/.test(value) || !/^https?:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*(:\d{1,5})?([/?#][^\s]*)?$/i.test(value)) return null;
  return value;
}
