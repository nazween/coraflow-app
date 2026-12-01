/**
 * What a request looks like and says: the pills of its status and priority, the sentences the screens and toasts use, the
 * progress line of the detail, and the age of a row. Every status and every priority has an icon and a word (never colour alone).
 * Times are shown in Maldives time through the date helpers.
 */
import { formatDateTime } from '@/features/datetime';
import type { StatusPillProps, Step } from '@/features/workflow';
import type { IconName } from '@/ui';

import type { BuggyRequest, Priority, RequestStatus, StatusFilter } from './types';
import { REQUEST_STATUSES } from './types';

export type Look = Pick<StatusPillProps, 'tone' | 'icon' | 'label'>;

/** The pill of each status. Waiting is sky, work in hand is coral, done is teal, a cancelled request is grey. */
export const STATUS_LOOK: Record<RequestStatus, Look> = {
  pending: { tone: 'sky', icon: 'clock', label: 'Pending' },
  assigned: { tone: 'lagoon', icon: 'me', label: 'Assigned' },
  in_progress: { tone: 'coral', icon: 'gear', label: 'In progress' },
  completed: { tone: 'teal', icon: 'check', label: 'Completed' },
  cancelled: { tone: 'grey', icon: 'x', label: 'Cancelled' },
};

/** The pill of each priority. A normal request is plain; an urgent one is the only one in red. */
export const PRIORITY_LOOK: Record<Priority, Look> = {
  low: { tone: 'grey', icon: 'minus', label: 'Low' },
  normal: { tone: 'sky', icon: 'info', label: 'Normal' },
  urgent: { tone: 'danger', icon: 'alert', label: 'Urgent' },
};

export function isStatus(value: string): value is RequestStatus {
  return (REQUEST_STATUSES as readonly string[]).includes(value);
}

/** The pill of a request's status. A word the app does not know shows the server's own label (or the word) in a plain pill. */
export function statusLook(request: Pick<BuggyRequest, 'status' | 'status_label'>): Look {
  if (isStatus(request.status)) return STATUS_LOOK[request.status];
  return { tone: 'grey', icon: 'circle-dash', label: request.status_label || request.status || 'Unknown' };
}

/** The pill of a request's priority, with the same fallback. */
export function priorityLook(request: Pick<BuggyRequest, 'priority' | 'priority_label'>): Look {
  if (request.priority === 'low' || request.priority === 'normal' || request.priority === 'urgent') return PRIORITY_LOOK[request.priority];
  return { tone: 'grey', icon: 'circle-dash', label: request.priority_label || request.priority || 'Unknown' };
}

