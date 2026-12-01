/**
 * Test helpers of the Calendar module: made-up entries (`Test Entry 01`, in `Test Hall`), the answers of `/calendar` on the fake
 * server (the range, the default range, add, edit and delete, keeping to the API reference), and the capability lists of the
 * people who use the module. Tests only; the app never imports this folder.
 */
import { toEpochMs, ymd } from '@/features/datetime';
import { created, forbidden, noContent, notFound, ok, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

import { firstDayOf } from '../month';
import type { CalendarEntry } from '../types';

/** What the people who manage the calendar hold: the Human Resources department and Admins. */
export const MANAGE_CAPS = ['calendar.access', 'calendar.manage', 'calendar.menu'];
/** What every other signed-in person holds. */
export const READ_CAPS = ['calendar.access', 'calendar.menu'];

/**
 * An entry on `day` ("YYYY-MM-DD") from `start` to `end` ("HH:MM"). Entry number `n` (1 to 99) gets id 100 + n. Pass `lastDay` for
 * one that runs over several days.
 */
export function entry(n: number, day: string, start = '09:00', end = '10:00', overrides: Partial<CalendarEntry> = {}, lastDay: string = day): CalendarEntry {
  const digits = String(n).padStart(2, '0');
  return {
    id: 100 + n,
    title: `Test Entry ${digits}`,
    description: 'Test description.',
    location: 'Test Hall',
    starts_at: `${day}T${start}:00+05:00`,
    ends_at: `${lastDay}T${end}:00+05:00`,
    color: '#3788d8',
    can: { manage: true },
    created_by_name: 'Test Manager',
    status: 'active',
    ...overrides,
  };
}

export interface CalendarRoutes {
  entries: CalendarEntry[];
}

export interface InstallOptions {
  /** False: the person may not manage. Every entry answers `can.manage: false` (and no `created_by_name`) and every write answers 403. Default true. */
  manage?: boolean;
}

/** The answer of a write or a read: the entry with the person's rights; a person who may not manage does not see who added it. */
function answer(row: CalendarEntry, manage: boolean): CalendarEntry {
  if (manage) return { ...row, can: { manage: true } };
  const { created_by_name: _by, status: _status, ...rest } = row;
  return { ...rest, can: { manage: false } };
}

function overlaps(row: CalendarEntry, from: string, to: string): boolean {
  // The server's range rule: starts before the end of `to`, and does not end before the start of `from`.
  return firstDayOf(row) <= to && ymd(row.ends_at) >= from;
}

/**
 * Puts the calendar routes on a fake server. Returns the state, so a test can see what the server changed. A write by a person
 * who may not manage answers 403 before anything else is looked at, as the real server does.
 */
export function installCalendarRoutes(server: FakeServer, initial: CalendarEntry[] = [], { manage = true }: InstallOptions = {}): CalendarRoutes {
  const state: CalendarRoutes = { entries: [...initial] };
  const find = (request: FakeRequest) => state.entries.find((row) => String(row.id) === request.params.id);
  const refuse = () => forbidden("You don't have access to this.");
  let next = 500;

  server.get('/calendar', (request) => {
    const from = request.query.from;
    const to = request.query.to;
    // With no range the server answers last month to next month. The tests only need it to answer something that holds the entries.
    const rows =
      typeof from === 'string' && typeof to === 'string' ? state.entries.filter((row) => overlaps(row, from, to)) : [...state.entries];
    return ok(rows.sort((a, b) => toEpochMs(a.starts_at) - toEpochMs(b.starts_at) || a.id - b.id).map((row) => answer(row, manage)));
  });

  server.post(
    '/calendar',
    (request) => {
      if (!manage) return refuse();
      const body = request.body as Partial<CalendarEntry>;
      const fields: Record<string, string[]> = {};
      for (const name of ['title', 'description', 'location'] as const) {
        if (typeof body[name] !== 'string' || body[name]?.trim() === '') fields[name] = [`The ${name} field is required.`];
      }
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      const made: CalendarEntry = {
        id: (next += 1),
        title: body.title as string,
        description: body.description as string,
        location: body.location as string,
        starts_at: body.starts_at as string,
        ends_at: body.ends_at as string,
        color: body.color ?? '#3788d8',
        can: { manage: true },
        created_by_name: 'Test Manager',
        status: 'active',
      };
      state.entries.push(made);
      return created(answer(made, manage));
    },
    { idempotency: 'required' },
  );

  server.patch('/calendar/:id', (request) => {
    if (!manage) return refuse();
    const found = find(request);
    if (!found) return notFound("We couldn't find that.");
    const body = request.body as Partial<CalendarEntry>;
    for (const name of ['title', 'description', 'location', 'starts_at', 'ends_at', 'color'] as const) {
      if (body[name] !== undefined) Object.assign(found, { [name]: body[name] });
    }
    return ok(answer(found, manage));
  });

  server.delete(
    '/calendar/:id',
    (request) => {
      if (!manage) return refuse();
      const found = find(request);
      if (!found) return notFound("We couldn't find that.");
      state.entries = state.entries.filter((row) => row !== found);
      return noContent();
    },
    { idempotency: 'required' },
  );

  return state;
}
