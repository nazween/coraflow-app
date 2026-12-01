import {
  DEFAULT_START_TIME,
  END_BEFORE_START,
  activityFormSchema,
  activityToFormValues,
  applyBody,
  buildBody,
  emptyFormValues,
  formDropsEnd,
  momentsOf,
  parseActivities,
  parseActivity,
  spansSeveralDays,
} from '../schemas';
import { allDay, timed } from '../testing/fixtures';
import type { ActivityFormValues } from '../types';

const valid = (overrides: Partial<ActivityFormValues> = {}): ActivityFormValues => ({
  ...emptyFormValues('2026-11-12'),
  title: 'Test Activity',
  ...overrides,
});

const issues = (values: ActivityFormValues) => {
  const result = activityFormSchema.safeParse(values);
  return result.success ? {} : Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
};

describe('reading an answer', () => {
  it('reads an activity as the server sends it', () => {
    const wire = {
      id: 12,
      title: 'Test Activity 12',
      description: '  Bring a towel  ',
      location: 'Test Hall',
      is_all_day: false,
      start_at: '2026-11-12T09:00:00+05:00',
      end_at: '2026-11-12T10:00:00+05:00',
      track_attendance: true,
      created_by: { id: 3, staff_id: 'TEST0003', name: 'Test Manager', avatar_url: null },
      participants_count: 4,
      can: { manage: true, mark_attendance: true },
    };
    expect(parseActivity(wire)).toMatchObject({
      id: 12,
      description: 'Bring a towel',
      location: 'Test Hall',
      track_attendance: true,
      participants_count: 4,
      created_by: { staff_id: 'TEST0003', name: 'Test Manager' },
      can: { manage: true, mark_attendance: true },
    });
  });

  it('treats a missing flag as no, a missing end as none and a missing can as nothing allowed', () => {
    const row = parseActivity({ id: 5, title: 'Test', start_at: '2026-11-12T09:00:00+05:00' });
    expect(row).toMatchObject({
      is_all_day: false,
      end_at: null,
      track_attendance: false,
      description: null,
      location: null,
      created_by: null,
      can: { manage: false, mark_attendance: false },
    });
    expect(row).not.toHaveProperty('participants_count');
  });

  it('leaves out a row it cannot read and keeps the others, in order', () => {
    const good = (id: number) => ({ id, title: `Test ${id}`, start_at: '2026-11-12T09:00:00+05:00' });
    const rows = parseActivities([good(1), { id: 2, title: '', start_at: '2026-11-12T09:00:00+05:00' }, { id: 3, title: 'No start' }, null, 'x', good(4)]);
    expect(rows.map((row) => row.id)).toEqual([1, 4]);
    expect(parseActivities({ not: 'a list' })).toEqual([]);
  });

  it('reads a bad end as no end and a creator with no staff id as nobody', () => {
    const row = parseActivity({ id: 1, title: 'T', start_at: '2026-11-12T09:00:00+05:00', end_at: 'soon', created_by: { id: 1, staff_id: '', name: 'X' } });
    expect(row?.end_at).toBeNull();
    expect(row?.created_by).toBeNull();
  });
});

describe('the form schema', () => {
  it('accepts a timed activity with no times typed, and an all-day one', () => {
    expect(issues(valid())).toEqual({});
    expect(issues(valid({ is_all_day: true }))).toEqual({});
    expect(issues(valid({ start_time: '08:30', end_time: '17:00' }))).toEqual({});
  });

  it('wants a title of 1 to 120 characters', () => {
    expect(issues(valid({ title: '' })).title).toBe('Enter a title.');
    expect(issues(valid({ title: '   ' })).title).toBe('Enter a title.');
    expect(issues(valid({ title: 'x'.repeat(120) }))).toEqual({});
    expect(issues(valid({ title: 'x'.repeat(121) })).title).toBe('Keep the title to 120 characters.');
  });

  it('wants a real day', () => {
    expect(issues(valid({ date: '' })).date).toBe('Choose a day.');
    expect(issues(valid({ date: '2026-02-30' })).date).toBe('Choose a day.');
  });

  it('wants the end not before the start', () => {
    expect(issues(valid({ start_time: '10:00', end_time: '09:59' })).end_time).toBe(END_BEFORE_START);
    expect(issues(valid({ start_time: '10:00', end_time: '10:00' }))).toEqual({});
  });

  it('compares an end typed with no start against the default start, 09:00', () => {
    expect(issues(valid({ start_time: '', end_time: '08:00' })).end_time).toBe(END_BEFORE_START);
    expect(issues(valid({ start_time: '', end_time: '09:00' }))).toEqual({});
  });

  it('ignores the times of an all-day activity', () => {
    expect(issues(valid({ is_all_day: true, start_time: '10:00', end_time: '08:00' }))).toEqual({});
  });

  it('refuses a time that is not a time, and limits the place and the notes', () => {
    expect(issues(valid({ start_time: '25:00' })).start_time).toBe('Enter a time such as 09:00.');
    expect(issues(valid({ location: 'x'.repeat(256) })).location).toBe('Keep the place to 255 characters.');
    expect(issues(valid({ description: 'x'.repeat(10001) })).description).toBe('Keep the notes to 10000 characters.');
  });
});

