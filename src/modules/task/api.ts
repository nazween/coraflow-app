/**
 * The calls of the task module (wave B plan 3.6). Every answer is checked with a zod schema before a screen sees it.
 *
 *   GET    /tasks?scope=&q=&status=&priority=&assignee=&due_from=&due_to=&cursor=   a cursor-paged list
 *   GET    /tasks/counts                  {to_me_open, by_me_open}
 *   GET    /tasks/assignees?q=&only=hod   the people a task can be given to
 *   GET    /tasks/{id}                    one task (404 for somebody who is neither the assignee nor the assigner)
 *   POST   /tasks                         create; 201 with the task; 422 fields
 *   PATCH  /tasks/{id}                    edit (the assigner)
 *   PATCH  /tasks/{id}/status             change the status (the assignee or the assigner)
 *   DELETE /tasks/{id}                    delete (the assigner)
 *   GET    /tasks/{id}/comments           the thread, oldest first
 *   POST   /tasks/{id}/comments           {body}; 201 with the comment
 *   DELETE /tasks/{id}/comments/{commentId}   the author only
 *
 * Reads go straight to the client. The six writes are never sent from a screen: they are entries of the outbox (the "Entry"
 * functions build them), so a write made without a connection waits on the phone and a lost answer never makes a second task or
 * comment (the entry id is the Idempotency-Key).
 */
import { api, type CursorMeta } from '@/lib/api';
import type { Person } from '@/features/workflow';
import type { EnqueueInput } from '@/lib/outbox';
import type { ApiFetched, CursorPageMeta } from '@/lib/query';

import { parseComments, parseCounts, parsePeople, parseTask, parseTaskDetail, parseTasks } from './schemas';
import type { CreateBody, Task, TaskComment, TaskCounts, TaskDetail, TaskFields, TaskFilters, TaskStatus, UpdateBody } from './types';

export const TASK_MODULE = 'task';
export const BASE = '/tasks';

export const CREATE_KIND = 'create';
export const UPDATE_KIND = 'update';
export const STATUS_KIND = 'status';
export const DELETE_KIND = 'delete';
export const COMMENT_ADD_KIND = 'comment_add';
export const COMMENT_REMOVE_KIND = 'comment_remove';

/** How many tasks one page asks for. */
export const PAGE_SIZE = 25;

const UNREADABLE = "We couldn't read that answer. Try again.";

/** The query string of one page of a list: empty filters are left out, and the page size and cursor are added. */
export function taskQuery(filters: TaskFilters, cursor?: string): Record<string, string | number> {
  const query: Record<string, string | number> = { scope: filters.scope };
  const q = filters.q?.trim();
  if (q) query.q = q;
  if (filters.status) query.status = filters.status;
  if (filters.priority) query.priority = filters.priority;
  // Only "By me" has an assignee filter: on the other two lists one of the two people is always me.
  if (filters.assignee && filters.scope === 'by_me') query.assignee = filters.assignee;
  if (filters.due_from) query.due_from = filters.due_from;
  if (filters.due_to) query.due_to = filters.due_to;
  if (cursor) query.cursor = cursor;
  query.limit = PAGE_SIZE;
  return query;
}

/** One page of tasks. `cursor` is undefined for the first page. */
export async function fetchTasks(
  filters: TaskFilters,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<ApiFetched<Task[], CursorPageMeta>> {
  const { data, meta } = await api.get<unknown, CursorMeta>(BASE, { query: taskQuery(filters, cursor), signal });
  return { data: parseTasks(data), meta: { ...meta } };
}

export async function fetchCounts(signal: AbortSignal): Promise<ApiFetched<TaskCounts>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/counts`, { signal });
  return { data: parseCounts(data), meta };
}

export async function fetchTask(id: number | string, signal: AbortSignal): Promise<ApiFetched<TaskDetail>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/${id}`, { signal });
  const task = parseTaskDetail(data);
  if (!task) throw new Error(UNREADABLE);
  return { data: task, meta };
}

export async function fetchComments(id: number | string, signal: AbortSignal): Promise<ApiFetched<TaskComment[]>> {
  const { data, meta } = await api.get<unknown>(`${BASE}/${id}/comments`, { signal });
  return { data: parseComments(data), meta };
}

/** The people a task can be given to, by name or staff ID, at most 50. `hodOnly` adds `only=hod`. */
export async function searchAssignees(hodOnly: boolean, query: string, signal: AbortSignal): Promise<Person[]> {
  const { data } = await api.get<unknown>(`${BASE}/assignees`, {
    query: { q: query.trim() || undefined, only: hodOnly ? 'hod' : undefined, limit: 50 },
    signal,
  });
  return parsePeople(data);
}

// ---------------------------------------------------------------------------------------------------------
// Writes, as outbox entries
// ---------------------------------------------------------------------------------------------------------

/** The fields as the server takes them: the title, the person and the notes are trimmed. */
export function fieldsOf(values: TaskFields): TaskFields {
  return {
    title: values.title.trim(),
    assign_to: values.assign_to.trim(),
    start_date: values.start_date,
    due_date: values.due_date,
    priority: values.priority,
    notes: values.notes.trim(),
  };
}

/** The body of a create: the notes are left out when there are none. */
export function createBody(values: TaskFields): CreateBody {
  const { notes, ...rest } = fieldsOf(values);
  return notes === '' ? rest : { ...rest, notes };
}

export function createEntry(values: TaskFields): EnqueueInput {
  return { module: TASK_MODULE, kind: CREATE_KIND, method: 'POST', path: BASE, body: createBody(values) };
}

/** Only what changed is sent (the server changes only what it gets, and refuses an empty body). */
export function updateEntry(id: number, changes: UpdateBody): EnqueueInput {
  return { module: TASK_MODULE, kind: UPDATE_KIND, method: 'PATCH', path: `${BASE}/${id}`, body: changes };
}

/** The status change, without `notBefore`: `useUndoableAction` adds the 5-second Undo window. */
export function statusEntry(id: number, status: TaskStatus): Omit<EnqueueInput, 'notBefore'> {
  return { module: TASK_MODULE, kind: STATUS_KIND, method: 'PATCH', path: `${BASE}/${id}/status`, body: { status } };
}

export function deleteEntry(id: number): EnqueueInput {
  return { module: TASK_MODULE, kind: DELETE_KIND, method: 'DELETE', path: `${BASE}/${id}` };
}

export function commentAddEntry(taskId: number, body: string): EnqueueInput {
  return { module: TASK_MODULE, kind: COMMENT_ADD_KIND, method: 'POST', path: `${BASE}/${taskId}/comments`, body: { body } };
}

export function commentRemoveEntry(taskId: number, commentId: number): EnqueueInput {
  return { module: TASK_MODULE, kind: COMMENT_REMOVE_KIND, method: 'DELETE', path: `${BASE}/${taskId}/comments/${commentId}` };
}

/** The fields of `values` that differ from what the task holds (`original`), as the server takes them. */
export function changedFields(original: TaskFields, values: TaskFields): UpdateBody {
  const next = fieldsOf(values);
  const before = fieldsOf(original);
  const changes: Record<string, string> = {};
  for (const key of Object.keys(next) as (keyof TaskFields)[]) {
    if (next[key] !== before[key]) changes[key] = next[key];
  }
  return changes as UpdateBody;
}

/** The task a create or an edit answered, as the detail cache holds it. */
export function detailOf(data: unknown): TaskDetail | null {
  return parseTaskDetail(data);
}

/** The task a status change answered (a list row, without notes). */
export function rowOf(data: unknown): Task | null {
  return parseTask(data);
}