/** The words of a status chip of the list. */
export const FILTER_LABELS: Record<StatusFilter, string> = {
  all: 'All',
  pending: 'Pending',
  assigned: 'Assigned',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

// ---------------------------------------------------------------------------------------------------------
// Sentences
// ---------------------------------------------------------------------------------------------------------

/** The sentence of a 409 `active_request_exists`, and of the banner that links to the open request. */
export const ACTIVE_REQUEST_SENTENCE = 'Your department already has an open request.';
/** The sentence of a 429 on a new request. */
export const RATE_LIMITED_SENTENCE = 'You are sending requests too quickly. Try again in a few minutes.';
/** The sentence of a 409 `in_progress` on a cancel. */
export const IN_PROGRESS_SENTENCE = 'This request is already being worked on.';
export const STALE_SENTENCE = 'That request changed while you were working on it. Open it again to see where it is now.';
export const FORBIDDEN_SENTENCE = "You can't do that with this request.";
export const NOT_FOUND_SENTENCE = "We couldn't find that request. It may have been cancelled.";
export const INVALID_SENTENCE = "The portal didn't accept these details. Check them and try again.";
export const GENERIC_SENTENCE = "That didn't go through. Try again.";
/** What a manager is told when moving a request to an open status would give its department two open requests. */
export const OTHER_OPEN_SENTENCE = 'That department already has another open request.';

/** The words for a refusal that came without a usable sentence. */
export function sentenceFor(status: number | undefined, code: string | undefined, reason: string | undefined): string {
  if (reason === 'active_request_exists') return ACTIVE_REQUEST_SENTENCE;
  if (reason === 'in_progress') return IN_PROGRESS_SENTENCE;
  if (code === 'stale') return STALE_SENTENCE;
  if (status === 429) return RATE_LIMITED_SENTENCE;
  if (status === 403) return FORBIDDEN_SENTENCE;
  if (status === 404) return NOT_FOUND_SENTENCE;
  if (status === 422) return INVALID_SENTENCE;
  return GENERIC_SENTENCE;
}

// ---------------------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------------------

/** The line a screen reader says for a row: the reason, where, how urgent, the status, who asked (managers) and how long ago. */
export function requestSummary(request: BuggyRequest, age: string, showRequester: boolean): string {
  const parts = [request.reason.trim()];
  if (request.location?.trim()) parts.push(`at ${request.location.trim()}`);
  parts.push(`${priorityLook(request).label} priority`, statusLook(request).label);
  if (showRequester && request.requester.name) parts.push(`asked by ${request.requester.name}`);
  if (age) parts.push(age);
  return parts.join(', ');
}

// ---------------------------------------------------------------------------------------------------------
// The progress line of the detail
// ---------------------------------------------------------------------------------------------------------

/** The four steps of a request's life, in order. A cancelled request leaves them (see `progressSteps`). */
const FLOW: readonly RequestStatus[] = ['pending', 'assigned', 'in_progress', 'completed'];

/** The dot of a step that has not been done. */
export const PROGRESS_ICONS: Record<string, IconName> = {
  pending: 'clock',
  assigned: 'me',
  in_progress: 'gear',
  completed: 'check-circle',
  cancelled: 'x',
};

/**
 * The progress line of a request for `ApprovalRoute`: Pending, Assigned, In progress, Completed. The steps before the status are
 * done, the status is the step that waits now (a completed request has no step left to wait for), the rest are waiting. A
 * cancelled request is drawn as the steps it did reach, then "Cancelled" as the rejected step; the steps it never reached are
 * not shown. The moments are Maldives time.
 */
export function progressSteps(request: BuggyRequest): Step[] {
  const assignee = request.assigned_to?.name?.trim();
  const requested = formatDateTime(request.created_at);
  const finished = request.completed_at ? formatDateTime(request.completed_at) : '';

  if (request.status === 'cancelled') {
    const steps: Step[] = [{ key: 'pending', label: 'Pending', state: 'done', at: requested || null }];
    if (request.assigned_to) {
      steps.push({ key: 'assigned', label: 'Assigned', state: 'done', remarks: assignee ? `Assigned to ${assignee}` : null });
    }
    steps.push({ key: 'cancelled', label: 'Cancelled', state: 'rejected', at: null });
    return steps;
  }

  const position = FLOW.indexOf(request.status as RequestStatus);
  return FLOW.map((status, index): Step => {
    let state: Step['state'] = 'waiting';
    if (position !== -1) {
      if (index < position) state = 'done';
      else if (index === position) state = status === 'completed' ? 'done' : 'now';
    }
    return {
      key: status,
      label: STATUS_LOOK[status].label,
      state,
      at: status === 'pending' ? requested || null : status === 'completed' && state === 'done' ? finished || null : null,
      remarks: status === 'assigned' && state !== 'waiting' && assignee ? `Assigned to ${assignee}` : null,
    };
  });
}

/** What a screen reader says for a step: the kit's words speak of approvals, and a request is not approved. */
export function describeProgressStep(step: Step): string | undefined {
  const at = step.at?.trim();
  const remarks = step.remarks?.trim();
  const state =
    step.state === 'done'
      ? 'done'
      : step.state === 'now'
        ? 'where it is now'
        : step.state === 'rejected'
          ? 'the request was cancelled'
          : 'not reached yet';
  return `${step.label}: ${state}${at ? `, ${at}` : ''}${remarks ? `. ${remarks}` : ''}`;
}
