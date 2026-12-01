/**
 * The HR calls of the Careers module (`/hr/careers`, wave D section 5.3). Every read goes through a zod mapper
 * (`schemas.ts`), so a screen only ever sees the shapes it declares. Writes need a connection and call the client
 * directly, except an applicant's status, which waits in the outbox (`status.ts`).
 *
 *   GET    /hr/careers                          page-numbered, 15 a page   [?status=published|draft|expired&department=&page=]
 *   GET    /hr/careers/options                  departments, salary_visibility, applicant_statuses
 *   POST   /hr/careers                          a new draft            -> 201 detail
 *   GET    /hr/careers/{id}                     detail with applicants_by_status
 *   PATCH  /hr/careers/{id}                     edit (the whole required set, as the website's form)
 *   DELETE /hr/careers/{id}                     -> 204
 *   POST   /hr/careers/{id}/publish             409 conflict, reason already_published
 *   POST   /hr/careers/{id}/unpublish           409 conflict, reason not_published
 *   GET    /hr/careers/{id}/applicants          cursor-paged, newest first   [?status=&cursor=&limit=]
 *   PATCH  /hr/careers/{jobId}/applicants/{applicationId}   {status}   (outbox)
 *   GET    /hr/careers/{jobId}/applicants/{applicationId}/cv         the file (`downloadAndShare`)
 *
 * HR and applicant data: nothing here logs a person, an answer or a body.
 */
import { api, isApiError, newIdempotencyKey } from '@/lib/api';
import type { CursorPageMeta } from '@/lib/query';

import {
  parseApplicantList,
  parseJobDetail,
  parseJobList,
  parseJobOptions,
  type Applicant,
  type JobBody,
  type JobDetail,
  type JobFilter,
  type JobListItem,
  type JobOptions,
} from './schemas';

/** How many jobs one page holds (the server's own page size). */
export const JOB_PAGE_SIZE = 15;
/** How many applicants one page holds. The server takes 1 to 100. */
export const APPLICANT_PAGE_SIZE = 50;

const BASE = '/hr/careers';

/** A route id as a path part. It comes from the route, so it is encoded: a crafted link cannot reach another path. */
function part(id: number | string): string {
  return encodeURIComponent(String(id));
}

/** The filters of the job list, named as in the query string. They are also the second part of the list's query key. */
export interface JobListFilters {
  status: JobFilter;
  /** Exact department name, or empty for every department. */
  department: string;
}

export const DEFAULT_JOB_FILTERS: JobListFilters = { status: 'all', department: '' };

/** The `?query` of a list call: an empty filter is left out, and so is page 1. */
export function jobListQuery(filters: JobListFilters, page: number) {
  return {
    status: filters.status === 'all' ? undefined : filters.status,
    department: filters.department === '' ? undefined : filters.department,
    page: page > 1 ? page : undefined,
  };
}

export interface JobListMeta extends CursorPageMeta {
  page?: number;
  per_page?: number;
  /** Every job the filters match, not only this page. */
  total?: number;
}

/**
 * GET /hr/careers: one page of the list. The server pages by number; the query layer pages by cursor, so the answer's
 * meta gets a `next_cursor` that holds the next page number (or null on the last page) and `has_more` to match.
 * The cursor of the first call is undefined, which means page 1.
 */
export async function fetchJobPage(
  filters: JobListFilters,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: JobListItem[]; meta: JobListMeta }> {
  const requested = cursor === undefined ? 1 : Math.max(1, Math.floor(Number(cursor)) || 1);
  const { data, meta } = await api.get<unknown, JobListMeta>(BASE, { query: jobListQuery(filters, requested), signal });
  const items = parseJobList(data);

  const page = typeof meta.page === 'number' && meta.page >= 1 ? meta.page : requested;
  const perPage = typeof meta.per_page === 'number' && meta.per_page >= 1 ? meta.per_page : JOB_PAGE_SIZE;
  // Without a total the answer is judged by its size: a full page may have another one behind it.
  const more = typeof meta.total === 'number' ? page * perPage < meta.total : items.length >= perPage;
  return { data: items, meta: { ...meta, page, per_page: perPage, next_cursor: more ? String(page + 1) : null, has_more: more } };
}

