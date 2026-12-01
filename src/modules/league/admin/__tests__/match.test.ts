import { parseLeagueState, type LeagueMatch } from '../../schemas';
import { leagueState } from '../../testing/fixtures';
import {
  formValuesOf,
  isKnockout,
  joinKickoff,
  maskDate,
  maskTime,
  matchFormSchema,
  matchPatch,
  showExtraTime,
  showPenalties,
  splitKickoff,
  statusChoices,
  usesShootout,
  type MatchFormValues,
} from '../match';

function matchOf(no: number, state = leagueState({ knockout: { semifinal: { teams: [2, 3] } } })): LeagueMatch {
  const found = parseLeagueState(state).matches.find((item) => item.no === no);
  if (!found) throw new Error(`No match ${no}`);
  return found;
}

const league = () => matchOf(1);
const semifinal = () => matchOf(16);

function values(overrides: Partial<MatchFormValues> = {}): MatchFormValues {
  return { ...formValuesOf(league()), ...overrides };
}

describe('the kick-off fields', () => {
  it('masks what is typed as DD-MM-YYYY and HH:MM', () => {
    expect(maskDate('2')).toBe('2');
    expect(maskDate('231')).toBe('23-1');
    expect(maskDate('23112026')).toBe('23-11-2026');
    expect(maskDate('23-11-2026999')).toBe('23-11-2026');
    expect(maskDate('ab23x11')).toBe('23-11');
    expect(maskTime('18')).toBe('18');
    expect(maskTime('1830')).toBe('18:30');
    expect(maskTime('18:30:99')).toBe('18:30');
  });

  it('reads the portal text into the two fields', () => {
    expect(splitKickoff('2026-11-23T18:00')).toEqual({ date: '23-11-2026', time: '18:00' });
    expect(splitKickoff('2026-11-23 07:05')).toEqual({ date: '23-11-2026', time: '07:05' });
    expect(splitKickoff(null)).toEqual({ date: '', time: '' });
    expect(splitKickoff('soon')).toEqual({ date: '', time: '' });
  });

  it('joins them back into the portal text, with no offset', () => {
    expect(joinKickoff('23-11-2026', '18:00')).toEqual({ ok: true, value: '2026-11-23T18:00' });
    expect(joinKickoff('01-12-2026', '07:05')).toEqual({ ok: true, value: '2026-12-01T07:05' });
  });

  it('treats two empty fields as no kick-off and refuses one without the other', () => {
    expect(joinKickoff('', '')).toEqual({ ok: true, value: null });
    expect(joinKickoff('23-11-2026', '')).toMatchObject({ ok: false, field: 'kickoff_time' });
    expect(joinKickoff('', '18:00')).toMatchObject({ ok: false, field: 'kickoff_date' });
  });

  it('refuses a date that does not exist and a time that is not a time', () => {
    expect(joinKickoff('31-02-2026', '18:00')).toMatchObject({ ok: false, field: 'kickoff_date' });
    expect(joinKickoff('23-13-2026', '18:00')).toMatchObject({ ok: false, field: 'kickoff_date' });
    expect(joinKickoff('2-11-2026', '18:00')).toMatchObject({ ok: false, field: 'kickoff_date' });
    expect(joinKickoff('23-11-2026', '24:00')).toMatchObject({ ok: false, field: 'kickoff_time' });
    expect(joinKickoff('23-11-2026', '18:60')).toMatchObject({ ok: false, field: 'kickoff_time' });
    expect(joinKickoff('29-02-2028', '12:00')).toEqual({ ok: true, value: '2028-02-29T12:00' });
  });
});

describe('what the sheet shows', () => {
  it('knows a knockout game from a league game', () => {
    expect(isKnockout(league())).toBe(false);
    expect(isKnockout(semifinal())).toBe(true);
  });

  it('shows extra time only for a knockout game that has a score', () => {
    expect(showExtraTime({ status: 'completed' }, true)).toBe(true);
    expect(showExtraTime({ status: 'live' }, true)).toBe(true);
    expect(showExtraTime({ status: 'upcoming' }, true)).toBe(false);
    expect(showExtraTime({ status: 'postponed' }, true)).toBe(false);
    expect(showExtraTime({ status: 'completed' }, false)).toBe(false);
  });

  it('shows the penalties only when extra time is on in a knockout game', () => {
    expect(showPenalties({ status: 'completed', extra_time: true }, true)).toBe(true);
    expect(showPenalties({ status: 'completed', extra_time: false }, true)).toBe(false);
    expect(showPenalties({ status: 'completed', extra_time: true }, false)).toBe(false);
    expect(showPenalties({ status: 'upcoming', extra_time: true }, true)).toBe(false);
  });

  it('offers cancelled for a league game and not for a knockout game', () => {
    expect(statusChoices(league())).toEqual(['upcoming', 'live', 'completed', 'postponed', 'cancelled']);
    expect(statusChoices(semifinal())).toEqual(['upcoming', 'live', 'completed', 'postponed']);
  });

  it('uses the shoot-out only for a finished knockout game that is level after extra time', () => {
    const level = values({ status: 'completed', home_score: 1, away_score: 1, extra_time: true });
    expect(usesShootout(level, true)).toBe(true);
    expect(usesShootout({ ...level, home_score: 2 }, true)).toBe(false);
    expect(usesShootout({ ...level, status: 'live' }, true)).toBe(false);
    expect(usesShootout({ ...level, extra_time: false }, true)).toBe(false);
    expect(usesShootout(level, false)).toBe(false);
  });
});

