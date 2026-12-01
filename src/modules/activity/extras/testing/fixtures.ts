/**
 * Test helpers of part 2 of the Activities module: made-up employees (`Test Employee 01`), marks of attendance, and the answers of
 * the attendance and import routes on the fake server, keeping to the API reference (docs/coraflow-native/api-v1/activity.md).
 * Tests only; the app never imports this folder.
 */
import { conflict, created, forbidden, isFakeReply, noContent, notFound, ok, validationFailed, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

import type { Attendee, ImportResult, Participant } from '../types';

export { MANAGE_CAPS, READ_CAPS } from '../../testing/fixtures';

/** Employee number `n` (1 to 99) has employees.id 200 + n. */
export function employee(n: number): Attendee {
  const digits = String(n).padStart(2, '0');
  return { id: 200 + n, name: `Test Employee ${digits}`, email: `employee${digits}@example.test` };
}

/** `count` employees, numbered from 1. */
export function employees(count: number): Attendee[] {
  return Array.from({ length: count }, (_, index) => employee(index + 1));
}

/** The mark of employee `n`, made at `at` ("HH:MM" on the day of the tests, Sunday 22 November 2026). Mark number `n` has id 300 + n. */
export function mark(n: number, at = '09:30'): Participant {
  return { id: 300 + n, employee: employee(n), joined_at: `2026-11-22T${at}:00+05:00`, marked_by: 7 };
}

export interface AttendanceRoomOptions {
  /** The activity the routes answer for (default 101). */
  activityId?: number;
  /** The marks that exist. */
  participants?: Participant[];
  /** The employees the search can find. Default: 25 of them. */
  employees?: Attendee[];
  /** False: the activity does not track attendance, so the list, a mark and a removal answer 409 `attendance_off`. Default true. */
  tracks?: boolean;
  /** False: the activity has not started, so a mark answers 409 `not_started`. Default true. */
  started?: boolean;
  /** False: the person may not manage, so a mark, a removal and the search answer 403. Default true. */
  manage?: boolean;
}

/** The state of the routes: a test may change `tracks`, `started` or `participants` between calls, and reads what the server holds. */
export type AttendanceRoom = Required<AttendanceRoomOptions>;

const SEARCH_LIMIT = 20;

/**
 * Puts the attendance routes of one activity on a fake server. The returned object is the state: a test may change `tracks`,
 * `started` or `participants` between calls, and reads what the server holds.
 */
export function installAttendanceRoutes(server: FakeServer, options: AttendanceRoomOptions = {}): AttendanceRoom {
  const room: AttendanceRoom = {
    activityId: 101,
    participants: [],
    employees: employees(25),
    tracks: true,
    started: true,
    manage: true,
    ...options,
  };
  let nextMark = 900;
  const forMe = (request: FakeRequest) => String(room.activityId) === request.params.id;
  const missing = () => notFound("We couldn't find that.");
  const refuse = () => forbidden("You don't have access to this.");
  const off = () => conflict('attendance_off', 'This activity does not track attendance.');

  server.get('/activities/:id/participants', (request) => {
    if (!forMe(request)) return missing();
    if (!room.tracks) return off();
    return ok([...room.participants].sort((a, b) => String(b.joined_at).localeCompare(String(a.joined_at))));
  });

  server.post(
    '/activities/:id/participants',
    (request) => {
      if (!room.manage) return refuse();
      if (!forMe(request)) return missing();
      if (!room.tracks) return off();
      if (!room.started) return conflict('not_started', "This activity hasn't started yet.");
      const body = request.body as { employee_id?: unknown };
      const person = room.employees.find((candidate) => candidate.id === body.employee_id);
      if (!person) return validationFailed({ employee_id: ['The selected employee id is invalid.'] });
      const existing = room.participants.find((row) => row.employee.id === person.id);
      if (existing) return ok(existing);
      const made: Participant = { id: (nextMark += 1), employee: person, joined_at: '2026-11-22T10:00:00+05:00', marked_by: 7 };
      room.participants.push(made);
      return created(made);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/activities/:id/participants/:participantId',
    (request) => {
      if (!room.manage) return refuse();
      if (!forMe(request)) return missing();
      if (!room.tracks) return off();
      const found = room.participants.find((row) => String(row.id) === request.params.participantId);
      if (!found) return missing();
      room.participants = room.participants.filter((row) => row !== found);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.get('/activities/attendee-search', (request) => {
    if (!room.manage) return refuse();
    const q = typeof request.query.q === 'string' ? request.query.q.toLowerCase() : '';
    const found = room.employees
      .filter((person) => q === '' || person.name.toLowerCase().includes(q) || (person.email ?? '').toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, SEARCH_LIMIT);
    return ok(found);
  });

  return room;
}

export interface ImportRoom {
  /** The forms received, in order. */
  forms: FormData[];
  /** The answer of the next imports. Default: everything imported. */
  answer: ImportResult | FakeReply;
}

/** Puts `POST /activities/import` on a fake server. It keeps the multipart forms it receives. */
export function installImportRoutes(server: FakeServer, answer: ImportResult | FakeReply = { imported: true, failures: [] }): ImportRoom {
  const room: ImportRoom = { forms: [], answer };
  server.post(
    '/activities/import',
    (request) => {
      if (request.form) room.forms.push(request.form);
      const given = room.answer;
      return isFakeReply(given) ? given : ok(given);
    },
    { idempotency: 'required' },
  );
  return room;
}
