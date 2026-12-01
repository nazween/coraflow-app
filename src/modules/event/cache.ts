/**
 * Changes to the cached events: the optimistic edit of a join, a leave or a team join that waits in the outbox, and putting
 * things back when the server refuses it.
 *
 * The cache holds the API envelope. A list is an infinite query (`{ pages: [{ data: EventItem[], meta }], pageParams }`), an
 * event's detail is `{ data: EventDetail, meta }`, its teams are `{ data: EventTeam[], meta }` and its participants are
 * `{ data: Participants, meta }`. Every function keeps those shapes and keeps a query's age, so a tap does not make a list look
 * freshly fetched. Part 2's lists (manage) live under the same root and hold the same rows, so they follow too. Nothing here
 * logs, and nothing keeps a name beyond the cache itself.
 */
import type { QueryClient } from '@tanstack/react-query';

import { nowMvt, toIso } from '@/features/datetime';
import type { Person } from '@/features/workflow';

import { isFull, isOver } from './format';
import { EVENT_LIST_ROOT, eventDetailKey, participantsKey, teamsKey } from './keys';
import type { EventCan, EventDetail, EventItem, EventTeam, Participants } from './types';

interface ListPage {
  data: EventItem[];
  meta?: Record<string, unknown>;
}
interface ListData {
  pages: ListPage[];
  pageParams?: unknown[];
}
interface DetailData {
  data: EventDetail;
  meta?: Record<string, unknown>;
}
interface TeamsData {
  data: EventTeam[];
  meta?: Record<string, unknown>;
}
interface ParticipantsData {
  data: Participants;
  meta?: Record<string, unknown>;
}

function isObject(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null;
}

function isListData(data: unknown): data is ListData {
  return isObject(data) && Array.isArray(data.pages);
}

function isDetailData(data: unknown): data is DetailData {
  return isObject(data) && isObject(data.data) && !Array.isArray(data.data);
}

function isTeamsData(data: unknown): data is TeamsData {
  return isObject(data) && Array.isArray(data.data);
}

function isParticipantsData(data: unknown): data is ParticipantsData {
  return isObject(data) && isObject(data.data) && (data.data.mode === 'individual' || data.data.mode === 'team');
}

