/**
 * The rules of the team builder (EVT-10), as plain functions so the screen, the schema and the tests all say the same thing.
 *
 * A team event has `team_count` teams of `players_per_team` places each, and the event's places are that product (it is shown,
 * never typed). Each team has a name (the default is "Team N"), an optional leader, and, when the creator sets the teams
 * ("I will set the teams"), members. The same person is never on two teams, and a team never holds more people than it has
 * places: the leader takes one of them, as the server counts it, so a team with a leader has `players_per_team - 1` places for
 * members, and a team without one has all of them.
 *
 * Staff IDs are compared without regard to case, as the rest of the app does.
 */
import type { Person } from '@/features/workflow';

import type { TeamJoinMode } from '../types';
import type { TeamDraft } from './types';

export const TEAM_COUNT_MIN = 1;
export const TEAM_COUNT_MAX = 100;
export const PLAYERS_MIN = 1;
export const PLAYERS_MAX = 1000;
export const DEFAULT_TEAM_COUNT = 2;
export const DEFAULT_PLAYERS = 5;
/** The longest team name the server takes. */
export const TEAM_NAME_MAX = 255;

/** "Team 3": what a team is called until it is named. The server writes the same name for a team sent without one. */
export function defaultTeamName(number: number): string {
  return `Team ${number}`;
}

/** A team with the default name and nobody on it. `number` counts from 1. */
export function emptyTeam(number: number): TeamDraft {
  return { name: defaultTeamName(number), leader: null, members: [] };
}

/** The teams for a new number of teams: the first ones are kept as they are, new ones are empty, and the last ones go. */
export function resizeTeams(teams: readonly TeamDraft[], count: number): TeamDraft[] {
  const wanted = Math.max(0, Math.trunc(count));
  const kept = teams.slice(0, wanted);
  for (let number = kept.length + 1; number <= wanted; number += 1) kept.push(emptyTeam(number));
  return kept;
}

/** The places of the whole event: teams x players. */
export function totalPlaces(teamCount: number, playersPerTeam: number): number {
  return Math.max(0, Math.trunc(teamCount)) * Math.max(0, Math.trunc(playersPerTeam));
}

/** "4 teams x 5 players = 20 places". */
export function placesSentence(teamCount: number, playersPerTeam: number): string {
  const teams = teamCount === 1 ? '1 team' : `${teamCount} teams`;
  const players = playersPerTeam === 1 ? '1 player' : `${playersPerTeam} players`;
  const total = totalPlaces(teamCount, playersPerTeam);
  return `${teams} x ${players} = ${total} ${total === 1 ? 'place' : 'places'}`;
}

/** A staff ID as it is compared. */
export function staffKey(staffId: string): string {
  return staffId.trim().toLowerCase();
}

/** How many of a team's places are taken: the leader and the members. */
export function peopleOnTeam(team: Pick<TeamDraft, 'leader' | 'members'>): number {
  return (team.leader ? 1 : 0) + team.members.length;
}

/** How many members a team can hold: its places, less one for the leader when it has one. Never below zero. */
export function memberLimit(team: Pick<TeamDraft, 'leader'>, playersPerTeam: number): number {
  return Math.max(0, playersPerTeam - (team.leader ? 1 : 0));
}

/** True when the creator puts the members on the teams. In the other mode people choose, and the member lists are ignored. */
export function setsMembers(joinMode: TeamJoinMode): boolean {
  return joinMode === 'prefill';
}

/**
 * Everyone who is picked somewhere: all the leaders, and, when the creator sets the members, all the members. `except` leaves
 * one team's leader or members out (the people shown as chosen in the picker that is open).
 */
export function pickedStaffIds(
  teams: readonly TeamDraft[],
  joinMode: TeamJoinMode,
  except?: { team: number; slot: 'leader' | 'members' },
): string[] {
  const ids: string[] = [];
  teams.forEach((team, index) => {
    const skipLeader = except?.team === index && except.slot === 'leader';
    const skipMembers = except?.team === index && except.slot === 'members';
    if (team.leader && !skipLeader) ids.push(team.leader.staff_id);
    if (setsMembers(joinMode) && !skipMembers) for (const member of team.members) ids.push(member.staff_id);
  });
  return ids;
}

/** The people the leader picker of team `index` must not offer: everyone picked anywhere but as this team's leader. */
export function hiddenForLeader(teams: readonly TeamDraft[], index: number, joinMode: TeamJoinMode): string[] {
  return pickedStaffIds(teams, joinMode, { team: index, slot: 'leader' });
}

/** The people the members picker of team `index` must not offer: everyone picked anywhere but as one of this team's members. */
export function hiddenForMembers(teams: readonly TeamDraft[], index: number, joinMode: TeamJoinMode): string[] {
  return pickedStaffIds(teams, joinMode, { team: index, slot: 'members' });
}

/** Puts `people` on the team as its members, without anyone twice. */
export function withMembers(team: TeamDraft, people: readonly Person[]): TeamDraft {
  const seen = new Set<string>();
  const members: Person[] = [];
  for (const person of people) {
    const key = staffKey(person.staff_id);
    if (seen.has(key)) continue;
    seen.add(key);
    members.push(person);
  }
  return { ...team, members };
}

/** One thing wrong with the teams, with the team it belongs to (counting from 0) and the part of the team it is about. */
export interface TeamIssue {
  team: number;
  field: 'name' | 'leader' | 'members';
  message: string;
}

export const MESSAGE_ONE_TEAM = 'A person can only be on one team.';

function labelOf(team: TeamDraft, index: number): string {
  return team.name.trim() === '' ? defaultTeamName(index + 1) : team.name.trim();
}

/**
 * What is wrong with the teams as they stand: a name that is too long, a person on two teams, a team with more people than
 * places. Nothing is wrong with an empty team: the server makes it as it is. The leaders are checked before the members, as the
 * server does, so a person who is a leader and a member is told about the member row.
 */
export function teamIssues(teams: readonly TeamDraft[], playersPerTeam: number, joinMode: TeamJoinMode): TeamIssue[] {
  const issues: TeamIssue[] = [];
  const seen = new Set<string>();

  teams.forEach((team, index) => {
    if (team.name.trim().length > TEAM_NAME_MAX) {
      issues.push({ team: index, field: 'name', message: `Keep the team name to ${TEAM_NAME_MAX} characters.` });
    }
  });
  teams.forEach((team, index) => {
    if (!team.leader) return;
    const key = staffKey(team.leader.staff_id);
    if (seen.has(key)) issues.push({ team: index, field: 'leader', message: MESSAGE_ONE_TEAM });
    else seen.add(key);
  });
  if (setsMembers(joinMode)) {
    teams.forEach((team, index) => {
      let repeated = false;
      for (const member of team.members) {
        const key = staffKey(member.staff_id);
        if (seen.has(key)) repeated = true;
        else seen.add(key);
      }
      if (repeated) issues.push({ team: index, field: 'members', message: MESSAGE_ONE_TEAM });
      if (peopleOnTeam(team) > playersPerTeam) {
        const places = playersPerTeam === 1 ? '1 person' : `${playersPerTeam} people`;
        const included = team.leader ? ', the leader included' : '';
        issues.push({ team: index, field: 'members', message: `${labelOf(team, index)} can have at most ${places}${included}.` });
      }
    });
  }
  return issues;
}

/** The first thing wrong with one part of one team, or undefined. */
export function issueOf(issues: readonly TeamIssue[], team: number, field: TeamIssue['field']): string | undefined {
  return issues.find((issue) => issue.team === team && issue.field === field)?.message;
}
