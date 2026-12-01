import {
  LOCATION_MAX,
  MESSAGE_LOCATION_LONG,
  MESSAGE_NOTES_LONG,
  MESSAGE_REASON_LONG,
  MESSAGE_REASON_REQUIRED,
  NOTES_MAX,
  REASON_MAX,
  createBodyOf,
  manageFormSchema,
  parseCounts,
  parseRequest,
  parseRequests,
  requestFormSchema,
  updateBodyOf,
  updateIsEmpty,
  valuesOfBody,
} from '../schemas';
import { rawRequest } from '../testing/portal';

const PERSON = { id: 9021, staff_id: 'TEST0021', name: 'Test Gardener One', department: 'Test Team', position: 'Test Role', avatar_url: null };

describe('parseRequest', () => {
  it('reads a request as the server sends it', () => {
    const request = parseRequest(rawRequest({ id: 12, status: 'assigned', assigned_to: PERSON, notes: 'Seen', completed_at: null }));
    expect(request).toMatchObject({
      id: 12,
      requester: { id: 9004, staff_id: 'TEST0004', name: 'Test Employee' },
      department: 'Test Kitchen',
      location: 'Test Villa 4',
      priority: 'normal',
      priority_label: 'Normal',
      status: 'assigned',
      status_label: 'Assigned',
      assigned_to: { id: 9021, name: 'Test Gardener One' },
      notes: 'Seen',
      completed_at: null,
      is_open: true,
      can: { cancel: true, manage: false },
    });
    expect(request?.assignees).toBeUndefined();
  });

  it('keeps the people a manager can assign, and leaves out the ones that have no user id', () => {
    const request = parseRequest(rawRequest({ id: 12, assignees: [PERSON, { ...PERSON, id: null, staff_id: 'TEST0099' }, 'nonsense'] }));
    expect(request?.assignees?.map((person) => person.staff_id)).toEqual(['TEST0021']);
  });

  it('is tolerant: a missing flag is no, a missing status is pending, a word it does not know is kept', () => {
    const request = parseRequest({ id: '7', reason: 'Fix it', priority: 'critical', status: 'on_hold', created_at: '2026-11-20T09:00:00+05:00' });
    expect(request).toMatchObject({
      id: 7,
      priority: 'critical',
      status: 'on_hold',
      requester: { id: null, name: '' },
      assigned_to: null,
      location: null,
      notes: null,
      can: { cancel: false, manage: false },
    });
    // With no is_open in the answer, an unknown status counts as closed: it never switches the "Ask for maintenance" button off.
    expect(request?.is_open).toBe(false);
  });

  it('takes is_open from the status when the answer has none', () => {
    expect(parseRequest({ id: 1, status: 'in_progress', reason: 'x' })?.is_open).toBe(true);
    expect(parseRequest({ id: 1, status: 'completed', reason: 'x' })?.is_open).toBe(false);
  });

  it('is not a request without an id', () => {
    expect(parseRequest({ reason: 'No id' })).toBeNull();
    expect(parseRequest(null)).toBeNull();
    expect(parseRequest('text')).toBeNull();
  });

  it('drops the rows of a list that are not requests', () => {
    expect(parseRequests([rawRequest({ id: 1 }), { nope: true }, rawRequest({ id: 2 })]).map((request) => request.id)).toEqual([1, 2]);
    expect(parseRequests(undefined)).toEqual([]);
  });
});

describe('parseCounts', () => {
  it('reads the six numbers', () => {
    expect(parseCounts({ all: 6, pending: 1, assigned: 2, in_progress: 1, completed: 1, cancelled: 1 })).toEqual({
      all: 6,
      pending: 1,
      assigned: 2,
      in_progress: 1,
      completed: 1,
      cancelled: 1,
    });
  });

  it('turns a missing or odd number into 0, and a missing object into null', () => {
    expect(parseCounts({ all: '3', pending: 'x' })).toEqual({ all: 3, pending: 0, assigned: 0, in_progress: 0, completed: 0, cancelled: 0 });
    expect(parseCounts(undefined)).toBeNull();
    expect(parseCounts(null)).toBeNull();
    expect(parseCounts('3')).toBeNull();
  });
});

