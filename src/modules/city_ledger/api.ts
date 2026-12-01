/**
 * The calls of the City Ledger module (wave C plan section 10). Every answer is checked with a zod schema (schemas.ts) and mapped to
 * the shape the screens use (types.ts) before anything else sees it.
 *
 *   GET   /city-ledger?month=YYYY-MM&page=             the person's own ledger of a period, pages of 25
 *   GET   /city-ledger/current                         the running period's total (first paint of the hero amount)
 *   PUT   /city-ledger/settings                        {notify_enabled, limit, notify_methods} -> {limit}   (online only)
 *   GET   /admin/city-ledger?month=&search=&page=      the All staff list, pages of 50
 *   GET   /admin/city-ledger/staff/{staffId}?month=    one person's charges of a period
 *   PATCH /admin/city-ledger/transactions/{id}         {amount} -> {transaction, total_amount}   (online only, idempotency key)
 *   GET   /admin/city-ledger/export?month=&format=     the file (`downloadAndShare`, see export.ts)
 *
 * The server pages by number; the query layer pages by cursor, so each page's `meta` gets a `next_cursor` that holds the next page
 * number (null on the last page) and `has_more` to match. The first call has no cursor, which means page 1.
 */
import { api, newIdempotencyKey, type ApiMeta } from '@/lib/api';
import type { CursorPageMeta } from '@/lib/query';

import {
  adminAnswerSchema,
  amountChangeAnswerSchema,
  currentAnswerSchema,
  ledgerAnswerSchema,
  settingsAnswerSchema,
  staffAnswerSchema,
  type TransactionAnswer,
} from './schemas';
import type {
  AdminHeader,
  AmountChange,
  CurrentLedger,
  ExportFormat,
  LedgerHeader,
  LedgerLimit,
  LedgerStaff,
  LedgerTransaction,
  LimitBody,
  StaffLedger,
  StaffSpend,
} from './types';

/** How many charges one page of the person's ledger holds, and how many staff one page of the All staff list holds. */
export const LEDGER_PAGE_SIZE = 25;
export const ADMIN_PAGE_SIZE = 50;

const BASE = '/city-ledger';
const ADMIN = '/admin/city-ledger';

/** The `meta` of a page of the person's own ledger: the paging keys, and the facts about the whole period. */
export interface LedgerPageMeta extends CursorPageMeta {
  page?: number;
  per_page?: number;
  /** Every charge of the period, not only this page. */
  total?: number;
  ledger: LedgerHeader;
}

/** The `meta` of a page of the All staff list. */
export interface AdminPageMeta extends CursorPageMeta {
  page?: number;
  per_page?: number;
  /** Every person the search matches, not only this page. */
  total?: number;
  header: AdminHeader;
}

/** The page number a cursor stands for: nothing is page 1, and anything that is not a whole number from 1 is page 1 too. */
export function pageOf(cursor: string | undefined): number {
  const page = Math.floor(Number(cursor));
  return Number.isFinite(page) && page >= 1 ? page : 1;
}

/**
 * The paging keys of an answer, with a cursor for the next page. Without a total the answer is judged by its size: a full page
 * may have another one behind it.
 */
export function pagingOf(meta: ApiMeta, requested: number, perPageFallback: number, loaded: number) {
  const page = typeof meta.page === 'number' && meta.page >= 1 ? meta.page : requested;
  const perPage = typeof meta.per_page === 'number' && meta.per_page >= 1 ? meta.per_page : perPageFallback;
  const more = typeof meta.total === 'number' ? page * perPage < meta.total : loaded >= perPage;
  return {
    page,
    per_page: perPage,
    ...(typeof meta.total === 'number' ? { total: meta.total } : {}),
    next_cursor: more ? String(page + 1) : null,
    has_more: more,
  };
}

// ------------------------------------------------------------------------------------------------ mappers

export function toTransaction(answer: TransactionAnswer): LedgerTransaction {
  return {
    id: answer.id,
    postedAt: answer.posted_at,
    outlet: answer.outlet,
    checkNumber: answer.check_num,
    amount: answer.amount,
    items: answer.items,
  };
}

function toLimit(answer: { enabled: boolean; limit: number; methods: LedgerLimit['methods'] }): LedgerLimit {
  return { enabled: answer.enabled, limit: answer.limit, methods: answer.methods };
}

// ------------------------------------------------------------------------------------------------ the person's own ledger

/**
 * GET /city-ledger: one page of the person's own charges of a period, newest first. `data` is the page's charges; the facts about
 * the whole period (totals, the limit) ride in `meta.ledger`, the same on every page.
 */
export async function fetchLedgerPage(
  month: string,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: LedgerTransaction[]; meta: LedgerPageMeta }> {
  const requested = pageOf(cursor);
  const { data, meta } = await api.get<unknown>(BASE, { query: { month, page: requested > 1 ? requested : undefined }, signal });
  const answer = ledgerAnswerSchema.parse(data);
  const transactions = answer.transactions.map(toTransaction);
  return {
    data: transactions,
    meta: {
      ...pagingOf(meta, requested, LEDGER_PAGE_SIZE, transactions.length),
      ledger: {
        month: answer.month,
        period: answer.period,
        total: answer.total,
        freedomShopTotal: answer.freedom_shop_total,
        otherOutletsTotal: answer.other_outlets_total,
        lastSyncedAt: answer.last_synced_at,
        limit: toLimit(answer.limit),
      },
    },
  };
}

