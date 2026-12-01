import { useCallback } from 'react';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';

import type { ApiMeta } from '@/lib/api';
import { useApiInfiniteQuery, useApiQuery, type ApiPage } from '@/lib/query';

import {
  fetchAdminPage,
  fetchCurrent,
  fetchLedgerPage,
  fetchStaffLedger,
  type AdminPageMeta,
  type LedgerPageMeta,
} from './api';
import { ADMIN_ROOT, HOME_SUMMARY_KEY, MINE_ROOT, adminListKey, currentKey, mineKey, staffKey } from './keys';
import type { AmountChange, CurrentLedger, LedgerLimit, LedgerTransaction, StaffLedger, StaffSpend } from './types';

/** The capabilities of the module (wave C plan section 10): everyone signed in, and the ledger administrators. */
export const ACCESS_CAP = 'city_ledger.access';
export const ADMIN_CAP = 'city_ledger.admin';

/** The Home tab: where Back goes when a link or a push opened a ledger screen with nothing under it. */
export const HOME_ROUTE = '/(tabs)/home';

/** The person's own ledger of a period, paged (GET /city-ledger). `data.items` holds the charges of every loaded page. */
export function useLedger(month: string, enabled = true) {
  return useApiInfiniteQuery<LedgerTransaction, LedgerPageMeta>(
    mineKey(month),
    ({ cursor, signal }) => fetchLedgerPage(month, cursor, signal),
    { enabled, persist: false },
  );
}

/** The running period's total (GET /city-ledger/current), for the first paint of the hero amount while the full ledger loads. */
export function useCurrentLedger(enabled = true) {
  return useApiQuery<CurrentLedger, ApiMeta>(currentKey(), ({ signal }) => fetchCurrent(signal), { enabled, persist: false });
}

/** The All staff list of a period and a search, paged (GET /admin/city-ledger). */
export function useAdminLedger(month: string, search: string, enabled = true) {
  return useApiInfiniteQuery<StaffSpend, AdminPageMeta>(
    adminListKey(month, search),
    ({ cursor, signal }) => fetchAdminPage(month, search, cursor, signal),
    { enabled, persist: false },
  );
}

/**
 * What is in memory about a period of the person's own ledger, and whether reading it failed, without asking for anything: for the
 * period that is still on screen while another one is on its way (see `usePeriodSwap`).
 */
export function useLedgerAsShown(month: string) {
  return useLedger(month, false);
}

/** The same for the All staff list of a period and a search. */
export function useAdminLedgerAsShown(month: string, search: string) {
  return useAdminLedger(month, search, false);
}

/** One person's charges of a period (GET /admin/city-ledger/staff/{staffId}). */
export function useStaffLedger(staffId: string, month: string, enabled = true) {
  return useApiQuery<StaffLedger, ApiMeta>(staffKey(staffId, month), ({ signal }) => fetchStaffLedger(staffId, month, signal), {
    enabled,
    persist: false,
  });
}

/** Whether an error is the server's 403 (or shaped like it): the person's access was taken away. */
export function isForbiddenError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 403 || code === 'forbidden';
}

/** The facts about the whole period that ride in the first page's `meta`, or undefined while nothing has loaded. */
export function ledgerHeaderOf(data: InfiniteData<ApiPage<LedgerTransaction[], LedgerPageMeta>> | undefined) {
  return data?.pages[0]?.meta.ledger;
}

/** The facts of the All staff list that ride in the first page's `meta`. */
export function adminHeaderOf(data: InfiniteData<ApiPage<StaffSpend[], AdminPageMeta>> | undefined) {
  return data?.pages[0]?.meta.header;
}

// ------------------------------------------------------------------------------------------------ cache writes

/**
 * Writes the limit the server stored into every cached ledger of the person and into the first-paint answer, so the gauge moves
 * when the sheet closes, before the refetch that the change notice also causes.
 */
export function applyLimit(client: QueryClient, limit: LedgerLimit): void {
  client.setQueriesData<InfiniteData<ApiPage<LedgerTransaction[], LedgerPageMeta>>>({ queryKey: MINE_ROOT }, (old) =>
    old
      ? { ...old, pages: old.pages.map((page) => ({ ...page, meta: { ...page.meta, ledger: { ...page.meta.ledger, limit } } })) }
      : old,
  );
  client.setQueriesData<ApiPage<CurrentLedger, ApiMeta>>({ queryKey: currentKey() }, (old) =>
    old ? { ...old, data: { ...old.data, limit: { enabled: limit.enabled, limit: limit.limit } } } : old,
  );
}

/**
 * Writes an edited charge and the new total of the person's period, as the server answered them, into the cached staff page. The
 * totals come from the answer, never from a sum on the phone.
 */
export function applyAmountChange(client: QueryClient, staffId: string, month: string, change: AmountChange): void {
  client.setQueryData<ApiPage<StaffLedger, ApiMeta>>(staffKey(staffId, month), (old) =>
    old
      ? {
          ...old,
          data: {
            ...old.data,
            totalAmount: change.totalAmount,
            transactions: old.data.transactions.map((item) => (item.id === change.transaction.id ? change.transaction : item)),
          },
        }
      : old,
  );
}

/**
 * After an amount edit the All staff lists (the person's amount and count), the person's own ledger and Home are stale: the server
 * recomputes the person's totals, which Home's city ledger card and the Admin Home "Ledger alerts" card are drawn from. With
 * realtime off nothing else tells Home, so this is what makes it read again.
 */
export function invalidateAfterAmountChange(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: [...ADMIN_ROOT, 'list'], refetchType: 'active' });
  void client.invalidateQueries({ queryKey: MINE_ROOT, refetchType: 'active' });
  void client.invalidateQueries({ queryKey: currentKey(), refetchType: 'active' });
  void client.invalidateQueries({ queryKey: HOME_SUMMARY_KEY, refetchType: 'active' });
}

// ------------------------------------------------------------------------------------------------ navigation

/** `router.push` for a route string. */
export function useGo() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href as never), [router]);
}

/** Back one screen, or to the Home tab when this screen was the first of its stack (a link or a push opened it). */
export function useGoBack(fallback: string = HOME_ROUTE) {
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