/** GET /hr/careers/options: the departments and the pick lists of the form. */
export async function fetchJobOptions(signal?: AbortSignal): Promise<JobOptions> {
  const { data } = await api.get<unknown>(`${BASE}/options`, { signal });
  return parseJobOptions(data);
}

/** GET /hr/careers/{id}. */
export async function fetchJob(id: number | string, signal?: AbortSignal): Promise<JobDetail> {
  const { data } = await api.get<unknown>(`${BASE}/${part(id)}`, { signal });
  return parseJobDetail(data);
}

/** POST /hr/careers: a new draft. The key makes a retry harmless; the answer is the new job's detail. */
export async function createJob(body: JobBody, idempotencyKey: string = newIdempotencyKey()): Promise<JobDetail> {
  const { data } = await api.post<unknown>(BASE, body, { idempotencyKey });
  return parseJobDetail(data);
}

/** PATCH /hr/careers/{id}: the whole form, as the website's edit sends it. A published job also updates its feed post. */
export async function updateJob(id: number | string, body: JobBody, idempotencyKey: string = newIdempotencyKey()): Promise<JobDetail> {
  const { data } = await api.patch<unknown>(`${BASE}/${part(id)}`, body, { idempotencyKey });
  return parseJobDetail(data);
}

/** DELETE /hr/careers/{id}. The feed post goes first, then the job; applications go with it only if the database cascades. */
export async function deleteJob(id: number | string, idempotencyKey: string = newIdempotencyKey()): Promise<void> {
  await api.delete(`${BASE}/${part(id)}`, { idempotencyKey });
}

/** POST /hr/careers/{id}/publish: puts the job in the staff feed for everyone. 409 (see `publishConflict`) when it already is. */
export async function publishJob(id: number | string, idempotencyKey: string = newIdempotencyKey()): Promise<JobDetail> {
  const { data } = await api.post<unknown>(`${BASE}/${part(id)}/publish`, undefined, { idempotencyKey });
  return parseJobDetail(data);
}

/** POST /hr/careers/{id}/unpublish: takes the job off the feed. 409 (see `publishConflict`) when it is not published. */
export async function unpublishJob(id: number | string, idempotencyKey: string = newIdempotencyKey()): Promise<JobDetail> {
  const { data } = await api.post<unknown>(`${BASE}/${part(id)}/unpublish`, undefined, { idempotencyKey });
  return parseJobDetail(data);
}

/**
 * The reason of a publish or unpublish that found the job already in the state asked for: a 409 `conflict` with
 * `reason: already_published` or `reason: not_published`. Null for any other error.
 */
export function publishConflict(error: unknown): 'already_published' | 'not_published' | null {
  if (!isApiError(error) || error.status !== 409) return null;
  return error.reason === 'already_published' || error.reason === 'not_published' ? error.reason : null;
}

export interface ApplicantListMeta extends CursorPageMeta {
  next_cursor?: string | null;
  has_more?: boolean;
}

/** GET /hr/careers/{id}/applicants: one cursor page. `status` is `all` or one of the five statuses. */
export async function fetchApplicantPage(
  jobId: number | string,
  status: string,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: Applicant[]; meta: ApplicantListMeta }> {
  const { data, meta } = await api.get<unknown, ApplicantListMeta>(`${BASE}/${part(jobId)}/applicants`, {
    query: { status: status === 'all' ? undefined : status, cursor, limit: APPLICANT_PAGE_SIZE },
    signal,
  });
  return { data: parseApplicantList(data), meta };
}

/** The outbox path of an applicant's status change. The body is `{status}`; the key is the outbox entry's id. */
export function applicantStatusPath(jobId: number | string, applicationId: number | string): string {
  return `${BASE}/${part(jobId)}/applicants/${part(applicationId)}`;
}

/** The path of an applicant's CV file, for `downloadAndShare`. It starts with a slash, so it is taken relative to the API base. */
export function cvPath(jobId: number | string, applicationId: number | string): string {
  return `${applicantStatusPath(jobId, applicationId)}/cv`;
}
