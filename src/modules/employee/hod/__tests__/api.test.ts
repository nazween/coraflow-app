import { ApiError, configureApi, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '@/testing/fakeServer';

import {
  HOD_PAGE_SIZE,
  createHodEmployee,
  fetchBirthdays,
  fetchHodEmployee,
  fetchHodPage,
  hodListQuery,
  hodStatusPath,
  updateHodEmployee,
  uploadHodAvatar,
} from '../api';
import { hodKeys } from '../keys';
import {
  BIRTHDAYS_EMPTY_TITLE,
  birthdayDateText,
  birthdayDetailText,
  daysLeftText,
  parseBirthdays,
  turnsText,
} from '../schemas';
import { birthday, installHodRoutes, person } from '../testing/fixtures';

let server: FakeServer;

beforeEach(() => {
  server = createFakeServer();
  installHodRoutes(server, [person(1), person(2), person(3, { status: 'Inactive' })], [birthday(2, { in_days: 9 }), birthday(1)]);
  const token = server.issueToken('hod');
  configureApi({
    baseUrl: FAKE_BASE_URL,
    appVersion: '3.0.0',
    buildNumber: '1',
    platform: 'ios',
    fetch: server.fetch as FetchLike,
    getToken: () => token,
    random: () => 0,
  });
});

afterEach(() => {
  resetApiConfig();
});

describe('hodKeys', () => {
  it('start with employee and hod, so the module notice refreshes them all', () => {
    expect(hodKeys.list('')).toEqual(['employee', 'hod', 'list', { q: '' }]);
    expect(hodKeys.list('cook')).toEqual(['employee', 'hod', 'list', { q: 'cook' }]);
    expect(hodKeys.birthdays()).toEqual(['employee', 'hod', 'birthdays']);
    expect(hodKeys.detail('501')).toEqual(['employee', 'hod', 'detail', 501]);
    expect(hodKeys.detail(501)).toEqual(hodKeys.detail('501'));
    expect(hodKeys.detail('abc')).toEqual(['employee', 'hod', 'detail', 'abc']);
  });
});

describe('hodListQuery', () => {
  it('leaves out an empty search and sends the page size', () => {
    expect(hodListQuery('')).toEqual({ q: undefined, cursor: undefined, limit: HOD_PAGE_SIZE });
    expect(hodListQuery('   ')).toEqual({ q: undefined, cursor: undefined, limit: 25 });
  });

  it('trims the search and passes the cursor', () => {
    expect(hodListQuery('  Cook ', 'abc')).toEqual({ q: 'Cook', cursor: 'abc', limit: 25 });
  });
});

describe('reads', () => {
  it('reads the Active people of the department with the paging meta, and asks for no other status or department', async () => {
    const result = await fetchHodPage('', undefined);
    expect(result.data.map((p) => p.name)).toEqual(['Test Person 01', 'Test Person 02']);
    expect(result.meta).toMatchObject({ next_cursor: null, has_more: false, total: 2 });
    const [sent] = server.requests('GET /hod/employees');
    expect(sent.query).toEqual({ limit: '25' });
  });

  it('sends the search as q and the cursor it was given', async () => {
    await fetchHodPage('Person 02', '25');
    expect(server.requests('GET /hod/employees')[0].query).toMatchObject({ q: 'Person 02', cursor: '25' });
  });

  it('reads one person, whatever the status, and encodes the id', async () => {
    const found = await fetchHodEmployee(503);
    expect(found).toMatchObject({ id: 503, status: 'Inactive', staff_id: 'TP9003' });
    // A crafted id stays one path segment of the head-of-department route: it cannot reach the HR route.
    await expect(fetchHodEmployee('../hr/employees/501')).rejects.toBeInstanceOf(ApiError);
    expect(server.requests('GET /hr/employees/:id')).toHaveLength(0);
    expect(server.requests('GET /hr/employees')).toHaveLength(0);
  });

  it('answers 404 for a person who is not in the department', async () => {
    await expect(fetchHodEmployee(999)).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('reads the birthdays, soonest first', async () => {
    const list = await fetchBirthdays();
    expect(list.map((b) => b.name)).toEqual(['Test Person 01', 'Test Person 02']);
    expect(list[0]).toMatchObject({ day: 12, month: 12, in_days: 5, turning_age: 31, avatar_url: null });
  });
});

describe('writes', () => {
  it('adds a person with the key it is given and answers the detail', async () => {
    const detail = await createHodEmployee({ name: 'Test New', staff_id: 'TP9050', email: 'new@example.test', phone_number: '7000050', position: 'Test Cook' }, 'key-1');
    expect(detail).toMatchObject({ name: 'Test New', staff_id: 'TP9050', role: 'Employee', status: 'Active' });
    const [sent] = server.requests('POST /hod/employees');
    expect(sent.idempotencyKey).toBe('key-1');
    expect(sent.body).not.toHaveProperty('department');
  });

  it('changes a person and sends the body as it is', async () => {
    const detail = await updateHodEmployee(501, { name: 'Test Renamed', position: 'Test Chef' }, 'key-2');
    expect(detail).toMatchObject({ name: 'Test Renamed', position: 'Test Chef' });
    const [sent] = server.requests('PATCH /hod/employees/:id');
    expect(sent.body).toEqual({ name: 'Test Renamed', position: 'Test Chef' });
    expect(sent.idempotencyKey).toBe('key-2');
  });

  it('sends a photo to the head-of-department route', async () => {
    const form = new FormData();
    form.append('note', 'x');
    const answer = await uploadHodAvatar(501, form, 'key-3');
    expect(answer.avatar_url).toContain('new-photo');
    expect(server.requests('POST /hod/employees/:id/avatar')).toHaveLength(1);
  });

  it('puts a status change on the head-of-department path, never the HR one', () => {
    expect(hodStatusPath(501)).toBe('/hod/employees/501/status');
    expect(hodStatusPath('501')).toBe('/hod/employees/501/status');
  });
});

describe('parseBirthdays', () => {
  it('keeps the nine keys and sorts by days left, then by name', () => {
    const list = parseBirthdays([
      birthday(3, { in_days: 20, name: 'Test C' }),
      birthday(2, { in_days: 2, name: 'Test B' }),
      birthday(1, { in_days: 2, name: 'Test A' }),
    ]);
    expect(list.map((b) => b.name)).toEqual(['Test A', 'Test B', 'Test C']);
    expect(Object.keys(list[0]).sort()).toEqual(
      ['avatar_url', 'day', 'id', 'in_days', 'month', 'name', 'position', 'staff_id', 'turning_age'].sort(),
    );
  });

  it('reads a missing age as null and a missing position as null', () => {
    const [one] = parseBirthdays([{ id: 5, name: 'Test A', staff_id: 'TP9005', day: 1, month: 2, in_days: 3 }]);
    expect(one).toMatchObject({ turning_age: null, position: null, avatar_url: null });
  });

  it('leaves out an item that cannot be read instead of failing the whole list', () => {
    const list = parseBirthdays([
      birthday(1),
      { id: 'x', name: 'No id' },
      { id: 7, name: 'No date', staff_id: 'TP9007' },
      { id: 8, name: 'Month 13', staff_id: 'TP9008', day: 1, month: 13, in_days: 1 },
      null,
      'text',
    ]);
    expect(list.map((b) => b.id)).toEqual([501]);
  });

  it('answers an empty list for an answer that is not a list', () => {
    expect(parseBirthdays(undefined)).toEqual([]);
    expect(parseBirthdays({})).toEqual([]);
  });
});

describe('the words of a birthday', () => {
  it('says how many days are left', () => {
    expect(daysLeftText(0)).toBe('today');
    expect(daysLeftText(1)).toBe('tomorrow');
    expect(daysLeftText(2)).toBe('in 2 days');
    expect(daysLeftText(5)).toBe('in 5 days');
  });

  it('writes the date with the month in full and the days left', () => {
    expect(birthdayDateText(birthday(1))).toBe('12 December · in 5 days');
    expect(birthdayDateText(birthday(1, { day: 1, month: 1, in_days: 0 }))).toBe('1 January · today');
    expect(birthdayDateText(birthday(1, { day: 2, month: 1, in_days: 1 }))).toBe('2 January · tomorrow');
  });

  it('says "turns 31" only when the age is known', () => {
    expect(turnsText(birthday(1))).toBe('turns 31');
    expect(turnsText(birthday(1, { turning_age: null }))).toBeNull();
  });

  it('puts the position and the age on one line, whichever of them there is', () => {
    expect(birthdayDetailText(birthday(1))).toBe('Test Cook · turns 31');
    expect(birthdayDetailText(birthday(1, { turning_age: null }))).toBe('Test Cook');
    expect(birthdayDetailText(birthday(1, { position: null }))).toBe('turns 31');
    expect(birthdayDetailText(birthday(1, { position: ' ', turning_age: null }))).toBe('');
  });

  it('has the empty-state words of the plan', () => {
    expect(BIRTHDAYS_EMPTY_TITLE).toBe('No birthdays this month or next');
  });
});
