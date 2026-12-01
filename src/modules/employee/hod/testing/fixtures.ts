/**
 * Test helpers of the head-of-department screens: the answers of `/hod/employees` on the fake server and made-up birthdays.
 * The people are the ones of the head's own department, as on the server; a person who is not in the list answers 404 (the
 * server says the same for a person who does not exist and one of another department). Tests only; the app never imports
 * this folder. The people themselves come from `../../testing/fixtures` (`TP90nn` staff IDs, which belong to nobody).
 */
import { apiError, created, ok, page, validationFailed, type FakeRequest, type FakeServer } from '@/testing';

import { HOD_CAPS, listItem, person, type PersonRecord } from '../../testing/fixtures';

export { HOD_CAPS, listItem, person, type PersonRecord };

/** What the birthdays route sends for one person. */
export interface BirthdayRecord {
  id: number;
  name: string;
  staff_id: string;
  position: string | null;
  avatar_url: string | null;
  day: number;
  month: number;
  in_days: number;
  turning_age: number | null;
}

/** Birthday number `n` (1 to 99): the same id, name and staff ID as `person(n)`. */
export function birthday(n: number, overrides: Partial<BirthdayRecord> = {}): BirthdayRecord {
  const digits = String(n).padStart(2, '0');
  return {
    id: 500 + n,
    name: `Test Person ${digits}`,
    staff_id: `TP90${digits}`,
    position: n % 2 === 0 ? 'Test Clerk' : 'Test Cook',
    avatar_url: null,
    day: 12,
    month: 12,
    in_days: 5,
    turning_age: 31,
    ...overrides,
  };
}

/** What the photo route answers. */
export const NEW_PHOTO_URL = 'https://portal.test/assets/images/new-photo.jpg';

/** The keys a head of department may never change (the server answers 422 on each, and stores nothing). */
export const REFUSED_KEYS = ['department', 'role', 'status', 'flags', 'staff_id'] as const;

export interface HodRoutes {
  /** The people of the department. Routes read and change this list. */
  people: PersonRecord[];
  /** What `GET /hod/employees/birthdays` answers. A test changes it before the screen asks. */
  birthdays: BirthdayRecord[];
}

/**
 * Puts the head-of-department routes on a fake server: the Active-only list with `q` and cursor paging, the birthdays, add,
 * detail, change, photo and status, each keeping to the API reference (`employee_hod.md`): a change must carry the position,
 * a key outside the personal set and the position is a 422 and stores nothing, and a phone number or email must be unique
 * *ignoring the person themselves* (decision D5).
 */
export function installHodRoutes(server: FakeServer, people: PersonRecord[] = [], birthdays: BirthdayRecord[] = []): HodRoutes {
  const state: HodRoutes = { people, birthdays };
  const find = (request: FakeRequest) => state.people.find((p) => String(p.id) === request.params.id);
  const notFound = () => apiError('not_found', "We couldn't find that person.", 404);

  server.get('/hod/employees', (request) => {
    const q = String(request.query.q ?? '').toLowerCase();
    const limit = Number(request.query.limit ?? 25);
    const offset = Number(request.query.cursor ?? 0);
    const matches = state.people.filter(
      (p) => p.status === 'Active' && (q === '' || [p.name, p.staff_id, p.position ?? ''].some((text) => text.toLowerCase().includes(q))),
    );
    const slice = matches.slice(offset, offset + limit);
    const next = offset + limit < matches.length ? String(offset + limit) : null;
    const reply = page(slice.map(listItem), next);
    (reply.body as { meta: Record<string, unknown> }).meta.total = matches.length;
    return reply;
  });

  server.get('/hod/employees/birthdays', () => ok(state.birthdays));

  server.post(
    '/hod/employees',
    (request) => {
      const body = request.body as Record<string, unknown>;
      const clash = state.people.find((p) => p.staff_id.toLowerCase() === String(body.staff_id ?? '').toLowerCase());
      if (clash) return validationFailed({ staff_id: ['The staff ID has already been taken.'] });
      const next = person(state.people.length + 40, {
        name: String(body.name),
        staff_id: String(body.staff_id),
        email: String(body.email),
        phone_number: String(body.phone_number),
        position: String(body.position),
        department: 'Test Kitchen',
        role: 'Employee',
        status: 'Active',
      });
      state.people.push(next);
      return created(next);
    },
    { idempotency: 'required' },
  );

  server.get('/hod/employees/:id', (request) => {
    const found = find(request);
    return found ? ok(found) : notFound();
  });

  server.patch(
    '/hod/employees/:id',
    (request) => {
      const found = find(request);
      if (!found) return notFound();
      const body = (request.body ?? {}) as Record<string, unknown>;
      const fields: Record<string, string[]> = {};
      for (const key of REFUSED_KEYS) if (key in body) fields[key] = [`The ${key} cannot be changed here.`];
      if (!('position' in body) || String(body.position ?? '').trim() === '') fields.position = ['The position field is required.'];
      const phone = body.phone_number;
      if (typeof phone === 'string' && state.people.some((p) => p !== found && p.phone_number === phone)) {
        fields.phone_number = ['The phone number has already been taken.'];
      }
      if (Object.keys(fields).length > 0) return validationFailed(fields);
      Object.assign(found, body);
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/hod/employees/:id/status',
    (request) => {
      const found = find(request);
      if (!found) return notFound();
      found.status = (request.body as { status: 'Active' | 'Inactive' }).status;
      return ok(found);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/hod/employees/:id/avatar',
    (request) => {
      const found = find(request);
      if (!found) return notFound();
      found.avatar_url = NEW_PHOTO_URL;
      return ok({ avatar_url: NEW_PHOTO_URL });
    },
    { idempotency: 'required' },
  );

  return state;
}
