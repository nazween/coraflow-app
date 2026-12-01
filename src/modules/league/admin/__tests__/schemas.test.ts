import { leagueState } from '../../testing/fixtures';
import { auditEntry } from '../testing/fakeLeague';
import { parseAuditList, parseWriteAnswer, reasonFormSchema, reasonSchema, teamFormSchema } from '../schemas';

describe('parseWriteAnswer', () => {
  it('reads a write answer and its state', () => {
    const answer = parseWriteAnswer({ changed: true, message: 'Match 01 saved.', log_id: 108, state: leagueState({ revision: 9, canEdit: true }) });
    expect(answer).toMatchObject({ changed: true, message: 'Match 01 saved.', log_id: 108 });
    expect(answer.state?.revision).toBe(9);
    expect(answer.state?.can_edit).toBe(true);
    expect(answer.state?.countries).toEqual({ mv: 'Maldives', lk: 'Sri Lanka' });
    expect(answer.state?.matches).toHaveLength(17);
  });

  it('reads "nothing to save": changed false, no log id', () => {
    const answer = parseWriteAnswer({ changed: false, message: 'No changes to save.', state: leagueState() });
    expect(answer.changed).toBe(false);
    expect(answer.log_id).toBeNull();
  });

  it('gives a plain default to what the server leaves out, and keeps a key it does not know', () => {
    const answer = parseWriteAnswer({ extra: 'kept' });
    expect(answer).toMatchObject({ changed: true, message: '', log_id: null, state: null, extra: 'kept' });
  });

  it('refuses a state that is not a state', () => {
    expect(() => parseWriteAnswer({ changed: true, state: { revision: 1 } })).toThrow();
  });

  it('reads the log id when it comes as digits', () => {
    expect(parseWriteAnswer({ log_id: '12' }).log_id).toBe(12);
  });
});

describe('parseAuditList', () => {
  it('reads the entries the website sends', () => {
    const [entry] = parseAuditList([auditEntry(7, { reason: 'Referee report' })]);
    expect(entry).toMatchObject({
      id: 7,
      at_label: '22 Nov 2026 · 14:05',
      user_name: 'Test Scorer',
      action: 'match.update',
      subject: 'Match 01 · Team A v Team B',
      reason: 'Referee report',
      reverted: false,
      revertible: true,
    });
    expect(entry.before).toEqual({ status: 'upcoming', home_score: null, away_score: null });
  });

  it('reads flags sent as 0 and 1, and missing text as nothing', () => {
    const [entry] = parseAuditList([{ id: 3, reverted: 1, revertible: 0 }]);
    expect(entry).toMatchObject({ id: 3, reverted: true, revertible: false, action: '', subject: null, user_name: null });
  });

  it('is an empty list for nothing', () => {
    expect(parseAuditList(null)).toEqual([]);
    expect(parseAuditList([])).toEqual([]);
  });
});

describe('the forms', () => {
  it('asks for a reason of at least 5 characters, trimmed', () => {
    expect(reasonSchema.safeParse('Ref').success).toBe(false);
    expect(reasonSchema.safeParse('    ab   ').success).toBe(false);
    expect(reasonSchema.parse('  Referee report  ')).toBe('Referee report');
    expect(reasonSchema.safeParse('x'.repeat(501)).success).toBe(false);
    expect(reasonSchema.safeParse('x'.repeat(500)).success).toBe(true);
    expect(reasonFormSchema.safeParse({ reason: 'Final table checked' }).success).toBe(true);
  });

  it('wants a team name of 1 to 40 characters', () => {
    expect(teamFormSchema.safeParse({ name: '', country_code: '' }).success).toBe(false);
    expect(teamFormSchema.safeParse({ name: '   ', country_code: '' }).success).toBe(false);
    expect(teamFormSchema.safeParse({ name: 'x'.repeat(41), country_code: '' }).success).toBe(false);
    expect(teamFormSchema.safeParse({ name: 'x'.repeat(40), country_code: 'mv' }).success).toBe(true);
  });
});
