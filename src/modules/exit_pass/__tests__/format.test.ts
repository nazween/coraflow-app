import { daysText, outBack, outBackSide, passSummary, rangeText, resultSentence, skipReason, skippedLine } from '../format';
import { parsePass } from '../schemas';
import { rawPass } from '../testing/portal';

describe('dates', () => {
  it('writes the days of a pass as one range, in Maldives time', () => {
    expect(rangeText({ departure_date: '2026-11-24', return_date: '2026-11-26' })).toBe('Tue 24 Nov to Thu 26 Nov');
    expect(rangeText({ departure_date: '2026-11-24', return_date: '2026-11-24' })).toBe('Tue 24 Nov');
    expect(rangeText({ departure_date: '2026-12-30', return_date: '2027-01-02' })).toBe('Wed 30 Dec 2026 to Sat 2 Jan 2027');
  });

  it('counts both days of the stay, as a person says it', () => {
    expect(daysText({ departure_date: '2026-11-24', return_date: '2026-11-26' })).toBe('3 days');
    expect(daysText({ departure_date: '2026-11-24', return_date: '2026-11-24' })).toBe('1 day');
  });

  it('falls back to the text it was given when a date is not a date', () => {
    expect(rangeText({ departure_date: 'soon', return_date: '' })).toBe('soon');
  });

  it('gives the Out and Back card the day and month as numerals and the weekday under them', () => {
    const { out, back, duration } = outBack({ departure_date: '2026-11-24', return_date: '2026-11-26' });
    expect(out.time).toBe('24 Nov');
    expect(back.time).toBe('26 Nov');
    expect(out.date).toMatch(/^Tuesday/);
    expect(back.date).toMatch(/^Thursday/);
    expect(duration).toBe('3 days');
  });

  it('adds the year to the weekday line only when it is not this year', () => {
    expect(outBackSide('1999-03-02').date).toBe('Tuesday 1999');
    expect(outBackSide('not a date')).toEqual({ time: 'not a date', date: '' });
  });
});

describe('the result of an on-behalf request', () => {
  const made = (count: number) => Array.from({ length: count }, (_, index) => parsePass(rawPass({ id: index + 1 }))!);

  it('says what was created and what was skipped, with the reason when it is the same for everybody', () => {
    expect(resultSentence({ created: made(2), skipped: [{ staff_id: 'TEST0012', reason: 'open_pass_exists' }] })).toBe(
      '2 passes created. 1 skipped: already has a pass waiting.',
    );
    expect(resultSentence({ created: made(1), skipped: [] })).toBe('1 pass created.');
    expect(resultSentence({ created: [], skipped: [{ staff_id: 'TEST0012', reason: 'not_allowed' }] })).toBe(
      "No passes were created. 1 skipped: isn't someone you can ask for.",
    );
  });

  it('only counts the people left out when their reasons differ', () => {
    expect(
      resultSentence({
        created: made(1),
        skipped: [
          { staff_id: 'TEST0012', reason: 'open_pass_exists' },
          { staff_id: 'TEST0013', reason: 'duplicate' },
        ],
      }),
    ).toBe('1 pass created. 2 skipped.');
  });

  it('names a person left out from the names that were chosen, else by staff ID, and knows the four reasons', () => {
    const names = new Map([['test0012', 'Test Colleague Two']]);
    expect(skippedLine({ staff_id: 'TEST0012', reason: 'open_pass_exists' }, names)).toBe('Test Colleague Two already has a pass waiting');
    expect(skippedLine({ staff_id: 'TEST0099', reason: 'failed' }, names)).toBe("TEST0099 couldn't be saved");
    expect(skipReason('duplicate')).toBe('was chosen twice');
    expect(skipReason('something_new')).toBe('was left out');
  });
});

describe('the spoken summary of a row', () => {
  it('says where, when and the stage, and the person in the list of everybody', () => {
    const pass = parsePass(rawPass())!;
    expect(passSummary(pass, 'Waiting for HOD', false)).toBe('Test Atoll, Tue 24 Nov to Thu 26 Nov, Waiting for HOD');
    expect(passSummary(pass, 'Waiting for HOD', true)).toBe('Test Employee, Test Atoll, Tue 24 Nov to Thu 26 Nov, Waiting for HOD');
  });
});
