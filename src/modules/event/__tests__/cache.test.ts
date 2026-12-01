/**
 * The optimistic edits of the cache (EVT-03 to EVT-06): what a join, a leave and a team join change in every cached list, in the
 * detail, in the team cards and in the participants, and that a refusal puts all of it back exactly.
 */
import type { QueryClient } from '@tanstack/react-query';

import { createTestQueryClient } from '@/testing';

import { applyMembership, applyTeamJoin, findEvent, putDetail, putEvent, restoreSnapshot, snapshotOf } from '../cache';
import { eventDetailKey, eventListKey, participantsKey, teamsKey } from '../keys';
import { parseEvent, parseEventDetail, parseParticipants, parseTeams } from '../schemas';
import { EMPLOYEE, PAST_END, PAST_START, individual, person, teamEvent, wireEvent, type PortalEvent } from '../testing/portal';

const ME = { id: EMPLOYEE.id, staff_id: EMPLOYEE.staff_id, name: EMPLOYEE.name, department: EMPLOYEE.department, position: EMPLOYEE.position, avatar_url: null };

interface Wire {
  event: ReturnType<typeof wireEvent>;
}

function teamsOf(state: PortalEvent) {
  return state.teams.map((team) => {
    const members = state.registrations.filter((r) => r.team_id === team.id).map((r) => ({ person: r.person, role: r.role }));
    return { ...team, leader: members.find((m) => m.role === 'leader')?.person ?? null, members, member_count: members.length, capacity: 3, is_full: members.length >= 3 };
  });
}

/** An individual event cached as a row of the upcoming list, a row of another list, the detail and the participants. */
function cachedIndividual(overrides = {}, people: number[] = [2, 3]): { client: QueryClient; state: PortalEvent & Wire } {
  const client = createTestQueryClient();
  const state = individual({ id: 1, max_participants: 10, ...overrides }, people);
  const event = parseEvent(state.event)!;
  const detail = parseEventDetail(state.event)!;
  client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [event], meta: {} }], pageParams: [undefined] });
  client.setQueryData(eventListKey('manage'), { pages: [{ data: [event], meta: {} }, { data: [], meta: {} }], pageParams: [undefined, 'c'] });
  client.setQueryData(eventDetailKey(1), { data: detail, meta: {} });
  client.setQueryData(participantsKey(1), {
    data: parseParticipants({
      mode: 'individual',
      participants: state.registrations.map((r) => ({ person: r.person, joined_at: r.joined_at })),
      total: state.registrations.length,
    }),
    meta: {},
  });
  return { client, state };
}

function cachedTeam(overrides = {}, members: number[][] = [[2, 3], [4]]): { client: QueryClient; state: PortalEvent } {
  const client = createTestQueryClient();
  const state = teamEvent({ id: 1, ...overrides }, { members }, 3);
  const teams = parseTeams(teamsOf(state));
  const event = parseEvent(state.event)!;
  client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [event], meta: {} }], pageParams: [undefined] });
  client.setQueryData(eventDetailKey(1), { data: { ...event, teams }, meta: {} });
  client.setQueryData(teamsKey(1), { data: teams, meta: {} });
  client.setQueryData(participantsKey(1), { data: { mode: 'team', teams, total: state.registrations.length }, meta: {} });
  return { client, state };
}

const row = (client: QueryClient, scope: 'upcoming' | 'manage' = 'upcoming') =>
  (client.getQueryData(eventListKey(scope)) as { pages: { data: ReturnType<typeof parseEvent>[] }[] }).pages[0].data[0]!;
const detail = (client: QueryClient) => (client.getQueryData(eventDetailKey(1)) as { data: NonNullable<ReturnType<typeof parseEventDetail>> }).data;
const roster = (client: QueryClient) => (client.getQueryData(participantsKey(1)) as { data: ReturnType<typeof parseParticipants> }).data;
const teamList = (client: QueryClient) => (client.getQueryData(teamsKey(1)) as { data: ReturnType<typeof parseTeams> }).data;

