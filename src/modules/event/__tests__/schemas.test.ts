import { normalizeMode, normalizeStatus, parseEvent, parseEventDetail, parseEvents, parseParticipants, parseTeam, parseTeams } from '../schemas';
import { individual, person, teamEvent, wireEvent } from '../testing/portal';

describe('parseEvent', () => {
  it('reads an event as the server sends it', () => {
    const event = parseEvent(wireEvent({ id: 7, name: 'Beach football', type: 'Sport', location: 'Sample Beach' }));
    expect(event).toMatchObject({
      id: 7,
      name: 'Beach football',
      type: 'Sport',
      description: 'A friendly match on the sand.',
      location: 'Sample Beach',
      mode: 'individual',
      max_participants: 10,
      participants_count: 2,
      seats_left: 8,
      status: 'open',
      visibility: 'Public',
      team: null,
      joined: false,
      my_team_id: null,
      can: { join: true, leave: false, manage: false, broadcast: false, delete: false },
    });
    expect(event?.starts_at).toBe('2099-03-14T14:00:00+05:00');
    expect(event?.ends_at).toBe('2099-03-14T16:00:00+05:00');
    expect(event?.created_by?.name).toBe('Sample Person 1');
  });

  it('works out the places left from the counts when the server leaves them out', () => {
    const { seats_left: _left, ...wire } = wireEvent({ max_participants: 12, participants_count: 5 });
    expect(parseEvent(wire)?.seats_left).toBe(7);
    expect(parseEvent({ ...wire, max_participants: 3, participants_count: 9 })?.seats_left).toBe(0);
  });

  it('never lets a count go below zero or accepts a fraction', () => {
    const event = parseEvent(wireEvent({ participants_count: -4, max_participants: 2.5 }));
    expect(event?.participants_count).toBe(0);
    expect(event?.max_participants).toBe(0);
  });

  it('reads a status in any letter case, and an unknown status as closed (which hides every action)', () => {
    expect(normalizeStatus('Open')).toBe('open');
    expect(normalizeStatus(' OPEN ')).toBe('open');
    expect(normalizeStatus('Closed')).toBe('closed');
    expect(normalizeStatus('postponed')).toBe('closed');
    expect(normalizeStatus(undefined)).toBe('closed');
    expect(parseEvent(wireEvent({ status: 'Postponed' }))?.status).toBe('closed');
  });

  it('reads the mode: team only when the server says so', () => {
    expect(normalizeMode('team')).toBe('team');
    expect(normalizeMode('individual')).toBe('individual');
    expect(normalizeMode('league')).toBe('individual');
    expect(normalizeMode(undefined)).toBe('individual');
  });

  it('reads the team settings and turns an unknown join mode into "nobody can choose"', () => {
    const wire = teamEvent().event;
    expect(parseEvent(wire)?.team).toEqual({ count: 2, players_per_team: 3, join_mode: 'join_later' });
    expect(parseEvent({ ...wire, team: { count: 2, players_per_team: 3, join_mode: 'prefill' } })?.team?.join_mode).toBe('prefill');
    expect(parseEvent({ ...wire, team: { count: 2, players_per_team: 3, join_mode: 'mystery' } })?.team?.join_mode).toBe('prefill');
    expect(parseEvent({ ...wire, team: 'nonsense' })?.team).toBeNull();
  });

  it('reads a missing flag as "no" and a missing can as "nothing allowed"', () => {
    const { can: _can, joined: _joined, ...wire } = wireEvent({ joined: true });
    const event = parseEvent(wire);
    expect(event?.joined).toBe(false);
    expect(event?.can).toEqual({ join: false, leave: false, manage: false, broadcast: false, delete: false });
    expect(parseEvent({ ...wire, can: { join: true } })?.can).toEqual({ join: true, leave: false, manage: false, broadcast: false, delete: false });
  });

  it('keeps an unreadable date as null and an empty text as no value', () => {
    const event = parseEvent(wireEvent({ starts_at: null, ends_at: '  ', location: '  ', type: '', description: null }));
    expect(event).toMatchObject({ starts_at: null, ends_at: null, location: null, type: null, description: null });
  });

  it('keeps the share link only when it carries something', () => {
    expect(parseEvent(wireEvent({ public_url: 'https://example.test/e/1' }))?.public_url).toBe('https://example.test/e/1');
    expect(parseEvent(wireEvent({ public_url: '' }))?.public_url).toBeUndefined();
    expect(parseEvent(wireEvent())?.public_url).toBeUndefined();
  });

  it('refuses a row with no id or no name', () => {
    expect(parseEvent({ ...wireEvent(), id: 'abc' })).toBeNull();
    expect(parseEvent({ ...wireEvent(), id: 0 })).toBeNull();
    expect(parseEvent({ ...wireEvent(), name: '   ' })).toBeNull();
    expect(parseEvent(null)).toBeNull();
    expect(parseEvent('text')).toBeNull();
  });

  it('reads the person on the team as the signed-in person has it', () => {
    expect(parseEvent(wireEvent({ joined: true, my_team_id: 12 }))?.my_team_id).toBe(12);
    expect(parseEvent(wireEvent({ my_team_id: null }))?.my_team_id).toBeNull();
    expect(parseEvent({ ...wireEvent(), my_team_id: 'x' })?.my_team_id).toBeNull();
  });
});

