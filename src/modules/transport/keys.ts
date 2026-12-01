import type { QueryKey } from '@tanstack/react-query';

import type { ChangeNotice } from '@/lib/modules';
import { keys, type ModuleQueryKey } from '@/lib/query';

/**
 * The query keys of the transport module. Every key starts with `transport` (plan section 9.4):
 *
 *   ['transport', 'month', month]     one month of the log: fuel, trips, refuels, totals (GET /transport/trips?month=)
 *   ['transport', 'settings']         the fuel price, the tank, the reserve and the departments (GET /transport/settings)
 *   ['transport', 'report', month]    the report of a month (GET /transport/report?month=)
 *
 * The trips of the shown month persist (the module's `persist: true`), so the log stays readable at the jetty where the signal
 * drops. The export is a file and is never a query.
 */
const base = keys('transport');

export const transportKeys = {
  ...base,
  month: (month: string): ModuleQueryKey => base.custom('month', month),
  settings: (): ModuleQueryKey => base.custom('settings'),
  report: (month: string): ModuleQueryKey => base.custom('report', month),
};

/** Every month, whatever month it is for: what a change makes stale. */
export const MONTH_ROOT = base.custom('month');
export const SETTINGS_ROOT = base.custom('settings');
export const REPORT_ROOT = base.custom('report');

/** What one write of this module leaves stale once the server has answered. */
export function afterWriteKeys(): QueryKey[] {
  return [MONTH_ROOT, REPORT_ROOT];
}

/**
 * A change notice about transport (wave-C.md section 8; the entities are `trip`, `refuel`, `month` and `settings`):
 *
 *   trip       the month it belongs to (its litres, cost and balance) and the report, which counts both
 *   refuel     the month (its balance and refuel list) and the report
 *   month      closed or unlocked: every month (the closing fuel of one is the opening fuel of the next) and the report
 *   settings   the price, the tank, the reserve and the departments: the months (the gauge is drawn against the tank), the
 *              report (its price history) and the settings screen
 *
 * A notice that names something else makes the whole module stale: a refetch that was not needed costs less than a screen that
 * stayed old.
 *
 * Nothing here returns `['home','summary']` or `['notification','counts']` (wave-A.md section 2.5): no Home card and no Inbox
 * count is made from the boat log. Only the queries on screen are fetched again at once (the registry does that).
 */
export function transportNoticeKeys(notice: Pick<ChangeNotice, 'entity'>): QueryKey[] {
  switch (notice.entity) {
    case 'trip':
    case 'refuel':
    case 'month':
      return [MONTH_ROOT, REPORT_ROOT];
    case 'settings':
      return [MONTH_ROOT, REPORT_ROOT, SETTINGS_ROOT];
    default:
      return [base.all()];
  }
}
