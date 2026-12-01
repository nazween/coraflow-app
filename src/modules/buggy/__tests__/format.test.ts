import type { OutboxEntry } from '@/lib/outbox';

import {
  ACTIVE_REQUEST_SENTENCE,
  FORBIDDEN_SENTENCE,
  GENERIC_SENTENCE,
  IN_PROGRESS_SENTENCE,
  INVALID_SENTENCE,
  NOT_FOUND_SENTENCE,
  PRIORITY_LOOK,
  RATE_LIMITED_SENTENCE,
  STALE_SENTENCE,
  STATUS_LOOK,
  describeProgressStep,
  priorityLook,
  progressSteps,
  requestSummary,
  sentenceFor,
  statusLook,
} from '../format';
import { belongsToMyDepartment, listRoute, pendingItemsOf, requestIdOf, requestRoute, sentenceOfEntry, statusParamOf } from '../hooks';
import { refusalSentence } from '../outbox';
import { parseRequest } from '../schemas';
import { OTHER_PERSON, rawRequest } from '../testing/portal';
import { OPEN_STATUSES, PRIORITIES, REQUEST_STATUSES, type BuggyRequest } from '../types';

function request(overrides: Record<string, unknown> = {}): BuggyRequest {
  const parsed = parseRequest(rawRequest(overrides));
  if (!parsed) throw new Error('not a request');
  return parsed;
}

function entry(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 'e-1',
    userId: '9004',
    module: 'buggy',
    kind: 'create',
    method: 'POST',
    path: '/buggy-requests',
    body: { reason: 'Fix it', priority: 'normal' },
    files: [],
    dependsOn: null,
    notBefore: null,
    createdAt: 1,
    attempts: 0,
    nextAt: null,
    state: 'pending',
    lastError: null,
    ...overrides,
  };
}

describe('the looks', () => {
  it('gives every status and every priority an icon and a word, and the open statuses are the ones before completed', () => {
    for (const status of REQUEST_STATUSES) {
      expect(STATUS_LOOK[status].icon).toBeTruthy();
      expect(STATUS_LOOK[status].label).toBeTruthy();
    }
    for (const priority of PRIORITIES) {
      expect(PRIORITY_LOOK[priority].icon).toBeTruthy();
      expect(PRIORITY_LOOK[priority].label).toBeTruthy();
    }
    expect(OPEN_STATUSES).toEqual(['pending', 'assigned', 'in_progress']);
  });

  it('shows a status or priority the app does not know in a plain pill, with the server label', () => {
    expect(statusLook({ status: 'on_hold', status_label: 'On Hold' })).toMatchObject({ tone: 'grey', label: 'On Hold' });
    expect(statusLook({ status: 'on_hold', status_label: '' }).label).toBe('on_hold');
    expect(priorityLook({ priority: 'critical', priority_label: 'Critical' })).toMatchObject({ tone: 'grey', label: 'Critical' });
    expect(statusLook({ status: 'in_progress', status_label: 'In Progress' }).label).toBe('In progress');
  });

  it('says a row in one sentence for a screen reader', () => {
    const summary = requestSummary(request({ id: 1, reason: 'Fix the gate', location: 'Test Jetty', priority: 'urgent', status: 'assigned' }), '5 min ago', true);
    expect(summary).toBe('Fix the gate, at Test Jetty, Urgent priority, Assigned, asked by Test Employee, 5 min ago');
    expect(requestSummary(request({ id: 1, reason: 'Fix the gate', location: null }), '', false)).toBe('Fix the gate, Normal priority, Pending');
  });
});