describe('joining an individual event', () => {
  it('counts the person and takes one place, in every list and in the detail', () => {
    const { client } = cachedIndividual();
    applyMembership(client, 1, true, ME);

    for (const entry of [row(client), row(client, 'manage'), detail(client)]) {
      expect(entry).toMatchObject({ joined: true, participants_count: 3, seats_left: 7 });
      expect(entry.can).toMatchObject({ join: false, leave: true });
    }
  });

  it('puts the person last on the participants, with the time, and counts them', () => {
    const { client } = cachedIndividual();
    applyMembership(client, 1, true, ME);
    const answer = roster(client);
    expect(answer.mode).toBe('individual');
    if (answer.mode !== 'individual') return;
    expect(answer.participants.map((entry) => entry.person.staff_id)).toEqual(['TEST0702', 'TEST0703', 'TEST0004']);
    expect(answer.participants[2].joined_at).toMatch(/\+05:00$/);
    expect(answer.total).toBe(3);
  });

  it('does nothing twice: a second join of the same person changes no number', () => {
    const { client } = cachedIndividual();
    applyMembership(client, 1, true, ME);
    applyMembership(client, 1, true, ME);
    expect(row(client)).toMatchObject({ participants_count: 3, seats_left: 7 });
    const answer = roster(client);
    expect(answer.mode === 'individual' && answer.participants.filter((entry) => entry.person.staff_id === 'TEST0004')).toHaveLength(1);
    expect(answer.total).toBe(3);
  });

  it('takes the last place and leaves no Join', () => {
    const { client } = cachedIndividual({ max_participants: 3 });
    applyMembership(client, 1, true, ME);
    expect(row(client)).toMatchObject({ seats_left: 0, participants_count: 3 });
    expect(row(client).can.join).toBe(false);
  });

  it('never takes a place below zero', () => {
    const { client } = cachedIndividual({ max_participants: 2 });
    applyMembership(client, 1, true, ME);
    expect(row(client).seats_left).toBe(0);
  });

  it('keeps the age of every query, so a tap does not make a list look freshly fetched', () => {
    const { client } = cachedIndividual();
    const before = client.getQueryState(eventListKey('upcoming'))!.dataUpdatedAt;
    applyMembership(client, 1, true, ME);
    expect(client.getQueryState(eventListKey('upcoming'))!.dataUpdatedAt).toBe(before);
  });

  it('does not throw for an event that is cached nowhere', () => {
    const client = createTestQueryClient();
    expect(() => applyMembership(client, 99, true, ME)).not.toThrow();
    expect(() => applyTeamJoin(client, 99, 11, ME)).not.toThrow();
    expect(findEvent(client, 99)).toBeUndefined();
  });

  it('leaves the other events of the list alone', () => {
    const client = createTestQueryClient();
    const one = parseEvent(wireEvent({ id: 1 }))!;
    const two = parseEvent(wireEvent({ id: 2 }))!;
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [one, two], meta: {} }], pageParams: [undefined] });
    applyMembership(client, 2, true, ME);
    const [first, second] = (client.getQueryData(eventListKey('upcoming')) as { pages: { data: typeof one[] }[] }).pages[0].data;
    expect(first.joined).toBe(false);
    expect(second.joined).toBe(true);
  });
});

describe('leaving an individual event', () => {
  it('counts the person out, gives the place back and brings Join back', () => {
    const client = createTestQueryClient();
    const state = individual({ id: 1, max_participants: 10 }, [2, EMPLOYEE]);
    const joined = { ...parseEvent({ ...state.event, joined: true })!, can: { join: false, leave: true, manage: false, broadcast: false, delete: false } };
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [joined], meta: {} }], pageParams: [undefined] });
    client.setQueryData(eventDetailKey(1), { data: joined, meta: {} });
    client.setQueryData(participantsKey(1), {
      data: parseParticipants({ mode: 'individual', participants: state.registrations.map((r) => ({ person: r.person, joined_at: r.joined_at })), total: 2 }),
      meta: {},
    });

    applyMembership(client, 1, false, ME);

    expect(row(client)).toMatchObject({ joined: false, participants_count: 1, seats_left: 9 });
    expect(row(client).can).toMatchObject({ join: true, leave: false });
    const answer = roster(client);
    expect(answer.mode === 'individual' && answer.participants.map((entry) => entry.person.staff_id)).toEqual(['TEST0702']);
    expect(answer.total).toBe(1);
  });

  it('does not bring Join back on an event that is over, or closed', () => {
    for (const change of [{ starts_at: PAST_START, ends_at: PAST_END }, { status: 'closed' }]) {
      const client = createTestQueryClient();
      const joined = { ...parseEvent(wireEvent({ id: 1, joined: true, ...change }))!, can: { join: false, leave: true, manage: false, broadcast: false, delete: false } };
      client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [joined], meta: {} }], pageParams: [undefined] });
      applyMembership(client, 1, false, ME);
      expect(row(client).can).toMatchObject({ join: false, leave: false });
    }
  });
});

