/**
 * What the portal sends for the city ledger, checked with zod before a screen sees it (wave C plan section 10, and
 * docs/coraflow-native/api-v1/city-ledger.md of the portal). Money is a JSON number; the schemas also take a decimal text, because a
 * number that went through a string somewhere is still an amount. A key a newer server adds is ignored. A row that cannot be drawn
 * (no id, an amount that is not a number) is left out of a list instead of taking the whole screen down, but an answer that is not
 * the contract at all (no `transactions` list, no object) fails the load.
 */
import { z } from 'zod';

import type { NotifyMethod } from './types';

const NOTIFY_METHODS: readonly NotifyMethod[] = ['whatsapp', 'email'];

/**
 * A staff code as the website's ledger page and the v1 route read it: letters, digits, `_` and `-`, 1 to 32 of them. Anything else is
 * not a person (the server answers its generic 404).
 */
export const STAFF_CODE = /^[A-Za-z0-9_-]{1,32}$/;

/** Whether a text names one of the two ways to reach a person. */
export function isNotifyMethod(value: unknown): value is NotifyMethod {
  return typeof value === 'string' && (NOTIFY_METHODS as readonly string[]).includes(value);
}

/** An amount of dollars as a finite number, from a number or from a decimal text. Anything else is refused. */
const amount = z
  .union([z.number(), z.string()])
  .transform((value) => (typeof value === 'string' ? (value.trim() === '' ? Number.NaN : Number(value)) : value))
  .refine((value) => Number.isFinite(value), { message: 'An amount must be a number' });

/** An amount that may be missing or null: it counts as 0 (the portal sends 0 for "no limit"). */
const amountOrZero = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((value) => {
    if (value === null || value === undefined || value === '') return 0;
    return typeof value === 'string' ? Number(value) : value;
  })
  .refine((value) => Number.isFinite(value), { message: 'An amount must be a number' });

/** A flag as the portal may write it: `true`, `1`, `"1"` or `"true"` are on, everything else is off. */
const flag = z
  .union([z.boolean(), z.number(), z.string(), z.null(), z.undefined()])
  .transform((value) => value === true || value === 1 || value === '1' || value === 'true');

const text = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((value) => {
    if (value === null || value === undefined) return null;
    const trimmed = String(value).trim();
    return trimmed === '' ? null : trimmed;
  });

const whole = z.union([z.number(), z.string()]).transform((value) => Number(value)).refine((value) => Number.isInteger(value), {
  message: 'An id must be a whole number',
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'A period day is "YYYY-MM-DD"').transform((value) => value.slice(0, 10));

export const periodDaysSchema = z.object({ start: day, end: day });

/** The methods of a limit: only the two the portal knows, each once, in the order whatsapp then email. */
const methods = z
  .array(z.unknown())
  .nullish()
  .transform((list) => NOTIFY_METHODS.filter((method) => (list ?? []).includes(method)));

export const limitSchema = z.object({
  enabled: flag,
  limit: amountOrZero,
  methods,
});

export const transactionSchema = z.object({
  id: whole,
  posted_at: text,
  outlet: text,
  check_num: text,
  amount,
  items: z
    .array(z.unknown())
    .nullish()
    .transform((list) =>
      (list ?? [])
        .map((item) => (typeof item === 'string' || typeof item === 'number' ? String(item).trim() : ''))
        .filter((item) => item !== ''),
    ),
});
export type TransactionAnswer = z.infer<typeof transactionSchema>;

/** Rows that can be drawn; a row that cannot is left out. An answer that is not a list fails the load. */
function rows<T extends z.ZodType>(schema: T) {
  return z.array(z.unknown()).transform((list) => {
    const kept: z.infer<T>[] = [];
    for (const row of list) {
      const parsed = schema.safeParse(row);
      if (parsed.success) kept.push(parsed.data as z.infer<T>);
    }
    return kept;
  });
}

/** GET /city-ledger. */
export const ledgerAnswerSchema = z.object({
  month: z.string(),
  period: periodDaysSchema,
  total: amount,
  freedom_shop_total: amountOrZero,
  other_outlets_total: amountOrZero,
  last_synced_at: text,
  limit: limitSchema,
  transactions: rows(transactionSchema),
});
export type LedgerAnswer = z.infer<typeof ledgerAnswerSchema>;

/** GET /city-ledger/current. */
export const currentAnswerSchema = z.object({
  has_data: flag,
  total: amountOrZero,
  month: z.string(),
  month_name: text,
  period: periodDaysSchema,
  limit: z.object({ enabled: flag, limit: amountOrZero }),
});
export type CurrentAnswer = z.infer<typeof currentAnswerSchema>;

/** PUT /city-ledger/settings. */
export const settingsAnswerSchema = z.object({ limit: limitSchema });
export type SettingsAnswer = z.infer<typeof settingsAnswerSchema>;

const staffRowSchema = z.object({
  staff_id: z.string().trim().min(1),
  name: text,
  department: text,
  position: text,
  status: text,
  amount,
  transaction_count: z.union([z.number(), z.string()]).transform((value) => Number(value)).refine(Number.isFinite),
  last_synced_at: text,
  limit_ratio: z
    .union([z.number(), z.string(), z.null(), z.undefined()])
    .transform((value) => {
      if (value === null || value === undefined || value === '') return null;
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }),
});
export type StaffRowAnswer = z.infer<typeof staffRowSchema>;

/** GET /admin/city-ledger. */
export const adminAnswerSchema = z.object({
  period: periodDaysSchema,
  total_amount: amountOrZero,
  staff_count: z.union([z.number(), z.string(), z.null(), z.undefined()]).transform((value) => Number(value ?? 0) || 0),
  rows: rows(staffRowSchema),
});
export type AdminAnswer = z.infer<typeof adminAnswerSchema>;

const staffSchema = z.object({
  id: z.union([z.number(), z.string(), z.null(), z.undefined()]).transform((value) => {
    const number = Number(value);
    return value === null || value === undefined || !Number.isInteger(number) ? null : number;
  }),
  staff_id: z.string().trim().min(1),
  name: text,
  department: text,
  position: text,
});

/** GET /admin/city-ledger/staff/{staffId}. */
export const staffAnswerSchema = z.object({
  staff: staffSchema.nullish().transform((value) => value ?? null),
  month: z.string(),
  period: periodDaysSchema,
  transactions: rows(transactionSchema),
  total_amount: amountOrZero,
});
export type StaffAnswer = z.infer<typeof staffAnswerSchema>;

/** PATCH /admin/city-ledger/transactions/{id}. */
export const amountChangeAnswerSchema = z.object({
  transaction: transactionSchema,
  total_amount: amountOrZero,
});
export type AmountChangeAnswer = z.infer<typeof amountChangeAnswerSchema>;
