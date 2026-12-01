/**
 * The calls of the Permissions screens (`/admin/permissions`, wave D section 5.8). Every read goes through a zod mapper
 * (`schemas.ts`). Writes need a connection and call the client directly (there is no outbox here); each carries an
 * idempotency key, so a retry after a lost answer never writes twice.
 *
 * Personal data: nothing here logs a person, a name or a body.
 */
import { api, isApiError, newIdempotencyKey } from '@/lib/api';
import type { CursorPageMeta } from '@/lib/query';

import {
  MAX_BULK_PEOPLE,
  PEOPLE_PER_PAGE,
  cleanIds,
  parseCatalog,
  parseFilterPreview,
  parseHistory,
  parsePeople,
  parsePerson,
  parseStats,
  parseTemplatePreview,
  parseTemplates,
  parseWriteAnswer,
  peopleQuery,
  type Catalog,
  type FilterPreview,
  type HistoryEntry,
  type PeopleFilters,
  type Person,
  type Stats,
  type Template,
  type TemplatePreview,
  type WriteAnswer,
} from './schemas';

const BASE = '/admin/permissions';

/** `department` or `role`: what a by-filter change picks people by. */
export type FilterType = 'department' | 'role';

/** The paging keys of the people list: the server's page numbers (`page`, `per_page`, `total`) and the cursor made from them. */
export interface PeopleMeta extends CursorPageMeta {
  page?: number;
  per_page?: number;
  /** Everyone the filters match, not only this page. */
  total?: number;
}

/** The message of the check that stops a change for more than 200 people before any request is made. */
export function tooManyPeopleMessage(count: number): string {
  return `You picked ${count} people. A change can reach ${MAX_BULK_PEOPLE} at most. Pick fewer people, or use "By filter".`;
}

/** Thrown (and never sent) when a bulk or template change names more than 200 people. */
export class TooManyPeopleError extends Error {
  readonly count: number;
  constructor(count: number) {
    super(tooManyPeopleMessage(count));
    this.name = 'TooManyPeopleError';
    this.count = count;
  }
}

function checkedIds(ids: Iterable<number>): number[] {
  const clean = cleanIds(ids);
  if (clean.length > MAX_BULK_PEOPLE) throw new TooManyPeopleError(clean.length);
  return clean;
}

// ---------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------

/** GET /admin/permissions: the 18 flags with their words, and the departments, roles and the two role lists. */
export async function fetchCatalog(signal?: AbortSignal): Promise<Catalog> {
  const { data } = await api.get<unknown>(BASE, { signal });
  return parseCatalog(data);
}

/** GET /admin/permissions/stats: how many people there are and how many hold each flag. */
export async function fetchStats(signal?: AbortSignal): Promise<Stats> {
  const { data } = await api.get<unknown>(`${BASE}/stats`, { signal });
  return parseStats(data);
}

/**
 * GET /admin/permissions/users: one page of people. The list is paged by number (`?page=`, 24 per page, `meta.total`), and
 * the query layer pages by cursor, so the cursor here is the next page number as text: `meta.next_cursor` is "2" after page 1,
 * and null on the last page.
 */
export async function fetchPeoplePage(
  filters: PeopleFilters,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: Person[]; meta: PeopleMeta }> {
  const parsed = cursor === undefined ? 1 : Number.parseInt(cursor, 10);
  const page = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
  const { data, meta } = await api.get<unknown, PeopleMeta>(`${BASE}/users`, { query: peopleQuery(filters, page), signal });
  const perPage = typeof meta.per_page === 'number' && meta.per_page > 0 ? meta.per_page : PEOPLE_PER_PAGE;
  const total = typeof meta.total === 'number' ? meta.total : undefined;
  const hasMore = total !== undefined && page * perPage < total;
  return {
    data: parsePeople(data),
    meta: { ...meta, page, per_page: perPage, total, next_cursor: hasMore ? String(page + 1) : null, has_more: hasMore },
  };
}

/** GET /admin/permissions/users/{id}: one person (404 when unknown). The person screen loads this, never the list. */
export async function fetchPerson(id: number | string, signal?: AbortSignal): Promise<Person> {
  const { data } = await api.get<unknown>(`${BASE}/users/${id}`, { signal });
  return parsePerson(data);
}

/** GET /admin/permissions/users/{id}/log: the newest 50 changes, newest first. */
export async function fetchHistory(id: number | string, signal?: AbortSignal): Promise<HistoryEntry[]> {
  const { data } = await api.get<unknown>(`${BASE}/users/${id}/log`, { signal });
  return parseHistory(data);
}

/** GET /admin/permissions/templates. */
export async function fetchTemplates(signal?: AbortSignal): Promise<Template[]> {
  const { data } = await api.get<unknown>(`${BASE}/templates`, { signal });
  return parseTemplates(data);
}

