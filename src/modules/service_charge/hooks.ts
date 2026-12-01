import { useCallback, useEffect, useRef, useState } from 'react';
import { keepPreviousData, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { useLiveQuery } from '@/features/opskit';
import { isApiError, type ApiMeta } from '@/lib/api';
import { useCan } from '@/lib/modules';
import { requireOnline } from '@/lib/net';
import { invalidateForNotice, useApiQuery, type ApiPage } from '@/lib/query';
import { haptic, toast, type ErrorLike } from '@/ui';

import { deleteMonth, fetchCurrent, fetchManagePage, fetchServiceCharge, saveMonth } from './api';
import { pageCountOf } from './format';
import { ACCESS_CAP, MANAGE_CAP, currentKey, listKey, manageKey, manageRoot, serviceChargeNoticeKeys } from './keys';
import { isFinalAnswer, useRetryKeys, type WriteIdentity } from './retryKey';
import { saveMonthBody, type CurrentCharge, type ManagedMonth, type ManagePageMeta, type MonthFormValues, type SaveAnswer, type ServiceCharge } from './schemas';

type SummaryPage = ApiPage<ServiceCharge, ApiMeta>;
type ManagePage = ApiPage<ManagedMonth[], ManagePageMeta>;

/**
 * Why the screen reads again every time it opens (`refetchOnMount: 'always'`), although the app's answers stay fresh for 30 seconds:
 * a tap on the "Service Charge Updated" notification opens this screen, and it must show the amount that was just saved. With the
 * socket down nothing made the old answer stale, and an answer from a moment ago would otherwise be shown as if it were current.
 * Both reads are small. `useLiveQuery` adds the read when the screen is shown again after it was under another one.
 */
const ALWAYS_ON_MOUNT = { refetchOnMount: 'always' } as const;

/** The last six months, the latest amount, this month and the manage rule (GET /service-charge), without its envelope. */
export function useServiceCharge(enabled = true) {
  return useLiveQuery<ServiceCharge, ApiMeta, ServiceCharge>(listKey(), ({ signal }) => fetchServiceCharge(signal), {
    ...ALWAYS_ON_MOUNT,
    enabled,
    select: (page) => page.data,
  });
}

/** The newest amount (GET /service-charge/current): the first paint of the hero while the list loads. */
export function useCurrentCharge(enabled = true) {
  return useLiveQuery<CurrentCharge, ApiMeta, CurrentCharge>(currentKey(), ({ signal }) => fetchCurrent(signal), {
    ...ALWAYS_ON_MOUNT,
    enabled,
    select: (page) => page.data,
  });
}

/**
 * One page of the manage list (GET /admin/service-charge?page=). While another page is on its way, the one on screen stays
 * (`keepPreviousData`), so nothing flashes; `isPlaceholderData` says that the rows are the old page's.
 */
export function useManagePage(page: number, enabled = true) {
  return useApiQuery<ManagedMonth[], ManagePageMeta>(manageKey(page), ({ signal }) => fetchManagePage(page, signal), {
    ...ALWAYS_ON_MOUNT,
    enabled,
    placeholderData: keepPreviousData,
  });
}

/** The list answer as the cache holds it right now, or undefined. */
export function cachedSummary(client: QueryClient): ServiceCharge | undefined {
  return client.getQueryData<SummaryPage>(listKey())?.data;
}

/** What the pages of the manage list that are loaded say about a month (see `knowMonths`). */
export type MonthStanding = 'recorded' | 'new' | 'unknown';

/** The months the form of a new month may land on, and what they prove about one that is not among them. */
export interface KnownMonths {
  /** Every month of every page of the manage list the cache holds, newest first. */
  readonly rows: readonly ManagedMonth[];
  /** Whether a month is recorded, is proven not to be, or may be on a page that was never loaded. */
  standing(month: string): MonthStanding;
}

/**
 * The months the form may land on, and what they prove about a month that is not among them.
 *
 * The rows are every month of every page of the manage list the cache holds, newest first. `shown` are the rows that are on screen:
 * they win, so the list is never behind what the person is looking at.
 *
 * A month that is in none of the rows is called new only when the loaded pages prove it. The list is newest first, twelve to a page:
 *
 *  - a recorded month newer than the oldest row of the first page would be on that page;
 *  - when every page is loaded, a month that is on none of them is not recorded.
 *
 * Only a page that is up to date proves anything. A page that a notice or a write has marked out of date (the cache reads only the
 * page on screen again, so the others keep their old rows), and a page read before `since` (the moment the screen opened, so a page
 * restored from the disk or read on an earlier visit), still gives its months, but proves nothing: a month added since may be missing
 * from it. Pages that name different totals were read from a list that changed in between, and prove nothing either.
 *
 * Anything else is `unknown`: the month may be on a page that was never opened, or was added since a page was read. Saving it would
 * replace it and tell every staff member, so the form must not say that it is not recorded.
 */
export function knowMonths(client: QueryClient, shown: readonly ManagedMonth[] = [], since = 0): KnownMonths {
  const byMonth = new Map<string, ManagedMonth>();
  for (const row of shown) byMonth.set(row.month, row);

  /** The up-to-date pages the cache holds an answer for, by their number. */
  const pages = new Map<number, ManagePage>();
  for (const query of client.getQueryCache().findAll({ queryKey: manageRoot() })) {
    // A page that is known but has not answered yet (loading, paused offline, or failed with nothing cached) has no data.
    const page = query.state.data as ManagePage | undefined;
    for (const row of page?.data ?? []) if (!byMonth.has(row.month)) byMonth.set(row.month, row);
    const number = query.queryKey[2];
    const upToDate = !query.state.isInvalidated && query.state.dataUpdatedAt >= since;
    // The answer names its own page. When the two disagree the page still gives its months, but it proves nothing.
    if (page && upToDate && typeof number === 'number' && page.meta.page === number) pages.set(number, page);
  }

  const totals = new Set([...pages.values()].map((page) => page.meta.total));
  const total = totals.size === 1 ? [...totals][0] : 0;
  const first = pages.get(1);

  const standing = (month: string): MonthStanding => {
    if (byMonth.has(month)) return 'recorded';
    // Without the first page nothing is proven: the month may be on it.
    if (!first) return 'unknown';
    // The list changed between two of the reads: one of them may be missing a month.
    if (totals.size !== 1) return 'unknown';
    const oldest = first.data.reduce((soFar: string | undefined, row) => (soFar === undefined || row.month < soFar ? row.month : soFar), undefined);
    if (oldest !== undefined && month > oldest) return 'new';
    const count = pageCountOf(total, first.meta.per_page);
    for (let number = 1; number <= count; number += 1) if (!pages.has(number)) return 'unknown';
    // Fewer rows than the count means a page still holds the rows of a list that has changed: one may be missing.
    return byMonth.size >= total ? 'new' : 'unknown';
  };

  const rows = [...byMonth.values()].sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : 0));
  return { rows, standing };
}