describe('the sentences', () => {
  it('has the three the plan names, word for word', () => {
    expect(ACTIVE_REQUEST_SENTENCE).toBe('Your department already has an open request.');
    expect(RATE_LIMITED_SENTENCE).toBe('You are sending requests too quickly. Try again in a few minutes.');
    expect(IN_PROGRESS_SENTENCE).toBe('This request is already being worked on.');
  });

  it('finds the words for a refusal that came without a sentence', () => {
    expect(sentenceFor(409, 'conflict', 'active_request_exists')).toBe(ACTIVE_REQUEST_SENTENCE);
    expect(sentenceFor(409, 'conflict', 'in_progress')).toBe(IN_PROGRESS_SENTENCE);
    expect(sentenceFor(409, 'stale', undefined)).toBe(STALE_SENTENCE);
    expect(sentenceFor(429, 'rate_limited', undefined)).toBe(RATE_LIMITED_SENTENCE);
    expect(sentenceFor(403, 'forbidden', undefined)).toBe(FORBIDDEN_SENTENCE);
    expect(sentenceFor(404, 'not_found', undefined)).toBe(NOT_FOUND_SENTENCE);
    expect(sentenceFor(422, 'validation_failed', undefined)).toBe(INVALID_SENTENCE);
    expect(sentenceFor(500, 'server_error', undefined)).toBe(GENERIC_SENTENCE);
    expect(sentenceFor(undefined, undefined, undefined)).toBe(GENERIC_SENTENCE);
  });

  it('says the plan sentence for a refused create or cancel, and the server\'s own for a manager', () => {
    const active = { status: 409, code: 'conflict', reason: 'active_request_exists', message: 'Your department already has an active buggy request. Please wait.' };
    expect(refusalSentence('create', active)).toBe(ACTIVE_REQUEST_SENTENCE);
    expect(refusalSentence('update', active)).toBe('Your department already has an active buggy request. Please wait.');
    expect(refusalSentence('update', { ...active, message: '  ' })).toBe('That department already has another open request.');
    expect(refusalSentence('cancel', { status: 409, code: 'conflict', reason: 'in_progress', message: 'Whatever the server says.' })).toBe(IN_PROGRESS_SENTENCE);
    expect(refusalSentence('cancel', { status: 409, code: 'stale', message: 'It moved.' })).toBe('It moved.');
    expect(refusalSentence('cancel', { status: 409, code: 'stale' })).toBe(STALE_SENTENCE);
    expect(refusalSentence('create', { status: 422, code: 'validation_failed', message: 'Please check the form.', fields: { reason: ['Say what needs fixing.'] } })).toBe(
      'Say what needs fixing.',
    );
    expect(refusalSentence('create', { status: 403, code: 'forbidden' })).toBe(FORBIDDEN_SENTENCE);
  });
});

describe('the progress line', () => {
  const states = (r: BuggyRequest) => progressSteps(r).map((step) => `${step.key}:${step.state}`);

  it('is four steps for a live request, with the status as the step that waits now', () => {
    expect(states(request({ status: 'pending' }))).toEqual(['pending:now', 'assigned:waiting', 'in_progress:waiting', 'completed:waiting']);
    expect(states(request({ status: 'assigned' }))).toEqual(['pending:done', 'assigned:now', 'in_progress:waiting', 'completed:waiting']);
    expect(states(request({ status: 'in_progress' }))).toEqual(['pending:done', 'assigned:done', 'in_progress:now', 'completed:waiting']);
    expect(states(request({ status: 'completed' }))).toEqual(['pending:done', 'assigned:done', 'in_progress:done', 'completed:done']);
  });

  it('labels the steps in sentence case', () => {
    expect(progressSteps(request()).map((step) => step.label)).toEqual(['Pending', 'Assigned', 'In progress', 'Completed']);
  });

  it('puts the times in Maldives time and the assignee on the assigned step', () => {
    const steps = progressSteps(
      request({ status: 'completed', completed_at: '2026-11-21T23:30:00+05:00', assigned_to: { ...OTHER_PERSON, name: 'Test Gardener One' } }),
    );
    expect(steps[0].at).toBe('Fri 20 Nov 2026, 09:00');
    expect(steps[3].at).toBe('Sat 21 Nov 2026, 23:30');
    expect(steps[1].remarks).toBe('Assigned to Test Gardener One');
    expect(steps[2].remarks).toBeNull();
  });

  it('shows a moment given in another offset as Maldives time', () => {
    expect(progressSteps(request({ status: 'pending', created_at: '2026-11-20T04:00:00+00:00' }))[0].at).toBe('Fri 20 Nov 2026, 09:00');
  });

  it('draws a cancelled request as the steps it reached and Cancelled as the rejected step', () => {
    expect(states(request({ status: 'cancelled' }))).toEqual(['pending:done', 'cancelled:rejected']);
    expect(states(request({ status: 'cancelled', assigned_to: OTHER_PERSON }))).toEqual(['pending:done', 'assigned:done', 'cancelled:rejected']);
  });

  it('shows every step as not reached for a status it does not know', () => {
    expect(states(request({ status: 'on_hold' }))).toEqual(['pending:waiting', 'assigned:waiting', 'in_progress:waiting', 'completed:waiting']);
  });

  it('describes a step without the word approved', () => {
    const [pending, , , completed] = progressSteps(request({ status: 'completed', completed_at: '2026-11-21T10:30:00+05:00' }));
    expect(describeProgressStep(pending)).toBe('Pending: done, Fri 20 Nov 2026, 09:00');
    expect(describeProgressStep(completed)).toBe('Completed: done, Sat 21 Nov 2026, 10:30');
    expect(describeProgressStep({ key: 'assigned', label: 'Assigned', state: 'now', remarks: 'Assigned to Test Gardener One' })).toBe(
      'Assigned: where it is now. Assigned to Test Gardener One',
    );
    expect(describeProgressStep({ key: 'cancelled', label: 'Cancelled', state: 'rejected' })).toBe('Cancelled: the request was cancelled');
    expect(describeProgressStep({ key: 'completed', label: 'Completed', state: 'waiting' })).toBe('Completed: not reached yet');
  });
});

