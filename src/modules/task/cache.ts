/**
 * Changes to the cached tasks: the optimistic edits of a write that waits in the outbox, and putting things back when the server
 * refuses it.
 *
 * The cache holds the API envelope. A list is an infinite query (`{ pages: [{ data: Task[], meta }], pageParams }`), a detail is
 * `{ data: TaskDetail, meta }`, a thread is `{ data: TaskComment[], meta }` and the counts are `{ data: TaskCounts, meta }`. Every
 * function keeps those shapes and keeps a query's age, so a tap does not make a list look freshly fetched. Nothing here logs.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { TASK_LIST_ROOT, taskCommentsKey, taskCountsKey, taskDetailKey } from './keys';
import { isClosed, normalizeStatus } from './status';
import type { Task, TaskComment, TaskCounts, TaskDetail, TaskFilters, TaskStatus } from './types';

interface ListPage {
  data: Task[];
  meta?: Record<string, unknown>;
}
interface ListData {
  pages: ListPage[];
  pageParams?: unknown[];
}
interface Envelope<T> {
  data: T;
  meta?: Record<string, unknown>;
}

/** Cached queries as they were: where a refused write puts them back. */
export type Captured = [QueryKey, unknown][];

function isListData(data: unknown): data is ListData {
  return typeof data === 'object' && data !== null && Array.isArray((data as ListData).pages);
}

function isEnvelope(data: unknown): data is Envelope<unknown> {
  return typeof data === 'object' && data !== null && (data as Envelope<unknown>).data !== undefined && (data as Envelope<unknown>).data !== null;
}

/** Every list and the counts in the cache, and the detail and thread of `id` when it is asked for, exactly as they are now. */
export function capture(client: QueryClient, id?: number): Captured {
  const captured: Captured = client.getQueriesData({ queryKey: TASK_LIST_ROOT }).map(([key, data]) => [key, data]);
  const counts = client.getQueryData(taskCountsKey());
  if (counts !== undefined) captured.push([taskCountsKey(), counts]);
  if (id !== undefined) {
    const detail = client.getQueryData(taskDetailKey(id));
    if (detail !== undefined) captured.push([taskDetailKey(id), detail]);
    const comments = client.getQueryData(taskCommentsKey(id));
    if (comments !== undefined) captured.push([taskCommentsKey(id), comments]);
  }
  return captured;
}

/** Puts captured queries back. */
export function restore(client: QueryClient, captured: Captured): void {
  for (const [key, data] of captured) client.setQueryData(key, data);
}

/** The filters a list's key carries (`['task', 'list', {scope, ...}]`), or null for a key that is not a list's. */
function filtersOf(key: QueryKey): TaskFilters | null {
  const filters = key[2];
  return typeof filters === 'object' && filters !== null && typeof (filters as TaskFilters).scope === 'string' ? (filters as TaskFilters) : null;
}

/**
 * Whether a list shows a task with this status. "To me" and "By me" show the open tasks, "History" the closed ones; a status
 * filter replaces that on the open lists (the server does the same) and narrows History.
 */
export function listWants(filters: TaskFilters, status: TaskStatus): boolean {
  if (filters.status) {
    if (normalizeStatus(filters.status) !== status) return false;
    return filters.scope !== 'history' || isClosed(status);
  }
  return filters.scope === 'history' ? isClosed(status) : !isClosed(status);
}

function mapLists(client: QueryClient, change: (rows: Task[], filters: TaskFilters | null) => Task[]): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...TASK_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    const filters = filtersOf(query.queryKey);
    let touched = false;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data)) return page;
      const rows = change(page.data, filters);
      if (rows !== page.data) touched = true;
      return rows === page.data ? page : { ...page, data: rows };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
}

