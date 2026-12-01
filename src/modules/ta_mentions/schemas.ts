/**
 * Shapes and rules of the Reviews module (wave C, section 12; the server side is `docs/coraflow-native/api-v1/ta-mentions.md`
 * in the portal repo).
 *
 *   - what the server sends, as zod schemas and the small parsers ("mappers") the api file uses: a batch summary, a batch
 *     with its entries, the log answer, the people of the picker, My mentions and the running total;
 *   - the log form: the rules the website's own action also keeps (a month in the form YYYY-MM, a label of at most 255
 *     characters, at least one person, a count from 1 to 999, and no person twice), so a mistake is caught before a
 *     request is sent;
 *   - the request body: `batchBody()` turns the form values into exactly the keys the server takes.
 *
 * Every parser refuses an answer that is not the contract (`BadAnswerError`), so a screen never draws half of something,
 * and each one keeps only the keys named here: nothing else a server might send reaches a screen or the cache.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// Limits and words
// ---------------------------------------------------------------------------------------------------------

/** The least mentions a row can hold (the website's rule). */
export const COUNT_MIN = 1;
/** The most mentions a row can hold (the website's rule). */
export const COUNT_MAX = 999;
/** The most characters the period label may have. */
export const LABEL_MAX = 255;
/** The most rows one batch may hold (v1's own limit). */
export const MAX_ROWS = 300;

/** A calendar month as the website's form sends it. */
const MONTH_FORMAT = /^\d{4}-(0[1-9]|1[0-2])$/;

export const FORM_MESSAGES = {
  month: 'Choose a month.',
  labelLong: `Keep the label to ${LABEL_MAX} characters.`,
  noRows: 'Add at least one person.',
  tooManyRows: `A batch can list at most ${MAX_ROWS} people.`,
  count: `Give each person a number from ${COUNT_MIN} to ${COUNT_MAX}.`,
} as const;

/** What a failed write says when its answer could not be read: the save may have happened, so the form keeps everything. */
export const UNREAD_ANSWER_MESSAGE = "CoraFlow couldn't read the answer. Check the batches before you save again.";

/** "1 mention", "6 mentions". */
export function countMentions(count: number): string {
  return `${count} ${count === 1 ? 'mention' : 'mentions'}`;
}

/** "2 people · 10 mentions", "1 person · 1 mention". */
export function peopleMentions(people: number, mentions: number): string {
  return `${people} ${people === 1 ? 'person' : 'people'} · ${countMentions(mentions)}`;
}

// ---------------------------------------------------------------------------------------------------------
// An answer that is not the contract
// ---------------------------------------------------------------------------------------------------------

/** The server answered, but not with the shape this module reads. Not an `ApiError`: nothing says the write failed. */
export class BadAnswerError extends Error {
  constructor(
    /** What was being read, for the log: "a batch". */
    readonly expected: string,
    /** What the parser said was wrong. */
    readonly detail: unknown,
  ) {
    super(`CoraFlow couldn't read ${expected}.`);
    this.name = 'BadAnswerError';
  }
}

export function isBadAnswer(error: unknown): error is BadAnswerError {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'BadAnswerError';
}

function read<T>(schema: z.ZodType<T>, data: unknown, expected: string): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new BadAnswerError(expected, result.error);
  return result.data;
}

// ---------------------------------------------------------------------------------------------------------
// What the server sends
// ---------------------------------------------------------------------------------------------------------

/** A database id. Ids start at 1, so a missing id, an empty one or a word fails and the answer is refused. */
const id = z.coerce.number().int().positive();
/** A count: a number, or digits as text. Anything else, or nothing, is 0: a count never fails a list. */
const count = z.coerce.number().int().min(0).catch(0);
/** A text that may be missing: '' when it is. */
const text = z.string().catch('');
/** A text that may be missing or empty: null for both. */
const textOrNull = z
  .string()
  .nullish()
  .transform((value) => (typeof value === 'string' && value.trim() !== '' ? value : null));

const authorSchema = z.object({ id, staff_id: text, name: text });

/** A batch as the lists give it (BatchSummary). */
export const batchSummarySchema = z.object({
  id,
  /** "YYYY-MM". Kept as it is when it is not a month, so an odd old row never fails a list. */
  month: text,
  month_label: text,
  /** The label the author typed, or null. */
  period_label: z.string().nullable().catch(null),
  /** The person who logged it, or null when that account no longer exists. */
  created_by: authorSchema.nullable().catch(null),
  /** ISO 8601 with the resort offset. */
  created_at: text,
  entries_count: count,
  total_mentions: count,
  /** The website's rule: the author, or an Admin or Super Admin. */
  can_edit: z.boolean().catch(false),
});
export type BatchSummary = z.infer<typeof batchSummarySchema>;

