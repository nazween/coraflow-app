import {
  END_BEFORE_START,
  TEXT_MAX,
  applyBody,
  buildBody,
  changedFields,
  emptyFormValues,
  endFollowingStart,
  entryFormSchema,
  entryFormSchemaFor,
  entryToFormValues,
  parseEntries,
  parseEntry,
} from '../schemas';
import { entry } from '../testing/fixtures';
import type { EntryFormValues } from '../types';

const valid = (): EntryFormValues => ({
  title: 'Test Staff Party',
  description: 'Food and music for everyone.',
  location: 'Test Hall',
  starts_at: '2026-11-25T18:00:00+05:00',
  ends_at: '2026-11-25T21:00:00+05:00',
  color: '#3788d8',
});

function messages(values: EntryFormValues): Record<string, string> {
  const result = entryFormSchema.safeParse(values);
  if (result.success) return {};
  const out: Record<string, string> = {};
  for (const issue of result.error.issues) out[String(issue.path[0])] ??= issue.message;
  return out;
}

describe('an entry from the server', () => {
  const raw = {
    id: 12,
    title: 'Test Staff Party',
    description: 'Food and music.',
    location: 'Test Hall',
    starts_at: '2026-11-25T18:00:00+05:00',
    ends_at: '2026-11-25T21:00:00+05:00',
    color: '#D1403F',
    can: { manage: true },
    created_by_name: 'Test Manager',
    status: 'active',
  };

  it('is read as it is, with the colour in lower case', () => {
    expect(parseEntry(raw)).toEqual({ ...raw, color: '#d1403f' });
  });

  it('has no created_by_name and no status for a person who may not manage', () => {
    const { created_by_name: _by, status: _status, ...plain } = raw;
    const read = parseEntry({ ...plain, can: { manage: false } });
    expect(read).toEqual({ ...plain, color: '#d1403f', can: { manage: false } });
    expect(read).not.toHaveProperty('created_by_name');
    expect(read).not.toHaveProperty('status');
  });

  it('keeps nothing the person may do when `can` is missing, and an empty text for a missing description or place', () => {
    const read = parseEntry({ id: 3, title: 'Test', starts_at: '2026-11-25T18:00:00+05:00' });
    expect(read).toMatchObject({ id: 3, description: '', location: '', can: { manage: false }, color: '#3788d8' });
  });

  it('keeps an entry the website saved with a blank or missing title, with an empty title', () => {
    expect(parseEntry({ ...raw, id: 13, title: '' })?.title).toBe('');
    expect(parseEntry({ ...raw, id: 13, title: null })?.title).toBe('');
  });

  it('ends where it starts when the end is missing or before the start', () => {
    expect(parseEntry({ ...raw, ends_at: null })?.ends_at).toBe(raw.starts_at);
    expect(parseEntry({ ...raw, ends_at: '2026-11-24T09:00:00+05:00' })?.ends_at).toBe(raw.starts_at);
    expect(parseEntry({ ...raw, ends_at: 'later' })?.ends_at).toBe(raw.starts_at);
  });

  it('is left out of a list when it has no id or no readable start, and the rest of the list stays', () => {
    const rows = parseEntries([raw, { ...raw, id: 0 }, { ...raw, id: 14, starts_at: '0000-00-00' }, 'x', null, { ...raw, id: 15 }]);
    expect(rows.map((row) => row.id)).toEqual([12, 15]);
    expect(parseEntries({ data: [] })).toEqual([]);
  });
});

describe('the form', () => {
  it('accepts a whole entry', () => {
    expect(entryFormSchema.safeParse(valid()).success).toBe(true);
  });

  it('wants a title, a description and a place, as the server does', () => {
    expect(messages({ ...valid(), title: '   ', description: '', location: '' })).toEqual({
      title: 'Enter a title.',
      description: 'Enter a description.',
      location: 'Enter a place.',
    });
  });

  it('keeps each of the three to 255 characters', () => {
    expect(entryFormSchema.safeParse({ ...valid(), title: 'a'.repeat(TEXT_MAX) }).success).toBe(true);
    expect(messages({ ...valid(), title: 'a'.repeat(TEXT_MAX + 1) }).title).toBe('Keep the title to 255 characters.');
    expect(messages({ ...valid(), description: 'a'.repeat(TEXT_MAX + 1) }).description).toBe('Keep the description to 255 characters.');
    expect(messages({ ...valid(), location: 'a'.repeat(TEXT_MAX + 1) }).location).toBe('Keep the place to 255 characters.');
  });

  it('wants a start and an end', () => {
    expect(messages({ ...valid(), starts_at: '', ends_at: '' })).toEqual({ starts_at: 'Choose when it starts.', ends_at: 'Choose when it ends.' });
  });

  it('refuses an end before the start, on the end, and accepts an end equal to the start', () => {
    expect(messages({ ...valid(), ends_at: '2026-11-25T17:59:00+05:00' })).toEqual({ ends_at: END_BEFORE_START });
    expect(entryFormSchema.safeParse({ ...valid(), ends_at: valid().starts_at }).success).toBe(true);
    // Compared as moments: the same moment written in another offset is not before.
    expect(entryFormSchema.safeParse({ ...valid(), ends_at: '2026-11-25T13:00:00+00:00' }).success).toBe(true);
  });

  it('wants a colour of the form #RRGGBB', () => {
    expect(messages({ ...valid(), color: 'blue' })).toEqual({ color: 'Choose a colour.' });
  });
});

