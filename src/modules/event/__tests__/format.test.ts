import {
  BLOCKER_SENTENCE,
  LEADER_LINE,
  activityWhen,
  blockerOf,
  dateBlockOf,
  dateTimeLine,
  flattenParticipants,
  isFull,
  isOver,
  joinedWhen,
  memberBarText,
  myTeamOf,
  peopleCount,
  refusalSentence,
  seatsFraction,
  seatsLeftText,
  seatsTaken,
  spokenSummary,
  teamFraction,
  whenLine,
} from '../format';
import { parseEvent, parseParticipants, parseTeam } from '../schemas';
import { individual, person, teamEvent, wireEvent } from '../testing/portal';

const NOW = '2099-03-14T15:00:00+05:00';

describe('the date block', () => {
  it('shows the day and the month in Maldives time', () => {
    expect(dateBlockOf('2099-03-14T14:00:00+05:00')).toEqual({ day: '14', month: 'MAR' });
  });

  it('reads a UTC answer in Maldives time, so the day can move on', () => {
    expect(dateBlockOf('2099-03-14T20:30:00Z')).toEqual({ day: '15', month: 'MAR' });
  });

  it('is null when there is no date', () => {
    expect(dateBlockOf(null)).toBeNull();
    expect(dateBlockOf('not a date')).toBeNull();
  });
});

describe('when an event takes place', () => {
  it('says the start and the end of one day on one line', () => {
    expect(whenLine({ starts_at: '2099-03-14T14:00:00+05:00', ends_at: '2099-03-14T16:00:00+05:00' })).toBe('Sat 14 Mar, 14:00 to 16:00');
  });

  it('names both days when the event runs over midnight', () => {
    expect(whenLine({ starts_at: '2099-03-14T20:00:00+05:00', ends_at: '2099-03-15T01:30:00+05:00' })).toBe('Sat 14 Mar, 20:00 to Sun 15 Mar, 01:30');
  });

  it('says just the start when there is no end', () => {
    expect(whenLine({ starts_at: '2099-03-14T14:00:00+05:00', ends_at: null })).toBe('Sat 14 Mar, 14:00');
  });

  it('says the date is to be confirmed when the start cannot be read', () => {
    expect(whenLine({ starts_at: null, ends_at: null })).toBe('Date to be confirmed');
  });

  it('gives a full date and time for the facts, or a dash', () => {
    expect(dateTimeLine('2099-03-14T14:05:00+05:00')).toBe('Sat 14 Mar 2099, 14:05');
    expect(dateTimeLine(null)).toBe('–');
  });
});

describe('the places', () => {
  it('says how many are taken, how many are left and how full the bar is', () => {
    const event = { participants_count: 12, max_participants: 20, seats_left: 8 };
    expect(seatsTaken(event)).toBe('12 of 20 places taken');
    expect(seatsLeftText(event)).toBe('8 places left');
    expect(seatsFraction(event)).toBeCloseTo(0.6);
    expect(isFull(event)).toBe(false);
  });

  it('says "1 place left" and "No places left"', () => {
    expect(seatsLeftText({ seats_left: 1 })).toBe('1 place left');
    expect(seatsLeftText({ seats_left: 0 })).toBe('No places left');
    expect(isFull({ seats_left: 0 })).toBe(true);
  });

  it('holds the bar between empty and full, and shows an empty bar for an event with no limit', () => {
    expect(seatsFraction({ participants_count: 30, max_participants: 20 })).toBe(1);
    expect(seatsFraction({ participants_count: 5, max_participants: 0 })).toBe(0);
  });

  it('says "<n> of <capacity>" for a team', () => {
    expect(memberBarText({ member_count: 3, capacity: 5 })).toBe('3 of 5');
    expect(teamFraction({ member_count: 3, capacity: 5 })).toBeCloseTo(0.6);
    expect(teamFraction({ member_count: 3, capacity: 0 })).toBe(0);
    expect(teamFraction({ member_count: 9, capacity: 5 })).toBe(1);
  });

  it('counts people in words', () => {
    expect(peopleCount(1)).toBe('1 person');
    expect(peopleCount(12)).toBe('12 people');
    expect(peopleCount(0)).toBe('0 people');
  });
});

describe('isOver', () => {
  it('is over when the end has passed', () => {
    expect(isOver({ starts_at: '2099-03-14T10:00:00+05:00', ends_at: '2099-03-14T12:00:00+05:00' }, NOW)).toBe(true);
  });

  it('is not over while the event is on, even if it began earlier (a multi-day event)', () => {
    expect(isOver({ starts_at: '2099-03-13T10:00:00+05:00', ends_at: '2099-03-15T12:00:00+05:00' }, NOW)).toBe(false);
  });

  it('goes by the start when there is no end', () => {
    expect(isOver({ starts_at: '2099-03-14T10:00:00+05:00', ends_at: null }, NOW)).toBe(true);
    expect(isOver({ starts_at: '2099-03-14T18:00:00+05:00', ends_at: null }, NOW)).toBe(false);
  });

  it('is not over at the very moment it ends', () => {
    expect(isOver({ starts_at: '2099-03-14T10:00:00+05:00', ends_at: NOW }, NOW)).toBe(false);
  });

  it('is not over when no date can be read', () => {
    expect(isOver({ starts_at: null, ends_at: null }, NOW)).toBe(false);
  });
});

