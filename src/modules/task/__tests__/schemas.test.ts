import {
  ASSIGNEE_REQUIRED,
  DUE_BEFORE_START,
  DUE_REQUIRED,
  NOTES_MAX,
  NOTES_TOO_LONG,
  START_REQUIRED,
  TITLE_MAX,
  TITLE_REQUIRED,
  TITLE_TOO_LONG,
  makeTaskFormSchema,
  parseComment,
  parseComments,
  parseCounts,
  parsePeople,
  parseTask,
  parseTaskDetail,
  parseTasks,
} from '../schemas';
import { comment, rawTask, toMe } from '../testing/portal';

describe('parseTask', () => {
  it('reads a task as the API sends it', () => {
    const task = parseTask(toMe(7, { priority: 'High', status: 'On-Going', overdue: true }));
    expect(task).toMatchObject({
      id: 7,
      title: 'Test task 7',
      priority: 'High',
      status: 'On-Going',
      start_date: '2026-11-18',
      due_date: '2026-11-25',
      overdue: true,
      is_audit: false,
    });
    expect(task?.assigned_to).toMatchObject({ staff_id: 'TEST0004', name: 'Test Employee' });
    expect(task?.assigned_by).toMatchObject({ staff_id: 'TEST0002', name: 'Test Hod' });
    expect(task?.can).toEqual({ view: true, comment: true, status: true, edit: false, delete: false });
  });

  it('keeps the old spelling of a cancelled task as the one status the app knows, and an empty status as Pending', () => {
    expect(parseTask(rawTask({ status: 'Cancelled' }))?.status).toBe('Canceled');
    expect(parseTask(rawTask({ status: 'Canceled' }))?.status).toBe('Canceled');
    expect(parseTask(rawTask({ status: '' }))?.status).toBe('Pending');
    expect(parseTask(rawTask({ status: 'Something new' }))?.status).toBe('Pending');
  });

  it('reads a priority it does not know as Normal', () => {
    expect(parseTask(rawTask({ priority: 'Critical' }))?.priority).toBe('Normal');
    expect(parseTask(rawTask({ priority: 'urgent' }))?.priority).toBe('Urgent');
  });

  it('turns a date it cannot read into no date, and keeps an old row with nobody who gave it', () => {
    const task = parseTask(rawTask({ start_date: '23-11-2026', due_date: null, assigned_by: null }));
    expect(task?.start_date).toBeNull();
    expect(task?.due_date).toBeNull();
    expect(task?.assigned_by).toBeNull();
  });

  it('says "no" to anything the server did not say yes to', () => {
    // A flag that is not a plain true is no; the ones the server did send keep their value.
    const task = parseTask({ id: 3, title: 'Test', can: { edit: 'yes', delete: true } });
    expect(task?.can).toEqual({ view: false, comment: false, status: false, edit: false, delete: true });
    const none = parseTask({ id: 3, title: 'Test' });
    expect(none?.can).toEqual({ view: false, comment: false, status: false, edit: false, delete: false });
  });

  it('drops a row with no id from a list instead of failing the list', () => {
    expect(parseTasks([toMe(1), { title: 'No id' }, 'nonsense', toMe(2)]).map((task) => task.id)).toEqual([1, 2]);
    expect(parseTasks(null)).toEqual([]);
    expect(parseTask({ title: 'No id' })).toBeNull();
  });
});

describe('parseTaskDetail', () => {
  it('adds the notes, the photos and the number of comments', () => {
    const detail = parseTaskDetail(
      rawTask({
        notes: 'Bring the keys',
        is_audit: true,
        photos: [{ url: 'https://files.test/a.jpg', source: 'action' }, { url: '', source: 'x' }, 'junk'],
        comments_count: 3,
      }),
    );
    expect(detail?.notes).toBe('Bring the keys');
    expect(detail?.photos).toEqual([{ url: 'https://files.test/a.jpg', source: 'action' }]);
    expect(detail?.comments_count).toBe(3);
  });

  it('falls back to no notes, no photos and no comments', () => {
    const detail = parseTaskDetail({ id: 4, title: 'Test' });
    expect(detail).toMatchObject({ notes: null, photos: [], comments_count: 0 });
  });
});