describe('parseEvents', () => {
  it('leaves out a row it cannot read and keeps the rest in order', () => {
    const list = parseEvents([wireEvent({ id: 1 }), { id: 2 }, wireEvent({ id: 3 }), 'junk', null]);
    expect(list.map((event) => event.id)).toEqual([1, 3]);
  });

  it('answers an empty list for anything that is not a list', () => {
    expect(parseEvents(null)).toEqual([]);
    expect(parseEvents({ data: [] })).toEqual([]);
    expect(parseEvents('no')).toEqual([]);
  });
});

describe('parseTeam and parseTeams', () => {
  const wireTeam = {
    id: 11,
    number: 1,
    name: 'Team 1',
    leader: person(2),
    members: [
      { person: person(2), role: 'leader' },
      { person: person(3), role: 'member' },
    ],
    member_count: 2,
    capacity: 3,
    is_full: false,
  };

  it('reads a team with its leader and members', () => {
    const team = parseTeam(wireTeam);
    expect(team).toMatchObject({ id: 11, number: 1, name: 'Team 1', member_count: 2, capacity: 3, is_full: false });
    expect(team?.leader?.staff_id).toBe('TEST0702');
    expect(team?.members.map((member) => member.role)).toEqual(['leader', 'member']);
  });

  it('names a team that has no name "Team <number>", as the website does', () => {
    expect(parseTeam({ ...wireTeam, name: '', number: 4 })?.name).toBe('Team 4');
    expect(parseTeam({ ...wireTeam, name: '   ', number: 5 })?.name).toBe('Team 5');
  });

  it('counts the members and works out "full" when the server leaves them out', () => {
    const { member_count: _count, is_full: _full, ...bare } = wireTeam;
    expect(parseTeam(bare)).toMatchObject({ member_count: 2, is_full: false });
    expect(parseTeam({ ...bare, capacity: 2 })).toMatchObject({ member_count: 2, is_full: true });
    expect(parseTeam({ ...bare, capacity: 0 })?.is_full).toBe(false);
  });

  it('reads an unknown role as a member and drops a member with no staff ID', () => {
    const team = parseTeam({ ...wireTeam, members: [{ person: person(2), role: 'captain' }, { person: { ...person(3), staff_id: '' }, role: 'member' }, 'junk'] });
    expect(team?.members).toHaveLength(1);
    expect(team?.members[0].role).toBe('member');
  });

  it('has no leader when the server names none', () => {
    expect(parseTeam({ ...wireTeam, leader: null })?.leader).toBeNull();
  });

  it('leaves out a team it cannot read', () => {
    expect(parseTeams([wireTeam, { number: 2 }, null]).map((team) => team.id)).toEqual([11]);
    expect(parseTeams('no')).toEqual([]);
  });
});

