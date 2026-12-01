import {
  BAR_FADE_FLOOR,
  SHOW_TOP_LABEL,
  TOP_COUNT,
  barFraction,
  barOpacity,
  dashed,
  dateParts,
  forText,
  hoursText,
  leaderCount,
  medalOf,
  mentionsHeaderLabel,
  mentionsText,
  peopleText,
  periodText,
  planTitle,
  rowLabel,
  seatsFraction,
  seatsLeftText,
  seatsOf,
  seatsText,
  showAllLabel,
  stackLabel,
  stackOf,
  visibleRows,
  whenText,
} from '../cardText';
import { leader, leaderboard, mentionsDetails, planDetails, sailor } from '../testing/fixtures';

describe('the leaderboard words', () => {
  it('sets the period with an en dash, as written on the card', () => {
    expect(dashed('21 Oct - 20 Nov 2026')).toBe('21 Oct – 20 Nov 2026');
    expect(periodText({ period_label: '21 Oct - 20 Nov 2026' })).toBe('21 Oct – 20 Nov 2026');
    expect(periodText({ period_label: null })).toBeNull();
    // A hyphen inside a word is not a dash.
    expect(dashed('Check-in')).toBe('Check-in');
  });

  it('counts mentions and people in the singular and the plural', () => {
    expect(mentionsText(1)).toBe('1 mention');
    expect(mentionsText(11)).toBe('11 mentions');
    expect(peopleText(1)).toBe('1 person');
    expect(peopleText(18)).toBe('18 people');
  });

  it('says a row as one sentence: rank, name, department, mentions', () => {
    expect(rowLabel(leader(1, 11, { name: 'Test Person 01', department: 'Spa' }))).toBe('Rank 1, Test Person 01, Spa, 11 mentions');
    expect(rowLabel(leader(4, 1, { name: 'Test Person 04', department: null }))).toBe('Rank 4, Test Person 04, 1 mention');
  });

  it('says the header as one sentence', () => {
    expect(mentionsHeaderLabel(mentionsDetails(3, { total: 10, employees: 3 }))).toBe(
      'Guest mentions, 21 Oct – 20 Nov 2026, 10 mentions from 3 people',
    );
    expect(mentionsHeaderLabel(mentionsDetails(1, { period_label: null, total: 1, employees: 1 }))).toBe('Guest mentions, 1 mention from 1 person');
    expect(mentionsHeaderLabel(mentionsDetails(1, { period_label: null, total: 1, employees: 1 }), 'Test title')).toBe(
      'Guest mentions, Test title, 1 mention from 1 person',
    );
  });

  it('labels the toggle', () => {
    expect(showAllLabel(18)).toBe('Show all 18');
    expect(SHOW_TOP_LABEL).toBe('Show top 10');
  });
});