describe('the form of an edit', () => {
  const legacy = entry(1, '2026-11-25', '18:00', '21:00', { title: 'Test Staff Party', description: '', location: 'x'.repeat(300) });

  it('does not hold a text the website left blank or too long to the rule while it is unchanged', () => {
    const schema = entryFormSchemaFor(legacy);
    expect(schema.safeParse({ ...entryToFormValues(legacy), title: 'Test Staff Night' }).success).toBe(true);
  });

  it('holds a text that was changed to the rule', () => {
    const schema = entryFormSchemaFor(legacy);
    expect(schema.safeParse({ ...entryToFormValues(legacy), title: '  ' }).success).toBe(false);
    const tooLong = schema.safeParse({ ...entryToFormValues(legacy), location: 'y'.repeat(300) });
    expect(tooLong.success).toBe(false);
    const blank = schema.safeParse({ ...entryToFormValues(legacy), location: '' });
    expect(blank.success).toBe(false);
  });

  it('is the same as the form of a new entry when there is no entry', () => {
    expect(entryFormSchemaFor().safeParse({ ...valid(), description: '' }).success).toBe(false);
  });
});

describe('a new entry', () => {
  it('starts at 09:00 and lasts an hour on the chosen day, in the default blue', () => {
    expect(emptyFormValues('2026-11-25')).toEqual({
      title: '',
      description: '',
      location: '',
      starts_at: '2026-11-25T09:00:00+05:00',
      ends_at: '2026-11-25T10:00:00+05:00',
      color: '#3788d8',
    });
  });

  it('has no moments when the day is not a day', () => {
    expect(emptyFormValues('someday')).toMatchObject({ starts_at: '', ends_at: '' });
  });
});

describe('the end that goes with a new start', () => {
  const start = '2026-11-25T18:00:00+05:00';
  const end = '2026-11-25T21:30:00+05:00';

  it('keeps the length the entry had', () => {
    expect(endFollowingStart(start, end, '2026-11-26T08:00:00+05:00')).toBe('2026-11-26T11:30:00+05:00');
  });

  it('lasts an hour when there is no usable old length', () => {
    expect(endFollowingStart('', '', '2026-11-26T08:00:00+05:00')).toBe('2026-11-26T09:00:00+05:00');
    expect(endFollowingStart(end, start, '2026-11-26T08:00:00+05:00')).toBe('2026-11-26T09:00:00+05:00');
  });

  it('leaves the end alone when the new start is cleared', () => {
    expect(endFollowingStart(start, end, '')).toBe(end);
  });
});

describe('the body of a write', () => {
  it('trims the words and writes both moments in resort time', () => {
    expect(buildBody({ ...valid(), title: '  Test Staff Party ', starts_at: '2026-11-25T13:00:00+00:00', ends_at: '2026-11-25T16:00:00+00:00', color: '#D1403F' })).toEqual({
      title: 'Test Staff Party',
      description: 'Food and music for everyone.',
      location: 'Test Hall',
      starts_at: '2026-11-25T18:00:00+05:00',
      ends_at: '2026-11-25T21:00:00+05:00',
      color: '#d1403f',
    });
  });

  it('is the whole form for an add, and only what changed for an edit', () => {
    const stored = entry(1, '2026-11-25', '18:00', '21:00', { title: 'Test Staff Party', description: 'Food and music for everyone.', location: 'Test Hall' });
    expect(changedFields(stored, entryToFormValues(stored))).toEqual({});
    expect(changedFields(stored, { ...entryToFormValues(stored), title: 'Test Staff Night' })).toEqual({ title: 'Test Staff Night' });
    expect(changedFields(stored, { ...entryToFormValues(stored), ends_at: '2026-11-25T22:00:00+05:00', color: '#8754c4' })).toEqual({
      ends_at: '2026-11-25T22:00:00+05:00',
      color: '#8754c4',
    });
  });

  it('does not count the same moment written another way as a change', () => {
    const stored = entry(1, '2026-11-25', '18:00', '21:00', { title: 'Test', starts_at: '2026-11-25T18:00:30+05:00' });
    expect(changedFields(stored, { ...entryToFormValues(stored), starts_at: '2026-11-25T13:00:30+00:00' })).toEqual({});
  });

  it('puts a patch over the entry and keeps its id and rights', () => {
    const stored = entry(1, '2026-11-25');
    expect(applyBody(stored, { title: 'Changed' })).toEqual({ ...stored, title: 'Changed' });
  });
});