/**
 * Whether the person may record the months. Two things say so and either is enough: the capability of `GET /me`, and the manage
 * rule in the list answer (`can_manage`), which the server computes with the same rule at the moment of that read. The manage
 * routes check the rule again themselves: a person who is let through and refused gets the forbidden state, not an error.
 */
export function useCanManage(): boolean {
  const cap = useCan(MANAGE_CAP);
  const client = useQueryClient();
  return cap || cachedSummary(client)?.can_manage === true;
}

/** The capability every signed-in person holds; a screen asks for nothing without it. */
export function useCanRead(): boolean {
  return useCan(ACCESS_CAP);
}

/** What a write ended with. `skipped` is true when nothing was sent: the phone was offline, or the same write was already on its way. */
export type WriteOutcome<T> = { ok: true; value: T } | { ok: false; skipped: boolean; error: unknown };

/** A refusal that means the screen was out of date (the month was deleted or changed elsewhere, or the person's right was taken away). */
function isRefusal(error: unknown): boolean {
  return isApiError(error) && (error.status === 403 || error.status === 404 || error.status === 409);
}

/**
 * A failure the app handles somewhere else, as the workflow kit's `useSubmit` treats them: a session that ended (401), a forced step
 * (409 `first_login` or `new_pin`), or a call that was cancelled. The shell is signing the person out or moving them on, so a
 * screen plays nothing and says nothing for them.
 */
export function isHandledElsewhere(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { status, code } = error as ErrorLike;
  return status === 401 || code === 'first_login' || code === 'new_pin' || code === 'aborted';
}

/**
 * The two writes of the module: save a month, delete one. Both are online only (there is no outbox kind): each asks for a
 * connection at the moment of the press and sends nothing without one. One runs at a time. A write that went through reads
 * everything of the module again (the list, the first paint, the manage list and Home), so the screens show what the server has,
 * also while the socket is down and no notice will come. The success and error haptics are played here; the words are the caller's,
 * because the form shows a 422 under its inputs.
 */
export interface MonthWrites {
  /** True while a write is on its way. The controls that write grey out meanwhile. */
  busy: boolean;
  save(values: MonthFormValues): Promise<WriteOutcome<SaveAnswer>>;
  remove(id: number): Promise<WriteOutcome<void>>;
  /** Reads everything of the module again. */
  refresh(): void;
}

export function useMonthWrites(): MonthWrites {
  const client = useQueryClient();
  const keys = useRetryKeys();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(() => {
    void invalidateForNotice(client, serviceChargeNoticeKeys());
  }, [client]);

  const run = useCallback(
    async <T>(identity: WriteIdentity, work: (idempotencyKey: string) => Promise<T>): Promise<WriteOutcome<T>> => {
      if (lock.current) return { ok: false, skipped: true, error: null };
      let online = false;
      requireOnline(
        () => {
          online = true;
        },
        { toast },
      );
      if (!online) return { ok: false, skipped: true, error: null };

      lock.current = true;
      setBusy(true);
      try {
        // The key of an earlier try of this write whose answer never came, so that the server answers with its first answer.
        const value = await work(keys.keyFor(identity));
        keys.settle(identity);
        void haptic('success');
        refresh();
        return { ok: true, value };
      } catch (error) {
        keys.settle(identity, error);
        const elsewhere = isHandledElsewhere(error);
        // A session that ended or a forced step is the shell's to show: no error haptic for it.
        if (!elsewhere) void haptic('error');
        // A refusal means the screen was out of date. A write whose answer was lost may have gone through, and told everybody, with
        // no notice to say so while the socket is down. Either way the screens read again.
        if (isRefusal(error) || (!elsewhere && !isFinalAnswer(error))) refresh();
        return { ok: false, skipped: false, error };
      } finally {
        lock.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [keys, refresh],
  );

  const save = useCallback(
    (values: MonthFormValues) => {
      const body = saveMonthBody(values);
      const identity: WriteIdentity = `save:${JSON.stringify(body)}`;
      return run(identity, (key) => saveMonth(body, key));
    },
    [run],
  );

  const remove = useCallback(
    (id: number) => {
      const identity: WriteIdentity = `delete:${id}`;
      return run(identity, (key) => deleteMonth(id, key));
    },
    [run],
  );

  return { busy, save, remove, refresh };
}