describe('a team event', () => {
  it('takes the person off their team when they leave, and clears their team', () => {
    const client = createTestQueryClient();
    const state = teamEvent({ id: 1 }, { members: [[2, 3], [4, EMPLOYEE]] }, 3);
    const teams = parseTeams(teamsOf(state));
    const joined = { ...parseEvent({ ...state.event, joined: true, my_team_id: 12 })!, can: { join: false, leave: true, manage: false, broadcast: false, delete: false } };
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [joined], meta: {} }], pageParams: [undefined] });
    client.setQueryData(eventDetailKey(1), { data: { ...joined, teams }, meta: {} });
    client.setQueryData(teamsKey(1), { data: teams, meta: {} });
    client.setQueryData(participantsKey(1), { data: { mode: 'team', teams, total: 4 }, meta: {} });

    applyMembership(client, 1, false, ME);

    expect(row(client)).toMatchObject({ joined: false, my_team_id: null, participants_count: 3 });
    // A team event can be chosen again while the teams are chosen by the people.
    expect(row(client).can.join).toBe(true);
    const second = teamList(client).find((team) => team.id === 12)!;
    expect(second.members.map((m) => m.person.staff_id)).toEqual(['TEST0704']);
    expect(second.member_count).toBe(1);
    expect(second.is_full).toBe(false);
    expect(detail(client).teams?.find((team) => team.id === 12)?.member_count).toBe(1);
    const answer = roster(client);
    expect(answer.mode === 'team' && answer.teams.find((team) => team.id === 12)?.member_count).toBe(1);
    expect(answer.total).toBe(3);
  });

  it('does not bring "Choose a team" back when HR filled the teams in', () => {
    const client = createTestQueryClient();
    const state = teamEvent({ id: 1 }, { members: [[2, EMPLOYEE]] }, 3);
    state.event.team = { count: 1, players_per_team: 3, join_mode: 'prefill' };
    const joined = { ...parseEvent({ ...state.event, joined: true, my_team_id: 11 })!, can: { join: false, leave: true, manage: false, broadcast: false, delete: false } };
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [joined], meta: {} }], pageParams: [undefined] });
    applyMembership(client, 1, false, ME);
    expect(row(client).can.join).toBe(false);
  });

  it('puts the person on the team they chose, counts them and fills the team up', () => {
    const { client } = cachedTeam({}, [[2, 3], [4]]);
    applyTeamJoin(client, 1, 12, ME);

    expect(row(client)).toMatchObject({ joined: true, my_team_id: 12, participants_count: 4 });
    expect(row(client).can).toMatchObject({ join: false, leave: true });
    const chosen = teamList(client).find((team) => team.id === 12)!;
    expect(chosen.members.map((m) => `${m.person.staff_id}:${m.role}`)).toEqual(['TEST0704:leader', 'TEST0004:member']);
    expect(chosen.member_count).toBe(2);
    expect(chosen.is_full).toBe(false);
    expect(teamList(client).find((team) => team.id === 11)!.member_count).toBe(2);
    expect(detail(client).teams?.find((team) => team.id === 12)?.member_count).toBe(2);
    const answer = roster(client);
    expect(answer.total).toBe(4);
  });

  it('marks the team full when the person took its last place', () => {
    const { client } = cachedTeam({}, [[2, 3], [4]]);
    applyTeamJoin(client, 1, 11, ME);
    expect(teamList(client).find((team) => team.id === 11)).toMatchObject({ member_count: 3, is_full: true });
  });

  it('does nothing twice: a person who is already on the event is not added again', () => {
    const { client } = cachedTeam({}, [[2, 3], [4]]);
    applyTeamJoin(client, 1, 12, ME);
    applyTeamJoin(client, 1, 11, ME);
    expect(row(client)).toMatchObject({ my_team_id: 12, participants_count: 4 });
    expect(teamList(client).find((team) => team.id === 11)!.member_count).toBe(2);
  });
});

