/**
 * The types of the buggy maintenance module (wave B plan 3.7). Field names are the API's own (snake_case), so a request read from
 * the server, a request written to the cache and a body sent to the server all use one spelling.
 */
import type { Person } from '@/features/workflow';

/** The five states of a request, in the order of its life. A manager may set any of them. */
export const REQUEST_STATUSES = ['pending', 'assigned', 'in_progress', 'completed', 'cancelled'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** The statuses that keep the department's one open request: it is finished only when it is completed or cancelled. */
export const OPEN_STATUSES: readonly RequestStatus[] = ['pending', 'assigned', 'in_progress'];

export const PRIORITIES = ['low', 'normal', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** What a list can be narrowed to: every request, or one status. */
export type StatusFilter = 'all' | RequestStatus;
export const STATUS_FILTERS: readonly StatusFilter[] = ['all', ...REQUEST_STATUSES];

/** What the signed-in person may do with this request. The server works it out; the app only hides the buttons it would refuse. */
export interface RequestCan {
  cancel: boolean;
  manage: boolean;
}

export interface BuggyRequest {
  id: number;
  requester: Person;
  /** The requester's department when the request was filed; null for a person without one. */
  department: string | null;
  location: string | null;
  reason: string;
  /** `low`, `normal` or `urgent`; a word a newer server has added is kept as it came. */
  priority: string;
  /** One of the five statuses; a word a newer server has added is kept as it came. */
  status: string;
  /** The website's word for the status ("In Progress"). The app shows its own sentence-case words and falls back to this one. */
  status_label: string;
  priority_label: string;
  assigned_to: Person | null;
  notes: string | null;
  /** ISO with +05:00, set once when the request is completed. */
  completed_at: string | null;
  created_at: string;
  is_open: boolean;
  can: RequestCan;
  /** Only in the answer of `GET /buggy-requests/{id}` and only for a manager: the people a request can be assigned to. */
  assignees?: Person[];
}

/** `meta.counts` of the list: the same numbers whatever the status filter is, so the chips keep them. */
export interface RequestCounts {
  all: number;
  pending: number;
  assigned: number;
  in_progress: number;
  completed: number;
  cancelled: number;
}

/** The body of a new request. */
export interface CreateBody {
  location?: string;
  reason: string;
  priority: Priority;
}

/** The body of a manager's update. `assigned_to` and `notes` that are left out change nothing: neither can be cleared. */
export interface UpdateBody {
  status: RequestStatus;
  assigned_to?: number;
  notes?: string;
}