/** A person an entry names. `name` is "Unknown" and `staff_id` empty when the account no longer exists. */
const personSchema = z.object({ id, staff_id: text, name: text, department: textOrNull });
export type MentionedPerson = z.infer<typeof personSchema>;

/** A batch with its entries, highest count first (BatchDetail). A count of 0 can be in an old row. */
export const batchDetailSchema = batchSummarySchema.extend({
  entries: z
    .array(z.object({ employee: personSchema, count }))
    .nullish()
    .transform((rows) => rows ?? []),
});
export type BatchDetail = z.infer<typeof batchDetailSchema>;
export type BatchEntry = BatchDetail['entries'][number];

/** The answer of `GET /ta-mentions`: the month the form starts on, and the five newest batches. */
export const logSchema = z.object({
  default_month: text,
  recent: z
    .array(batchSummarySchema)
    .nullish()
    .transform((rows) => rows ?? []),
});
export type LogAnswer = z.infer<typeof logSchema>;

/** A person of the picker (`GET /ta-mentions/employees`). */
export const employeeSchema = personSchema.extend({ position: textOrNull });
export type Employee = z.infer<typeof employeeSchema>;

const monthTotalSchema = z.object({ month: text, month_label: text, total_mentions: count });
/** One month the person was mentioned in, with the total. */
export type MonthTotal = z.infer<typeof monthTotalSchema>;

/** One time the person was mentioned in a batch. */
const historyRowSchema = z.object({
  id,
  batch_id: id,
  month: text,
  month_label: text,
  period_label: z.string().nullable().catch(null),
  mention_count: count,
  /** The person who logged the batch, or null when that account no longer exists. */
  logged_by: authorSchema.nullable().catch(null),
  created_at: text,
});
export type HistoryRow = z.infer<typeof historyRowSchema>;

/** The answer of `GET /ta-mentions/mine`. */
export const mineSchema = z.object({
  /** Every month the person was mentioned in, newest first. */
  monthly_summary: z
    .array(monthTotalSchema)
    .nullish()
    .transform((rows) => rows ?? []),
  /** Their newest rows first. */
  history: z
    .array(historyRowSchema)
    .nullish()
    .transform((rows) => rows ?? []),
  /** Their total in the running billing period. */
  current_period_total: count,
  /** "December 2026": the month whose 20th ends the running period. */
  current_period: text,
  /** "Nov 21 - Dec 20, 2026". */
  period_label: text,
});
export type MineAnswer = z.infer<typeof mineSchema>;

/** The answer of `GET /ta-mentions/current`: the same five keys whether there is a total or not. */
export const currentSchema = z.object({
  has_data: z.boolean().catch(false),
  total: count,
  month: textOrNull,
  month_name: textOrNull,
  period_label: textOrNull,
});
export type CurrentAnswer = z.infer<typeof currentSchema>;

export const parseBatchDetail = (data: unknown): BatchDetail => read(batchDetailSchema, data, 'a batch');
export const parseBatchPage = (data: unknown): BatchSummary[] => read(z.array(batchSummarySchema), data, 'the batches');
export const parseLog = (data: unknown): LogAnswer => read(logSchema, data, 'the log form');
export const parseEmployees = (data: unknown): Employee[] => read(z.array(employeeSchema), data, 'the people');
export const parseMine = (data: unknown): MineAnswer => read(mineSchema, data, 'your mentions');
export const parseCurrent = (data: unknown): CurrentAnswer => read(currentSchema, data, 'your mentions');
/** The answer of a create and of an edit: `{ batch: BatchDetail }`. */
export const parseBatchAnswer = (data: unknown): BatchDetail =>
  read(
    z.object({ batch: batchDetailSchema }),
    data,
    'a batch',
  ).batch;

// ---------------------------------------------------------------------------------------------------------
// The log form and the edit form
// ---------------------------------------------------------------------------------------------------------

/** One row of the form: a person and how often guests named them. */
export interface MentionRowValues {
  /** `users.id`. */
  id: number;
  staff_id: string;
  name: string;
  department: string | null;
  position: string | null;
  count: number;
}

/** The values of the form. */
export interface BatchFormValues {
  /** "YYYY-MM". */
  month: string;
  /** '' when there is none. */
  period_label: string;
  entries: MentionRowValues[];
}

/** The body of a create and of an edit: the month, the label when there is one, and for each row only the id and the count. */
export interface BatchBody {
  month: string;
  period_label?: string;
  entries: { employee_id: number; mention_count: number }[];
}