describe('putting things back', () => {
  it('restores an individual event exactly as it was, after a join', () => {
    const { client, state } = cachedIndividual();
    const before = snapshotOf(client, parseEvent(state.event)!);
    const rowBefore = JSON.stringify(row(client));
    const detailBefore = JSON.stringify(detail(client));
    const rosterBefore = JSON.stringify(roster(client));

    applyMembership(client, 1, true, ME);
    expect(JSON.stringify(row(client))).not.toBe(rowBefore);
    restoreSnapshot(client, 1, before);

    expect(JSON.stringify(row(client))).toBe(rowBefore);
    expect(JSON.stringify(row(client, 'manage'))).toBe(rowBefore);
    expect(JSON.stringify(detail(client))).toBe(detailBefore);
    expect(JSON.stringify(roster(client))).toBe(rosterBefore);
  });

  it('restores a team event exactly as it was, after choosing a team', () => {
    const { client, state } = cachedTeam();
    const before = snapshotOf(client, parseEvent(state.event)!);
    const rowBefore = JSON.stringify(row(client));
    const detailBefore = JSON.stringify(detail(client));
    const teamsBefore = JSON.stringify(teamList(client));
    const rosterBefore = JSON.stringify(roster(client));

    applyTeamJoin(client, 1, 12, ME);
    restoreSnapshot(client, 1, before);

    expect(JSON.stringify(row(client))).toBe(rowBefore);
    expect(JSON.stringify(detail(client))).toBe(detailBefore);
    expect(JSON.stringify(teamList(client))).toBe(teamsBefore);
    expect(JSON.stringify(roster(client))).toBe(rosterBefore);
  });

  it('takes the snapshot from what is cached now, not from what the caller holds', () => {
    const { client, state } = cachedIndividual();
    applyMembership(client, 1, true, ME);
    // The caller still holds the old row; the cache already says "joined".
    const stale = parseEvent(state.event)!;
    expect(snapshotOf(client, stale).numbers).toMatchObject({ joined: true, participants_count: 3, seats_left: 7 });
  });

  it('uses the row it was given when nothing is cached', () => {
    const client = createTestQueryClient();
    const given = parseEvent(wireEvent({ id: 4, participants_count: 6 }))!;
    const snapshot = snapshotOf(client, given);
    expect(snapshot.numbers).toMatchObject({ joined: false, participants_count: 6, seats_left: 4 });
    expect(snapshot.detailTeams).toBeUndefined();
    expect(snapshot.teamList).toBeUndefined();
    expect(snapshot.participants).toBeUndefined();
  });
});

describe('what the server answered', () => {
  it('replaces the numbers of the row and the detail, and keeps the detail\'s teams and activity', () => {
    const { client } = cachedTeam();
    const withActivity = { ...detail(client), activity: [{ at: null, at_label: 'Sat 14 Mar', text: 'Someone joined' }] };
    client.setQueryData(eventDetailKey(1), { data: withActivity, meta: {} });

    putEvent(client, parseEvent({ ...wireEvent({ id: 1, mode: 'team', participants_count: 9, max_participants: 12 }), joined: true })!);

    expect(row(client)).toMatchObject({ participants_count: 9, max_participants: 12, joined: true });
    expect(detail(client).participants_count).toBe(9);
    expect(detail(client).teams).toHaveLength(2);
    expect(detail(client).activity).toHaveLength(1);
  });

  it('keeps the share link the row had when the answer carries none', () => {
    const client = createTestQueryClient();
    const mine = parseEvent(wireEvent({ id: 1, public_url: 'https://example.test/e/1' }))!;
    client.setQueryData(eventListKey('manage'), { pages: [{ data: [mine], meta: {} }], pageParams: [undefined] });
    putEvent(client, parseEvent(wireEvent({ id: 1, participants_count: 5 }))!);
    expect(row(client, 'manage').public_url).toBe('https://example.test/e/1');
    expect(row(client, 'manage').participants_count).toBe(5);
  });

  it('replaces the team cards and the detail\'s teams with the ones of a team join answer', () => {
    const { client } = cachedTeam();
    const answer = parseEventDetail({
      ...wireEvent({ id: 1, mode: 'team', joined: true, my_team_id: 12 }),
      teams: [
        { id: 11, number: 1, name: 'Team 1', leader: person(2), members: [{ person: person(2), role: 'leader' }], member_count: 1, capacity: 3, is_full: false },
        { id: 12, number: 2, name: 'Team 2', leader: person(4), members: [{ person: person(4), role: 'leader' }, { person: EMPLOYEE, role: 'member' }], member_count: 2, capacity: 3, is_full: false },
      ],
    })!;
    putDetail(client, answer);

    expect(row(client)).toMatchObject({ joined: true, my_team_id: 12 });
    expect(teamList(client).map((team) => team.member_count)).toEqual([1, 2]);
    expect(detail(client).teams?.map((team) => team.member_count)).toEqual([1, 2]);
  });

  it('is happy with an answer that has no teams', () => {
    const { client } = cachedTeam();
    putDetail(client, parseEventDetail(wireEvent({ id: 1, mode: 'team', participants_count: 7 }))!);
    expect(row(client).participants_count).toBe(7);
    expect(detail(client).teams).toHaveLength(2);
  });

  it('finds an event in the detail first, then in a list', () => {
    const client = createTestQueryClient();
    const listed = parseEvent(wireEvent({ id: 3, name: 'From the list' }))!;
    client.setQueryData(eventListKey('upcoming'), { pages: [{ data: [listed], meta: {} }], pageParams: [undefined] });
    expect(findEvent(client, 3)?.name).toBe('From the list');
    client.setQueryData(eventDetailKey(3), { data: { ...listed, name: 'From the detail' }, meta: {} });
    expect(findEvent(client, 3)?.name).toBe('From the detail');
  });
});