describe('the body of a write', () => {
  it('sends a timed activity with its start (09:00 when left empty) and its end only when typed', () => {
    expect(buildBody(valid())).toEqual({ title: 'Test Activity', date: '2026-11-12', is_all_day: false, start_time: '09:00', track_attendance: false });
    expect(DEFAULT_START_TIME).toBe('09:00');
    expect(buildBody(valid({ start_time: '13:15', end_time: '14:00' }))).toMatchObject({ start_time: '13:15', end_time: '14:00' });
  });

  it('sends no times for an all-day activity, even when the form still holds some', () => {
    const body = buildBody(valid({ is_all_day: true, start_time: '13:15', end_time: '14:00' }));
    expect(body).toEqual({ title: 'Test Activity', date: '2026-11-12', is_all_day: true, track_attendance: false });
    expect(body).not.toHaveProperty('start_time');
    expect(body).not.toHaveProperty('end_time');
  });

  it('trims the texts and leaves out the empty ones', () => {
    const body = buildBody(valid({ title: '  Yoga  ', location: '  Beach  ', description: '   ', track_attendance: true }));
    expect(body).toMatchObject({ title: 'Yoga', location: 'Beach', track_attendance: true });
    expect(body).not.toHaveProperty('description');
  });
});

describe('the form of an existing activity', () => {
  it('shows a timed activity on its day with its times', () => {
    expect(activityToFormValues(timed(1, '2026-11-12', '09:30', '11:00', { location: 'Test Hall', description: 'Notes', track_attendance: true }))).toEqual({
      title: 'Test Activity 01',
      date: '2026-11-12',
      is_all_day: false,
      start_time: '09:30',
      end_time: '11:00',
      location: 'Test Hall',
      description: 'Notes',
      track_attendance: true,
    });
  });

  it('shows an all-day activity with no times, and an open timed one with no end', () => {
    expect(activityToFormValues(allDay(1, '2026-11-12'))).toMatchObject({ is_all_day: true, start_time: '', end_time: '' });
    expect(activityToFormValues(timed(2, '2026-11-12', '09:00', null))).toMatchObject({ start_time: '09:00', end_time: '' });
  });

  it('says when the activity runs over more than one day, which the form cannot show', () => {
    expect(spansSeveralDays(allDay(1, '2026-11-12', '2026-11-14'))).toBe(true);
    expect(spansSeveralDays(timed(2, '2026-11-12'))).toBe(false);
    const overnight = { ...timed(3, '2026-11-12', '22:00', null), end_at: '2026-11-13T02:00:00+05:00' };
    expect(spansSeveralDays(overnight)).toBe(true);
    expect(activityToFormValues(overnight).end_time).toBe('');
  });

  it('says the form drops the end of a timed activity that ends at midnight of the next day, which is still one day', () => {
    const untilMidnight = { ...timed(4, '2026-11-12', '22:00', null), end_at: '2026-11-13T00:00:00+05:00' };
    expect(spansSeveralDays(untilMidnight)).toBe(false);
    expect(activityToFormValues(untilMidnight).end_time).toBe('');
    expect(formDropsEnd(untilMidnight)).toBe(true);
    // An end on the same day, no end, and an all-day activity lose nothing.
    expect(formDropsEnd(timed(5, '2026-11-12', '09:00', '10:00'))).toBe(false);
    expect(formDropsEnd(timed(6, '2026-11-12', '09:00', null))).toBe(false);
    expect(formDropsEnd(allDay(7, '2026-11-12'))).toBe(false);
  });
});

describe('the activity a body makes before the server answers', () => {
  it('works out the same start and end as the server', () => {
    expect(momentsOf({ date: '2026-11-12', is_all_day: true })).toEqual({ start_at: '2026-11-12T00:00:00+05:00', end_at: '2026-11-12T23:59:59+05:00' });
    expect(momentsOf({ date: '2026-11-12', is_all_day: false, start_time: '09:00' })).toEqual({ start_at: '2026-11-12T09:00:00+05:00', end_at: null });
    expect(momentsOf({ date: '2026-11-12', is_all_day: false, start_time: '09:00', end_time: '10:30' })).toEqual({
      start_at: '2026-11-12T09:00:00+05:00',
      end_at: '2026-11-12T10:30:00+05:00',
    });
    expect(momentsOf({ date: '2026-11-12', is_all_day: false }).start_at).toBe('2026-11-12T09:00:00+05:00');
  });

  it('keeps the id, the creator and the rights of the activity it changes', () => {
    const base = timed(1, '2026-11-12', '09:00', '10:00', { participants_count: 3 });
    const changed = applyBody(base, buildBody(valid({ title: 'New title', date: '2026-11-13', is_all_day: true })));
    expect(changed).toMatchObject({ id: base.id, created_by: base.created_by, can: base.can, participants_count: 3, title: 'New title', is_all_day: true });
    expect(changed.start_at).toBe('2026-11-13T00:00:00+05:00');
  });
});
