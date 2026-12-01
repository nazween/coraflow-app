import { parseSigninLog, parseTrail, parseUserLog, trailAnswerSchema } from '../schemas';
import { signinLog, trailEntry, userLog } from '../testing/fixtures';

describe('parseUserLog', () => {
  it('keeps every field of a row as it came, and the date text untouched', () => {
    const [row] = parseUserLog([userLog(1)]);
    expect(row).toEqual({
      id: 101,
      user_name: 'Test Person 01',
      email: 'person01@example.test',
      phone_number: '7000001',
      status: 'Active',
      role: 'Employee',
      action: 'Update',
      at: 'Mon, Nov 23, 2026 9:01 AM',
    });
  });

  it('turns empty and missing columns into null', () => {
    const [row] = parseUserLog([{ id: 7, user_name: '', email: null, phone_number: undefined, status: null, role: 'HOD', action: 'Delete' }]);
    expect(row).toMatchObject({ id: 7, user_name: null, email: null, phone_number: null, status: null, at: null, role: 'HOD' });
  });

  it('accepts a phone number sent as a number and an id sent as text', () => {
    const [row] = parseUserLog([{ ...userLog(1), phone_number: 7000001, id: '12' }]);
    expect(row.phone_number).toBe('7000001');
    expect(row.id).toBe(12);
  });

  it('does not parse or reshape the date text', () => {
    const odd = 'not a date at all, 31 Feb';
    expect(parseUserLog([userLog(1, { at: odd })])[0].at).toBe(odd);
  });

  it('refuses an answer that is not a list of rows with an id', () => {
    expect(() => parseUserLog(null)).toThrow();
    expect(() => parseUserLog({ entries: [] })).toThrow();
    expect(() => parseUserLog([{ user_name: 'No id' }])).toThrow();
    expect(() => parseUserLog([{ ...userLog(1), id: 0 }])).toThrow();
  });

  it('accepts an empty list', () => {
    expect(parseUserLog([])).toEqual([]);
  });
});

describe('parseSigninLog', () => {
  it('keeps the staff ID and the description as written', () => {
    expect(parseSigninLog([signinLog(1)])).toEqual([
      { id: 201, name: 'Test Person 01', staff_id: 'TP9001', description: 'Has log in with PIN (app)', at: 'Tue, Nov 24, 2026 8:01 AM' },
    ]);
  });

  it('turns an empty name or description into null', () => {
    const [row] = parseSigninLog([{ id: 3, name: '', staff_id: 'TP9003', description: null, at: null }]);
    expect(row).toEqual({ id: 3, name: null, staff_id: 'TP9003', description: null, at: null });
  });

  it('refuses a row without an id', () => {
    expect(() => parseSigninLog([{ name: 'No id' }])).toThrow();
    expect(() => parseSigninLog('x')).toThrow();
  });
});

describe('parseTrail', () => {
  it('returns the entries in the order the server sent them', () => {
    const answer = { entries: [trailEntry(2), trailEntry(1)] };
    expect(parseTrail(answer).map((entry) => entry.at_label)).toEqual(['10 Nov 2026, 10:02:00', '10 Nov 2026, 10:01:00']);
  });

  it('keeps at_label as text and at as ISO text', () => {
    expect(parseTrail({ entries: [trailEntry(5)] })[0]).toEqual({
      at: '2026-11-10T10:05:00+05:00',
      at_label: '10 Nov 2026, 10:05:00',
      text: 'Test Person 05 (TP9005) changed the trip',
    });
  });

  it('accepts a null at (the label could not be read) and a missing label or text', () => {
    const entries = parseTrail({ entries: [{ at: null, at_label: '10 Nov 2026, 10:00:00', text: 'Something happened' }, { text: 'Only text' }, {}] });
    expect(entries[0].at).toBeNull();
    expect(entries[1]).toEqual({ at: null, at_label: '', text: 'Only text' });
    expect(entries[2]).toEqual({ at: null, at_label: '', text: '' });
  });

  it('accepts an empty trail', () => {
    expect(parseTrail({ entries: [] })).toEqual([]);
  });

  it('refuses an answer without the entries list', () => {
    expect(() => parseTrail([])).toThrow();
    expect(() => parseTrail(null)).toThrow();
    expect(() => parseTrail({})).toThrow();
    expect(trailAnswerSchema.safeParse({ entries: 'x' }).success).toBe(false);
  });
});
