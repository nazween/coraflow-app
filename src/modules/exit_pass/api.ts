/**
 * The calls of the exit pass module, part 1 (wave B plan 3.1). Every answer is checked with a zod schema before a screen sees it.
 *
 *   GET    /exit-passes/form              the choice lists, the person's open pass and today
 *   GET    /exit-passes/colleagues?q=     the people an HOD or Admin may ask for (capability create_for_others)
 *   GET    /exit-passes?scope=&...        a cursor-paged list: mine, or all (capability view_all)
 *   GET    /exit-passes/{id}              one pass
 *   POST   /exit-passes                   create; 409 open_pass_exists; 422 fields
 *   PATCH  /exit-passes/{id}              edit while the pass waits for the HOD; 409 locked
 *   DELETE /exit-passes/{id}              withdraw (the owner) or delete (an approver); 409 locked or stale
 *   POST   /exit-passes/on-behalf         up to 30 people at once: {created, skipped}
 *
 * Reads go straight to the client. The four writes are never sent from a screen: they are entries of the outbox (`createEntry`,
 * `updateEntry`, `deleteEntry`, `onBehalfEntry` build them), so a write made without a connection waits on the phone and a lost
 * answer never makes a second pass (the entry id is the Idempotency-Key).
 */
import { api, type CursorMeta } from '@/lib/api';
import { todayYmd } from '@/features/datetime';
import type { Person } from '@/features/workflow';
import type { EnqueueInput } from '@/lib/outbox';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { parseForm, parsePass, parsePasses, parsePeople } from './schemas';
import type { CreateBody, ExitPass, OnBehalfBody, PassFields, PassFilters, PassForm } from './types';

export const EXIT_PASS_MODULE = 'exit_pass';
export const BASE = '/exit-passes';

export const CREATE_KIND = 'create';
export const UPDATE_KIND = 'update';
export const DELETE_KIND = 'delete';
export const ON_BEHALF_KIND = 'on_behalf';

/** How many passes one page asks for. */
export const PAGE_SIZE = 25;

const UNREADABLE = "We couldn't read that answer. Try again.";

export async function fetchPassForm(signal: AbortSignal): Promise<ApiFetched<PassForm>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/form`, { signal });
  return { data: parseForm(data, todayYmd()), meta };
}

/** One page of passes. `cursor` is undefined for the first page. */
export async function fetchPasses(
  filters: PassFilters,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<ApiFetched<ExitPass[], CursorPageMeta>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(BASE, {
    query: {
      scope: filters.scope,
      q: filters.q ? filters.q : undefined,
      stage: filters.stage,
      leave_type: filters.leave_type,
      from: filters.from,
      to: filters.to,
      cursor,
      limit: PAGE_SIZE,
    },
    signal,
  });
  return { data: parsePasses(data), meta: { ...meta } };
}

export async function fetchPass(id: number | string, signal: AbortSignal): Promise<ApiFetched<ExitPass>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/${id}`, { signal });
  const pass = parsePass(data);
  if (!pass) throw new Error(UNREADABLE);
  return { data: pass, meta };
}

/** The colleagues picker's search: the people the on-behalf rule accepts, by name, at most 50. */
export async function searchColleagues(query: string, signal: AbortSignal): Promise<Person[]> {
  const { data } = await api.get<unknown>(`${BASE}/colleagues`, { query: { q: query.trim() || undefined, limit: 50 }, signal });
  return parsePeople(data);
}

// ---------------------------------------------------------------------------------------------------------
// Writes, as outbox entries
// ---------------------------------------------------------------------------------------------------------

/** The five fields as the server takes them: the destination is trimmed. */
export function fieldsOf(values: PassFields): PassFields {
  return {
    departure_date: values.departure_date,
    return_date: values.return_date,
    destination: values.destination.trim(),
    transfer_mode: values.transfer_mode,
    leave_type: values.leave_type,
  };
}

export function createEntry(values: PassFields, forStaffId?: string | null): EnqueueInput {
  const body: CreateBody = { ...fieldsOf(values), ...(forStaffId ? { for_staff_id: forStaffId } : {}) };
  return { module: EXIT_PASS_MODULE, kind: CREATE_KIND, method: 'POST', path: BASE, body };
}

/** Only what changed is sent (the server changes only what it gets, and refuses an empty body). */
export function updateEntry(id: number, changes: Partial<PassFields>): EnqueueInput {
  return { module: EXIT_PASS_MODULE, kind: UPDATE_KIND, method: 'PATCH', path: `${BASE}/${id}`, body: changes };
}

export function deleteEntry(id: number): EnqueueInput {
  return { module: EXIT_PASS_MODULE, kind: DELETE_KIND, method: 'DELETE', path: `${BASE}/${id}` };
}

export function onBehalfEntry(staffIds: readonly string[], values: PassFields): EnqueueInput {
  const body: OnBehalfBody = { staff_ids: [...staffIds], ...fieldsOf(values) };
  return { module: EXIT_PASS_MODULE, kind: ON_BEHALF_KIND, method: 'POST', path: `${BASE}/on-behalf`, body };
}

/** The fields of `values` that differ from `original`. */
export function changedFields(original: PassFields, values: PassFields): Partial<PassFields> {
  const next = fieldsOf(values);
  const changes: Partial<PassFields> = {};
  for (const key of Object.keys(next) as (keyof PassFields)[]) {
    if (next[key] !== original[key]) changes[key] = next[key];
  }
  return changes;
}
