/**
 * The payloads of the service charge endpoints (wave C plan section 11, rows SC-01 to SC-05; the reference on the portal is
 * docs/coraflow-native/api-v1/service-charge.md) and the rules of the module's one form. Every answer is read through a schema here
 * before a screen sees it, so a screen only ever sees the types below, and an answer that is not the contract is an error rather than
 * a guess. The server stays the authority: when it refuses a save, its own sentences are what the form shows.
 */
import { monthName } from '@/lib/format';
import { z } from 'zod';

// --- limits (the server's own validation rules) --------------------------------------------------------------------

/** A month as the server takes it: `date_format:Y-m`, four digits, a dash, `01` to `12`. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
/** The most notes the server takes. */
export const NOTES_MAX = 500;
/** The largest amount the column holds (decimal 10,2). */
export const AMOUNT_MAX = 99999999.99;

// --- small parts ---------------------------------------------------------------------------------------------------

/** A database id: a whole number. */
const id = z.number().int().positive();

/** Text that is always a string: a missing or null value is the empty string. */
const text = z.string().nullish().transform((value) => value ?? '');

/** Text that is null when there is none (a blank note is no note). */
const optionalText = z
  .string()
  .nullish()
  .transform((value) => (value !== undefined && value !== null && value.trim() !== '' ? value : null));

const flag = z
  .boolean()
  .nullish()
  .transform((value) => value === true);

/** A decimal number as text: what a decimal column may be sent as. */
const DECIMAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;

/** An amount of money in whole cents: a number from 0 up to the size of the column, sent as a number or as decimal text. */
const amount = z
  .union([z.number(), z.string()])
  .transform((value, ctx): number => {
    const parsed = typeof value === 'number' ? value : DECIMAL_TEXT.test(value.trim()) ? Number(value) : Number.NaN;
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > AMOUNT_MAX) {
      ctx.addIssue({ code: 'custom', message: 'The amount is not a number from 0 to 99999999.99.' });
      return z.NEVER;
    }
    return Math.round(parsed * 100) / 100;
  });

/** A currency code in capitals; none, or a blank one, is the website's own default. */
const currency = z.string().nullish().transform((value) => (value !== undefined && value !== null && value.trim() !== '' ? value.trim().toUpperCase() : 'USD'));

// --- answers -------------------------------------------------------------------------------------------------------

/** "November 2026" for "2026-11", for an answer that leaves the name out. */
function nameOf(month: string): string {
  return `${monthName(Number(month.slice(5, 7)))} ${month.slice(0, 4)}`;
}

const monthBase = z.object({
  id,
  month: z.string().regex(MONTH_PATTERN),
  month_name: text,
  amount,
  currency,
  notes: optionalText,
});

type MonthFields = z.infer<typeof monthBase>;

/**
 * The server writes the month name itself, so it is right every day of the month. When it is missing, it is written here. Whatever
 * else the month carries (who recorded it, for the managers) is kept as it is.
 */
function withMonthName<T extends MonthFields>(fields: T): T {
  return { ...fields, month_name: fields.month_name.trim() !== '' ? fields.month_name : nameOf(fields.month) };
}

/** One month as every signed-in person sees it (`ServiceChargeResource::from`). */
export const monthSchema = monthBase.transform(withMonthName);
export type Month = z.infer<typeof monthSchema>;

/**
 * A person as every v1 list shows them (`PersonRef`): exactly five keys. Any other key in the answer is dropped here. The name and
 * the staff code are read as they come, blank or not, as the other modules read a person.
 */
export const personSchema = z.object({
  id,
  staff_id: text,
  name: text,
  avatar_url: text,
  department: optionalText,
});
export type Person = z.infer<typeof personSchema>;

/**
 * A person who may be missing, or whose shape is not a person's at all. Read leniently: one month whose maker the server writes oddly
 * (no id, a name that is not text) must not fail the whole list, nor the answer of a save that went through. Such a person is null,
 * and the row says nothing about them.
 */
const nullablePerson = personSchema
  .nullish()
  .transform((value) => value ?? null)
  .catch(null);
const nullableText = z.string().nullish().transform((value) => value ?? null);

/** A month as the people who record them see it (`ServiceChargeResource::manage`): who created it, who last updated it, and when. */
export const managedMonthSchema = monthBase
  .extend({
    created_by: nullablePerson,
    updated_by: nullablePerson,
    created_at: nullableText,
    updated_at: nullableText,
  })
  .transform(withMonthName);
export type ManagedMonth = z.infer<typeof managedMonthSchema>;

const listOf = <T extends z.ZodType>(item: T) => z.array(item).nullish().transform((value) => value ?? []);

/** The answer of `GET /service-charge`. */
export const serviceChargeSchema = z.object({
  /** The month of today's date in the resort, when it has been recorded. */
  current_month: monthSchema.nullish().transform((value) => value ?? null),
  /**
   * The newest month recorded, even when it is a month ahead. Null when nothing is recorded. The key itself must be there: it is
   * what tells "nothing is published" from an answer that is not this answer at all.
   */
  latest: monthSchema.nullable(),
  /** The last six months, newest first. */
  months: listOf(monthSchema),
  /** The website's rule for who may record the months: the app shows the Manage button. */
  can_manage: flag,
});
export type ServiceCharge = z.infer<typeof serviceChargeSchema>;