describe('the top ten and the bars', () => {
  const rows = leaderboard(14);

  it('shows the first ten rows, or all of them, in the order the server sent', () => {
    expect(visibleRows(rows, false).map((row) => row.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(visibleRows(rows, false)).toHaveLength(TOP_COUNT);
    expect(visibleRows(rows, true).map((row) => row.rank)).toEqual(Array.from({ length: 14 }, (_, index) => index + 1));
    expect(visibleRows(rows.slice(0, 4), false)).toHaveLength(4);
  });

  it('measures a bar against the leader: the leader is full and the rest are in proportion', () => {
    expect(leaderCount(rows)).toBe(11);
    expect(barFraction(11, 11)).toBe(1);
    expect(barFraction(5.5, 11)).toBeCloseTo(0.5, 6);
    expect(barFraction(1, 11)).toBeCloseTo(1 / 11, 6);
    expect(barFraction(0, 11)).toBe(0);
  });

  it('never makes a bar of nothing: no leader, a negative or a broken number is an empty bar, and a count above the leader is held to full', () => {
    expect(barFraction(5, 0)).toBe(0);
    expect(barFraction(-2, 10)).toBe(0);
    expect(barFraction(Number.NaN, 10)).toBe(0);
    expect(barFraction(12, 10)).toBe(1);
    expect(leaderCount([])).toBe(0);
  });

  it('fades the bars down the ranks, from full strength to the floor, and never below it', () => {
    const strengths = Array.from({ length: 12 }, (_, index) => barOpacity(index, 12));
    expect(strengths[0]).toBe(1);
    expect(strengths[11]).toBeCloseTo(BAR_FADE_FLOOR, 6);
    for (let index = 1; index < strengths.length; index += 1) expect(strengths[index]).toBeLessThan(strengths[index - 1]);
    expect(barOpacity(0, 1)).toBe(1);
    expect(barOpacity(50, 12)).toBeCloseTo(BAR_FADE_FLOOR, 6);
  });

  it('gives a medal to the first three places only', () => {
    expect([1, 2, 3, 4, 10].map(medalOf)).toEqual(['gold', 'silver', 'bronze', null, null]);
  });
});

describe('dates and times of a trip, an event and an activity', () => {
  it('reads the day and the month in Maldives time', () => {
    expect(dateParts('2026-12-03T08:30:00+05:00')).toEqual({ day: '3', month: 'Dec', spoken: 'Thu, 3 Dec' });
    // 22:00 UTC is already the next morning in the Maldives.
    expect(dateParts('2026-12-03T22:00:00Z')).toMatchObject({ day: '4', month: 'Dec' });
    expect(dateParts(null)).toBeNull();
    expect(dateParts('not a date')).toBeNull();
  });

  it('writes a trip as "Departs 08:30 · Returns 17:05", and the return with its day when it is another day', () => {
    expect(whenText(planDetails(), 'trip')).toBe('Departs 08:30 · Returns 17:05');
    expect(whenText(planDetails({ ends_at: '2026-12-05T10:00:00+05:00', ends_time: '10:00' }), 'trip')).toBe('Departs 08:30 · Returns 5 Dec, 10:00');
    expect(whenText(planDetails({ ends_at: null, ends_time: null }), 'trip')).toBe('Departs 08:30');
    expect(whenText(planDetails({ starts_time: null, ends_time: null, ends_at: '2026-12-05T00:00:00+05:00' }), 'trip')).toBe('Returns 5 Dec');
  });

  it('has nothing to say for a trip with a date only and no return', () => {
    expect(whenText(planDetails({ starts_time: null, ends_time: null, ends_at: null }), 'trip')).toBeNull();
  });

  it('writes an event as its time, or its time and the end', () => {
    expect(whenText(planDetails({ ends_at: null, ends_time: null }), 'event')).toBe('08:30');
    expect(whenText(planDetails({ ends_at: '2026-12-03T22:00:00+05:00', ends_time: '22:00' }), 'event')).toBe('08:30 – 22:00');
    expect(whenText(planDetails({ starts_time: null, ends_at: null, ends_time: null }), 'event')).toBeNull();
  });

  it('writes an activity as its hours, "All day" when it has none, and falls back to its clock times', () => {
    expect(whenText(planDetails({ time_label: '08:00 - 17:00' }), 'activity')).toBe('08:00 – 17:00');
    expect(whenText(planDetails({ time_label: 'All Day', all_day: true }), 'activity')).toBe('All day');
    expect(whenText(planDetails({ time_label: null, all_day: true }), 'activity')).toBe('All day');
    expect(whenText(planDetails({ time_label: null, starts_time: '09:00', ends_time: '11:00' }), 'activity')).toBe('09:00 – 11:00');
    expect(whenText(planDetails({ time_label: null, starts_time: null, ends_time: null }), 'activity')).toBeNull();
    expect(hoursText('all day')).toBe('All day');
  });

  it('shows the label of a date the server could not read', () => {
    expect(whenText(planDetails({ starts_at: null, starts_time: null, starts_label: '31.02.2026 - 0830hrs' }), 'trip')).toBe('31.02.2026 – 0830hrs');
  });

  it('says who a trip is for, and nothing for everybody', () => {
    expect(forText({ department: 'Front Office' })).toBe('For Front Office');
    expect(forText({ department: null })).toBeNull();
  });

  it('takes the title from the details, then the entry, then what the card is', () => {
    expect(planTitle({ title: 'Entry title' }, { name: 'Detail name' }, 'Trip')).toBe('Detail name');
    expect(planTitle({ title: 'Entry title' }, { name: null }, 'Trip')).toBe('Entry title');
    expect(planTitle({ title: null }, { name: null }, 'Trip')).toBe('Trip');
  });
});

describe('seats and the faces of the people going', () => {
  const join = (current: number, max: number) => ({ joinable: true, joined: false, full: false, current, max, participants: [] });

  it('reads "12 of 20 places", the places left and the bar', () => {
    const seats = seatsOf({ join: null }, planDetails());
    expect(seats).toEqual({ joined: 12, capacity: 20, left: 8 });
    expect(seatsText(seats!)).toBe('12 of 20 places');
    expect(seatsLeftText(seats!)).toBe('8 left');
    expect(seatsFraction(seats!)).toBeCloseTo(0.6, 6);
  });

  it('says "Full" when no place is left, and holds the bar at full', () => {
    const seats = seatsOf({ join: null }, planDetails({ joined: 20, capacity: 20, seats_left: 0 }))!;
    expect(seatsLeftText(seats)).toBe('Full');
    expect(seatsFraction(seats)).toBe(1);
    expect(seatsFraction({ joined: 25, capacity: 20, left: 0 })).toBe(1);
  });

  it('counts people when there is no limit, with no bar and nothing about places left', () => {
    const seats = seatsOf({ join: null }, planDetails({ capacity: null, seats_left: null, joined: 3 }))!;
    expect(seatsText(seats)).toBe('3 going');
    expect(seatsLeftText(seats)).toBeNull();
    expect(seatsFraction(seats)).toBe(0);
    expect(seatsText(seatsOf({ join: null }, planDetails({ capacity: null, seats_left: null, joined: 0 }))!)).toBeNull();
  });

  it('works the places left out when the server sent none, and takes the numbers of the join block when the details have none', () => {
    expect(seatsOf({ join: null }, planDetails({ seats_left: null }))!.left).toBe(8);
    expect(seatsOf({ join: join(4, 10) }, planDetails({ capacity: null, joined: null, seats_left: null }))).toEqual({ joined: 4, capacity: 10, left: 6 });
    expect(seatsOf({ join: null }, planDetails({ capacity: null, joined: null, seats_left: null }))).toBeNull();
  });

  it('shows five faces and counts the rest as "+N", also when the server lists fewer people than it counts', () => {
    const people = Array.from({ length: 8 }, (_, index) => sailor(index + 1));
    const stack = stackOf(people, 8);
    expect(stack.shown.map((person) => person.name)).toEqual(['Test Sailor 01', 'Test Sailor 02', 'Test Sailor 03', 'Test Sailor 04', 'Test Sailor 05']);
    expect(stack.extra).toBe(3);

    expect(stackOf(people.slice(0, 5), 5).extra).toBe(0);
    expect(stackOf(people.slice(0, 2), 7)).toMatchObject({ extra: 5 });
    expect(stackOf([], 7)).toEqual({ shown: [], extra: 0 });
  });

  it('says who is going in one sentence', () => {
    const [one, two, three] = [sailor(1), sailor(2), sailor(3)];
    expect(stackLabel([one], 0)).toBe('Going: Test Sailor 01');
    expect(stackLabel([one, two, three], 0)).toBe('Going: Test Sailor 01, Test Sailor 02 and Test Sailor 03');
    expect(stackLabel([one, two], 4)).toBe('Going: Test Sailor 01, Test Sailor 02 and 4 more');
    expect(stackLabel([], 0)).toBe('');
  });
});
