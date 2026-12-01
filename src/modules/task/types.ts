/**
 * The types of the task module (wave B plan 3.6). The field names are the API's own (snake_case), so a task read from the server,
 * a task written to the cache and a body sent to the server all use one spelling.
 */
import type { Person } from '@/features/workflow';

/** The four priorities, lowest first. */
export const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

/**
 * The five statuses as the API spells them, in the order the status chips show. The API writes `Canceled`; the screens say
 * "Cancelled" (see `status.ts`).
 */
export const STATUSES = ['Pending', 'On-Going', 'On-Hold', 'Completed', 'Canceled'] as const;
export type TaskStatus = (typeof STATUSES)[number];

/** The three lists: open tasks given to me, open tasks I gave out, and closed ones of either kind. */
export const SCOPES = ['to_me', 'by_me', 'history'] as const;
export type TaskScope = (typeof SCOPES)[number];

/** What the signed-in person may do with this task. The server works it out; the app only hides the buttons it would refuse. */
export type TaskCan = {
  view: boolean;
  comment: boolean;
  status: boolean;
  edit: boolean;
  delete: boolean;
};

export interface Task {
  id: number;
  title: string;
  priority: Priority;
  status: TaskStatus;
  /** "YYYY-MM-DD", or null when an old row has none. */
  start_date: string | null;
  due_date: string | null;
  assigned_to: Person;
  /** Null when an old row names nobody. */
  assigned_by: Person | null;
  /** A task made by the audit module. It is an ordinary task with photos; opening the audit itself is Wave C. */
  is_audit: boolean;
  /** Open and past its due date in Maldives time. */
  overdue: boolean;
  can: TaskCan;
}

/** One picture of an audit task: `source` says whether it belongs to the action or to the inspection question it came from. */
export interface TaskPhoto {
  url: string;
  source: string;
}

export interface TaskDetail extends Task {
  notes: string | null;
  photos: TaskPhoto[];
  comments_count: number;
}

export interface TaskComment {
  id: number;
  body: string;
  author: Person;
  /** ISO with +05:00. */
  created_at: string;
  mine: boolean;
}

/** `GET /tasks/counts`: the numbers over the segmented control and in the Inbox. */
export interface TaskCounts {
  to_me_open: number;
  by_me_open: number;
}

/** What the lists can be narrowed by. `assignee` is only offered on "By me". */
export interface TaskFilters {
  scope: TaskScope;
  /** Part of the title. */
  q?: string;
  status?: TaskStatus;
  priority?: Priority;
  /** A staff ID. */
  assignee?: string;
  /** "YYYY-MM-DD", inclusive, on the due date. */
  due_from?: string;
  due_to?: string;
}

/** The six fields of the new-task and edit forms, as the server takes them. */
export interface TaskFields {
  title: string;
  assign_to: string;
  start_date: string;
  due_date: string;
  priority: Priority;
  notes: string;
}

/** The body of a create: `notes` is left out when empty. */
export type CreateBody = Omit<TaskFields, 'notes'> & { notes?: string };

/** The body of an edit: only what changed. */
export type UpdateBody = Partial<TaskFields>;