/**
 * The answer of `GET /service-charge/current`, for the first paint of the hero amount: the newest month, or the single fact that
 * nothing is recorded. A "has data" answer without a month or an amount is refused: a screen must not paint an amount from it.
 */
export type CurrentCharge = { has_data: false } | { has_data: true; month: string; month_name: string; amount: number; currency: string };

export const currentChargeSchema = z
  .object({
    /** Required: an answer that does not say whether a month is recorded is not this answer. */
    has_data: z.boolean(),
    month: z.string().regex(MONTH_PATTERN).nullish(),
    month_name: text,
    amount: amount.nullish(),
    currency,
  })
  .superRefine((value, ctx) => {
    if (value.has_data && (value.month == null || value.amount == null)) {
      ctx.addIssue({ code: 'custom', message: 'The answer says a month is recorded but names no month or no amount.' });
    }
  })
  .transform((value): CurrentCharge => {
    if (!value.has_data || value.month == null || value.amount == null) return { has_data: false };
    return {
      has_data: true,
      month: value.month,
      month_name: value.month_name.trim() !== '' ? value.month_name : nameOf(value.month),
      amount: value.amount,
      currency: value.currency,
    };
  });

/** The paging of the manage list: `meta: {page, per_page, total}`. The page size is fixed by the server (12). */
export const manageMetaSchema = z.object({
  page: z.number().int().min(1),
  per_page: z.number().int().min(1),
  total: z.number().int().min(0),
});
export type ManagePageMeta = z.infer<typeof manageMetaSchema>;

/** The answer of `POST /admin/service-charge`: the month as it is now, and whether it was new. */
export const saveAnswerSchema = z.object({
  charge: managedMonthSchema,
  created: z.boolean(),
});
export type SaveAnswer = z.infer<typeof saveAnswerSchema>;

export function parseServiceCharge(data: unknown): ServiceCharge {
  return serviceChargeSchema.parse(data);
}

export function parseCurrentCharge(data: unknown): CurrentCharge {
  return currentChargeSchema.parse(data);
}

export function parseManageRows(data: unknown): ManagedMonth[] {
  return z.array(managedMonthSchema).parse(data ?? []);
}

export function parseManageMeta(meta: unknown): ManagePageMeta {
  return manageMetaSchema.parse(meta);
}

export function parseSaveAnswer(data: unknown): SaveAnswer {
  return saveAnswerSchema.parse(data);
}

// --- the form ------------------------------------------------------------------------------------------------------

export const MESSAGE_MONTH = 'Choose a month.';
export const MESSAGE_AMOUNT_REQUIRED = 'Enter the amount.';
export const MESSAGE_AMOUNT_NUMBER = 'Use digits, with a dot and at most two decimals, like 1500 or 1500.50.';
export const MESSAGE_AMOUNT_DECIMALS = 'Use at most two decimals, like 1500.50.';
export const MESSAGE_AMOUNT_TOO_LARGE = 'The amount cannot be more than 99,999,999.99.';
export const MESSAGE_NOTES_TOO_LONG = `Notes can have at most ${NOTES_MAX} characters.`;

/** Digits with an optional decimal part, as a decimal keypad types them: "1500", "1500.5", "1500.50", ".5". */
const AMOUNT_TEXT = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

/** An amount typed as text, checked as the server checks the number it becomes. */
const amountText = z
  .string()
  .trim()
  .refine((value) => value !== '', MESSAGE_AMOUNT_REQUIRED)
  .refine((value) => AMOUNT_TEXT.test(value) && !value.endsWith('.'), MESSAGE_AMOUNT_NUMBER)
  .refine((value) => !value.includes('.') || value.split('.')[1].length <= 2, MESSAGE_AMOUNT_DECIMALS)
  .refine((value) => Number(value) <= AMOUNT_MAX, MESSAGE_AMOUNT_TOO_LARGE);

/**
 * The form that records a month: the month, the amount as it was typed, and the notes. The server validates the same body again
 * and its sentences are shown when it refuses more than this form saw.
 */
export const monthFormSchema = z.object({
  month: z.string().regex(MONTH_PATTERN, MESSAGE_MONTH),
  amount: amountText,
  notes: z.string().max(NOTES_MAX, MESSAGE_NOTES_TOO_LONG),
});
export type MonthFormValues = z.infer<typeof monthFormSchema>;

/**
 * The inputs the form really shows, as the server names the fields of a 422. The month is chosen by the stepper and has no input, so
 * a message about it is not placed under anything: it falls through to the toast with the server's sentence.
 */
export const FORM_FIELDS: readonly (keyof MonthFormValues)[] = ['amount', 'notes'];

/** What `POST /admin/service-charge` is sent. */
export interface SaveMonthBody {
  month: string;
  /** A number in whole cents. */
  amount: number;
  /** Always sent: an empty text clears the notes, as the website's form does. */
  notes: string;
}

/** The request body for a checked form. The phone rounds to cents and trims the notes; it never decides whether the amount changed. */
export function saveMonthBody(values: MonthFormValues): SaveMonthBody {
  return {
    month: values.month,
    amount: Math.round(Number(values.amount) * 100) / 100,
    notes: values.notes.trim(),
  };
}
