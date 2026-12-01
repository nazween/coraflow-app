import type { QueryKey } from '@tanstack/react-query';

import { keys, type ModuleQueryKey } from '@/lib/query';

import type { StatusFilter } from './types';

/**
 * The query keys of the buggy module. Every key starts with `buggy` (plan section 9.4):
 *
 *   ['buggy', 'list', {status}]   the requests, one list per status chip (managers see all, everyone else their own)
 *   ['buggy', 'detail', id]       one request (a manager's answer also holds the people it can be assigned to)
 *   ['buggy', 'open']             the first page of the person's requests, to find their department's open one
 *   ['buggy', 'inbox']            the first three pending requests, for the Inbox section (managers)
 */
export const buggyKeys = keys('buggy');

export const BUGGY_LIST_ROOT = buggyKeys.list();

export function requestListKey(status: StatusFilter): ModuleQueryKey {
  return buggyKeys.list({ status });
}

export function requestDetailKey(id: number | string): ModuleQueryKey {
  return buggyKeys.detail(id);
}

export function openRequestKey(): ModuleQueryKey {
  return buggyKeys.custom('open');
}

export function inboxRequestsKey(): ModuleQueryKey {
  return buggyKeys.custom('inbox');
}

/** What something that waits on a person moves: the Inbox badge and Home's "Needs you" rows. */
const NOTIFICATION_COUNTS = keys('notification').counts();

/**
 * A notice about a buggy request (`request`: created, updated, cancelled) makes everything of the module stale: the lists, the
 * request, the department's open request and the Inbox section. Only the queries on screen are fetched again at once. It also
 * moves the Inbox counts, because a pending request waits on the maintenance team. It leaves Home's summary alone: no Home number
 * shows a buggy request.
 */
export function buggyNoticeKeys(): QueryKey[] {
  return [buggyKeys.all(), NOTIFICATION_COUNTS];
}

/** What a write of this module leaves stale once the server has answered. */
export function afterWriteKeys(): QueryKey[] {
  return [buggyKeys.all(), NOTIFICATION_COUNTS];
}
