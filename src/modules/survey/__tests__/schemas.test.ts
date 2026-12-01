import {
  cleanFilters,
  linkNameSchema,
  linkSchema,
  resultsSchema,
  roundDetailSchema,
  roundListSchema,
  roundSchema,
  roundTitleSchema,
  suggestionsSchema,
} from '../schemas';

describe('roundSchema', () => {
  it('reads a round of the list', () => {
    expect(
      roundSchema.parse({ id: 2, title: 'Test round', status: 'open', responses_count: 14, links_count: 11, created_at: '2026-11-23T09:30:00+05:00' }),
    ).toEqual({ id: 2, title: 'Test round', status: 'open', responses_count: 14, links_count: 11, created_at: '2026-11-23T09:30:00+05:00' });
  });

  it('accepts numbers sent as text and a missing date', () => {
    expect(roundSchema.parse({ id: '7', title: 'Test', status: 'closed', responses_count: '3', links_count: '2' })).toMatchObject({
      id: 7,
      responses_count: 3,
      links_count: 2,
      created_at: null,
    });
  });

  it('reads any status but "open" as closed, so an unknown word never claims "Accepting answers"', () => {
    expect(roundSchema.parse({ id: 1, title: 'T', status: 'draft', responses_count: 0, links_count: 0 }).status).toBe('closed');
    expect(roundSchema.parse({ id: 1, title: 'T', status: 'open', responses_count: 0, links_count: 0 }).status).toBe('open');
  });

  it('refuses a round without an id', () => {
    expect(() => roundSchema.parse({ title: 'No id', status: 'open' })).toThrow();
    expect(() => roundListSchema.parse([{ id: 0, title: 'Zero' }])).toThrow();
  });

  it('keeps nothing the module did not ask for', () => {
    const parsed = roundSchema.parse({ id: 1, title: 'T', status: 'open', responses_count: 0, links_count: 0, extra_note: 'x' });
    expect(parsed).not.toHaveProperty('extra_note');
  });
});

describe('linkSchema', () => {
  it('reads a link and turns the switch into a boolean, whatever way the server writes it', () => {
    const base = { id: 11, name: 'Test Spa', url: 'https://portal.example.test/survey/abc', responses: 4 };
    expect(linkSchema.parse({ ...base, is_open: true }).is_open).toBe(true);
    expect(linkSchema.parse({ ...base, is_open: 1 }).is_open).toBe(true);
    expect(linkSchema.parse({ ...base, is_open: '1' }).is_open).toBe(true);
    expect(linkSchema.parse({ ...base, is_open: false }).is_open).toBe(false);
    expect(linkSchema.parse({ ...base, is_open: 0 }).is_open).toBe(false);
    expect(linkSchema.parse({ ...base, is_open: '0' }).is_open).toBe(false);
  });

  it('refuses a link with no address', () => {
    expect(() => linkSchema.parse({ id: 1, name: 'No url', is_open: true, responses: 0 })).toThrow();
  });
});

describe('roundDetailSchema', () => {
  const detail = {
    survey: { id: 2, title: 'Test round', status: 'open' },
    links: [{ id: 11, name: 'Test Spa', url: 'https://portal.example.test/survey/abc', is_open: true, responses: 4 }],
    profile: [{ key: 'gender', label: 'Gender', options: [{ key: 'male', label: 'Male' }, { key: 'female', label: 'Female' }] }],
    languages: { en: 'English', bn: 'Bangla', dv: 'Dhivehi' },
  };

  it('reads the round, its links, the profile filters and the languages', () => {
    const parsed = roundDetailSchema.parse(detail);
    expect(parsed.survey).toEqual({ id: 2, title: 'Test round', status: 'open' });
    expect(parsed.links).toHaveLength(1);
    expect(parsed.profile[0].options.map((option) => option.key)).toEqual(['male', 'female']);
    expect(parsed.languages).toEqual({ en: 'English', bn: 'Bangla', dv: 'Dhivehi' });
  });

  it('is tolerant of the empty array PHP sends for an empty map', () => {
    expect(roundDetailSchema.parse({ ...detail, languages: [] }).languages).toEqual({});
    expect(roundDetailSchema.parse({ ...detail, profile: undefined }).profile).toEqual([]);
  });

  it('accepts option keys that are numbers', () => {
    const parsed = roundDetailSchema.parse({ ...detail, profile: [{ key: 'level', label: 'Level', options: [{ key: 1, label: 'A' }] }] });
    expect(parsed.profile[0].options[0].key).toBe('1');
  });
});

