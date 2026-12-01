import type { Person } from '@/features/workflow';

import {
  DEFAULT_PLAYERS,
  DEFAULT_TEAM_COUNT,
  defaultTeamName,
  emptyTeam,
  hiddenForLeader,
  hiddenForMembers,
  issueOf,
  memberLimit,
  peopleOnTeam,
  pickedStaffIds,
  placesSentence,
  resizeTeams,
  setsMembers,
  teamIssues,
  totalPlaces,
  withMembers,
} from '../teamPlan';
import type { TeamDraft } from '../types';

const p = (n: number): Person => ({ id: 800 + n, staff_id: `TEST08${String(n).padStart(2, '0')}`, name: `Sample Person ${n}` });
const team = (name: string, leader: Person | null, members: Person[] = []): TeamDraft => ({ name, leader, members });

describe('the places of a team event', () => {
  it('is teams x players, and says so in words', () => {
    expect(totalPlaces(4, 5)).toBe(20);
    expect(totalPlaces(1, 1)).toBe(1);
    expect(totalPlaces(0, 5)).toBe(0);
    expect(placesSentence(4, 5)).toBe('4 teams x 5 players = 20 places');
    expect(placesSentence(1, 1)).toBe('1 team x 1 player = 1 place');
  });

  it('starts from two teams of five', () => {
    expect(DEFAULT_TEAM_COUNT).toBe(2);
    expect(DEFAULT_PLAYERS).toBe(5);
  });
});

describe('the teams of the builder', () => {
  it('names a team "Team N" until it is named', () => {
    expect(defaultTeamName(3)).toBe('Team 3');
    expect(emptyTeam(2)).toEqual({ name: 'Team 2', leader: null, members: [] });
  });

  it('keeps the first teams as they are when there are more, with empty ones after them', () => {
    const first = team('Reds', p(1), [p(2)]);
    const grown = resizeTeams([first, team('Team 2', null)], 4);
    expect(grown).toHaveLength(4);
    expect(grown[0]).toBe(first);
    expect(grown[2]).toEqual({ name: 'Team 3', leader: null, members: [] });
    expect(grown[3].name).toBe('Team 4');
  });

  it('drops the last teams when there are fewer', () => {
    const shrunk = resizeTeams([team('A', null), team('B', null), team('C', null)], 2);
    expect(shrunk.map((item) => item.name)).toEqual(['A', 'B']);
  });
});

describe('how many members a team holds', () => {
  it('has all its places for members when it has no leader', () => {
    expect(memberLimit(team('A', null), 5)).toBe(5);
  });

  it('gives the leader one of the places, as the server counts them', () => {
    expect(memberLimit(team('A', p(1)), 5)).toBe(4);
    expect(memberLimit(team('A', p(1)), 1)).toBe(0);
  });

  it('counts the leader and the members together', () => {
    expect(peopleOnTeam(team('A', p(1), [p(2), p(3)]))).toBe(3);
    expect(peopleOnTeam(team('A', null, [p(2)]))).toBe(1);
  });

  it('puts the members on a team without anybody twice', () => {
    const next = withMembers(team('A', null), [p(2), p(3), p(2)]);
    expect(next.members.map((member) => member.staff_id)).toEqual(['TEST0802', 'TEST0803']);
  });
});

describe('who the pickers offer', () => {
  const teams = [team('A', p(1), [p(2), p(3)]), team('B', p(4), [p(5)])];

  it('lists everybody who is picked anywhere when the creator sets the members', () => {
    expect(pickedStaffIds(teams, 'prefill').sort()).toEqual(['TEST0801', 'TEST0802', 'TEST0803', 'TEST0804', 'TEST0805']);
  });

  it('lists only the leaders when people choose their team: members are not kept then', () => {
    expect(pickedStaffIds(teams, 'join_later').sort()).toEqual(['TEST0801', 'TEST0804']);
    expect(setsMembers('prefill')).toBe(true);
    expect(setsMembers('join_later')).toBe(false);
  });

  it('hides everybody but the team\'s own leader from the leader picker', () => {
    const hidden = hiddenForLeader(teams, 0, 'prefill');
    expect(hidden).not.toContain('TEST0801');
    expect(hidden).toEqual(expect.arrayContaining(['TEST0802', 'TEST0803', 'TEST0804', 'TEST0805']));
  });

  it('hides everybody but the team\'s own members from the members picker, so they can be unticked', () => {
    const hidden = hiddenForMembers(teams, 0, 'prefill');
    expect(hidden).not.toContain('TEST0802');
    expect(hidden).not.toContain('TEST0803');
    expect(hidden).toEqual(expect.arrayContaining(['TEST0801', 'TEST0804', 'TEST0805']));
  });
});

describe('what is wrong with the teams', () => {
  it('finds nothing wrong with empty teams, or with teams that fit', () => {
    expect(teamIssues([team('A', null), team('B', null)], 3, 'prefill')).toEqual([]);
    expect(teamIssues([team('A', p(1), [p(2), p(3)]), team('B', p(4), [p(5)])], 3, 'prefill')).toEqual([]);
  });

  it('refuses a person on two teams: a leader twice, a member twice, or a leader who is also a member', () => {
    const leaderTwice = teamIssues([team('A', p(1)), team('B', p(1))], 3, 'join_later');
    expect(leaderTwice).toEqual([{ team: 1, field: 'leader', message: 'A person can only be on one team.' }]);

    const memberTwice = teamIssues([team('A', null, [p(2)]), team('B', null, [p(2)])], 3, 'prefill');
    expect(issueOf(memberTwice, 1, 'members')).toBe('A person can only be on one team.');

    const leaderAndMember = teamIssues([team('A', p(1)), team('B', null, [p(1)])], 3, 'prefill');
    expect(issueOf(leaderAndMember, 1, 'members')).toBe('A person can only be on one team.');
  });

  it('refuses more people on a team than it has places, the leader included', () => {
    const issues = teamIssues([team('Reds', p(1), [p(2), p(3), p(4)])], 3, 'prefill');
    expect(issues).toEqual([{ team: 0, field: 'members', message: 'Reds can have at most 3 people, the leader included.' }]);
  });

  it('does not mention a leader when the team has none, and names an unnamed team by its number', () => {
    const issues = teamIssues([team('', null, [p(2), p(3)])], 1, 'prefill');
    expect(issues[0].message).toBe('Team 1 can have at most 1 person.');
  });

  it('ignores the members when people choose their team', () => {
    expect(teamIssues([team('A', null, [p(2), p(3), p(4)])], 1, 'join_later')).toEqual([]);
  });

  it('refuses a name longer than the server takes', () => {
    const issues = teamIssues([team('x'.repeat(256), null)], 3, 'join_later');
    expect(issueOf(issues, 0, 'name')).toBe('Keep the team name to 255 characters.');
  });

  it('compares staff IDs without regard to case', () => {
    const shout = { ...p(1), staff_id: 'test0801' };
    expect(teamIssues([team('A', p(1)), team('B', shout)], 3, 'join_later')).toHaveLength(1);
  });
});