describe('the values of a match', () => {
  it('start from the match: zero for a score that is not in, the kick-off in two fields', () => {
    expect(formValuesOf(league())).toEqual({
      status: 'upcoming',
      home_score: 0,
      away_score: 0,
      extra_time: false,
      home_penalties: 0,
      away_penalties: 0,
      kickoff_date: '23-11-2026',
      kickoff_time: '18:00',
      venue: 'Test Ground',
    });
  });

  it('read an unknown status as upcoming', () => {
    expect(formValuesOf({ ...league(), status: 'abandoned' }).status).toBe('upcoming');
  });
});

describe('matchFormSchema', () => {
  it('accepts a plain finished league game', () => {
    expect(matchFormSchema('league').safeParse(values({ status: 'completed', home_score: 2, away_score: 1 })).success).toBe(true);
  });

  it('keeps scores between 0 and 99', () => {
    const schema = matchFormSchema('league');
    expect(schema.safeParse(values({ home_score: 100 })).success).toBe(false);
    expect(schema.safeParse(values({ home_score: -1 })).success).toBe(false);
    expect(schema.safeParse(values({ home_score: 99 })).success).toBe(true);
  });

  it('puts a kick-off problem on the field that has it', () => {
    const result = matchFormSchema('league').safeParse(values({ kickoff_date: '31-02-2026' }));
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].path).toEqual(['kickoff_date']);
  });

  it('refuses a venue over 120 characters', () => {
    expect(matchFormSchema('league').safeParse(values({ venue: 'x'.repeat(121) })).success).toBe(false);
  });

  it('wants extra time on, and then a shoot-out that is not level, for a finished knockout game that is level', () => {
    const schema = matchFormSchema('semifinal');
    const level = values({ status: 'completed', home_score: 1, away_score: 1 });
    const noExtraTime = schema.safeParse(level);
    expect(noExtraTime.success).toBe(false);
    if (!noExtraTime.success) expect(noExtraTime.error.issues[0].path).toEqual(['extra_time']);

    const levelShootout = schema.safeParse({ ...level, extra_time: true, home_penalties: 3, away_penalties: 3 });
    expect(levelShootout.success).toBe(false);
    if (!levelShootout.success) expect(levelShootout.error.issues[0].path).toEqual(['home_penalties']);

    expect(schema.safeParse({ ...level, extra_time: true, home_penalties: 4, away_penalties: 3 }).success).toBe(true);
  });

  it('does not let a knockout game be cancelled', () => {
    expect(matchFormSchema('final').safeParse(values({ status: 'cancelled' })).success).toBe(false);
    expect(matchFormSchema('league').safeParse(values({ status: 'cancelled' })).success).toBe(true);
  });
});

describe('matchPatch', () => {
  it('sends the version of the match and the kick-off as the portal writes it', () => {
    const body = matchPatch(league(), values({ status: 'completed', home_score: 2, away_score: 1 }));
    expect(body).toEqual({
      status: 'completed',
      home_score: 2,
      away_score: 1,
      extra_time: false,
      home_penalties: null,
      away_penalties: null,
      kickoff_at: '2026-11-23T18:00',
      venue: 'Test Ground',
      version: 1,
    });
  });

  it('leaves the scores out for a game that has not been played', () => {
    const body = matchPatch(league(), values({ status: 'postponed', home_score: 3, away_score: 3 }));
    expect(body.home_score).toBeNull();
    expect(body.away_score).toBeNull();
  });

  it('clears the kick-off when both fields are empty, and trims the venue', () => {
    const body = matchPatch(league(), values({ kickoff_date: '', kickoff_time: '', venue: '  Main Ground ' }));
    expect(body.kickoff_at).toBeNull();
    expect(body.venue).toBe('Main Ground');
  });

  it('never sends extra time or penalties for a league game', () => {
    const body = matchPatch(league(), values({ status: 'completed', home_score: 1, away_score: 1, extra_time: true, home_penalties: 4, away_penalties: 3 }));
    expect(body.extra_time).toBe(false);
    expect(body.home_penalties).toBeNull();
  });

  it('sends the shoot-out for a finished knockout game that is level after extra time', () => {
    const body = matchPatch(
      semifinal(),
      values({ status: 'completed', home_score: 1, away_score: 1, extra_time: true, home_penalties: 4, away_penalties: 3 }),
    );
    expect(body).toMatchObject({ extra_time: true, home_penalties: 4, away_penalties: 3 });
  });

  it('keeps extra time but not the shoot-out when the game was won in extra time', () => {
    const body = matchPatch(
      semifinal(),
      values({ status: 'completed', home_score: 2, away_score: 1, extra_time: true, home_penalties: 4, away_penalties: 3 }),
    );
    expect(body).toMatchObject({ extra_time: true, home_penalties: null, away_penalties: null });
  });

  it('adds what a resend asks for, and only that', () => {
    const base = matchPatch(league(), values());
    expect('confirm_overwrite' in base).toBe(false);
    expect('override_reason' in base).toBe(false);
    expect(matchPatch(league(), values(), { confirm_overwrite: true })).toMatchObject({ confirm_overwrite: true });
    expect(matchPatch(league(), values(), { override_reason: 'Referee report' })).toMatchObject({ override_reason: 'Referee report' });
  });
});