describe('comments, counts and people', () => {
  it('reads a thread and drops what is not a comment', () => {
    const rows = parseComments([comment(1), { body: 'no id' }, comment(2, { mine: true })]);
    expect(rows.map((row) => row.id)).toEqual([1, 2]);
    expect(rows[1].mine).toBe(true);
    expect(parseComment(comment(5))).toMatchObject({ id: 5, body: 'Test comment 5', author: { staff_id: 'TEST0002' } });
    expect(parseComments(undefined)).toEqual([]);
  });

  it('reads the two counts, and a missing or wrong one as nothing', () => {
    expect(parseCounts({ to_me_open: 4, by_me_open: 2 })).toEqual({ to_me_open: 4, by_me_open: 2 });
    expect(parseCounts({ to_me_open: 'x' })).toEqual({ to_me_open: 0, by_me_open: 0 });
    expect(parseCounts(null)).toEqual({ to_me_open: 0, by_me_open: 0 });
  });

  it('leaves out a person with no staff ID: they cannot be chosen', () => {
    const people = parsePeople([{ id: 1, staff_id: 'TEST0011', name: 'Test Colleague One' }, { id: 2, name: 'No staff id' }]);
    expect(people.map((person) => person.staff_id)).toEqual(['TEST0011']);
  });
});

describe('the task form schema', () => {
  const schema = makeTaskFormSchema();
  const valid = {
    title: 'Check the cold room',
    assign_to: 'TEST0011',
    start_date: '2026-11-20',
    due_date: '2026-11-22',
    priority: 'High',
    notes: '',
  };

  function messages(values: unknown): Record<string, string> {
    const result = schema.safeParse(values);
    if (result.success) return {};
    return Object.fromEntries(result.error.issues.map((issue) => [String(issue.path[0]), issue.message]));
  }

  it('accepts a complete task, and trims the title', () => {
    const result = schema.safeParse({ ...valid, title: '  Check the cold room  ' });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.title).toBe('Check the cold room');
  });

  it('asks for a title, a person, both days and a priority', () => {
    expect(messages({ ...valid, title: '   ' })).toEqual({ title: TITLE_REQUIRED });
    expect(messages({ ...valid, assign_to: '' })).toEqual({ assign_to: ASSIGNEE_REQUIRED });
    expect(messages({ ...valid, start_date: '' })).toEqual({ start_date: START_REQUIRED });
    expect(messages({ ...valid, due_date: '' })).toEqual({ due_date: DUE_REQUIRED });
    expect(Object.keys(messages({ ...valid, priority: 'Whenever' }))).toEqual(['priority']);
  });

  it('allows a title of 120 characters and no more', () => {
    expect(messages({ ...valid, title: 'a'.repeat(TITLE_MAX) })).toEqual({});
    expect(messages({ ...valid, title: 'a'.repeat(TITLE_MAX + 1) })).toEqual({ title: TITLE_TOO_LONG });
  });

  it('keeps the due day on or after the start day', () => {
    expect(messages({ ...valid, start_date: '2026-11-20', due_date: '2026-11-20' })).toEqual({});
    expect(messages({ ...valid, start_date: '2026-11-21', due_date: '2026-11-20' })).toEqual({ due_date: DUE_BEFORE_START });
  });

  it('allows notes of 5000 characters and no more, and assigning to oneself', () => {
    expect(messages({ ...valid, notes: 'n'.repeat(NOTES_MAX) })).toEqual({});
    expect(messages({ ...valid, notes: 'n'.repeat(NOTES_MAX + 1) })).toEqual({ notes: NOTES_TOO_LONG });
    // There is no rule against the person being the signed-in one.
    expect(messages({ ...valid, assign_to: 'TEST0004' })).toEqual({});
  });
});
