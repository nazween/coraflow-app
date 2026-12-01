/**
 * The mappers of the trip module: an ISO text from the server becomes Maldives time, whatever zone the phone is in, and the seats,
 * the length and the reasons come out as plain sentences.
 */
import {
  BLOCKER_SENTENCE,
  NO_TIME,
  activityWhen,
  blockerOf,
  dateBlockOf,
  hasLeft,
  isOver,
  leavesLine,
  momentOf,
  phaseOf,
  refusalSentence,
  returnsLine,
  seatsFraction,
  seatsLeftText,
  seatsTaken,
  spokenSummary,
  tripDuration,
} from '../format';
import { parseTrip } from '../schemas';
import { LEFT_AT, MON_18, SAT_17, SAT_9, SUN_8, trip } from '../testing/portal';

const read = (overrides = {}) => parseTrip(trip(overrides))!;

describe('ISO to Maldives time', () => {
  it('shows the time and the day of an +05:00 text as it is written', () => {
    expect(momentOf('2026-11-22T09:00:00+05:00')).toEqual({ time: '09:00', date: 'Sun 22 Nov' });
  });

  it('moves a UTC text to Maldives time, across midnight', () => {
    // 20:30 in UTC on Saturday is 01:30 on Sunday in Maldives.
    expect(momentOf('2099-03-14T20:30:00Z')).toEqual({ time: '01:30', date: 'Sun 15 Mar' });
    // Another offset lands on the same moment.
    expect(momentOf('2099-03-14T23:30:00+03:00')).toEqual({ time: '01:30', date: 'Sun 15 Mar' });
  });

  it('is the same in every time zone of the phone', () => {
    const before = process.env.TZ;
    try {
      for (const zone of ['UTC', 'Asia/Tokyo', 'America/New_York']) {
        process.env.TZ = zone;
        expect(momentOf('2026-11-22T09:00:00+05:00')).toEqual({ time: '09:00', date: 'Sun 22 Nov' });
        expect(dateBlockOf('2026-11-22T09:00:00+05:00')).toEqual({ day: '22', month: 'NOV' });
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it('answers null for no time and for a text that is not a time', () => {
    expect(momentOf(null)).toBeNull();
    expect(momentOf(undefined)).toBeNull();
    expect(momentOf('soon')).toBeNull();
    expect(dateBlockOf(null)).toBeNull();
  });
});

describe('the date block of a card', () => {
  it('is the day of the month and the month in capitals', () => {
    expect(dateBlockOf(SAT_9)).toEqual({ day: '14', month: 'MAR' });
    expect(dateBlockOf('2026-01-03T05:00:00+05:00')).toEqual({ day: '3', month: 'JAN' });
  });

  it('follows Maldives time, not UTC: 22:00 UTC is already the next day in Maldives', () => {
    expect(dateBlockOf('2026-12-31T22:00:00Z')).toEqual({ day: '1', month: 'JAN' });
  });
});

describe('when a trip leaves and comes back', () => {
  it('says the leaving day and time, and only the time of a same-day return', () => {
    const sameDay = read();
    expect(leavesLine(sameDay)).toBe('Leaves Sat 14 Mar, 09:00');
    expect(returnsLine(sameDay)).toBe('Back 17:30');
  });

  it('says the day of a return on another day', () => {
    expect(returnsLine(read({ departure_at: SAT_9, return_at: MON_18 }))).toBe('Back Mon 16 Mar, 18:00');
  });

  it('says what it does not know instead of a blank', () => {
    const unknown = read({ departure_at: null, return_at: null });
    expect(leavesLine(unknown)).toBe('Date to be confirmed');
    expect(returnsLine(unknown)).toBe('');
    expect(NO_TIME).toBe('–');
  });

  it('measures the length of the trip', () => {
    expect(tripDuration(read())).toBe('8 h 30 min');
    expect(tripDuration(read({ departure_at: SAT_9, return_at: MON_18 }))).toBe('2 days 9 h');
    expect(tripDuration(read({ return_at: null }))).toBe('');
    expect(tripDuration(read({ departure_at: SUN_8, return_at: SAT_9 }))).toBe('');
  });
});

describe('the places', () => {
  it('counts "n of max places taken"', () => {
    expect(seatsTaken(read({ participants_count: 12, max_participants: 20 }))).toBe('12 of 20 places taken');
  });

  it('says how many are left, in the singular too', () => {
    expect(seatsLeftText(read({ max_participants: 10, participants_count: 2 }))).toBe('8 places left');
    expect(seatsLeftText(read({ max_participants: 10, participants_count: 9 }))).toBe('1 place left');
    expect(seatsLeftText(read({ max_participants: 10, participants_count: 10 }))).toBe('No places left');
  });

  it('is a fraction between 0 and 1', () => {
    expect(seatsFraction({ participants_count: 5, max_participants: 20 })).toBe(0.25);
    expect(seatsFraction({ participants_count: 25, max_participants: 20 })).toBe(1);
    expect(seatsFraction({ participants_count: 0, max_participants: 0 })).toBe(0);
  });
});

describe('why a trip cannot be joined', () => {
  it('has left when security marked it, or its departure time is past', () => {
    expect(hasLeft(read({ departed: true }))).toBe(true);
    expect(hasLeft(read({ departure_at: LEFT_AT }))).toBe(true);
    expect(hasLeft(read())).toBe(false);
  });

  it('is over when security marked it as back, or its return time is past in Maldives time', () => {
    expect(isOver(read({ returned: true }))).toBe(true);
    expect(isOver(read({ departure_at: LEFT_AT, return_at: '2020-01-04T17:00:00+05:00' }))).toBe(true);
    expect(isOver(read({ departed: true }))).toBe(false);
    expect(isOver(read({ return_at: null }))).toBe(false);
    // 17:30 in the Maldives is 12:30 UTC: a moment just before it is not over yet, one just after it is.
    expect(isOver(read({ return_at: SAT_17 }), '2099-03-14T12:29:00Z')).toBe(false);
    expect(isOver(read({ return_at: SAT_17 }), '2099-03-14T12:31:00Z')).toBe(true);
  });

  it('is upcoming, under way or finished', () => {
    expect(phaseOf(read())).toBe('upcoming');
    expect(phaseOf(read({ departed: true }))).toBe('under_way');
    expect(phaseOf(read({ departure_at: LEFT_AT }))).toBe('under_way');
    expect(phaseOf(read({ departed: true, returned: true }))).toBe('finished');
    expect(phaseOf(read({ departure_at: LEFT_AT, return_at: '2020-01-04T17:00:00+05:00' }))).toBe('finished');
  });

  it('is decided in the order of the server: cancelled or closed, then left, then full', () => {
    expect(blockerOf(read({ status: 'cancelled' }))).toBe('cancelled');
    expect(blockerOf(read({ status: 'closed' }))).toBe('closed');
    expect(blockerOf(read({ departed: true, participants_count: 10 }))).toBe('departed');
    expect(blockerOf(read({ participants_count: 10 }))).toBe('full');
    expect(blockerOf(read())).toBeNull();
  });

  it('has a plain sentence for each', () => {
    expect(BLOCKER_SENTENCE).toEqual({
      cancelled: 'This trip was cancelled.',
      closed: 'This trip is closed.',
      departed: 'This trip has already left.',
      full: 'This trip is full.',
    });
  });

  it('words the refusals of the server by their reason, and leaves other reasons to the server', () => {
    expect(refusalSentence('full')).toBe('This trip is full.');
    expect(refusalSentence('departed')).toBe('This trip has already left.');
    expect(refusalSentence('closed')).toBe('This trip is closed.');
    expect(refusalSentence('not_joined')).toBe("You aren't on this trip.");
    expect(refusalSentence('something_new')).toBeNull();
    expect(refusalSentence(undefined)).toBeNull();
  });
});

describe('what a card says to a screen reader', () => {
  it('is the name, when, where and how full', () => {
    expect(spokenSummary(read({ participants_count: 12, max_participants: 20 }))).toBe(
      'Sandbank picnic, Leaves Sat 14 Mar, 09:00, Back 17:30, Sample Sandbank, 12 of 20 places taken',
    );
  });

  it('writes a line of the activity trail with its own label when the server sends one', () => {
    expect(activityWhen({ at: SAT_9, at_label: 'Sat 21 Nov, 10:12' })).toBe('Sat 21 Nov, 10:12');
    expect(activityWhen({ at: SAT_9, at_label: null })).toBe('Sat 14 Mar, 09:00');
    expect(activityWhen({ at: null, at_label: null })).toBe('');
  });
});