/** POST /admin/permissions/by-filter/preview: how many people the filter would reach. Changes nothing. */
export async function previewFilter(type: FilterType, value: string, signal?: AbortSignal): Promise<FilterPreview> {
  const { data } = await api.post<unknown>(`${BASE}/by-filter/preview`, { filter_type: type, filter_value: value }, { signal });
  return parseFilterPreview(data);
}

/** POST /admin/permissions/templates/apply/preview: how many people, grants and removals. Changes nothing. */
export async function previewTemplate(templateId: number, userIds: Iterable<number>, signal?: AbortSignal): Promise<TemplatePreview> {
  const ids = checkedIds(userIds);
  const { data } = await api.post<unknown>(`${BASE}/templates/apply/preview`, { template_id: templateId, user_ids: ids }, { signal });
  return parseTemplatePreview(data);
}

// ---------------------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------------------

/** PATCH /admin/permissions/users/{id}: switch one flag. `value` is a real boolean. Answers the person after the change. */
export async function setFlag(
  id: number | string,
  permission: string,
  value: boolean,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<Person> {
  const { data } = await api.patch<unknown>(`${BASE}/users/${id}`, { permission, value: value === true }, { idempotencyKey });
  return parsePerson(data);
}

/** POST /admin/permissions/bulk: switch the named flags for the named people (1 to 200). */
export async function setBulk(
  userIds: Iterable<number>,
  permissions: Readonly<Record<string, boolean>>,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<WriteAnswer> {
  const ids = checkedIds(userIds);
  const { data } = await api.post<unknown>(`${BASE}/bulk`, { user_ids: ids, permissions: boolMap(permissions) }, { idempotencyKey });
  return parseWriteAnswer(data);
}

/** POST /admin/permissions/by-filter: switch the named flags for everybody the filter reaches. */
export async function setByFilter(
  type: FilterType,
  value: string,
  permissions: Readonly<Record<string, boolean>>,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<WriteAnswer> {
  const { data } = await api.post<unknown>(
    `${BASE}/by-filter`,
    { filter_type: type, filter_value: value, permissions: boolMap(permissions) },
    { idempotencyKey },
  );
  return parseWriteAnswer(data);
}

/** POST /admin/permissions/templates/apply: all 18 flags are set; the ones the template lacks are switched off. */
export async function applyTemplate(
  templateId: number,
  userIds: Iterable<number>,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<WriteAnswer> {
  const ids = checkedIds(userIds);
  const { data } = await api.post<unknown>(`${BASE}/templates/apply`, { template_id: templateId, user_ids: ids }, { idempotencyKey });
  return parseWriteAnswer(data);
}

/** PUT /admin/permissions/users/{id}/audit-role: `null` clears it. Answers the person after the change. */
export async function setAuditRole(id: number | string, role: string | null, idempotencyKey: string = newIdempotencyKey()): Promise<Person> {
  const { data } = await api.put<unknown>(`${BASE}/users/${id}/audit-role`, { audit_role: role }, { idempotencyKey });
  return parsePerson(data);
}

/** PUT /admin/permissions/users/{id}/housekeeping-role: `null` clears it. */
export async function setHousekeepingRole(
  id: number | string,
  role: string | null,
  idempotencyKey: string = newIdempotencyKey(),
): Promise<Person> {
  const { data } = await api.put<unknown>(`${BASE}/users/${id}/housekeeping-role`, { housekeeping_role: role }, { idempotencyKey });
  return parsePerson(data);
}

/** A copy whose values are real booleans (`true` stays true, anything else is false): the server refuses the text "false". */
function boolMap(permissions: Readonly<Record<string, boolean>>): Record<string, boolean> {
  const body: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(permissions)) body[key] = value === true;
  return body;
}

// ---------------------------------------------------------------------------------------------------------
// Failures
// ---------------------------------------------------------------------------------------------------------

/** The toast of a switch that did not save (the mockup's words, wave D 4.3 rule 4). */
export const SAVE_FAILED_MESSAGE = "Couldn't save. Check your connection.";

/**
 * What to tell the person when a write failed. A refusal the server explains (403 forbidden, 404, 409, 422) shows the
 * server's own sentence; everything else (no connection, a timeout, a 5xx) is the mockup's "Couldn't save. Check your
 * connection."
 */
export function writeFailureMessage(error: unknown): string {
  if (error instanceof TooManyPeopleError) return error.message;
  if (isApiError(error) && [400, 403, 404, 409, 422].includes(error.status)) {
    const message = typeof error.message === 'string' ? error.message.trim() : '';
    if (message !== '') return message;
  }
  return SAVE_FAILED_MESSAGE;
}
