/**
 * The mappers between what the portal sends and what a screen draws, and the rules of the log form: the answers are read through
 * a schema, a person is never on the list twice, the rows sort by count, and the body is what the website's own action expects.
 */
import {
  COUNT_MAX,
  COUNT_MIN,
  FORM_MESSAGES,
  LABEL_MAX,
  addEntry,
  batchBody,
  batchFormSchema,
  formValuesOf,
  listedIds,
  parseBatchAnswer,
  parseBatchDetail,
  parseBatchPage,
  parseCurrent,
  parseEmployees,
  parseLog,
  parseMine,
  positionsInBody,
  sortEntries,
  totalsOf,
  type MentionRowValues,
} from '../schemas';

const PERSON = { id: 101, staff_id: 'TEST0101', name: 'Test Person One' };

const SUMMARY = {
  id: 7,
  month: '2026-11',
  month_label: 'November 2026',
  period_label: 'Nov 21 - Dec 20, 2026',
  created_by: PERSON,
  created_at: '2026-11-23T10:00:00+05:00',
  entries_count: 3,
  total_mentions: 10,
  can_edit: true,
};

const DETAIL = {
  ...SUMMARY,
  entries: [
    { employee: { id: 103, staff_id: 'TEST0103', name: 'Test Person Three', department: 'Kitchen' }, count: 6 },
    { employee: { id: 101, staff_id: 'TEST0101', name: 'Test Person One', department: null }, count: 3 },
    { employee: { id: 102, staff_id: '', name: 'Unknown', department: null }, count: 1 },
  ],
};

const row = (id: number, count: number): MentionRowValues => ({
  id,
  staff_id: `TEST010${id - 100}`,
  name: `Test Person ${id}`,
  department: 'Front Office',
  position: null,
  count,
});

