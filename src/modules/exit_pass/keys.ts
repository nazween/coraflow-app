import type { QueryKey } from '@tanstack/react-query';

import type { ChangeNotice } from '@/lib/modules';
import { keys, type ListFilters, type ModuleQueryKey } from '@/lib/query';

/**
 * The query keys of the exit pass module. Every key starts with `exit_pass` (plan section 9.4):
 *
 *   ['exit_pass', 'list', {scope, ...filters}]   a list of passes ("mine" for the hub, "all" for the sysadmin screen)
 *   ['exit_pass', 'detail', id]                  one pass
 *   ['exit_pass', 'form']                        the choice lists, the open pass and today (GET /exit-passes/form)
 *   ['exit_pass', 'counts']                      the counts of the approvals and the gate (part 2)
 *
 * Part 2 (approvals and the gate) adds its own keys under the same root, so a notice that names the root refreshes them too.
 */
export const exitPassKeys = keys('exit_pass');

export const EXIT_PASS_LIST_ROOT = exitPassKeys.list();

export function passListKey(filters: ListFilters): ModuleQueryKey {
  return exitPassKeys.list(filters);
}

export function passDetailKey(id: number | string): ModuleQueryKey {
  return exitPassKeys.detail(id);
}

export function passFormKey(): ModuleQueryKey {
  return exitPassKeys.custom('form');
}

/** What something that waits on a person moves: the Inbox badge and Home's "Needs you" rows. */
const NOTIFICATION_COUNTS = keys('notification').counts();
const HOME_SUMMARY = keys('home').custom('summary');

/**
 * A notice about an exit pass (`pass`: created, updated, deleted, approved, rejected, cleared, gate_rejected, expired) makes
 * everything of the module stale: the person's own list, the pass itself, the form's open pass and, for part 2, the approvals and
 * the gate. Only the queries on screen are fetched again at once; the others are marked stale. It also moves the Inbox counts (a
 * pass waits on an approver) and Home's summary (a number on the Home card).
 */
export function exitPassNoticeKeys(_notice: ChangeNotice): QueryKey[] {
  return [exitPassKeys.all(), NOTIFICATION_COUNTS, HOME_SUMMARY];
}

/** What a write of this module leaves stale once the server has answered. */
export function afterWriteKeys(): QueryKey[] {
  return [exitPassKeys.all(), NOTIFICATION_COUNTS, HOME_SUMMARY];
}
