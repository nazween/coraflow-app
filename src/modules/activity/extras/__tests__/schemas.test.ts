import { parseAttendees, parseImportResult, parseParticipant, parseParticipants } from '../schemas';
import { attendeeName, isSending } from '../types';

describe('parseParticipants', () => {
  it('reads a mark: the employee, when, and who marked', () => {
    const row = parseParticipant({
      id: 31,
      employee: { id: 201, name: ' Test Employee 01 ', email: 'employee01@example.test' },
      joined_at: '2026-11-22T09:30:00+05:00',
      marked_by: 7,
    });
    expect(row).toEqual({
      id: 31,
      employee: { id: 201, name: 'Test Employee 01', email: 'employee01@example.test' },
      joined_at: '2026-11-22T09:30:00+05:00',
      marked_by: 7,
    });
  });

  it('keeps a mark that has no e-mail, no time or no marker, and leaves out one that has no employee or id', () => {
    const rows = parseParticipants([
      { id: 1, employee: { id: 5, name: 'Test Employee 05', email: null }, joined_at: null, marked_by: null },
      { id: 2, employee: { id: 6, name: 'Test Employee 06', email: '   ' }, joined_at: 'not a time', marked_by: 'x' },
      { id: 3 },
      { employee: { id: 8, name: 'Test Employee 08' } },
      'nonsense',
    ]);
    expect(rows.map((row) => row.id)).toEqual([1, 2]);
    expect(rows[0]).toMatchObject({ joined_at: null, marked_by: null, employee: { email: null } });
    expect(rows[1]).toMatchObject({ joined_at: null, marked_by: null, employee: { email: null } });
  });

  it('answers an empty list for anything that is not a list', () => {
    expect(parseParticipants(null)).toEqual([]);
    expect(parseParticipants({ id: 1 })).toEqual([]);
  });
});

describe('parseAttendees', () => {
  it('reads {id, name, email} rows and skips what cannot be read', () => {
    expect(parseAttendees([{ id: 1, name: 'Test Employee 01', email: 'employee01@example.test' }, { name: 'No id' }, { id: 2, name: 'Test Employee 02' }])).toEqual([
      { id: 1, name: 'Test Employee 01', email: 'employee01@example.test' },
      { id: 2, name: 'Test Employee 02', email: null },
    ]);
  });
});

describe('parseImportResult', () => {
  it('reads a clean import', () => {
    expect(parseImportResult({ imported: true, failures: [] })).toEqual({ imported: true, failures: [] });
  });

  it('reads the failures: the row, the column and the sentences', () => {
    const result = parseImportResult({
      imported: false,
      failures: [
        { row: 3, attribute: 'date', errors: ['The date does not match the format Y-m-d.'] },
        { row: 5, attribute: 'title', errors: ['The title field is required.', 'Try again.'] },
      ],
    });
    expect(result).toEqual({
      imported: false,
      failures: [
        { row: 3, attribute: 'date', errors: ['The date does not match the format Y-m-d.'] },
        { row: 5, attribute: 'title', errors: ['The title field is required.', 'Try again.'] },
      ],
    });
  });

  it('is never "imported" when a row failed, whatever the flag says', () => {
    expect(parseImportResult({ imported: true, failures: [{ row: 2, attribute: 'date', errors: ['Bad.'] }] })?.imported).toBe(false);
  });

  it('keeps a failure it cannot read as a problem with the file, so nothing is hidden', () => {
    const result = parseImportResult({ imported: false, failures: [{ row: 'x', attribute: 4, errors: 'One sentence.' }, 7] });
    expect(result?.failures).toHaveLength(2);
    expect(result?.failures[0].errors).toEqual(['One sentence.']);
  });

  it('is null for an answer that is not an import answer', () => {
    expect(parseImportResult(null)).toBeNull();
    expect(parseImportResult([])).toBeNull();
    expect(parseImportResult({ failures: [] })).toBeNull();
  });
});

describe('the helpers of the types', () => {
  it('calls an employee with no name by their number', () => {
    expect(attendeeName({ id: 12, name: '  ' })).toBe('#12');
    expect(attendeeName({ id: 12, name: 'Test Employee 12' })).toBe('Test Employee 12');
  });

  it('says a mark is sending when it is flagged or has a temporary id', () => {
    expect(isSending({ id: -4, pending: undefined })).toBe(true);
    expect(isSending({ id: 4, pending: true })).toBe(true);
    expect(isSending({ id: 4 })).toBe(false);
  });
});
