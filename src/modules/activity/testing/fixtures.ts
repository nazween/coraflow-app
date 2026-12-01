/**
 * Test helpers of the Activities module: made-up activities (`Test Activity 01`, in `Test Hall`), the answers of
 * `/activities` on the fake server (the range, the two lists, today, the detail, create, edit, delete and move, keeping to
 * the API reference), and the capability lists of the people who use the module. Tests only; the app never imports this folder.
 */
import { addDays, todayYmd, ymd } from '@/features/datetime';
import { created, forbidden, noContent, notFound, ok, page, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

import { momentsOf } from '../schemas';
import { movedActivity } from '../move';
import { coversDay, firstDayOf, lastDayOf } from '../month';
import type { Activity, ActivityBody, MoveBody } from '../types';

/** What the people who manage activities hold: HR, Admin, Super Admin and every head of department. */
export const MANAGE_CAPS = ['activity.access', 'activity.manage', 'activity.menu'];
/** What every other signed-in person holds. */
export const READ_CAPS = ['activity.access', 'activity.menu'];

export const TEST_CREATOR = { id: 7, staff_id: 'TEST0003', name: 'Test Manager', department: 'Test Department', position: 'Test Position' };

/**
 * A timed activity on `day` ("YYYY-MM-DD") from `start` to `end` ("HH:MM", or null for no end). Activity number `n` (1 to 99)
 * gets id 100 + n.
 */
export function timed(n: number, day: string, start = '09:00', end: string | null = '10:00', overrides: Partial<Activity> = {}): Activity {
  const digits = String(n).padStart(2, '0');
  return {
    id: 100 + n,
    title: `Test Activity ${digits}`,
    description: null,
    location: 'Test Hall',
    is_all_day: false,
    start_at: `${day}T${start}:00+05:00`,
    end_at: end === null ? null : `${day}T${end}:00+05:00`,
    track_attendance: false,
    created_by: TEST_CREATOR,
    can: { manage: true, mark_attendance: false },
    ...overrides,
  };
}

/** An all-day activity from `first` to `last` ("YYYY-MM-DD", the last day inclusive; default a single day). */
export function allDay(n: number, first: string, last: string = first, overrides: Partial<Activity> = {}): Activity {
  const digits = String(n).padStart(2, '0');
  return {
    id: 100 + n,
    title: `Test Activity ${digits}`,
    description: null,
    location: null,
    is_all_day: true,
    start_at: `${first}T00:00:00+05:00`,
    end_at: `${last}T23:59:59+05:00`,
    track_attendance: false,
    created_by: TEST_CREATOR,
    can: { manage: true, mark_attendance: false },
    ...overrides,
  };
}

/** `days` days from today (Maldives), as `YYYY-MM-DD`. */
export function fromToday(days: number): string {
  return ymd(addDays(todayYmd(), days));
}

export interface ActivityRoutes {
  activities: Activity[];
}

export interface InstallOptions {
  /** False: the person may not manage. Every activity answers `can.manage: false` and every write answers 403. Default true. */
  manage?: boolean;
}

const PAGE = 25;

/** The answer of a write: the activity with the person's rights. */
function answer(activity: Activity, manage: boolean, count?: number): Activity {
  return { ...activity, can: { manage, mark_attendance: manage && activity.track_attendance }, ...(count !== undefined ? { participants_count: count } : {}) };
}

function overlaps(activity: Activity, from: string, to: string): boolean {
  // The server's range rule: starts before the end of `to`, and ends on or after the start of `from` or has no end.
  const startsBeforeEnd = firstDayOf(activity) <= to;
  const endsAfterStart = activity.end_at === null || ymd(activity.end_at) >= from;
  return startsBeforeEnd && endsAfterStart;
}

/**
 * Puts the activity routes on a fake server. Returns the state, so a test can see what the server changed. The range, the
 * two lists and today follow the API reference; a create, edit and move do the server's start and end calculation.
 */
export function installActivityRoutes(server: FakeServer, initial: Activity[] = [], { manage = true }: InstallOptions = {}): ActivityRoutes {
  const state: ActivityRoutes = { activities: [...initial] };
  const find = (request: FakeRequest) => state.activities.find((a) => String(a.id) === request.params.id);
  const missing = () => notFound("We couldn't find that.");
  const refuse = () => forbidden("You don't have access to this.");
  let next = 500;

  server.get('/activities', (request) => {
    const from = request.query.from;
    const to = request.query.to;
    if (typeof from === 'string' && typeof to === 'string') {
      return ok(state.activities.filter((a) => overlaps(a, from, to)).sort((a, b) => a.start_at.localeCompare(b.start_at)).map((a) => answer(a, manage)));
    }
    const scope = request.query.scope === 'past' ? 'past' : 'upcoming';
    const today = todayYmd();
    const isOver = (a: Activity) => lastDayOf(a) < today;
    const matches = state.activities
      .filter((a) => (scope === 'past' ? isOver(a) : !isOver(a)))
      .sort((a, b) => (scope === 'past' ? b.start_at.localeCompare(a.start_at) : a.start_at.localeCompare(b.start_at)));
    const limit = Number(request.query.limit ?? PAGE);
    const offset = Number(request.query.cursor ?? 0);
    const slice = matches.slice(offset, offset + limit);
    return page(slice.map((a) => answer(a, manage)), offset + limit < matches.length ? String(offset + limit) : null);
  });

  server.get('/activities/today', () => {
    const today = todayYmd();
    return ok(state.activities.filter((a) => coversDay(a, today)).sort((a, b) => a.start_at.localeCompare(b.start_at)).map((a) => answer(a, manage)));
  });

  server.get('/activities/:id', (request) => {
    const found = find(request);
    return found ? ok(answer(found, manage, 0)) : missing();
  });

  server.post(
    '/activities',
    (request) => {
      if (!manage) return refuse();
      const body = request.body as ActivityBody;
      if (!body.title) return validationFailed({ title: ['The title field is required.'] });
      const { start_at, end_at } = momentsOf(body);
      const made: Activity = {
        id: (next += 1),
        title: body.title,
        description: body.description ?? null,
        location: body.location ?? null,
        is_all_day: body.is_all_day,
        start_at,
        end_at,
        track_attendance: body.track_attendance,
        created_by: TEST_CREATOR,
        can: { manage: true, mark_attendance: false },
      };
      state.activities.push(made);
      return created(answer(made, manage));
    },
    { idempotency: 'required' },
  );

  server.patch('/activities/:id', (request) => {
    if (!manage) return refuse();
    const found = find(request);
    if (!found) return missing();
    const body = request.body as ActivityBody;
    if (!body.title) return validationFailed({ title: ['The title field is required.'] });
    const { start_at, end_at } = momentsOf(body);
    Object.assign(found, {
      title: body.title,
      description: body.description ?? null,
      location: body.location ?? null,
      is_all_day: body.is_all_day,
      start_at,
      end_at,
      track_attendance: body.track_attendance,
    });
    return ok(answer(found, manage));
  });

  server.delete(
    '/activities/:id',
    (request) => {
      if (!manage) return refuse();
      const found = find(request);
      if (!found) return missing();
      state.activities = state.activities.filter((a) => a !== found);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.post('/activities/:id/move', (request) => {
    if (!manage) return refuse();
    const found = find(request);
    if (!found) return missing();
    const body = request.body as MoveBody;
    Object.assign(found, movedActivity(found, body));
    return ok(answer(found, manage));
  });

  return state;
}
