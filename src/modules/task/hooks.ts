/**
 * Hooks the task screens share: going back, a task, its thread and the counts as queries, and the writes still on the phone.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import { useOutbox, type OutboxEntry } from '@/lib/outbox';
import { useApiInfiniteQuery, useApiQuery } from '@/lib/query';

import { COMMENT_ADD_KIND, CREATE_KIND, TASK_MODULE, fetchComments, fetchCounts, fetchTask, fetchTasks } from './api';
import { findInLists, toRow } from './cache';
import { taskCommentsKey, taskCountsKey, taskDetailKey, taskListKey } from './keys';
import { taskIdOfPath } from './outbox';
import type { TaskDetail, TaskFilters } from './types';

export const HUB_ROUTE = '/m/task';
export const NEW_ROUTE = `${HUB_ROUTE}/new`;

export function taskRoute(id: number | string): string {
  return `${HUB_ROUTE}/${id}`;
}

export function editRoute(id: number | string): string {
  return `${HUB_ROUTE}/${id}/edit`;
}

/** Back to where the screen was opened from; with nothing under it (a link or a push), to `fallback`. */
export function useGoBack(fallback: string = HUB_ROUTE) {
  const router = useRouter();
  return useCallback(() => {
    let canGoBack = false;
    try {
      canGoBack = router.canGoBack();
    } catch {
      canGoBack = false;
    }
    if (canGoBack) router.back();
    else router.replace(fallback as never);
  }, [router, fallback]);
}

/** Opens a route of this module (or any route string). */
export function useOpen() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** The server said 403, or the error is shaped like it. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/** The server said 404, or the error is shaped like it. */
export function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 'not_found';
}

/** A route parameter that is the id of a task: digits only. */
export function taskIdOf(param: string | string[] | undefined): number | null {
  const text = Array.isArray(param) ? param[0] : param;
  if (typeof text !== 'string' || !/^[1-9]\d{0,9}$/.test(text)) return null;
  return Number(text);
}

/** What a task detail shows before its own answer is here: the row of a list the person has already loaded, without notes. */
function placeholderOf(task: ReturnType<typeof findInLists>): TaskDetail | undefined {
  return task ? { ...toRow(task), notes: null, photos: [], comments_count: 0 } : undefined;
}

/**
 * One task. A row of a list the person has already loaded is shown at once while the detail is fetched, so opening a row never
 * starts with an empty screen (`isPlaceholderData` is then true: the notes and photos are not here yet).
 */
export function useTask(id: number | null) {
  const client = useQueryClient();
  return useApiQuery(taskDetailKey(id ?? 0), ({ signal }) => fetchTask(id as number, signal), {
    enabled: id !== null,
    placeholderData: () => {
      const found = id === null ? undefined : placeholderOf(findInLists(client, id));
      return found ? { data: found, meta: {} } : undefined;
    },
  });
}

/** The thread of one task, oldest first. */
export function useComments(id: number | null, enabled = true) {
  return useApiQuery(taskCommentsKey(id ?? 0), ({ signal }) => fetchComments(id as number, signal), {
    enabled: enabled && id !== null,
    select: (page) => page.data,
  });
}

/** The two open counts over the segmented control. */
export function useCounts(enabled = true) {
  return useApiQuery(taskCountsKey(), ({ signal }) => fetchCounts(signal), { enabled, select: (page) => page.data });
}

/** One list of tasks as a cursor-paged query. The Inbox section reads the same query as the "To me" tab. */
export function useTaskList(filters: TaskFilters, enabled = true) {
  return useApiInfiniteQuery(taskListKey(filters), ({ cursor, signal }) => fetchTasks(filters, cursor, signal), { enabled });
}

/** A write of this module that is still on the phone: waiting, being sent, or refused by the server. */
export interface PendingItem {
  entry: OutboxEntry;
  /** The server refused it: the row says "Not sent". */
  failed: boolean;
}

function isPending(entry: OutboxEntry): boolean {
  return entry.state === 'pending' || entry.state === 'sending' || entry.state === 'dead';
}

/** The creates of this module that show as "Sending" rows on the list, newest first. */
export function pendingCreatesOf(entries: readonly OutboxEntry[]): PendingItem[] {
  return entries
    .filter((entry) => entry.module === TASK_MODULE && entry.kind === CREATE_KIND && isPending(entry))
    .map((entry): PendingItem => ({ entry, failed: entry.state === 'dead' }))
    .sort((a, b) => b.entry.createdAt - a.entry.createdAt);
}

/** The comments of one task that are still on the phone, oldest first. */
export function pendingCommentsOf(entries: readonly OutboxEntry[], taskId: number | null): PendingItem[] {
  if (taskId === null) return [];
  return entries
    .filter((entry) => entry.module === TASK_MODULE && entry.kind === COMMENT_ADD_KIND && isPending(entry) && taskIdOfPath(entry.path) === taskId)
    .map((entry): PendingItem => ({ entry, failed: entry.state === 'dead' }))
    .sort((a, b) => a.entry.createdAt - b.entry.createdAt);
}

/** The creates still on the phone, kept up to date. */
export function usePendingCreates(): { items: PendingItem[]; loaded: boolean } {
  const { entries, loaded } = useOutbox(TASK_MODULE);
  const items = useMemo(() => pendingCreatesOf(entries), [entries]);
  return { items, loaded };
}

/** The comments of one task still on the phone, kept up to date. */
export function usePendingComments(taskId: number | null): PendingItem[] {
  const { entries } = useOutbox(TASK_MODULE);
  return useMemo(() => pendingCommentsOf(entries, taskId), [entries, taskId]);
}

/** A refused entry by id, for the form that reopens with its values. `loaded` is false until the outbox has been read. */
export function useRefusedEntry(entryId: string | undefined): { entry: OutboxEntry | null; loaded: boolean } {
  const { entries, loaded } = useOutbox(TASK_MODULE);
  const entry = useMemo(
    () => (entryId ? (entries.find((candidate) => candidate.id === entryId && candidate.state === 'dead') ?? null) : null),
    [entries, entryId],
  );
  return { entry, loaded };
}

/** The value once it has stopped changing for `ms`. The first value is returned at once. */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(settled, value)) return undefined;
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}