describe('resultsSchema', () => {
  const results = {
    total: 14,
    links: [{ id: 11, name: 'Test Spa', count: 4 }],
    sections: [{ key: 'pride', title: 'Pride', overall: 4.1, by_link: { '11': 4.3, '12': null } }],
    questions: [{ key: 'pride_1', section: 'pride', text: 'Question one', avg: 4.25, counts: { '1': 0, '2': 1, '3': 0, '4': 1, '5': 2 }, answered: 4 }],
  };

  it('reads what SurveyResults::summary() returns', () => {
    const parsed = resultsSchema.parse(results);
    expect(parsed.total).toBe(14);
    expect(parsed.sections[0]).toEqual({ key: 'pride', title: 'Pride', overall: 4.1, by_link: { '11': 4.3, '12': null } });
    expect(parsed.questions[0]).toEqual({ key: 'pride_1', section: 'pride', text: 'Question one', avg: 4.25, counts: [0, 1, 0, 1, 2], answered: 4 });
  });

  it('keeps null as "nobody answered" and never turns it into 0', () => {
    const parsed = resultsSchema.parse({
      ...results,
      sections: [{ key: 'pride', title: 'Pride', overall: null, by_link: [] }],
      questions: [{ key: 'pride_1', section: 'pride', text: 'Q', avg: null, counts: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 }, answered: 0 }],
    });
    expect(parsed.sections[0].overall).toBeNull();
    expect(parsed.sections[0].by_link).toEqual({});
    expect(parsed.questions[0].avg).toBeNull();
    expect(parsed.questions[0].answered).toBe(0);
  });

  it('reads numbers sent as text and an average sent as text', () => {
    const parsed = resultsSchema.parse({
      ...results,
      total: '9',
      sections: [{ key: 'pride', title: 'Pride', overall: '3.5', by_link: { '11': '2.5' } }],
      questions: [{ key: 'q', section: 'pride', text: 'Q', avg: '3.5', counts: { '1': '1', '5': '1' } }],
    });
    expect(parsed.total).toBe(9);
    expect(parsed.sections[0].overall).toBe(3.5);
    expect(parsed.sections[0].by_link['11']).toBe(2.5);
    // `answered` is worked out from the counts when the server leaves it out.
    expect(parsed.questions[0]).toMatchObject({ avg: 3.5, counts: [1, 0, 0, 0, 1], answered: 2 });
  });

  it('is tolerant of a missing or odd part: nothing blanks the screen', () => {
    expect(resultsSchema.parse({})).toEqual({ total: 0, links: [], sections: [], questions: [] });
    const odd = resultsSchema.parse({ total: 'many', sections: 'none', questions: 'none' });
    expect(odd.total).toBe(0);
    expect(odd.sections).toEqual([]);
    expect(odd.questions).toEqual([]);
  });

  it('reads a list of five counts from score 1', () => {
    const parsed = resultsSchema.parse({ ...results, questions: [{ key: 'q', section: 's', text: 'Q', avg: 4, counts: [1, 2, 3, 4, 5] }] });
    expect(parsed.questions[0].counts).toEqual([1, 2, 3, 4, 5]);
    expect(parsed.questions[0].answered).toBe(15);
  });
});

describe('suggestionsSchema', () => {
  it('reads the rows, with Dhivehi text as it is', () => {
    const text = 'ވަންޑަ';
    const parsed = suggestionsSchema.parse({
      rows: [{ department: 'Test Spa', language: 'dv', question_key: 'q1', question: 'What helps?', text }],
    });
    expect(parsed.rows[0]).toEqual({ department: 'Test Spa', language: 'dv', question_key: 'q1', question: 'What helps?', text });
  });

  it('drops a bad row on its own and keeps the others', () => {
    const good = { department: 'Test Spa', language: 'en', question_key: 'q1', question: 'What helps?', text: 'More shade.' };
    const parsed = suggestionsSchema.parse({ rows: [good, { ...good, text: 42 }, null, 'nonsense'] });
    expect(parsed.rows).toEqual([good]);
  });

  it('gives no rows when the server sends none', () => {
    expect(suggestionsSchema.parse({}).rows).toEqual([]);
    expect(suggestionsSchema.parse({ rows: 'nonsense' }).rows).toEqual([]);
    expect(suggestionsSchema.parse({ rows: [] }).rows).toEqual([]);
  });
});

describe('cleanFilters', () => {
  it('keeps only the five filters, only with text, always in the same order', () => {
    expect(cleanFilters({ language: 'dv', link: '11', page: '3', gender: '', tenure: '  ', level: undefined })).toEqual({ link: '11', language: 'dv' });
    expect(Object.keys(cleanFilters({ language: 'dv', gender: 'male', link: '11' }))).toEqual(['link', 'gender', 'language']);
  });

  it('gives nothing for nothing', () => {
    expect(cleanFilters(undefined)).toEqual({});
    expect(cleanFilters(null)).toEqual({});
  });
});

describe('the form rules', () => {
  it('trims the title and refuses an empty or too long one', () => {
    expect(roundTitleSchema.parse('  New round  ')).toBe('New round');
    expect(roundTitleSchema.safeParse('   ').success).toBe(false);
    expect(roundTitleSchema.safeParse('x'.repeat(160)).success).toBe(true);
    expect(roundTitleSchema.safeParse('x'.repeat(161)).success).toBe(false);
  });

  it('trims the department name and refuses an empty or too long one', () => {
    expect(linkNameSchema.parse(' Test Spa ')).toBe('Test Spa');
    expect(linkNameSchema.safeParse('').success).toBe(false);
    expect(linkNameSchema.safeParse('x'.repeat(120)).success).toBe(true);
    expect(linkNameSchema.safeParse('x'.repeat(121)).success).toBe(false);
  });
});