describe('the department rule', () => {
  const me = { id: 9004, department: 'Test Kitchen' };

  it("counts a request the person filed, and a colleague's request of the same department", () => {
    expect(belongsToMyDepartment(request({ requester: { ...OTHER_PERSON, id: 9004 }, department: 'Elsewhere' }), me)).toBe(true);
    expect(belongsToMyDepartment(request({ requester: OTHER_PERSON, department: 'Test Kitchen' }), me)).toBe(true);
  });

  it("does not count another department's request, or any request when the person has no department", () => {
    expect(belongsToMyDepartment(request({ requester: OTHER_PERSON, department: 'Test Restaurant' }), me)).toBe(false);
    expect(belongsToMyDepartment(request({ requester: OTHER_PERSON, department: null }), { id: 9004, department: null })).toBe(false);
    expect(belongsToMyDepartment(request({ requester: OTHER_PERSON, department: '' }), { id: 9004, department: '' })).toBe(false);
  });
});

describe('routes and parameters', () => {
  it('builds the routes', () => {
    expect(requestRoute(12)).toBe('/m/buggy/12');
    expect(listRoute('all')).toBe('/m/buggy');
    expect(listRoute('pending')).toBe('/m/buggy?status=pending');
  });

  it('takes a request id only when it is a whole number above zero', () => {
    expect(requestIdOf('12')).toBe(12);
    expect(requestIdOf(['7', '8'])).toBe(7);
    for (const bad of ['0', '-1', '1.5', '12abc', '', ' 12', undefined, '99999999999']) expect(requestIdOf(bad as string | undefined)).toBeNull();
  });

  it('takes a status from the route only when it is one of the five', () => {
    expect(statusParamOf('pending')).toBe('pending');
    expect(statusParamOf(['in_progress'])).toBe('in_progress');
    for (const other of ['all', 'done', '', undefined]) expect(statusParamOf(other)).toBe('all');
  });
});

describe('the requests still on the phone', () => {
  it('shows the new requests that wait, are sent, or were refused, newest first, and nothing else', () => {
    const items = pendingItemsOf([
      entry({ id: 'a', createdAt: 1, state: 'pending' }),
      entry({ id: 'b', createdAt: 3, state: 'sending' }),
      entry({ id: 'c', createdAt: 2, state: 'dead', lastError: '409 conflict active_request_exists' }),
      entry({ id: 'd', state: 'done' }),
      entry({ id: 'e', kind: 'cancel' }),
      entry({ id: 'f', module: 'exit_pass' }),
    ]);
    expect(items.map((item) => item.entry.id)).toEqual(['b', 'c', 'a']);
    expect(items.map((item) => item.failed)).toEqual([false, true, false]);
  });

  it('says the sentence of a refusal in words made from the status and code', () => {
    expect(sentenceOfEntry(entry({ state: 'dead', lastError: '409 conflict active_request_exists' }))).toBe(ACTIVE_REQUEST_SENTENCE);
    expect(sentenceOfEntry(entry({ state: 'dead', lastError: '403 forbidden' }))).toBe(FORBIDDEN_SENTENCE);
    expect(sentenceOfEntry(entry({ state: 'dead', lastError: '422 validation_failed' }))).toBe(INVALID_SENTENCE);
    expect(sentenceOfEntry(entry({ state: 'dead', lastError: null }))).toBe(GENERIC_SENTENCE);
  });

  it('says the sentence of the limit while a request waits on it, and nothing for any other wait', () => {
    expect(sentenceOfEntry(entry({ state: 'pending', lastError: '429 rate_limited' }))).toBe(RATE_LIMITED_SENTENCE);
    expect(sentenceOfEntry(entry({ state: 'sending', lastError: '429 rate_limited' }))).toBe(RATE_LIMITED_SENTENCE);
    expect(sentenceOfEntry(entry({ state: 'pending', lastError: '503 busy' }))).toBeNull();
    expect(sentenceOfEntry(entry({ state: 'pending', lastError: 'no answer network_error' }))).toBeNull();
    expect(sentenceOfEntry(entry({ state: 'pending', lastError: null }))).toBeNull();
  });
});
