/**
 * What the task endpoints answer, checked with zod before a screen sees it, and the rules of the task form.
 *
 * The answers are read tolerantly. A task the app cannot make sense of (no id) is left out of a list instead of failing the whole
 * list; a status or priority it does not know becomes the plainest one; missing `can` flags are "no". The form's own rules mirror
 * the server's (wave B plan 3.6): the title is up to 120 characters, the task goes to somebody, the due day is not before the
 * start day, the notes are up to 5000 characters.
 */
import { z } from 'zod';

import { isValidYmd } from '@/features/datetime';
import type { Person } from '@/features/workflow';

import { normalizePriority, normalizeStatus } from './status';
import { PRIORITIES, type Task, type TaskCan, type TaskComment, type TaskCounts, type TaskDetail, type TaskFields } from './types';

export const TITLE_MAX = 120;
export const NOTES_MAX = 5000;
export const COMMENT_MAX = 5000;

const NO_CAN: TaskCan = { view: false, comment: false, status: false, edit: false, delete: false };
const NO_PERSON = { id: null, staff_id: '', name: '', department: null, position: null, avatar_url: null };

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);
/** "YYYY-MM-DD" or nothing: a date the app cannot read is shown as no date. */
const day = z
  .unknown()
  .optional()
  .transform((value) => (typeof value === 'string' && isValidYmd(value) ? value : null));

const personSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  department: optionalText,
  position: optionalText,
  avatar_url: optionalText,
});

const canSchema = z
  .object({ view: flag, comment: flag, status: flag, edit: flag, delete: flag })
  .catch(NO_CAN);

/** The people of the assignees search. A row with no staff ID is left out: a person cannot be chosen without one. */
export function parsePeople(raw: unknown): Person[] {
  if (!Array.isArray(raw)) return [];
  const people: Person[] = [];
  for (const row of raw) {
    const parsed = personSchema.safeParse(row);
    if (parsed.success && parsed.data.staff_id !== '') people.push(parsed.data);
  }
  return people;
}

const taskShape = {
  id: z.coerce.number().int().positive(),
  title: text,
  priority: z.unknown().optional().transform(normalizePriority),
  status: z.unknown().optional().transform(normalizeStatus),
  start_date: day,
  due_date: day,
  assigned_to: personSchema.catch(NO_PERSON),
  assigned_by: personSchema.nullable().catch(null),
  is_audit: flag,
  overdue: flag,
  can: canSchema,
};

const taskSchema = z.object(taskShape);

const photoSchema = z.object({ url: z.string().min(1), source: text });

const detailSchema = z.object({
  ...taskShape,
  notes: optionalText,
  photos: z
    .array(z.unknown())
    .catch([])
    .transform((rows) => rows.flatMap((row) => {
      const parsed = photoSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    })),
  comments_count: z.coerce.number().int().nonnegative().catch(0),
});

/** One task from an answer, or null when it is not one. */
export function parseTask(raw: unknown): Task | null {
  const parsed = taskSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The tasks of a list answer; a row that is not a task is dropped. */
export function parseTasks(raw: unknown): Task[] {
  if (!Array.isArray(raw)) return [];
  const tasks: Task[] = [];
  for (const row of raw) {
    const task = parseTask(row);
    if (task) tasks.push(task);
  }
  return tasks;
}

/** One task with its notes, photos and comment count, or null. */
export function parseTaskDetail(raw: unknown): TaskDetail | null {
  const parsed = detailSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const commentSchema = z.object({
  id: z.coerce.number().int().positive(),
  body: text,
  author: personSchema.catch(NO_PERSON),
  created_at: text,
  mine: flag,
});

export function parseComment(raw: unknown): TaskComment | null {
  const parsed = commentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The thread, oldest first as the server sends it; a row that is not a comment is dropped. */
export function parseComments(raw: unknown): TaskComment[] {
  if (!Array.isArray(raw)) return [];
  const comments: TaskComment[] = [];
  for (const row of raw) {
    const comment = parseComment(row);
    if (comment) comments.push(comment);
  }
  return comments;
}

const countSchema = z.coerce.number().int().nonnegative().catch(0);

export function parseCounts(raw: unknown): TaskCounts {
  const body = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return { to_me_open: countSchema.parse(body.to_me_open), by_me_open: countSchema.parse(body.by_me_open) };
}

// ---------------------------------------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------------------------------------

export const TITLE_REQUIRED = 'Enter a title for the task.';
export const TITLE_TOO_LONG = `The title can be up to ${TITLE_MAX} characters.`;
export const ASSIGNEE_REQUIRED = 'Choose who the task is for.';
export const START_REQUIRED = 'Choose a start date.';
export const DUE_REQUIRED = 'Choose a due date.';
export const DUE_BEFORE_START = "The due date can't be before the start date.";
export const NOTES_TOO_LONG = `The notes can be up to ${NOTES_MAX} characters.`;

/** What the form holds. `assign_to` is a staff ID; the screen keeps the chosen person for the words. */
export type TaskFormValues = TaskFields;

/** The rules of the new-task and edit forms. */
export function makeTaskFormSchema() {
  return z
    .object({
      title: z.string().trim().min(1, TITLE_REQUIRED).max(TITLE_MAX, TITLE_TOO_LONG),
      assign_to: z.string().trim().min(1, ASSIGNEE_REQUIRED),
      start_date: z.string().refine((value) => isValidYmd(value), START_REQUIRED),
      due_date: z.string().refine((value) => isValidYmd(value), DUE_REQUIRED),
      priority: z.enum(PRIORITIES),
      notes: z.string().max(NOTES_MAX, NOTES_TOO_LONG),
    })
    .superRefine((values, context) => {
      if (isValidYmd(values.start_date) && isValidYmd(values.due_date) && values.due_date < values.start_date) {
        context.addIssue({ code: 'custom', path: ['due_date'], message: DUE_BEFORE_START });
      }
    });
}

export const FIELD_NAMES = ['title', 'assign_to', 'start_date', 'due_date', 'priority', 'notes'] as const;
