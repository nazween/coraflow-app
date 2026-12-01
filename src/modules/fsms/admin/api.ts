/**
 * The calls of the admin side of food safety (reports, settings and access): three reads, two writes, the staff search of the
 * access picker and the wiring of the CSV export. They sit on the module's core (`../api.ts`: `fsmsRead`, `fsmsWrite`, `BASE`),
 * which is never edited here.
 *
 *   GET  /fsms/read/report         { outlet_id, month }              -> { report }            (needs fsms.verify)
 *   GET  /fsms/read/settings_get   nothing                           -> the settings           (needs fsms.admin)
 *   POST /fsms/write/settings_save { section, item | limits | times } -> the settings           (needs fsms.admin)
 *   GET  /fsms/read/access_list    nothing                           -> { people }             (needs fsms.admin)
 *   POST /fsms/write/access_save   { user_id, fsms_role, can_verify, forms, outlets } -> { people }
 *   GET  /fsms/export?outlet_id=&month=&form=   the CSV of one record form for one month (needs fsms.verify)
 *
 * A refusal arrives as 422 `validation_failed`, or 403 `forbidden`, with the website's own sentence: the screens show it as it
 * comes (`error.message`). Every write carries an Idempotency-Key and is online only; none of them goes through the outbox.
 */
import { exportUrl, type Person, type StaffSearch } from '@/features/opskit';
import { api, type QueryParams } from '@/lib/api';
import type { ApiFetched } from '@/lib/query';

import { BASE, fsmsRead, fsmsWrite, type FsmsWriteOptions } from '../api';
import type { AccessSaveBody, SettingsSaveBody } from './payloads';
import { parseAccess, parseReport, parseSettings, type AccessPerson, type FsmsReport, type FsmsSettings } from './schemas';

const UNREADABLE = "We couldn't read that answer. Try again.";

// ---------------------------------------------------------------------------------------------------------
// The reads
// ---------------------------------------------------------------------------------------------------------

/** The month report of an outlet (`Y-m`). */
export async function fetchReport(outletId: number, month: string, signal?: AbortSignal): Promise<ApiFetched<FsmsReport>> {
  const { data, meta } = await fsmsRead('report', { outlet_id: outletId, month }, { signal });
  const report = parseReport(data);
  if (!report) throw new Error(UNREADABLE);
  return { data: report, meta };
}

/** Everything the settings screens edit, in one answer. */
export async function fetchSettings(signal?: AbortSignal): Promise<ApiFetched<FsmsSettings>> {
  const { data, meta } = await fsmsRead('settings_get', {}, { signal });
  const settings = parseSettings(data);
  if (!settings) throw new Error(UNREADABLE);
  return { data: settings, meta };
}

/** Who has food safety access and what each person does. */
export async function fetchAccess(signal?: AbortSignal): Promise<ApiFetched<AccessPerson[]>> {
  const { data, meta } = await fsmsRead('access_list', {}, { signal });
  const people = parseAccess(data);
  if (!people) throw new Error(UNREADABLE);
  return { data: people, meta };
}

// ---------------------------------------------------------------------------------------------------------
// The writes (online only)
// ---------------------------------------------------------------------------------------------------------

/** One section of the settings. The answer is the whole of `settings_get`, so the screens redraw from it. */
export async function saveSettings(body: SettingsSaveBody, options: FsmsWriteOptions = {}): Promise<FsmsSettings> {
  const { data } = await fsmsWrite('settings_save', body, options);
  const settings = parseSettings(data);
  if (!settings) throw new Error(UNREADABLE);
  return settings;
}

/** What one person does. The answer is the whole of `access_list`. */
export async function saveAccess(body: AccessSaveBody, options: FsmsWriteOptions = {}): Promise<AccessPerson[]> {
  const { data } = await fsmsWrite('access_save', body, options);
  const people = parseAccess(data);
  if (!people) throw new Error(UNREADABLE);
  return people;
}

// ---------------------------------------------------------------------------------------------------------
// The staff search of the access picker
// ---------------------------------------------------------------------------------------------------------

/**
 * The portal has no food safety staff search, so the picker looks people up with the one every other picker uses, the events
 * module's `GET /events/staff-search` (active staff by name or staff ID). It sits behind `event.create`: an FSMS admin who does
 * not hold it gets the server's sentence in the picker.
 */
export const STAFF_SEARCH_PATH = '/events/staff-search';
export const STAFF_SEARCH_LIMIT = 20;

export const staffSearch: StaffSearch = async (query, signal) => {
  const { data } = await api.get<unknown>(STAFF_SEARCH_PATH, { query: { q: query.trim(), limit: STAFF_SEARCH_LIMIT }, signal });
  const rows: unknown[] = Array.isArray(data) ? data : [];
  // A person the answer gives no staff ID or no name for cannot be told from another: left out.
  return rows.flatMap((row): Person[] => {
    if (typeof row !== 'object' || row === null) return [];
    const { id, staff_id, name, department, position, avatar_url } = row as Record<string, unknown>;
    if (typeof staff_id !== 'string' || typeof name !== 'string') return [];
    return [
      {
        id: typeof id === 'number' && Number.isFinite(id) ? id : null,
        staff_id,
        name,
        department: typeof department === 'string' ? department : null,
        position: typeof position === 'string' ? position : null,
        avatar_url: typeof avatar_url === 'string' ? avatar_url : null,
      },
    ];
  });
};

// ---------------------------------------------------------------------------------------------------------
// The CSV export
// ---------------------------------------------------------------------------------------------------------

/** `GET /fsms/export`: the CSV of one record form for one month at one outlet (parity row FSMS-13). */
export const EXPORT_PATH = `${BASE}/export`;
export const CSV_MIME = 'text/csv';

/** The query of the export. `form` is needed: the file holds one record form. */
export function exportQuery(outletId: number, month: string, form: string): QueryParams {
  return { outlet_id: outletId, month, form };
}

/** The path and the query, as `ExportButton` downloads it: "/fsms/export?outlet_id=2&month=2026-11&form=temp_log". */
export function exportUrlFor(outletId: number, month: string, form: string): string {
  return exportUrl(EXPORT_PATH, exportQuery(outletId, month, form));
}

/**
 * The name the file gets in the share sheet, the one the server gives its own attachment: `fsms_<form>_<outlet>_<month>.csv`,
 * the outlet with every run of characters that are not a letter or a digit turned into one dash.
 */
export function exportFileName(form: string, outletName: string, month: string): string {
  const outlet = outletName.replace(/[^a-z0-9]+/gi, '-');
  return `fsms_${form}_${outlet}_${month}.csv`;
}
