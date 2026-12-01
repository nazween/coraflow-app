import type { QueryKey } from '@tanstack/react-query';

import type { ChangeNotice } from '@/lib/modules';
import { keys, type DetailId, type ModuleQueryKey } from '@/lib/query';

/**
 * The query keys of the attendance module. Every key starts with `attendance` (plan section 9.4):
 *
 *   ['attendance', 'list']                  the person's sheets and the sections their role adds (GET /attendance-sheets)
 *   ['attendance', 'detail', id]            one sheet (GET /attendance-sheets/{id}); the review screens read the same key
 *   ['attendance', 'new', staffId | null]   the periods on offer for a new sheet (GET /attendance-sheets/new)
 *   ['attendance', 'hr', ...filters]        HR's list (the review task); declared here so one notice reaches it
 *
 * The review task imports this file and adds its own keys under the same root.
 */
export const attendanceKeys = keys('attendance');

export function sheetsListKey(): ModuleQueryKey {
  return attendanceKeys.list();
}

export function sheetKey(id: DetailId) {
  return attendanceKeys.detail(id);
}

/** The new-sheet form; `forStaffId` is the staff ID sysadmin is starting a sheet for, or null for the person's own. */
export function newSheetKey(forStaffId: string | null): ModuleQueryKey {
  return attendanceKeys.custom('new', forStaffId);
}

/** HR's list of approved sheets. The filters make the key longer; `hrKey()` alone is the prefix of all of them. */
export function hrKey(...filters: unknown[]): ModuleQueryKey {
  return attendanceKeys.custom('hr', ...filters);
}

const NOTIFICATION_COUNTS = keys('notification').counts();
const INBOX_COUNTS = keys('inbox').counts();
const HOME_SUMMARY = keys('home').custom('summary');

/**
 * A notice about a sheet (`sheet`: created, updated, submitted, withdrawn, signed, sent_back, returned) makes the lists, the sheet
 * itself and HR's list stale, and the Inbox counts and Home's summary with them, because a submitted sheet waits on an HOD. A
 * list-wide notice (no id) makes every sheet stale.
 */
export function attendanceNoticeKeys(notice: ChangeNotice): QueryKey[] {
  const detail: QueryKey = notice.id === null || notice.id === undefined ? [attendanceKeys.module, 'detail'] : sheetKey(notice.id);
  return [sheetsListKey(), detail, hrKey(), NOTIFICATION_COUNTS, INBOX_COUNTS, HOME_SUMMARY];
}

/** What a write of this module leaves stale once the server has answered: the lists and the counts that wait on an HOD. */
export function afterWriteKeys(id?: DetailId): QueryKey[] {
  return [sheetsListKey(), ...(id === undefined ? [] : [sheetKey(id)]), hrKey(), NOTIFICATION_COUNTS, INBOX_COUNTS, HOME_SUMMARY];
}