function patchDetail(client: QueryClient, id: number, change: (task: TaskDetail) => TaskDetail): void {
  const query = client.getQueryCache().find({ queryKey: taskDetailKey(id), exact: true });
  const data = query?.state.data;
  if (query && isEnvelope(data)) {
    client.setQueryData(query.queryKey, { ...data, data: change(data.data as TaskDetail) }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/**
 * Changes the fields of a task in every list that holds it and in its detail. After a change of status, a list that no longer
 * shows such a task (a completed task leaves "To me") lets it go.
 */
export function patchTask(client: QueryClient, id: number, changes: Partial<TaskDetail>): void {
  // A list row has no notes, photos or comment count: those go to the detail only.
  const { notes: _notes, photos: _photos, comments_count: _count, ...rowChanges } = changes;
  mapLists(client, (rows, filters) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) return rows;
    const next = { ...row, ...rowChanges } as Task;
    if (filters && rowChanges.status !== undefined && !listWants(filters, next.status)) return rows.filter((candidate) => candidate.id !== id);
    return rows.map((candidate) => (candidate.id === id ? next : candidate));
  });
  patchDetail(client, id, (task) => ({ ...task, ...changes }));
}

/** The task leaves every list (a deleted task). Its detail stays until the server has answered, so an open screen never refetches a task that is going away. */
export function removeTask(client: QueryClient, id: number): void {
  mapLists(client, (rows) => (rows.some((row) => row.id === id) ? rows.filter((row) => row.id !== id) : rows));
}

/** The row of a list for a task: a detail without its notes, photos and comment count. */
export function toRow(task: Task | TaskDetail): Task {
  return {
    id: task.id,
    title: task.title,
    priority: task.priority,
    status: task.status,
    start_date: task.start_date,
    due_date: task.due_date,
    assigned_to: task.assigned_to,
    assigned_by: task.assigned_by,
    is_audit: task.is_audit,
    overdue: task.overdue,
    can: task.can,
  };
}

/** Puts a task the server answered over its row in every list, and into its detail (a row answer keeps the detail's notes and photos). */
export function putTask(client: QueryClient, task: Task | TaskDetail): void {
  const row = toRow(task);
  mapLists(client, (rows, filters) => {
    if (!rows.some((candidate) => candidate.id === task.id)) return rows;
    if (filters && !listWants(filters, row.status)) return rows.filter((candidate) => candidate.id !== task.id);
    return rows.map((candidate) => (candidate.id === task.id ? row : candidate));
  });
  if ('notes' in task) {
    client.setQueryData(taskDetailKey(task.id), { data: task, meta: {} });
  } else {
    patchDetail(client, task.id, (detail) => ({ ...detail, ...row }));
  }
}

/**
 * A task this person has just made goes to the top of their own unfiltered "By me" list, unless it is already there. The list is
 * asked again right after and puts it where its due date sorts it.
 */
export function prependCreated(client: QueryClient, task: Task | TaskDetail): void {
  const row = toRow(task);
  for (const query of client.getQueryCache().findAll({ queryKey: [...TASK_LIST_ROOT] })) {
    const filters = filtersOf(query.queryKey);
    if (!filters || filters.scope !== 'by_me' || Object.keys(filters).some((name) => name !== 'scope')) continue;
    const data = query.state.data;
    if (!isListData(data) || data.pages.length === 0) continue;
    if (data.pages.some((page) => Array.isArray(page?.data) && page.data.some((candidate) => candidate.id === row.id))) continue;
    const [first, ...rest] = data.pages;
    client.setQueryData(
      query.queryKey,
      { ...data, pages: [{ ...first, data: [row, ...(Array.isArray(first?.data) ? first.data : [])] }, ...rest] },
      { updatedAt: query.state.dataUpdatedAt },
    );
  }
}

/** A task found in a list the person has already loaded, so a detail can open at once with what the row knew. */
export function findInLists(client: QueryClient, id: number): Task | undefined {
  for (const [, data] of client.getQueriesData({ queryKey: TASK_LIST_ROOT })) {
    if (!isListData(data)) continue;
    for (const page of data.pages) {
      const found = Array.isArray(page?.data) ? page.data.find((row) => row.id === id) : undefined;
      if (found) return found;
    }
  }
  return undefined;
}

/** Adds to the two open counts (a task that closes or reopens). A count never goes below nothing. */
export function adjustCounts(client: QueryClient, change: { to_me?: number; by_me?: number }): void {
  const query = client.getQueryCache().find({ queryKey: taskCountsKey(), exact: true });
  const data = query?.state.data;
  if (!query || !isEnvelope(data)) return;
  const counts = data.data as TaskCounts;
  const next: TaskCounts = {
    to_me_open: Math.max(0, counts.to_me_open + (change.to_me ?? 0)),
    by_me_open: Math.max(0, counts.by_me_open + (change.by_me ?? 0)),
  };
  client.setQueryData(query.queryKey, { ...data, data: next }, { updatedAt: query.state.dataUpdatedAt });
}

// ---------------------------------------------------------------------------------------------------------
// The thread
// ---------------------------------------------------------------------------------------------------------

function patchThread(client: QueryClient, taskId: number, change: (comments: TaskComment[]) => TaskComment[]): void {
  const query = client.getQueryCache().find({ queryKey: taskCommentsKey(taskId), exact: true });
  const data = query?.state.data;
  if (query && isEnvelope(data) && Array.isArray(data.data)) {
    client.setQueryData(query.queryKey, { ...data, data: change(data.data as TaskComment[]) }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** Takes a comment out of its thread, and one off the task's count. */
export function removeComment(client: QueryClient, taskId: number, commentId: number): void {
  let removed = false;
  patchThread(client, taskId, (comments) => {
    if (!comments.some((comment) => comment.id === commentId)) return comments;
    removed = true;
    return comments.filter((comment) => comment.id !== commentId);
  });
  if (removed) patchDetail(client, taskId, (task) => ({ ...task, comments_count: Math.max(0, task.comments_count - 1) }));
}

/** Adds a comment the server answered to the end of its thread (once), and one to the task's count. */
export function appendComment(client: QueryClient, taskId: number, comment: TaskComment): void {
  let added = false;
  patchThread(client, taskId, (comments) => {
    if (comments.some((candidate) => candidate.id === comment.id)) return comments;
    added = true;
    return [...comments, comment];
  });
  if (added) patchDetail(client, taskId, (task) => ({ ...task, comments_count: task.comments_count + 1 }));
}
