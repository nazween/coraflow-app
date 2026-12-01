/**
 * The calls of the transport module (wave C plan section 8; `docs/coraflow-native/api-v1/transport.md` of the portal). Paths are
 * below `/api/v1`.
 *
 *   GET  /transport/trips?month=YYYY-MM        one month: fuel, trips, refuels, totals
 *   GET  /transport/settings                   the price, the tank, the reserve, the departments, the price history
 *   GET  /transport/report?month=YYYY-MM       the report of a month
 *   GET  /transport/export?month=YYYY-MM       the workbook of a month (a file, downloaded by the ExportButton)
 *   POST /transport/trips                      a new trip. Queued on the phone: the outbox entry `trip.create`
 *   POST /transport/refuels                    a refuel. Queued on the phone: the outbox entry `refuel.create`
 *   PATCH /transport/trips/{id}                an edit. Online only
 *   DELETE /transport/trips/{id}               online only
 *   DELETE /transport/refuels/{id}             online only
 *   POST /transport/months/{month}/close       online only
 *   POST /transport/months/{month}/unlock      online only
 *   PUT /transport/settings                    online only
 *
 * Reads are checked with the schemas before a screen sees them. A write that may happen at the jetty, where the signal drops, is
 * never posted from a screen: it is an outbox entry, so a lost answer never adds a second trip. Every call passes a refusal on as
 * the `ApiError` it is (status, code, message, fields, reason); screens read `reason === 'month_locked'` on a 409.
 */
import { api, type ApiResult, type QueryParams } from '@/lib/api';
import type { EnqueueInput } from '@/lib/outbox';
import type { ApiFetched } from '@/lib/query';

import {
  parseCloseAnswer,
  parseMonth,
  parseReport,
  parseSettings,
  parseTripAnswer,
  type CloseAnswer,
  type NewRefuelBody,
  type NewTripBody,
  type PatchTripBody,
  type SettingsBody,
  type TransportMonth,
  type TransportReport,
  type TransportSettings,
  type TripAnswer,
} from './schemas';

export const TRANSPORT_MODULE = 'transport';
export const BASE = '/transport';

/** The outbox kinds of the module (`<area>.<verb>`, wave C plan section 3): the only two writes that may wait on the phone. */
export const KIND_TRIP_CREATE = 'trip.create';
export const KIND_REFUEL_CREATE = 'refuel.create';

/** The MIME type of the workbook of `GET /transport/export`. */
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const UNREADABLE_MESSAGE = "We couldn't read that answer. Try again.";

/**
 * An answer that is not what its route promises (a page from a captive portal that was JSON, a shape this app is too old for). It is
 * not an `ApiError`: the session and the connection are fine, and "Try again" is the right thing to do.
 */
export class UnreadableAnswerError extends Error {
  readonly code = 'unreadable';
  readonly status = 0;

  constructor() {
    super(UNREADABLE_MESSAGE);
    this.name = 'UnreadableAnswerError';
  }
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

/** One month of the log. */
export async function fetchMonth(month: string, signal?: AbortSignal): Promise<ApiFetched<TransportMonth>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/trips`, { query: { month }, signal });
  const parsed = parseMonth(data);
  if (!parsed) throw new UnreadableAnswerError();
  return { data: parsed, meta };
}

export async function fetchSettings(signal?: AbortSignal): Promise<ApiFetched<TransportSettings>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/settings`, { signal });
  const parsed = parseSettings(data);
  if (!parsed) throw new UnreadableAnswerError();
  return { data: parsed, meta };
}