describe('the new request form', () => {
  const ok = { reason: 'The buggy needs a lift', location: '', priority: 'normal' } as const;

  it('takes a reason, an optional location and one of three priorities', () => {
    expect(requestFormSchema.safeParse(ok).success).toBe(true);
    for (const priority of ['low', 'normal', 'urgent']) expect(requestFormSchema.safeParse({ ...ok, priority }).success).toBe(true);
    expect(requestFormSchema.safeParse({ ...ok, priority: 'asap' }).success).toBe(false);
  });

  it('needs a reason, once the spaces are taken off', () => {
    const result = requestFormSchema.safeParse({ ...ok, reason: '   ' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe(MESSAGE_REASON_REQUIRED);
  });

  it('keeps the reason to 1000 characters and the location to 255', () => {
    expect(requestFormSchema.safeParse({ ...ok, reason: 'a'.repeat(REASON_MAX) }).success).toBe(true);
    const long = requestFormSchema.safeParse({ ...ok, reason: 'a'.repeat(REASON_MAX + 1) });
    expect(long.error?.issues[0].message).toBe(MESSAGE_REASON_LONG);
    expect(requestFormSchema.safeParse({ ...ok, location: 'a'.repeat(LOCATION_MAX) }).success).toBe(true);
    expect(requestFormSchema.safeParse({ ...ok, location: 'a'.repeat(LOCATION_MAX + 1) }).error?.issues[0].message).toBe(MESSAGE_LOCATION_LONG);
  });

  it('builds the body: trimmed, and with no location key when there is none', () => {
    expect(createBodyOf({ reason: '  Fix the gate  ', location: '  ', priority: 'urgent' })).toEqual({ reason: 'Fix the gate', priority: 'urgent' });
    expect(createBodyOf({ reason: 'Fix the gate', location: ' Test Jetty ', priority: 'low' })).toEqual({
      reason: 'Fix the gate',
      location: 'Test Jetty',
      priority: 'low',
    });
  });

  it('reads the values back from the body of a refused request', () => {
    expect(valuesOfBody({ reason: 'Fix the gate', location: 'Test Jetty', priority: 'urgent' })).toEqual({
      reason: 'Fix the gate',
      location: 'Test Jetty',
      priority: 'urgent',
    });
    expect(valuesOfBody(null)).toEqual({ reason: '', location: '', priority: 'normal' });
    expect(valuesOfBody({ priority: 'asap' }).priority).toBe('normal');
  });
});

describe("the manager's form", () => {
  it('takes one of the five statuses', () => {
    for (const status of ['pending', 'assigned', 'in_progress', 'completed', 'cancelled']) {
      expect(manageFormSchema.safeParse({ status, notes: '' }).success).toBe(true);
    }
    expect(manageFormSchema.safeParse({ status: 'done', notes: '' }).success).toBe(false);
  });

  it('keeps the notes to 2000 characters', () => {
    expect(manageFormSchema.safeParse({ status: 'pending', notes: 'a'.repeat(NOTES_MAX) }).success).toBe(true);
    expect(manageFormSchema.safeParse({ status: 'pending', notes: 'a'.repeat(NOTES_MAX + 1) }).error?.issues[0].message).toBe(MESSAGE_NOTES_LONG);
  });
});

describe('updateBodyOf', () => {
  const original = { status: 'pending', assigned_to: null, notes: null };

  it('always sends the status', () => {
    expect(updateBodyOf({ status: 'in_progress', notes: '' }, original, null)).toEqual({ status: 'in_progress' });
  });

  it('sends the assignee only when it is somebody new', () => {
    expect(updateBodyOf({ status: 'assigned', notes: '' }, original, PERSON)).toEqual({ status: 'assigned', assigned_to: 9021 });
    expect(updateBodyOf({ status: 'assigned', notes: '' }, { ...original, assigned_to: PERSON }, PERSON)).toEqual({ status: 'assigned' });
  });

  it('sends the notes only when they are new: the server cannot clear them', () => {
    expect(updateBodyOf({ status: 'pending', notes: '  Parts ordered ' }, original, null)).toEqual({ status: 'pending', notes: 'Parts ordered' });
    expect(updateBodyOf({ status: 'pending', notes: 'Seen' }, { ...original, notes: 'Seen' }, null)).toEqual({ status: 'pending' });
    expect(updateBodyOf({ status: 'pending', notes: '' }, { ...original, notes: 'Seen' }, null)).toEqual({ status: 'pending' });
  });

  it('knows when saving would change nothing', () => {
    expect(updateIsEmpty({ status: 'pending' }, { status: 'pending' })).toBe(true);
    expect(updateIsEmpty({ status: 'assigned' }, { status: 'pending' })).toBe(false);
    expect(updateIsEmpty({ status: 'pending', notes: 'x' }, { status: 'pending' })).toBe(false);
    expect(updateIsEmpty({ status: 'pending', assigned_to: 1 }, { status: 'pending' })).toBe(false);
  });
});