/** Staff IDs are compared in lower case, as the rest of the app does. */
function sameStaff(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** The fields a join, a leave or a team join changes on the event itself. A refusal puts exactly these back. */
export interface EventNumbers {
  joined: boolean;
  participants_count: number;
  seats_left: number;
  my_team_id: number | null;
  can: EventCan;
}

/** Everything a write changes in the cache, as it was before: where a refusal puts it back. */
export interface EventSnapshot {
  numbers: EventNumbers;
  /** The detail's `teams`; `undefined` when the detail is not cached or has none. */
  detailTeams?: EventTeam[];
  /** The team cards query; `undefined` when it is not cached. */
  teamList?: EventTeam[];
  /** The participants query; `undefined` when it is not cached. */
  participants?: Participants;
}

// ---------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------

/** Applies `change` to every cached row with this id (every list, and the detail). Answers whether anything was found. */
function mapEvent(client: QueryClient, id: number, change: (event: EventItem) => EventItem): boolean {
  let found = false;
  for (const query of client.getQueryCache().findAll({ queryKey: [...EVENT_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    let touched = false;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data) || !page.data.some((row) => row.id === id)) return page;
      found = true;
      touched = true;
      return { ...page, data: page.data.map((row) => (row.id === id ? change(row) : row)) };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
  const detail = client.getQueryCache().find({ queryKey: [...eventDetailKey(id)], exact: true });
  const data = detail?.state.data;
  if (detail && isDetailData(data)) {
    found = true;
    client.setQueryData(detail.queryKey, { ...data, data: change(data.data) as EventDetail }, { updatedAt: detail.state.dataUpdatedAt });
  }
  return found;
}

/** The event as the cache shows it now (the detail first, then any list), or undefined when it is not cached. */
export function findEvent(client: QueryClient, id: number): EventItem | undefined {
  const detail = client.getQueryData(eventDetailKey(id));
  if (isDetailData(detail)) return detail.data;
  for (const [, data] of client.getQueriesData({ queryKey: [...EVENT_LIST_ROOT] })) {
    if (!isListData(data)) continue;
    for (const page of data.pages) {
      const row = Array.isArray(page?.data) ? page.data.find((candidate) => candidate.id === id) : undefined;
      if (row) return row;
    }
  }
  return undefined;
}

/** What a write is about to change, taken from the cache as it is now (nothing is cloned that is not changed later). */
export function snapshotOf(client: QueryClient, event: EventItem): EventSnapshot {
  const current = findEvent(client, event.id) ?? event;
  const detail = client.getQueryData(eventDetailKey(event.id));
  const teams = client.getQueryData(teamsKey(event.id));
  const participants = client.getQueryData(participantsKey(event.id));
  return {
    numbers: {
      joined: current.joined,
      participants_count: current.participants_count,
      seats_left: current.seats_left,
      my_team_id: current.my_team_id,
      can: { ...current.can },
    },
    detailTeams: isDetailData(detail) ? detail.data.teams : undefined,
    teamList: isTeamsData(teams) ? teams.data : undefined,
    participants: isParticipantsData(participants) ? participants.data : undefined,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The people: teams and participants
// ---------------------------------------------------------------------------------------------------------

function recount(team: EventTeam, members: EventTeam['members'], delta: number): EventTeam {
  const memberCount = Math.max(0, team.member_count + delta);
  return { ...team, members, member_count: memberCount, is_full: team.capacity > 0 && memberCount >= team.capacity };
}

function withoutPerson(team: EventTeam, staffId: string): EventTeam {
  const members = team.members.filter((member) => !sameStaff(member.person.staff_id, staffId));
  return members.length === team.members.length ? team : recount(team, members, members.length - team.members.length);
}

/** The teams with this person taken off whichever team holds them. */
function teamsWithout(teams: EventTeam[], staffId: string): EventTeam[] {
  return teams.map((team) => withoutPerson(team, staffId));
}

/** The teams with this person on the team `teamId` (and off any other). */
function teamsWithMember(teams: EventTeam[], teamId: number, person: Person): EventTeam[] {
  return teamsWithout(teams, person.staff_id).map((team) =>
    team.id === teamId ? recount(team, [...team.members, { person, role: 'member' as const }], 1) : team,
  );
}

/** Applies `change` to every cached copy of the teams of one event: the detail's, the team cards and the participants'. */
function mapTeams(client: QueryClient, id: number, change: (teams: EventTeam[]) => EventTeam[]): void {
  const detail = client.getQueryCache().find({ queryKey: [...eventDetailKey(id)], exact: true });
  const detailData = detail?.state.data;
  if (detail && isDetailData(detailData) && Array.isArray(detailData.data.teams)) {
    client.setQueryData(
      detail.queryKey,
      { ...detailData, data: { ...detailData.data, teams: change(detailData.data.teams) } },
      { updatedAt: detail.state.dataUpdatedAt },
    );
  }
  const list = client.getQueryCache().find({ queryKey: [...teamsKey(id)], exact: true });
  const listData = list?.state.data;
  if (list && isTeamsData(listData)) {
    client.setQueryData(list.queryKey, { ...listData, data: change(listData.data) }, { updatedAt: list.state.dataUpdatedAt });
  }
  const roster = client.getQueryCache().find({ queryKey: [...participantsKey(id)], exact: true });
  const rosterData = roster?.state.data;
  if (roster && isParticipantsData(rosterData) && rosterData.data.mode === 'team') {
    const teams = change(rosterData.data.teams);
    const delta = teams.reduce((sum, team) => sum + team.members.length, 0) - rosterData.data.teams.reduce((sum, team) => sum + team.members.length, 0);
    client.setQueryData(
      roster.queryKey,
      { ...rosterData, data: { ...rosterData.data, teams, total: Math.max(0, rosterData.data.total + delta) } },
      { updatedAt: roster.state.dataUpdatedAt },
    );
  }
}

/** Adds or takes off one person of the flat list of an individual event. */
function mapRoster(client: QueryClient, id: number, joined: boolean, person: Person): void {
  const roster = client.getQueryCache().find({ queryKey: [...participantsKey(id)], exact: true });
  const data = roster?.state.data;
  if (!roster || !isParticipantsData(data) || data.data.mode !== 'individual') return;
  const without = data.data.participants.filter((entry) => !sameStaff(entry.person.staff_id, person.staff_id));
  const participants = joined ? [...without, { person, joined_at: toIso(nowMvt()) }] : without;
  const total = Math.max(0, data.data.total + participants.length - data.data.participants.length);
  client.setQueryData(roster.queryKey, { ...data, data: { ...data.data, participants, total } }, { updatedAt: roster.state.dataUpdatedAt });
}

// ---------------------------------------------------------------------------------------------------------
// The optimistic changes
// ---------------------------------------------------------------------------------------------------------

/** The buttons of an event after the person joined or left it: Leave on the event; Join (or Choose a team) while one can be taken. */
function canAfter(event: EventItem, joined: boolean): EventCan {
  const joinable = event.status === 'open' && !isOver(event) && !isFull(event);
  const choosable = event.mode === 'team' ? event.team?.join_mode === 'join_later' : true;
  return { ...event.can, join: !joined && joinable && choosable, leave: joined };
}

/**
 * Shows the event as joined or left, at once: the person is counted or not, one place goes or comes back, and the buttons
 * follow. `person` is who joined or left: they are added to (or taken off) the participants list and the teams in the cache.
 * Joining a team event is `applyTeamJoin`; this one leaves a team event by taking the person off their team.
 */
export function applyMembership(client: QueryClient, id: number, joined: boolean, person: Person | null): void {
  mapEvent(client, id, (event) => {
    if (event.joined === joined) return event;
    const next: EventItem = {
      ...event,
      joined,
      participants_count: Math.max(0, event.participants_count + (joined ? 1 : -1)),
      seats_left: Math.max(0, event.seats_left + (joined ? -1 : 1)),
      my_team_id: joined ? event.my_team_id : null,
    };
    next.can = canAfter(next, joined);
    return next;
  });
  if (!person) return;
  const event = findEvent(client, id);
  if (event?.mode === 'team') {
    if (!joined) mapTeams(client, id, (teams) => teamsWithout(teams, person.staff_id));
  } else {
    mapRoster(client, id, joined, person);
  }
}

/** Shows the event as joined through the team `teamId`: the person is on that team's card and in the count. */
export function applyTeamJoin(client: QueryClient, id: number, teamId: number, person: Person | null): void {
  // A person who is on the event already stays where they are: the server does nothing for a second join either.
  if (findEvent(client, id)?.joined) return;
  mapEvent(client, id, (event) => {
    if (event.joined) return event;
    const next: EventItem = {
      ...event,
      joined: true,
      my_team_id: teamId,
      participants_count: event.participants_count + 1,
      seats_left: Math.max(0, event.seats_left - 1),
    };
    next.can = canAfter(next, true);
    return next;
  });
  if (person) mapTeams(client, id, (teams) => teamsWithMember(teams, teamId, person));
}

/** Puts what a write changed back, exactly as it was. */
export function restoreSnapshot(client: QueryClient, id: number, snapshot: EventSnapshot): void {
  const { numbers } = snapshot;
  mapEvent(client, id, (event) => ({
    ...event,
    joined: numbers.joined,
    participants_count: numbers.participants_count,
    seats_left: numbers.seats_left,
    my_team_id: numbers.my_team_id,
    can: numbers.can,
  }));
  const detail = client.getQueryCache().find({ queryKey: [...eventDetailKey(id)], exact: true });
  const detailData = detail?.state.data;
  if (detail && isDetailData(detailData) && snapshot.detailTeams !== undefined) {
    client.setQueryData(detail.queryKey, { ...detailData, data: { ...detailData.data, teams: snapshot.detailTeams } }, { updatedAt: detail.state.dataUpdatedAt });
  }
  const list = client.getQueryCache().find({ queryKey: [...teamsKey(id)], exact: true });
  const listData = list?.state.data;
  if (list && isTeamsData(listData) && snapshot.teamList !== undefined) {
    client.setQueryData(list.queryKey, { ...listData, data: snapshot.teamList }, { updatedAt: list.state.dataUpdatedAt });
  }
  const roster = client.getQueryCache().find({ queryKey: [...participantsKey(id)], exact: true });
  const rosterData = roster?.state.data;
  if (roster && isParticipantsData(rosterData) && snapshot.participants !== undefined) {
    client.setQueryData(roster.queryKey, { ...rosterData, data: snapshot.participants }, { updatedAt: roster.state.dataUpdatedAt });
  }
}

// ---------------------------------------------------------------------------------------------------------
// What the server answered
// ---------------------------------------------------------------------------------------------------------

/**
 * Writes the event the server answered over its row in every list and into its detail. The teams and the activity of the
 * detail are kept: the answer of a join is the event without them, and the detail is asked again right after.
 */
export function putEvent(client: QueryClient, event: EventItem): void {
  // A manager's link is sent only in some answers: an answer without one leaves the one we had.
  mapEvent(client, event.id, (current) => ({ ...current, ...event }));
}

/** Writes an answer that carries the teams (a team join) over the detail and the team cards. */
export function putDetail(client: QueryClient, detail: EventDetail): void {
  putEvent(client, detail);
  if (!Array.isArray(detail.teams)) return;
  const teams = detail.teams;
  const cached = client.getQueryCache().find({ queryKey: [...eventDetailKey(detail.id)], exact: true });
  const cachedData = cached?.state.data;
  if (cached && isDetailData(cachedData)) {
    client.setQueryData(cached.queryKey, { ...cachedData, data: { ...cachedData.data, teams } }, { updatedAt: cached.state.dataUpdatedAt });
  }
  const list = client.getQueryCache().find({ queryKey: [...teamsKey(detail.id)], exact: true });
  const listData = list?.state.data;
  if (list && isTeamsData(listData)) client.setQueryData(list.queryKey, { ...listData, data: teams }, { updatedAt: list.state.dataUpdatedAt });
}