describe('the answer mappers', () => {
  it('reads the log answer: the month the form starts on and the recent batches', () => {
    const log = parseLog({ default_month: '2026-11', recent: [SUMMARY, { ...SUMMARY, id: 6, period_label: null, created_by: null, can_edit: false }] });

    expect(log.default_month).toBe('2026-11');
    expect(log.recent.map((batch) => batch.id)).toEqual([7, 6]);
    expect(log.recent[0]).toEqual(SUMMARY);
    // No label and no author are null, never undefined or empty text that a screen would print.
    expect(log.recent[1].period_label).toBeNull();
    expect(log.recent[1].created_by).toBeNull();
    expect(log.recent[1].can_edit).toBe(false);
  });

  it('reads a list with nothing in it', () => {
    expect(parseLog({ default_month: '2026-11' }).recent).toEqual([]);
    expect(parseBatchPage([])).toEqual([]);
  });

  it('reads a batch with its entries in the order the server ranks them', () => {
    const batch = parseBatchDetail(DETAIL);

    expect(batch.id).toBe(7);
    expect(batch.total_mentions).toBe(10);
    expect(batch.entries.map((entry) => entry.employee.id)).toEqual([103, 101, 102]);
    // A person who cannot be found keeps the website's word, and no department.
    expect(batch.entries[2].employee).toEqual({ id: 102, staff_id: '', name: 'Unknown', department: null });
  });

  it('reads the batch inside the answer of a create and of an edit', () => {
    expect(parseBatchAnswer({ batch: DETAIL })).toEqual(parseBatchDetail(DETAIL));
  });

  it('refuses an answer that is not a batch, so a screen never draws half of one', () => {
    expect(() => parseBatchDetail({ batch: DETAIL })).toThrow();
    expect(() => parseBatchDetail({ id: 'seven' })).toThrow();
    expect(() => parseBatchAnswer({})).toThrow();
  });

  it('reads the people of the picker, with null for no department or position', () => {
    const people = parseEmployees([
      { id: 101, staff_id: 'TEST0101', name: 'Test Person One', department: 'Front Office', position: 'Test Agent' },
      { id: 102, staff_id: 'TEST0102', name: 'Test Person Two', department: null, position: null },
      { id: 103, staff_id: 'TEST0103', name: 'Test Person Three', department: '', position: 'Test Cook' },
    ]);

    expect(people).toEqual([
      { id: 101, staff_id: 'TEST0101', name: 'Test Person One', department: 'Front Office', position: 'Test Agent' },
      { id: 102, staff_id: 'TEST0102', name: 'Test Person Two', department: null, position: null },
      { id: 103, staff_id: 'TEST0103', name: 'Test Person Three', department: null, position: 'Test Cook' },
    ]);
  });

  it('reads My mentions: the months, the history and the running period', () => {
    const mine = parseMine({
      monthly_summary: [
        { month: '2026-11', month_label: 'November 2026', total_mentions: 9 },
        { month: '2026-10', month_label: 'October 2026', total_mentions: 2 },
      ],
      history: [
        {
          id: 39004,
          batch_id: 3,
          month: '2026-11',
          month_label: 'November 2026',
          period_label: 'Nov 21 - Dec 20, 2026',
          mention_count: 6,
          logged_by: PERSON,
          created_at: '2026-11-23T10:00:00+05:00',
        },
        {
          id: 19004,
          batch_id: 1,
          month: '2026-10',
          month_label: 'October 2026',
          period_label: null,
          mention_count: 2,
          logged_by: null,
          created_at: '2026-10-28T09:15:00+05:00',
        },
      ],
      current_period_total: 6,
      current_period: 'December 2026',
      period_label: 'Nov 21 - Dec 20, 2026',
    });

    expect(mine.monthly_summary).toHaveLength(2);
    expect(mine.monthly_summary[0]).toEqual({ month: '2026-11', month_label: 'November 2026', total_mentions: 9 });
    expect(mine.history.map((item) => item.mention_count)).toEqual([6, 2]);
    expect(mine.history[1].logged_by).toBeNull();
    expect(mine.history[1].period_label).toBeNull();
    expect(mine.current_period_total).toBe(6);
    expect(mine.current_period).toBe('December 2026');
    expect(mine.period_label).toBe('Nov 21 - Dec 20, 2026');
  });

  it('reads the current total, and the same five keys when there is nothing', () => {
    expect(parseCurrent({ has_data: true, total: 6, month: '2026-12', month_name: 'December 2026', period_label: 'Nov 21 - Dec 20, 2026' })).toEqual({
      has_data: true,
      total: 6,
      month: '2026-12',
      month_name: 'December 2026',
      period_label: 'Nov 21 - Dec 20, 2026',
    });
    expect(parseCurrent({ has_data: false, total: 0, month: null, month_name: null, period_label: null })).toEqual({
      has_data: false,
      total: 0,
      month: null,
      month_name: null,
      period_label: null,
    });
  });

  it('reads a page of batch summaries', () => {
    const page = parseBatchPage([SUMMARY, { ...SUMMARY, id: 6 }]);
    expect(page.map((batch) => batch.id)).toEqual([7, 6]);
    expect(page[0].created_by).toEqual(PERSON);
  });

  it('reads a count sent as text, and 0 for a missing one', () => {
    const batch = parseBatchDetail({ ...DETAIL, entries_count: '3', total_mentions: undefined });
    expect(batch.entries_count).toBe(3);
    expect(batch.total_mentions).toBe(0);
  });

  it('keeps a month that is not a month as it is, with the label the server wrote for it', () => {
    const batch = parseBatchDetail({ ...DETAIL, month: '2026-13', month_label: '2026-13' });
    expect(batch.month).toBe('2026-13');
    expect(batch.month_label).toBe('2026-13');
  });
});

