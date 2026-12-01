/**
 * The shapes the City Ledger screens draw. The answers of the portal are checked with zod (schemas.ts) and turned into these in
 * api.ts, so a screen never reads a snake_case key. Money is a number of dollars with at most two decimals; a period is the
 * month text "YYYY-MM" whose 20th ends it (the kit's period.ts).
 */

/** How a person can be reached when their limit is passed. The portal knows exactly these two. */
export type NotifyMethod = 'whatsapp' | 'email';

/** The two days that bound a period, "YYYY-MM-DD" each (the 21st of the month before, and the 20th). */
export interface LedgerPeriodDays {
  start: string;
  end: string;
}

/** A person's own limit alert. `limit` is 0 when none is set; `methods` is in the fixed order of the portal. */
export interface LedgerLimit {
  enabled: boolean;
  limit: number;
  methods: NotifyMethod[];
}

/** One charge, as the person's own page and the staff page list it. */
export interface LedgerTransaction {
  id: number;
  /** ISO 8601 with the +05:00 offset, or null when the sync agent sent no time. */
  postedAt: string | null;
  /** The outlet's name, or null when the agent sent none. */
  outlet: string | null;
  checkNumber: string | null;
  amount: number;
  /** The item names; empty when the agent sent none. */
  items: string[];
}

/** What the person's own ledger answers about the whole period (not only the page on screen). */
export interface LedgerHeader {
  month: string;
  period: LedgerPeriodDays;
  total: number;
  freedomShopTotal: number;
  otherOutletsTotal: number;
  lastSyncedAt: string | null;
  limit: LedgerLimit;
}

/** `GET /city-ledger/current`: the running period's total, for the first paint of the hero amount. */
export interface CurrentLedger {
  hasData: boolean;
  total: number;
  month: string;
  monthName: string;
  period: LedgerPeriodDays;
  limit: { enabled: boolean; limit: number };
}

/** One person of the All staff list. */
export interface StaffSpend {
  staffId: string;
  /** Null for a staff code that matches no user. */
  name: string | null;
  department: string | null;
  position: string | null;
  status: string | null;
  amount: number;
  transactionCount: number;
  lastSyncedAt: string | null;
  /** The person's amount over their own alert limit (1.25 is 25 % over); null when they have no limit. */
  limitRatio: number | null;
}

/** What the All staff list says about the whole period and the filter. */
export interface AdminHeader {
  period: LedgerPeriodDays;
  totalAmount: number;
  staffCount: number;
}

/** The person whose charges an administrator is looking at. */
export interface LedgerStaff {
  id: number | null;
  staffId: string;
  name: string | null;
  department: string | null;
  position: string | null;
}

/** `GET /admin/city-ledger/staff/{staffId}`. */
export interface StaffLedger {
  /** Null when the staff code belongs to no user; the charges are still listed. */
  staff: LedgerStaff | null;
  month: string;
  period: LedgerPeriodDays;
  /** Oldest first, every stored row (an administrator edits the rows as they are stored). */
  transactions: LedgerTransaction[];
  totalAmount: number;
}

/** `PATCH /admin/city-ledger/transactions/{id}`: the saved charge and the person's new total for its period. */
export interface AmountChange {
  transaction: LedgerTransaction;
  totalAmount: number;
}

/** What `PUT /city-ledger/settings` is sent. */
export interface LimitBody {
  notify_enabled: boolean;
  limit: number | null;
  notify_methods: NotifyMethod[];
}

/** The two files an administrator can export. */
export type ExportFormat = 'xlsx' | 'csv';
