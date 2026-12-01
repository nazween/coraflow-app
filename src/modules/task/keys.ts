import type { QueryKey } from '@tanstack/react-query';

import type { ChangeNotice } from '@/lib/modules';
import { keys, type ModuleQueryKey } from '@/lib/query';

import type { TaskFilters } from './types';

/**
 * The query keys of the task module. Every key starts with `task` (plan section 9.4):
 *
 *   ['task', 'list', {scope, ...filters}]   a list of tasks: "to_me", "by_me" or "history", with the filters of the screen
 *   ['task', 'detail', id]                  one task
 *   ['task', 'comments', id]                the thread of one task, oldest first
 *   ['task', 'counts']                      the open counts over the segmented control (GET /tasks/counts)
 */
export const taskKeys = keys('task');

export const TASK_LIST_ROOT = taskKeys.list();

/** A list's key. Empty filters are left out, so "no search" and "an empty search" are one list. */
export function taskListKey(filters: TaskFilters): ModuleQueryKey {
  const clean: Record<string, unknown> = { scope: filters.scope };
  for (const [name, value] of Object.entries(filters)) {
    if (name !== 'scope' && typeof value === 'string' && value !== '') clean[name] = value;
  }
  return taskKeys.list(clean);
}

export function taskDetailKey(id: number | string): ModuleQueryKey {
  return taskKeys.detail(id);
}

export function taskCommentsKey(id: number | string): ModuleQueryKey {
  return taskKeys.custom('comments', typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : id);
}

export function taskCountsKey(): ModuleQueryKey {
  return taskKeys.counts();
}

/** What something that waits on a person moves: the Inbox badge and Home's "Needs you" rows. */
const NOTIFICATION_COUNTS = keys('notification').counts();
const HOME_SUMMARY = keys('home').custom('summary');

/**
 * A notice about a task (`task`: created, updated, status_changed, deleted; `comment`: created, deleted, whose id is the task's)
 * makes the lists, the counts, the task itself and its thread stale; only the queries on screen are fetched again at once. It also
 * moves the Inbox counts (an open task waits on its assignee) and Home's summary (a number on the Home card). A notice with no id
 * names no task, so it reaches every detail and thread.
 */
export function taskNoticeKeys(notice: ChangeNotice): QueryKey[] {
  const keysList: QueryKey[] = [TASK_LIST_ROOT, taskCountsKey()];
  if (notice.id === null) keysList.push(taskKeys.all());
  else keysList.push(taskDetailKey(notice.id), taskCommentsKey(notice.id));
  keysList.push(NOTIFICATION_COUNTS, HOME_SUMMARY);
  return keysList;
}

/** What a write of this module leaves stale once the server has answered. */
export function afterWriteKeys(): QueryKey[] {
  return [taskKeys.all(), NOTIFICATION_COUNTS, HOME_SUMMARY];
}