describe('parseEventDetail', () => {
  it('has no teams and no activity for an event that sends none (the keys stay missing)', () => {
    const detail = parseEventDetail(wireEvent());
    expect(detail).not.toBeNull();
    expect('teams' in (detail ?? {})).toBe(false);
    expect('activity' in (detail ?? {})).toBe(false);
  });

  it('reads the teams of a team event', () => {
    const state = teamEvent();
    const wire = { ...state.event, teams: [{ id: 11, number: 1, name: 'Team 1', leader: person(2), members: [{ person: person(2), role: 'leader' }], member_count: 1, capacity: 3, is_full: false }] };
    const detail = parseEventDetail(wire);
    expect(detail?.teams).toHaveLength(1);
    expect(detail?.teams?.[0].name).toBe('Team 1');
  });

  it('keeps an empty activity list (the Admin sees "No activity yet") and drops a line with no words', () => {
    expect(parseEventDetail({ ...wireEvent(), activity: [] })?.activity).toEqual([]);
    const detail = parseEventDetail({
      ...wireEvent(),
      activity: [
        { at: '2099-03-01T10:00:00+05:00', at_label: 'Sun 1 Mar, 10:00', text: 'Sample Person 2 joined' },
        { at: null, at_label: null, text: '   ' },
      ],
    });
    expect(detail?.activity).toEqual([{ at: '2099-03-01T10:00:00+05:00', at_label: 'Sun 1 Mar, 10:00', text: 'Sample Person 2 joined' }]);
  });

  it('is null for an event it cannot read', () => {
    expect(parseEventDetail({ name: 'No id' })).toBeNull();
  });
});

describe('parseParticipants', () => {
  it('reads an individual event as a flat list with the join times', () => {
    const state = individual({}, [2, 3]);
    const answer = parseParticipants({
      mode: 'individual',
      participants: state.registrations.map((registration) => ({ person: registration.person, joined_at: registration.joined_at })),
      total: 2,
    });
    expect(answer.mode).toBe('individual');
    if (answer.mode !== 'individual') throw new Error('expected an individual answer');
    expect(answer.participants.map((entry) => entry.person.staff_id)).toEqual(['TEST0702', 'TEST0703']);
    expect(answer.participants[0].joined_at).toBe('2099-03-01T01:15:00+05:00');
    expect(answer.total).toBe(2);
  });

  it('reads a team event as its teams with their members', () => {
    const answer = parseParticipants({
      mode: 'team',
      teams: [{ id: 11, number: 1, name: 'Team 1', leader: person(2), members: [{ person: person(2), role: 'leader' }], member_count: 1, capacity: 3, is_full: false }],
      total: 1,
    });
    expect(answer.mode).toBe('team');
    if (answer.mode !== 'team') throw new Error('expected a team answer');
    expect(answer.teams[0].members).toHaveLength(1);
    expect(answer.total).toBe(1);
  });

  it('counts the people itself when the total is missing, and drops a person with no staff ID', () => {
    const answer = parseParticipants({
      mode: 'individual',
      participants: [{ person: person(2), joined_at: null }, { person: { ...person(3), staff_id: '' }, joined_at: null }],
    });
    expect(answer.total).toBe(1);
    if (answer.mode !== 'individual') throw new Error('expected an individual answer');
    expect(answer.participants).toHaveLength(1);
    expect(answer.participants[0].joined_at).toBeNull();
  });

  it('is an empty individual list for an answer that is nothing', () => {
    expect(parseParticipants(null)).toEqual({ mode: 'individual', participants: [], total: 0 });
  });
});
