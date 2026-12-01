/**
 * The calls of the Surveys module, HR side (wave D plan section 5.4, `api-v1/survey.md`). Every answer is checked with a
 * zod schema before a screen sees it. Every route needs `survey.manage`; the server refuses anyone else with a 403.
 *
 *   GET    /surveys                         [{id, title, status, responses_count, links_count, created_at}]
 *   POST   /surveys                         {title}              -> 201 round (the links are copied from the last round)
 *   GET    /surveys/{id}                    {survey, links[], profile[], languages}
 *   PATCH  /surveys/{id}                    {title?, status?}    -> round
 *   POST   /surveys/{id}/links              {department_name}    -> 201 link
 *   GET    /surveys/links/{id}              link
 *   PATCH  /surveys/links/{id}              {department_name?, is_open?} -> link
 *   DELETE /surveys/links/{id}              -> 204; 409 conflict (reason has_responses) when the link has answers
 *   GET    /surveys/{id}/results            ?link&gender&level&tenure&language -> the summary, as the server builds it
 *   GET    /surveys/{id}/suggestions        same filters -> {rows[]}
 *   GET    /surveys/{id}/export             the XLSX file (downloaded and shared by `shareExport`)
 *
 * Writes carry a new Idempotency-Key on every call (the client makes it). The survey link's own URL is never requested
 * from here or from anywhere in the app: people answer on it in their own browser, and the API client refuses a full URL.
 */
import { api, getAccessToken, isApiError, type ApiMeta } from '@/lib/api';
import { downloadAndShare, type DownloadAndShareResult } from '@/lib/files';

import {
  cleanFilters,
  linkSchema,
  resultsSchema,
  roundDetailSchema,
  roundListSchema,
  roundSchema,
  suggestionsSchema,
  type ResultFilters,
  type Round,
  type RoundDetail,
  type RoundStatus,
  type SurveyLink,
  type SurveyResults,
  type Suggestion,
} from './schemas';

const BASE = '/surveys';

/** The round ids of the routes are digits (`surveys.id`). Anything else is not a round. */
export function isRoundId(id: string | number | null | undefined): boolean {
  return /^[1-9]\d{0,17}$/.test(String(id ?? ''));
}

/** Every round, newest first. Not paged. */
export async function fetchRounds(signal?: AbortSignal): Promise<{ data: Round[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(BASE, { signal });
  return { data: roundListSchema.parse(result.data), meta: result.meta };
}

/** Starts a round. The server copies the department links of the most recent round into it. */
export async function createRound(title: string): Promise<Round> {
  const result = await api.post<unknown>(BASE, { title });
  return roundSchema.parse(result.data);
}

/** One round with its links, the profile filter choices and the languages. */
export async function fetchRound(id: string | number, signal?: AbortSignal): Promise<{ data: RoundDetail; meta: ApiMeta }> {
  const result = await api.get<unknown>(`${BASE}/${id}`, { signal });
  return { data: roundDetailSchema.parse(result.data), meta: result.meta };
}

/** Renames a round and/or opens or closes it. A closed round stops accepting answers on every link. */
export async function updateRound(id: string | number, change: { title?: string; status?: RoundStatus }): Promise<Round> {
  const result = await api.patch<unknown>(`${BASE}/${id}`, change);
  return roundSchema.parse(result.data);
}

/** Adds a department link to a round. It is open, last in the round, with a fresh address. */
export async function addLink(roundId: string | number, departmentName: string): Promise<SurveyLink> {
  const result = await api.post<unknown>(`${BASE}/${roundId}/links`, { department_name: departmentName });
  return linkSchema.parse(result.data);
}

/** One link (SURV-08). The phone draws the QR code from its `url`. */
export async function fetchLink(id: string | number, signal?: AbortSignal): Promise<SurveyLink> {
  const result = await api.get<unknown>(`${BASE}/links/${id}`, { signal });
  return linkSchema.parse(result.data);
}

/** Renames a link and/or opens or closes it. Neither changes the address. */
export async function updateLink(
  id: string | number,
  change: { department_name?: string; is_open?: boolean },
): Promise<SurveyLink> {
  const result = await api.patch<unknown>(`${BASE}/links/${id}`, change);
  return linkSchema.parse(result.data);
}

/** Deletes a link that has no answers. A link with answers is a 409 (see `isHasResponses`): close it instead. */
export async function deleteLink(id: string | number): Promise<void> {
  await api.delete<null>(`${BASE}/links/${id}`);
}

/** The averages of one round for a set of filters. Only the five known filters are sent. */
export async function fetchResults(
  id: string | number,
  filters: ResultFilters = {},
  signal?: AbortSignal,
): Promise<{ data: SurveyResults; meta: ApiMeta }> {
  const result = await api.get<unknown>(`${BASE}/${id}/results`, { query: cleanFilters(filters), signal });
  return { data: resultsSchema.parse(result.data), meta: result.meta };
}

/** The free-text answers of one round for the same filters. */
export async function fetchSuggestions(
  id: string | number,
  filters: ResultFilters = {},
  signal?: AbortSignal,
): Promise<{ data: Suggestion[]; meta: ApiMeta }> {
  const result = await api.get<unknown>(`${BASE}/${id}/suggestions`, { query: cleanFilters(filters), signal });
  return { data: suggestionsSchema.parse(result.data).rows, meta: result.meta };
}

export const EXPORT_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The name the Excel file gets in the share sheet (the server's own name for it). */
export function exportFileName(id: string | number): string {
  return `survey-${id}-responses.xlsx`;
}

/**
 * Downloads the responses as an Excel file and opens the share sheet. The file is fetched from the portal's own v1 export
 * route with the person's token (`getAccessToken` is the token source `downloadAndShare` asks for), saved in the phone's
 * cache folder only, and deleted when the share sheet closes. Nothing is kept on the phone.
 */
export function shareExport(id: string | number, options: { signal?: AbortSignal } = {}): Promise<DownloadAndShareResult> {
  return downloadAndShare({
    url: `${BASE}/${id}/export`,
    fileName: exportFileName(id),
    mime: EXPORT_MIME,
    getToken: getAccessToken,
    title: 'Survey responses',
    signal: options.signal,
  });
}

/** A link delete the server refused because the link already has answers. */
export function isHasResponses(error: unknown): boolean {
  return isApiError(error) && error.status === 409 && error.reason === 'has_responses';
}
