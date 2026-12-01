/**
 * The calls of the housekeeping admin side (wave C plan section 4, parity rows HK-12 to HK-18, HK-21 to HK-23). Paths are below `/api/v1`.
 *
 *   GET  /housekeeping/admin/dashboard?date=                 the visits of one day and the counts
 *   GET  /housekeeping/admin/rooms                           the rooms board of the service day
 *   GET  /housekeeping/admin/attendants                      the team and the two reminder cards
 *   GET  /housekeeping/admin/reminders/gateway               the state of the WhatsApp gateway
 *   GET  /housekeeping/admin/visits/{id}                     one visit editor
 *   PUT  /housekeeping/admin/visits/{id}                     only the fields that changed
 *   POST /housekeeping/admin/visits/{id}/reset               {reason}, Idempotency-Key required
 *   PUT  /housekeeping/admin/reminders                       {enabled, user_ids[]}
 *   PUT  /housekeeping/admin/log-reminders                   {log_enabled, log_user_ids[]}
 *   GET  /housekeeping/admin/log-status?date=&slot=          who has logged their rooms
 *   GET  /housekeeping/admin/reports?from=&to=               reports moved, and a read-only summary
 *   GET  /housekeeping/admin/minibar/reports?from=&to=&room=
 *
 * Every answer is read through `schemas.ts` before a screen sees it. The writes are never posted from a screen directly: they are
 * online only and go through `hooks.ts` (`useAdminWrites`), which asks for a connection and sends one at a time. There is no outbox
 * kind for any of them: they change other people's work and need the latest state.
 */
import { api } from '@/lib/api';
import type { ApiFetched } from '@/lib/query';

import {
  parseAdminVisit,
  parseAttendants,
  parseDashboard,
  parseEditor,
  parseGateway,
  parseLogStatus,
  parseReports,
  parseRoomsBoard,
  parseVisitForm,
  type Attendants,
  type Dashboard,
  type Editor,
  type GatewayState,
  type LogReminderBody,
  type LogStatus,
  type ReminderBody,
  type ReportKind,
  type ReportRange,
  type Reports,
  type ResetAnswer,
  type RoomsBoard,
  type Slot,
  type VisitPatch,
  type VisitSaved,
} from './schemas';

export const ADMIN_BASE = '/housekeeping/admin';

/** The options of a read: the query without its empty values (an absent value means "the default" on the server), and the signal. */
function readOptions(query: Record<string, string | null | undefined>, signal?: AbortSignal): { query?: Record<string, string>; signal?: AbortSignal } {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value) clean[key] = value;
  }
  const options: { query?: Record<string, string>; signal?: AbortSignal } = {};
  if (Object.keys(clean).length > 0) options.query = clean;
  if (signal) options.signal = signal;
  return options;
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

/** The dashboard of one day. `date` null asks for the service day (never tomorrow's after 22:00). */
export async function fetchDashboard(date: string | null, signal: AbortSignal): Promise<ApiFetched<Dashboard>> {
  const { data, meta } = await api.get<unknown>(`${ADMIN_BASE}/dashboard`, readOptions({ date }, signal));
  return { data: parseDashboard(data), meta };
}

/** "Rooms and daily progress" of the service day; there is no date parameter. */
export async function fetchRoomsBoard(signal: AbortSignal): Promise<ApiFetched<RoomsBoard>> {
  const { data, meta } = await api.get<unknown>(`${ADMIN_BASE}/rooms`, readOptions({}, signal));
  return { data: parseRoomsBoard(data), meta };
}

export async function fetchAttendants(signal: AbortSignal): Promise<ApiFetched<Attendants>> {
  const { data, meta } = await api.get<unknown>(`${ADMIN_BASE}/attendants`, readOptions({}, signal));
  return { data: parseAttendants(data), meta };
}

/** The WhatsApp gateway, as `GET reminders/gateway` answers it. The website caches it five minutes; the route never fails. */
export async function fetchGateway(signal?: AbortSignal): Promise<ApiFetched<GatewayState | null>> {
  const { data, meta } = await api.get<unknown>(`${ADMIN_BASE}/reminders/gateway`, readOptions({}, signal));
  return { data: parseGateway(data), meta };
}

/** The data of one visit editor. No such visit answers 404. */
export async function fetchEditor(id: number, signal: AbortSignal): Promise<ApiFetched<Editor>> {
  const { data, meta } = await api.get<unknown>(`${ADMIN_BASE}/visits/${id}`, readOptions({}, signal));
  return { data: parseEditor(data), meta };
}

/** Who has logged their rooms. A null date or slot is the server's default: the service day and the service whose cut-off has not passed. */
export async function fetchLogStatus(date: string | null, slot: Slot | null, signal: AbortSignal): Promise<ApiFetched<LogStatus>> {
  const { data, meta } = await api.get<unknown>(`${ADMIN_BASE}/log-status`, readOptions({ date, slot }, signal));
  return { data: parseLogStatus(data), meta };
}

/** One of the two reports. The range holds at most 31 days; `room` narrows the Minibar report to one room. */
export async function fetchReport(kind: ReportKind, range: ReportRange, signal: AbortSignal): Promise<ApiFetched<Reports>> {
  const path = kind === 'minibar' ? `${ADMIN_BASE}/minibar/reports` : `${ADMIN_BASE}/reports`;
  const { data, meta } = await api.get<unknown>(path, readOptions({ from: range.from, to: range.to, room: kind === 'minibar' ? range.room : null }, signal));
  return { data: parseReports(kind, data), meta };
}

// ---------------------------------------------------------------------------------------------------------
// Writes (online only; see useAdminWrites)
// ---------------------------------------------------------------------------------------------------------

/** Changes the fields that are sent and leaves the rest. Answers the visit as stored (the editor then shows what the server kept). */
export async function updateVisit(id: number, body: VisitPatch): Promise<ApiFetched<VisitSaved>> {
  const { data, meta } = await api.put<unknown>(`${ADMIN_BASE}/visits/${id}`, body);
  const stored = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  const visit = parseAdminVisit(stored.visit);
  return { data: { visit, form: parseVisitForm(isObject(stored.visit) ? stored.visit.form : stored.form) }, meta };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Takes a service back so the slot can be serviced again: the visit is archived with the admin and the reason, then deleted.
 * `idempotencyKey` is the key of this try: a retry after a lost answer sends the same one, so the server replays its first answer
 * instead of archiving twice.
 */
export async function resetVisit(id: number, reason: string, idempotencyKey: string): Promise<ApiFetched<ResetAnswer>> {
  const { data, meta } = await api.post<unknown>(`${ADMIN_BASE}/visits/${id}/reset`, { reason }, { idempotencyKey });
  const body = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
  return { data: { reset: body.reset === true, date: typeof body.date === 'string' ? body.date : '' }, meta };
}

/** Saves the rollover reminder card. Saving sends nothing: the scheduled command sends the one reminder a day. */
export async function saveReminders(body: ReminderBody): Promise<ApiFetched<{ message: string }>> {
  const { data, meta } = await api.put<unknown>(`${ADMIN_BASE}/reminders`, body);
  return { data: { message: messageOf(data) }, meta };
}

/** Saves the log reminders card. */
export async function saveLogReminders(body: LogReminderBody): Promise<ApiFetched<{ message: string }>> {
  const { data, meta } = await api.put<unknown>(`${ADMIN_BASE}/log-reminders`, body);
  return { data: { message: messageOf(data) }, meta };
}

function messageOf(data: unknown): string {
  const message = typeof data === 'object' && data !== null ? (data as { message?: unknown }).message : null;
  return typeof message === 'string' ? message : '';
}
