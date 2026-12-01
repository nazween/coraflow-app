import type { QueryKey } from '@tanstack/react-query';

import type { ModuleQueryKey } from '@/lib/query';
import { keys } from '@/lib/query';

/**
 * The query keys of the City Ledger module. Every key starts with `city_ledger` (plan section 9.4):
 *
 *   ['city_ledger', 'mine', month]                  the person's own ledger of one period, paged (GET /city-ledger)
 *   ['city_ledger', 'current']                      the running period's total, for the first paint (GET /city-ledger/current)
 *   ['city_ledger', 'admin', 'list', month, search] the All staff list of a period and a search, paged (GET /admin/city-ledger)
 *   ['city_ledger', 'admin', 'staff', staffId, month]  one person's charges of a period (GET /admin/city-ledger/staff/{staffId})
 *
 * `month` is the period's name, "YYYY-MM" (the month whose 20th ends it). The financial data is never written to disk: the manifest
 * says `persist: false`, and the last answers stay in memory only.
 */
export const ledgerKeys = keys('city_ledger');

export function mineKey(month: string): ModuleQueryKey {
  return ledgerKeys.custom('mine', month);
}

export function currentKey(): ModuleQueryKey {
  return ledgerKeys.custom('current');
}

export function adminListKey(month: string, search: string): ModuleQueryKey {
  return ledgerKeys.custom('admin', 'list', month, search);
}

export function staffKey(staffId: string, month: string): ModuleQueryKey {
  return ledgerKeys.custom('admin', 'staff', staffId, month);
}

/** Matches every cached ledger of the person, whatever the period. */
export const MINE_ROOT: ModuleQueryKey = ledgerKeys.custom('mine');
/** Matches the All staff lists and every staff page. */
export const ADMIN_ROOT: ModuleQueryKey = ledgerKeys.custom('admin');

/**
 * Home's summary (GET /home). It is another module's key, named here because the ledger feeds it: the city ledger card and tile, and
 * the Admin Home "Ledger alerts" card. Whatever changes a person's total or limit makes it stale (wave-A.md section 2.5).
 */
export const HOME_SUMMARY_KEY: QueryKey = keys('home').custom('summary');

/**
 * What a change notice makes stale. The one entity of the module is `ledger` ("this person's ledger changed, refetch the open
 * screen"), and it carries no staff code, so it refreshes everything the module holds, and Home's summary.
 */
export function cityLedgerNoticeKeys(): QueryKey[] {
  return [MINE_ROOT, currentKey(), ADMIN_ROOT, HOME_SUMMARY_KEY];
}