describe('the log form', () => {
  const values = (entries: MentionRowValues[], extra: Partial<Parameters<typeof batchFormSchema.parse>[0]> = {}) => ({
    month: '2026-11',
    period_label: '',
    entries,
    ...extra,
  });

  it('accepts a month, an optional label and rows with a count from 1 to 999', () => {
    expect(batchFormSchema.safeParse(values([row(101, 1), row(102, 999)])).success).toBe(true);
    expect(batchFormSchema.safeParse(values([row(101, 3)], { period_label: ' 21 Dec 2026 - 20 Jan 2027 ' })).success).toBe(true);
  });

  it('wants a month in the form YYYY-MM', () => {
    const result = batchFormSchema.safeParse(values([row(101, 1)], { month: 'Nov 2026' }));
    expect(result.success).toBe(false);
    expect(batchFormSchema.safeParse(values([row(101, 1)], { month: '2026-13' })).success).toBe(false);
  });

  it('wants at least one person', () => {
    const result = batchFormSchema.safeParse(values([]));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => issue.path)).toContainEqual(['entries']);
  });

  it(`wants every count from ${COUNT_MIN} to ${COUNT_MAX}`, () => {
    expect(COUNT_MIN).toBe(1);
    expect(COUNT_MAX).toBe(999);
    for (const count of [0, -1, 1000, 2.5, Number.NaN]) {
      const result = batchFormSchema.safeParse(values([row(101, count)]));
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues.map((issue) => issue.path)).toContainEqual(['entries', 0, 'count']);
    }
  });

  it('says the same sentence for every count it refuses, also for 0 coming from an old row', () => {
    // The rule is the same for a number below 1, above 999 or not whole, so the sentence is the same too. (NaN is not a
    // number at all, and no row can carry it: the stepper gives whole numbers and a batch's count is read as one.)
    for (const count of [0, -1, 1000, 2.5]) {
      const result = batchFormSchema.safeParse(values([row(101, count)]));
      const aboutTheCount = result.success ? [] : result.error.issues.filter((issue) => issue.path.join('.') === 'entries.0.count');
      expect(aboutTheCount.map((issue) => issue.message)).toEqual([FORM_MESSAGES.count]);
    }
  });

  it(`refuses a label longer than ${LABEL_MAX} characters`, () => {
    expect(LABEL_MAX).toBe(255);
    const long = 'a'.repeat(256);
    const result = batchFormSchema.safeParse(values([row(101, 1)], { period_label: long }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => issue.path)).toContainEqual(['period_label']);
    expect(batchFormSchema.safeParse(values([row(101, 1)], { period_label: 'a'.repeat(255) })).success).toBe(true);
  });

  it('refuses a person who is on the list twice, and names the second row', () => {
    const result = batchFormSchema.safeParse(values([row(101, 3), row(102, 2), row(101, 1)]));

    expect(result.success).toBe(false);
    if (!result.success) {
      const duplicate = result.error.issues.filter((issue) => issue.path[2] === 'id');
      expect(duplicate.map((issue) => issue.path)).toEqual([['entries', 2, 'id']]);
      expect(duplicate[0].message).toBe('Test Person 101 is on the list twice.');
    }
  });

  it('knows a person by the id, whatever name the row carries', () => {
    const renamed = { ...row(101, 3), name: 'Another Name' };
    const result = batchFormSchema.safeParse(values([row(101, 3), renamed]));
    expect(result.success).toBe(false);
  });
});

describe('adding a person to the list', () => {
  it('adds a person with one mention, keeping the people already there', () => {
    const first = row(101, 4);

    const next = addEntry([first], { id: 102, staff_id: 'TEST0102', name: 'Test Person Two', department: 'Housekeeping', position: null });

    expect(next).toEqual([first, { id: 102, staff_id: 'TEST0102', name: 'Test Person Two', department: 'Housekeeping', position: null, count: 1 }]);
  });

  it('does not add a person who is on the list already, and gives back the same list', () => {
    const list = [row(101, 4), row(102, 1)];

    expect(addEntry(list, { id: 102, staff_id: 'TEST0102', name: 'Test Person Two', department: null, position: null })).toBe(list);
    expect(addEntry(list, { id: 101, staff_id: 'ANOTHER CODE', name: 'A Different Name', department: null, position: null })).toBe(list);
  });

  it('does not confuse two people with the same name', () => {
    const list = [row(101, 1)];
    const namesake = { ...row(102, 1), name: list[0].name };

    expect(addEntry(list, namesake)).toHaveLength(2);
  });

  it('names the people on the list, for the picker to leave out', () => {
    expect([...listedIds([row(101, 1), row(103, 2)])]).toEqual([101, 103]);
    expect(listedIds([]).size).toBe(0);
  });
});