describe('why an event cannot be joined', () => {
  const open = { status: 'open' as const, starts_at: '2099-03-14T18:00:00+05:00', ends_at: null, seats_left: 4, mode: 'individual' as const, team: null };

  it('has no blocker for an open event with places left', () => {
    expect(blockerOf(open, NOW)).toBeNull();
  });

  it('reads ended, then closed, then full', () => {
    expect(blockerOf({ ...open, starts_at: '2099-03-14T10:00:00+05:00', status: 'closed', seats_left: 0 }, NOW)).toBe('ended');
    expect(blockerOf({ ...open, status: 'closed', seats_left: 0 }, NOW)).toBe('closed');
    expect(blockerOf({ ...open, seats_left: 0 }, NOW)).toBe('full');
  });

  it('says the teams are final for a team event that nobody can choose a team for', () => {
    const team = { count: 2, players_per_team: 3, join_mode: 'prefill' as const };
    expect(blockerOf({ ...open, mode: 'team', team }, NOW)).toBe('teams_final');
    expect(blockerOf({ ...open, mode: 'team', team: { ...team, join_mode: 'join_later' } }, NOW)).toBeNull();
  });

  it('has a sentence for each blocker', () => {
    expect(BLOCKER_SENTENCE).toEqual({
      ended: 'This event has ended.',
      closed: 'This event is closed.',
      teams_final: 'The teams for this event are final.',
      full: 'This event is full.',
    });
  });
});

describe('the sentence for a refusal', () => {
  it.each([
    ['full', 'This event is full.'],
    ['ended', 'This event has ended.'],
    ['closed', 'This event is closed.'],
    ['teams_final', 'The teams for this event are final.'],
    ['team_full', 'That team is full.'],
    ['team_event', 'This is a team event. Choose a team to join.'],
    ['not_team_event', 'This event has no teams.'],
    ['not_joined', "You aren't on this event."],
    ['leader_cannot_leave', 'Team leaders cannot leave their team.'],
  ])('knows "%s"', (reason, sentence) => {
    expect(refusalSentence(reason)).toBe(sentence);
  });

  it('knows nothing of an unknown reason, so the server\'s own sentence is shown', () => {
    expect(refusalSentence('paused')).toBeNull();
    expect(refusalSentence(undefined)).toBeNull();
    expect(refusalSentence(null)).toBeNull();
  });

  it('keeps the leader line the detail shows', () => {
    expect(LEADER_LINE).toBe('Team leaders cannot leave their team.');
  });
});

describe('times of the trail and the participants', () => {
  it('uses the server\'s own words for an activity line when it sends them, else the time in Maldives time', () => {
    expect(activityWhen({ at: '2099-03-14T14:05:00+05:00', at_label: 'Sat 14 Mar, 14:05' })).toBe('Sat 14 Mar, 14:05');
    expect(activityWhen({ at: '2099-03-14T14:05:00+05:00', at_label: null })).toBe('Sat 14 Mar, 14:05');
    expect(activityWhen({ at: '2099-03-14T20:30:00Z', at_label: ' ' })).toBe('Sun 15 Mar, 01:30');
    expect(activityWhen({ at: null, at_label: null })).toBe('');
  });

  it('says when a person joined, or nothing', () => {
    expect(joinedWhen('2099-03-01T09:15:00+05:00')).toBe('Sun 1 Mar, 09:15');
    expect(joinedWhen(null)).toBe('');
  });
});

describe('teams and people', () => {
  it('finds the team a person is in', () => {
    const state = teamEvent();
    const teams = state.teams.map((team) => parseTeam({ ...team, leader: null, members: [], member_count: 0, capacity: 3, is_full: false })!);
    expect(myTeamOf(teams, 12)?.id).toBe(12);
    expect(myTeamOf(teams, null)).toBeUndefined();
    expect(myTeamOf(undefined, 12)).toBeUndefined();
    expect(myTeamOf(teams, 99)).toBeUndefined();
  });

  it('flattens an individual answer in the order the server sent it', () => {
    const answer = parseParticipants({
      mode: 'individual',
      participants: [{ person: person(5), joined_at: null }, { person: person(2), joined_at: null }],
      total: 2,
    });
    expect(flattenParticipants(answer).map((p) => p.staff_id)).toEqual(['TEST0705', 'TEST0702']);
  });

  it('flattens a team answer team by team', () => {
    const team = (id: number, ns: number[]) => ({
      id,
      number: id,
      name: `T${id}`,
      leader: person(ns[0]),
      members: ns.map((n, index) => ({ person: person(n), role: index === 0 ? 'leader' : 'member' })),
      member_count: ns.length,
      capacity: 3,
      is_full: false,
    });
    const answer = parseParticipants({ mode: 'team', teams: [team(1, [2, 3]), team(2, [4])], total: 3 });
    expect(flattenParticipants(answer).map((p) => p.staff_id)).toEqual(['TEST0702', 'TEST0703', 'TEST0704']);
    expect(flattenParticipants(undefined)).toEqual([]);
  });
});

describe('the spoken summary', () => {
  it('reads name, type, time, place and places as one line', () => {
    const event = parseEvent(wireEvent({ id: 1, participants_count: 4 }))!;
    expect(spokenSummary(event)).toBe('Beach football, Sport, Sat 14 Mar, 14:00 to 16:00, Sample Beach, 4 of 10 places taken');
  });

  it('leaves out what the event does not have', () => {
    const event = parseEvent(wireEvent({ id: 1, type: null, location: null, starts_at: null, ends_at: null }))!;
    expect(spokenSummary(event)).toBe('Beach football, Date to be confirmed, 2 of 10 places taken');
  });

  it('is built from a portal event of either kind', () => {
    expect(parseEvent(individual().event)).not.toBeNull();
    expect(parseEvent(teamEvent().event)?.mode).toBe('team');
  });
});
