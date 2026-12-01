/**
 * What the buggy endpoints answer, checked with zod before a screen sees it, and the rules of the two forms.
 *
 * The answers are read tolerantly. A request the app cannot make sense of (no id) is left out of a list instead of failing the
 * whole list; a status or priority the app does not know is kept as the server sent it (the screens give it a plain look); a
 * missing `can` flag is "no". The forms' rules mirror the server's (wave B plan 3.7): the reason is up to 1000 characters, the
 * location up to 255, the manager's notes up to 2000.
 */
import { z } from 'zod';

import type { Person } from '@/features/workflow';

import {
  PRIORITIES,
  REQUEST_STATUSES,
  type BuggyRequest,
  type CreateBody,
  type RequestCan,
  type RequestCounts,
  type RequestStatus,
  type UpdateBody,
} from './types';

const NO_CAN: RequestCan = { cancel: false, manage: false };

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);

const personSchema = z.object({
  id: z.number().nullable().catch(null),
  staff_id: text,
  name: text,
  department: optionalText,
  position: optionalText,
  avatar_url: optionalText,
});

const NOBODY = { id: null, staff_id: '', name: '', department: null, position: null, avatar_url: null };

const flag = z.boolean().catch(false);
const canSchema = z.object({ cancel: flag, manage: flag }).catch(NO_CAN);

const requestSchema = z.object({
  id: z.coerce.number().int().positive(),
  requester: personSchema.catch(NOBODY),
  department: optionalText,
  location: optionalText,
  reason: text,
  priority: z.string().catch('normal'),
  status: z.string().catch('pending'),
  status_label: text,
  priority_label: text,
  assigned_to: personSchema.nullable().catch(null),
  notes: optionalText,
  completed_at: optionalText,
  created_at: text,
  is_open: z.boolean().optional(),
  can: canSchema,
  assignees: z.array(z.unknown()).optional().catch(undefined),
});

function peopleOf(raw: unknown): Person[] {
  if (!Array.isArray(raw)) return [];
  const people: Person[] = [];
  for (const row of raw) {
    const parsed = personSchema.safeParse(row);
    // A person with no id cannot be assigned a request: the server wants a users.id.
    if (parsed.success && parsed.data.id !== null) people.push(parsed.data);
  }
  return people;
}

/** Whether a status word is one of the five the app knows. */
export function isRequestStatus(value: unknown): value is RequestStatus {
  return (REQUEST_STATUSES as readonly unknown[]).includes(value);
}

/** One request from an answer, or null when it is not one. `is_open` falls back to the status when the answer has none. */
export function parseRequest(raw: unknown): BuggyRequest | null {
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { assignees, is_open: isOpen, ...rest } = parsed.data;
  const request: BuggyRequest = {
    ...rest,
    is_open: isOpen ?? (rest.status === 'pending' || rest.status === 'assigned' || rest.status === 'in_progress'),
  };
  if (Array.isArray(assignees)) request.assignees = peopleOf(assignees);
  return request;
}

/** The requests of a list answer; a row that is not a request is dropped. */
export function parseRequests(raw: unknown): BuggyRequest[] {
  if (!Array.isArray(raw)) return [];
  const requests: BuggyRequest[] = [];
  for (const row of raw) {
    const request = parseRequest(row);
    if (request) requests.push(request);
  }
  return requests;
}

const count = z.coerce.number().int().min(0).catch(0);
const countsSchema = z.object({
  all: count,
  pending: count,
  assigned: count,
  in_progress: count,
  completed: count,
  cancelled: count,
});

/** `meta.counts` of a list, or null when the answer carries none (an older server): the chips then show no numbers. */
export function parseCounts(raw: unknown): RequestCounts | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const parsed = countsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------------------------------------------------
// The forms
// ---------------------------------------------------------------------------------------------------------

export const REASON_MAX = 1000;
export const LOCATION_MAX = 255;
export const NOTES_MAX = 2000;

export const MESSAGE_REASON_REQUIRED = 'Say what needs fixing.';
export const MESSAGE_REASON_LONG = `Keep the reason to ${REASON_MAX} characters or fewer.`;
export const MESSAGE_LOCATION_LONG = `Keep the location to ${LOCATION_MAX} characters or fewer.`;
export const MESSAGE_PRIORITY_REQUIRED = 'Choose how urgent it is.';
export const MESSAGE_NOTES_LONG = `Keep the notes to ${NOTES_MAX} characters or fewer.`;
export const MESSAGE_STATUS_REQUIRED = 'Choose a status.';

/** The new request: field names are the server's, so a 422 `fields` object lands on the same inputs. Texts are trimmed before they are checked. */
export const requestFormSchema = z.object({
  reason: z.string().trim().min(1, MESSAGE_REASON_REQUIRED).max(REASON_MAX, MESSAGE_REASON_LONG),
  location: z.string().trim().max(LOCATION_MAX, MESSAGE_LOCATION_LONG),
  priority: z.enum(PRIORITIES, { error: MESSAGE_PRIORITY_REQUIRED }),
});
export type RequestFormValues = z.infer<typeof requestFormSchema>;

/** The manager's sheet. The assignee is held apart (a person, not text), so the form holds the status and the notes. */
export const manageFormSchema = z.object({
  status: z.enum(REQUEST_STATUSES, { error: MESSAGE_STATUS_REQUIRED }),
  notes: z.string().trim().max(NOTES_MAX, MESSAGE_NOTES_LONG),
});
export type ManageFormValues = z.infer<typeof manageFormSchema>;

/** The body a new request sends: an empty location is left out. */
export function createBodyOf(values: RequestFormValues): CreateBody {
  const location = values.location.trim();
  return { ...(location ? { location } : {}), reason: values.reason.trim(), priority: values.priority };
}

/** What the person typed when a refused request is opened again. A body that is not shaped like one gives empty fields. */
export function valuesOfBody(body: unknown): RequestFormValues {
  const raw = (typeof body === 'object' && body !== null ? body : {}) as Partial<Record<keyof CreateBody, unknown>>;
  const priority = (PRIORITIES as readonly unknown[]).includes(raw.priority) ? (raw.priority as RequestFormValues['priority']) : 'normal';
  return {
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    location: typeof raw.location === 'string' ? raw.location : '',
    priority,
  };
}

/**
 * The body of a manager's update: the status always, the assignee only when it was changed to somebody, the notes only when
 * they were changed to something (the server cannot clear either, so sending the old value again would change nothing).
 */
export function updateBodyOf(
  values: ManageFormValues,
  original: Pick<BuggyRequest, 'status' | 'assigned_to' | 'notes'>,
  assignee: Person | null,
): UpdateBody {
  const body: UpdateBody = { status: values.status };
  if (assignee?.id != null && assignee.id !== original.assigned_to?.id) body.assigned_to = assignee.id;
  const notes = values.notes.trim();
  if (notes !== '' && notes !== (original.notes ?? '').trim()) body.notes = notes;
  return body;
}

/** True when saving would change nothing: the same status, no new assignee and no new notes. */
export function updateIsEmpty(body: UpdateBody, original: Pick<BuggyRequest, 'status'>): boolean {
  return body.status === original.status && body.assigned_to === undefined && body.notes === undefined;
}
