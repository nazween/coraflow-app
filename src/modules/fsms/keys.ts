import type { QueryKey } from '@tanstack/react-query';

import { keys, type ModuleQueryKey } from '@/lib/query';

import type { ChangeNotice } from '@/lib/modules';

/**
 * The query keys of the food safety module. Every key starts with `fsms` (plan section 9.4):
 *
 *   ['fsms', 'bootstrap']                          the person, the outlets and every form definition (persisted: it is what lets a
 *                                                  kitchen fill in a form with no signal)
 *   ['fsms', 'board', outletId, date]              the board of one outlet and day
 *   ['fsms', 'record', id]                         one record with its lines and history
 *   ['fsms', 'day_log', outletId, date]            the lines of an outlet on a day
 *   ['fsms', 'sheet', outletId, tile, month]       the monthly sheet of one tile
 *   ['fsms', 'report', outletId, month]            the month report (the reports screen of C-APP-FSMS-02)
 *   ['fsms', 'settings']                           the settings answer (the settings screen of C-APP-FSMS-02)
 *   ['fsms', 'access']                             the access list (the access screen of C-APP-FSMS-02)
 *
 * The keys of the later task are declared here so that a notice can make them stale without that task editing this file.
 */
const base = keys('fsms');

export const fsmsKeys = {
  ...base,
  bootstrap: (): ModuleQueryKey => base.custom('bootstrap'),
  board: (outletId: number, date: string): ModuleQueryKey => base.custom('board', outletId, date),
  record: (recordId: number | string): ModuleQueryKey => base.custom('record', Number(recordId)),
  dayLog: (outletId: number, date: string): ModuleQueryKey => base.custom('day_log', outletId, date),
  sheet: (outletId: number, tile: string, month: string): ModuleQueryKey => base.custom('sheet', outletId, tile, month),
  report: (outletId: number, month: string): ModuleQueryKey => base.custom('report', outletId, month),
  settings: (): ModuleQueryKey => base.custom('settings'),
  access: (): ModuleQueryKey => base.custom('access'),
};

/** What the lines of a record move: every screen that shows a line, a tile or a count made from lines. */
export function recordNoticeKeys(): QueryKey[] {
  return [base.custom('board'), base.custom('record'), base.custom('day_log'), base.custom('sheet'), base.custom('report')];
}

/** What the settings and the access of the module move: the forms and outlets of the bootstrap, and the two admin lists. */
export function settingsNoticeKeys(): QueryKey[] {
  return [base.custom('bootstrap'), base.custom('settings'), base.custom('access')];
}

/**
 * A change notice about food safety (wave-C.md section 6): `fsms/record/<id>/<created|updated|submitted|verified|rejected|reopened>`
 * for a line or a record, `fsms/settings/null/updated` for the settings and the access. A line makes the boards, records, day
 * logs, sheets and reports stale; a settings change makes the bootstrap and the admin lists stale. A notice that names something
 * else makes both stale: a refetch that was not needed costs less than a screen that stayed old.
 *
 * Nothing here returns `['home','summary']` or `['notification','counts']`: no Home card or Inbox count is made from food safety.
 * Only the queries on screen are fetched again at once (the registry does that).
 */
export function fsmsNoticeKeys(notice: Pick<ChangeNotice, 'entity'>): QueryKey[] {
  if (notice.entity === 'settings') return settingsNoticeKeys();
  if (notice.entity === 'record') return recordNoticeKeys();
  return [...recordNoticeKeys(), ...settingsNoticeKeys()];
}

/** What a write of this module leaves stale once the server has answered. */
export function afterWriteKeys(): QueryKey[] {
  return recordNoticeKeys();
}