export async function fetchReport(month: string, signal?: AbortSignal): Promise<ApiFetched<TransportReport>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/report`, { query: { month }, signal });
  const parsed = parseReport(data);
  if (!parsed) throw new UnreadableAnswerError();
  return { data: parsed, meta };
}

// ---------------------------------------------------------------------------------------------------------
// The two writes that may wait on the phone (outbox entries)
// ---------------------------------------------------------------------------------------------------------

/** The outbox entry of a new trip: POST /transport/trips. The entry id is its Idempotency-Key. */
export function tripCreateEntry(body: NewTripBody): EnqueueInput {
  return { module: TRANSPORT_MODULE, kind: KIND_TRIP_CREATE, method: 'POST', path: `${BASE}/trips`, body };
}

/** The outbox entry of a refuel: POST /transport/refuels. The entry id is its Idempotency-Key. */
export function refuelCreateEntry(body: NewRefuelBody): EnqueueInput {
  return { module: TRANSPORT_MODULE, kind: KIND_REFUEL_CREATE, method: 'POST', path: `${BASE}/refuels`, body };
}

// ---------------------------------------------------------------------------------------------------------
// Writes that are online only
// ---------------------------------------------------------------------------------------------------------

/** Changes a trip. Answers the trip as the server stored it (engine hours and cost recomputed) and the balance of its month. */
export async function updateTrip(id: number, body: PatchTripBody): Promise<ApiResult<TripAnswer>> {
  const { data, meta } = await api.patch<unknown>(`${BASE}/trips/${id}`, body);
  const parsed = parseTripAnswer(data);
  if (!parsed) throw new UnreadableAnswerError();
  return { data: parsed, meta };
}

/** Takes a trip off the log. The balance afterwards is read with `fetchMonth`. A 409 `month_locked` refuses it. */
export async function deleteTrip(id: number): Promise<void> {
  await api.delete(`${BASE}/trips/${id}`);
}

/** Takes a refuel off the log. A 409 `month_locked` refuses it. */
export async function deleteRefuel(id: number): Promise<void> {
  await api.delete(`${BASE}/refuels/${id}`);
}

/** Records the closing fuel of a month and carries it to the next month as its opening fuel. It does not lock the month. */
export async function closeMonth(month: string): Promise<ApiResult<CloseAnswer>> {
  const { data, meta } = await api.post<unknown>(`${BASE}/months/${encodeURIComponent(month)}/close`);
  const parsed = parseCloseAnswer(data);
  if (!parsed) throw new UnreadableAnswerError();
  return { data: parsed, meta };
}

/** Clears the locked flag of a month. */
export async function unlockMonth(month: string): Promise<void> {
  await api.post(`${BASE}/months/${encodeURIComponent(month)}/unlock`);
}

/** Saves every setting given. Answers the settings as the server holds them now. */
export async function saveSettings(body: SettingsBody): Promise<ApiResult<TransportSettings>> {
  const { data, meta } = await api.put<unknown>(`${BASE}/settings`, body);
  const parsed = parseSettings(data);
  if (!parsed) throw new UnreadableAnswerError();
  return { data: parsed, meta };
}

// ---------------------------------------------------------------------------------------------------------
// The export
// ---------------------------------------------------------------------------------------------------------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The name of the month in `names` and the year of a month key, or null when the text is not a month ("2026-11"). */
function monthName(month: string, names: string[]): string | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const index = Number(match[2]) - 1;
  return index >= 0 && index < 12 ? `${names[index]} ${match[1]}` : null;
}

/** "November 2026" for "2026-11", or the month text itself when it is not a month. */
export function monthTitle(month: string): string {
  return monthName(month, MONTHS) ?? month;
}

/** "Nov 2026" for "2026-11": the short name that fits under a bar of a chart. */
export function monthShortTitle(month: string): string {
  return monthName(month, MONTHS_SHORT) ?? month;
}

export interface ExportDownload {
  /** The API path of the workbook, relative to the API base. */
  path: string;
  query: QueryParams;
  /** The name the file gets in the share sheet. */
  fileName: string;
  mime: string;
}

/** What the ExportButton needs to download the workbook of one month (`transport-trips-<month>.xlsx` on the server). */
export function exportDownload(month: string): ExportDownload {
  return { path: `${BASE}/export`, query: { month }, fileName: `Transport trips, ${monthTitle(month)}.xlsx`, mime: XLSX_MIME };
}