/** A row as the form library holds it: with the key it gives each row of the list. */
const rowSchema = z.object({
  id: z.number().int().positive(),
  staff_id: z.string(),
  name: z.string(),
  department: z.string().nullable(),
  position: z.string().nullable(),
  count: z.number().int(FORM_MESSAGES.count).min(COUNT_MIN, FORM_MESSAGES.count).max(COUNT_MAX, FORM_MESSAGES.count),
  rowKey: z.string().optional(),
});

/**
 * The rules of the form. They are the website's own, so a mistake is found before anything is sent:
 * a month in the form YYYY-MM, a label of at most 255 characters, one to 300 people, a count from 1 to 999, and no person
 * twice (the second row is the one named).
 */
export const batchFormSchema = z
  .object({
    month: z.string().regex(MONTH_FORMAT, FORM_MESSAGES.month),
    period_label: z.string().max(LABEL_MAX, FORM_MESSAGES.labelLong),
    entries: z
      .array(rowSchema)
      .min(1, FORM_MESSAGES.noRows)
      .max(MAX_ROWS, FORM_MESSAGES.tooManyRows),
  })
  .superRefine((values, context) => {
    const firstAt = new Map<number, number>();
    values.entries.forEach((row, index) => {
      const first = firstAt.get(row.id);
      if (first === undefined) {
        firstAt.set(row.id, index);
        return;
      }
      context.addIssue({
        code: 'custom',
        path: ['entries', index, 'id'],
        message: `${row.name} is on the list twice.`,
      });
    });
  });
export type BatchFormInput = z.input<typeof batchFormSchema>;
export type BatchFormOutput = z.output<typeof batchFormSchema>;

/** The ids of the people on the list, for the picker to leave out. */
export function listedIds(list: readonly Pick<MentionRowValues, 'id'>[]): ReadonlySet<number> {
  return new Set(list.map((row) => row.id));
}

/**
 * The list with a person added, with one mention to start. A person who is on the list already (by id, whatever name or
 * staff code the row carries) is not added again, and the list itself is given back.
 */
export function addEntry<K extends MentionRowValues>(list: readonly K[], person: Omit<MentionRowValues, 'count'>): readonly K[] {
  if (list.some((row) => row.id === person.id)) return list;
  return [...list, { ...person, count: 1 } as K];
}

/** The rows by count, highest first. Rows with the same count keep the order of the list they are given. The list given is not changed. */
export function sortEntries<K extends Pick<MentionRowValues, 'count'>>(list: readonly K[]): K[] {
  return list
    .map((row, index) => ({ row, index }))
    .sort((a, b) => b.row.count - a.row.count || a.index - b.index)
    .map(({ row }) => row);
}

/** How many people are on the list, and how many mentions that is in all. */
export function totalsOf(list: readonly Pick<MentionRowValues, 'count'>[]): { people: number; mentions: number } {
  return {
    people: list.length,
    mentions: list.reduce((sum, row) => sum + row.count, 0),
  };
}

/**
 * The body of a create and of an edit. The label is trimmed and left out when it is blank. The rows go by count, highest
 * first, and carry nothing about a person but the id. Rows with the same count keep the order of the list they are given
 * (the order they were added), which is not always the order on screen: `positionsInBody` says where each row ends up.
 */
export function batchBody(values: {
  month: string;
  period_label?: string | null;
  entries: readonly Pick<MentionRowValues, 'id' | 'count'>[];
}): BatchBody {
  const label = (values.period_label ?? '').trim();
  const body: BatchBody = {
    month: values.month,
    entries: sortEntries(values.entries).map((row) => ({ employee_id: row.id, mention_count: row.count })),
  };
  if (label !== '') body.period_label = label;
  return body;
}

/**
 * Where `batchBody` puts each row: for the row at the form's index 0, 1, 2..., the position it has in the body. The
 * server numbers the rows of the body, so this is where a message about `entries.<position>` belongs.
 */
export function positionsInBody(list: readonly Pick<MentionRowValues, 'count'>[]): number[] {
  const positions: number[] = [];
  sortEntries(list).forEach((row, at) => {
    positions[list.indexOf(row)] = at;
  });
  return positions;
}

/** The values the edit form starts from: the batch's month, its label ('' when it has none) and its people with their counts. */
export function formValuesOf(detail: BatchDetail): BatchFormValues {
  return {
    month: detail.month,
    period_label: detail.period_label ?? '',
    entries: detail.entries.map((entry) => ({
      id: entry.employee.id,
      staff_id: entry.employee.staff_id,
      name: entry.employee.name,
      department: entry.employee.department,
      position: null,
      count: entry.count,
    })),
  };
}