describe('the order of the rows', () => {
  it('sorts the rows by count, highest first', () => {
    const sorted = sortEntries([row(101, 1), row(102, 5), row(103, 3)]);

    expect(sorted.map((entry) => entry.id)).toEqual([102, 103, 101]);
  });

  it('keeps the order of rows with the same count', () => {
    const sorted = sortEntries([row(101, 2), row(102, 9), row(103, 2), row(104, 2)]);

    expect(sorted.map((entry) => entry.id)).toEqual([102, 101, 103, 104]);
  });

  it('does not change the list it was given', () => {
    const list = [row(101, 1), row(102, 5)];
    sortEntries(list);
    expect(list.map((entry) => entry.id)).toEqual([101, 102]);
  });

  it('counts the people and the mentions', () => {
    expect(totalsOf([row(101, 2), row(102, 5)])).toEqual({ people: 2, mentions: 7 });
    expect(totalsOf([])).toEqual({ people: 0, mentions: 0 });
  });
});

describe('the request body', () => {
  it('sends the month, the trimmed label and the rows by id and count, in the order of the form', () => {
    const body = batchBody({ month: '2026-11', period_label: '  Nov 21 - Dec 20  ', entries: [row(101, 1), row(102, 5)] });

    expect(body).toEqual({
      month: '2026-11',
      period_label: 'Nov 21 - Dec 20',
      entries: [
        { employee_id: 102, mention_count: 5 },
        { employee_id: 101, mention_count: 1 },
      ],
    });
  });

  it('leaves the label out when it is blank', () => {
    const body = batchBody({ month: '2026-11', period_label: '   ', entries: [row(101, 3)] });
    expect(body).toEqual({ month: '2026-11', entries: [{ employee_id: 101, mention_count: 3 }] });
    expect('period_label' in body).toBe(false);
  });

  it('carries nothing about a person but the id', () => {
    const body = batchBody({ month: '2026-11', period_label: '', entries: [row(101, 3)] });
    expect(JSON.stringify(body)).not.toMatch(/TEST|Test Person|Front Office/);
  });

  it('tells where each row is in the body, also when rows with the same count are shown in another order', () => {
    const one = row(101, 3);
    const two = row(102, 3);
    const three = row(103, 5);
    // The form holds One, Two, Three. The body sends Three first, then One and Two as they were added.
    expect(positionsInBody([one, two, three])).toEqual([1, 2, 0]);
    // The form holds Two, One, Three. Equal counts keep the form's order, so Two is before One in the body too.
    expect(positionsInBody([two, one, three])).toEqual([1, 2, 0]);
    // The form holds Three, One, Two: the body has the same order.
    expect(positionsInBody([three, one, two])).toEqual([0, 1, 2]);
    // The same order as the body itself.
    expect(batchBody({ month: '2026-11', entries: [one, two, three] }).entries).toEqual([
      { employee_id: 103, mention_count: 5 },
      { employee_id: 101, mention_count: 3 },
      { employee_id: 102, mention_count: 3 },
    ]);
    expect(positionsInBody([])).toEqual([]);
  });
});

describe('the edit form', () => {
  it('is filled from the batch: its month, its label and its people with their counts', () => {
    const values = formValuesOf(parseBatchDetail(DETAIL));

    expect(values.month).toBe('2026-11');
    expect(values.period_label).toBe('Nov 21 - Dec 20, 2026');
    expect(values.entries).toEqual([
      { id: 103, staff_id: 'TEST0103', name: 'Test Person Three', department: 'Kitchen', position: null, count: 6 },
      { id: 101, staff_id: 'TEST0101', name: 'Test Person One', department: null, position: null, count: 3 },
      { id: 102, staff_id: '', name: 'Unknown', department: null, position: null, count: 1 },
    ]);
  });

  it('shows no label for a batch that has none, and passes the form rules', () => {
    const values = formValuesOf(parseBatchDetail({ ...DETAIL, period_label: null }));
    expect(values.period_label).toBe('');
    expect(batchFormSchema.safeParse(values).success).toBe(true);
  });

  it('does not pass when a batch holds something the form cannot send, so the person must put it right', () => {
    // An old row whose count is outside what the form takes today.
    const values = formValuesOf(parseBatchDetail({ ...DETAIL, entries: [{ employee: DETAIL.entries[0].employee, count: 0 }] }));
    expect(batchFormSchema.safeParse(values).success).toBe(false);
  });
});