/** GET /city-ledger/current: the running period's total, for the first paint of the hero amount. */
export async function fetchCurrent(signal?: AbortSignal): Promise<{ data: CurrentLedger; meta: ApiMeta }> {
  const { data, meta } = await api.get<unknown>(`${BASE}/current`, { signal });
  const answer = currentAnswerSchema.parse(data);
  return {
    data: {
      hasData: answer.has_data,
      total: answer.total,
      month: answer.month,
      monthName: answer.month_name ?? '',
      period: answer.period,
      limit: { enabled: answer.limit.enabled, limit: answer.limit.limit },
    },
    meta,
  };
}

/** PUT /city-ledger/settings: the whole of the person's own limit alert. Answers the limit as the server stored it. */
export async function saveLimit(body: LimitBody): Promise<LedgerLimit> {
  const { data } = await api.put<unknown>(`${BASE}/settings`, body);
  return toLimit(settingsAnswerSchema.parse(data).limit);
}

// ------------------------------------------------------------------------------------------------ administrators

/** GET /admin/city-ledger: one page of the All staff list, the largest amount first. An empty search is left out of the query. */
export async function fetchAdminPage(
  month: string,
  search: string,
  cursor: string | undefined,
  signal?: AbortSignal,
): Promise<{ data: StaffSpend[]; meta: AdminPageMeta }> {
  const requested = pageOf(cursor);
  const { data, meta } = await api.get<unknown>(ADMIN, {
    query: { month, search: search === '' ? undefined : search, page: requested > 1 ? requested : undefined },
    signal,
  });
  const answer = adminAnswerSchema.parse(data);
  const rows: StaffSpend[] = answer.rows.map((row) => ({
    staffId: row.staff_id,
    name: row.name,
    department: row.department,
    position: row.position,
    status: row.status,
    amount: row.amount,
    transactionCount: row.transaction_count,
    lastSyncedAt: row.last_synced_at,
    limitRatio: row.limit_ratio,
  }));
  return {
    data: rows,
    meta: {
      ...pagingOf(meta, requested, ADMIN_PAGE_SIZE, rows.length),
      header: { period: answer.period, totalAmount: answer.total_amount, staffCount: answer.staff_count },
    },
  };
}

/** The path of one person's staff page. The staff code is letters, digits, `_` and `-`; anything else is encoded and the server answers 404. */
export function staffPath(staffId: string): string {
  return `${ADMIN}/staff/${encodeURIComponent(staffId.trim())}`;
}

/** GET /admin/city-ledger/staff/{staffId}: every stored charge of the person in the period, oldest first, and their total. */
export async function fetchStaffLedger(staffId: string, month: string, signal?: AbortSignal): Promise<{ data: StaffLedger; meta: ApiMeta }> {
  const { data, meta } = await api.get<unknown>(staffPath(staffId), { query: { month }, signal });
  const answer = staffAnswerSchema.parse(data);
  const staff: LedgerStaff | null = answer.staff
    ? {
        id: answer.staff.id,
        staffId: answer.staff.staff_id,
        name: answer.staff.name,
        department: answer.staff.department,
        position: answer.staff.position,
      }
    : null;
  return {
    data: {
      staff,
      month: answer.month,
      period: answer.period,
      transactions: answer.transactions.map(toTransaction),
      totalAmount: answer.total_amount,
    },
    meta,
  };
}

/** The path of one charge. The id is a whole number; anything else would be refused by the server with a 404. */
export function transactionPath(id: number): string {
  return `${ADMIN}/transactions/${encodeURIComponent(String(id))}`;
}

/**
 * PATCH /admin/city-ledger/transactions/{id}: the new amount of one charge. The server recomputes the person's totals and answers
 * the saved charge and the total of the period it belongs to. The write needs an Idempotency-Key, and it is online only, so it does
 * not go through the outbox: a lost answer is shown as a failure and the person looks again.
 */
export async function updateAmount(id: number, amount: number): Promise<AmountChange> {
  const { data } = await api.patch<unknown>(transactionPath(id), { amount }, { idempotencyKey: newIdempotencyKey() });
  const answer = amountChangeAnswerSchema.parse(data);
  return { transaction: toTransaction(answer.transaction), totalAmount: answer.total_amount };
}

// ------------------------------------------------------------------------------------------------ export

export const EXPORT_PATH = `${ADMIN}/export`;

export const EXPORT_MIME: Record<ExportFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
};

/** What `downloadAndShare` needs for the export of a period: the path with its query, the file name and the MIME type. */
export function exportRequest(month: string, format: ExportFormat) {
  return {
    path: EXPORT_PATH,
    query: { month, format },
    fileName: `city-ledger-${month}.${format}`,
    mime: EXPORT_MIME[format],
  };
}
