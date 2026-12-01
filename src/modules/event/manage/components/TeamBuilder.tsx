import React, { useState } from 'react';
import { View } from 'react-native';

import { StaffPicker, type Person, type StaffSearch } from '@/features/workflow';
import { useTheme, type SheetProps } from '@/ui';

import type { TeamJoinMode } from '../../types';
import {
  defaultTeamName,
  hiddenForLeader,
  hiddenForMembers,
  issueOf,
  memberLimit,
  setsMembers,
  teamIssues,
  withMembers,
} from '../teamPlan';
import type { TeamDraft } from '../types';
import { TeamEditor } from './TeamEditor';

type OpenerRef = NonNullable<SheetProps['opener']>;

export interface TeamBuilderProps {
  teams: readonly TeamDraft[];
  onChange: (teams: TeamDraft[]) => void;
  /** How many people a team holds. */
  playersPerTeam: number;
  joinMode: TeamJoinMode;
  /** Looks staff up (`GET /events/staff-search`). */
  search: StaffSearch;
  testID?: string;
}

/** Which picker is open, for which team, and the row that opened it. */
interface Picking {
  team: number;
  slot: 'leader' | 'members';
  opener: OpenerRef;
}

/**
 * The team builder (EVT-10): one editor for each team, and one people picker that opens for whichever leader or member list was
 * tapped. The picker does not offer anybody who is already picked somewhere else, so the same person cannot be on two teams, and a
 * member picker holds at most as many people as the team has places (less one for its leader). What is still wrong (a team with too
 * many people) is said under the team, and the form will not send until it is fixed.
 */
export function TeamBuilder({ teams, onChange, playersPerTeam, joinMode, search, testID = 'event-team-builder' }: TeamBuilderProps) {
  const { space } = useTheme();
  const [picking, setPicking] = useState<Picking | null>(null);
  const issues = teamIssues(teams, playersPerTeam, joinMode);
  const sets = setsMembers(joinMode);

  const update = (index: number, change: (team: TeamDraft) => TeamDraft) => {
    onChange(teams.map((team, position) => (position === index ? change(team) : team)));
  };

  const current = picking === null ? undefined : teams[picking.team];
  const label = picking === null || !current ? '' : current.name.trim() || defaultTeamName(picking.team + 1);

  return (
    <View testID={testID} style={{ gap: space.md }}>
      {teams.map((team, index) => (
        <TeamEditor
          key={index}
          index={index}
          team={team}
          playersPerTeam={playersPerTeam}
          setsMembers={sets}
          errors={{
            name: issueOf(issues, index, 'name'),
            leader: issueOf(issues, index, 'leader'),
            members: issueOf(issues, index, 'members'),
          }}
          onRename={(name) => update(index, (item) => ({ ...item, name }))}
          onPickLeader={(opener) => setPicking({ team: index, slot: 'leader', opener })}
          onClearLeader={() => update(index, (item) => ({ ...item, leader: null }))}
          onPickMembers={(opener) => setPicking({ team: index, slot: 'members', opener })}
          onRemoveMember={(person: Person) =>
            update(index, (item) => ({ ...item, members: item.members.filter((member) => member.staff_id !== person.staff_id) }))
          }
        />
      ))}

      <StaffPicker
        testID="event-leader-picker"
        visible={picking?.slot === 'leader'}
        mode="single"
        title={`Leader of ${label}`}
        subtitle="Staff who are already on a team are not shown."
        search={search}
        selected={current?.leader ? [current.leader] : []}
        excludeStaffIds={picking ? hiddenForLeader(teams, picking.team, joinMode) : []}
        opener={picking?.opener}
        onPick={(person) => {
          if (picking) update(picking.team, (item) => ({ ...item, leader: person }));
        }}
        onClose={() => setPicking(null)}
      />

      <StaffPicker
        testID="event-members-picker"
        visible={picking?.slot === 'members'}
        mode="multi"
        title={`Members of ${label}`}
        subtitle="Staff who are already on a team are not shown."
        search={search}
        max={current ? memberLimit(current, playersPerTeam) : 0}
        selected={current?.members ?? []}
        excludeStaffIds={picking ? hiddenForMembers(teams, picking.team, joinMode) : []}
        opener={picking?.opener}
        onDone={(people) => {
          if (picking) update(picking.team, (item) => withMembers(item, people));
        }}
        onClose={() => setPicking(null)}
      />
    </View>
  );
}
