import React, { useRef } from 'react';
import { View } from 'react-native';

import { ParticipantList, type Person } from '@/features/workflow';
import { Card, Field, LinkButton, Row, Section, Text, useTheme, type SheetProps } from '@/ui';

import { TEAM_NAME_MAX, defaultTeamName, memberLimit } from '../teamPlan';
import type { TeamDraft } from '../types';

type OpenerRef = NonNullable<SheetProps['opener']>;

export interface TeamEditorProps {
  /** The team's place in the list, from 0. */
  index: number;
  team: TeamDraft;
  /** How many people a team holds. */
  playersPerTeam: number;
  /** True when the creator puts the members on the team ("I will set the teams"); false when people choose their team. */
  setsMembers: boolean;
  onRename: (name: string) => void;
  /** Opens the picker for the leader; `opener` is the row that was pressed. */
  onPickLeader: (opener: OpenerRef) => void;
  onClearLeader: () => void;
  /** Opens the picker for the members. */
  onPickMembers: (opener: OpenerRef) => void;
  onRemoveMember: (person: Person) => void;
  /** What is wrong with the name, the leader or the members, in a sentence. */
  errors?: { name?: string; leader?: string; members?: string };
  testID?: string;
}

/**
 * One team of the builder (EVT-10): its name (the default is "Team N"), its leader (optional, chosen from the staff), and, when the
 * creator sets the teams, its members. The people are chosen in a picker that the builder opens; this part only shows them and
 * says what is wrong. A person can be taken off with "Remove".
 */
export function TeamEditor({
  index,
  team,
  playersPerTeam,
  setsMembers,
  onRename,
  onPickLeader,
  onClearLeader,
  onPickMembers,
  onRemoveMember,
  errors,
  testID = `event-team-${index}`,
}: TeamEditorProps) {
  const { space } = useTheme();
  const leaderRef = useRef<View>(null);
  const membersRef = useRef<View>(null);
  const limit = memberLimit(team, playersPerTeam);
  const number = index + 1;

  return (
    <Section title={`Team ${number}`} variant="small" testID={`${testID}-section`}>
      <Card padded testID={testID}>
        <Field
          testID={`${testID}-name`}
          label="Team name"
          value={team.name}
          placeholder={defaultTeamName(number)}
          onChange={onRename}
          error={errors?.name}
          maxLength={TEAM_NAME_MAX + 20}
          autoCapitalize="words"
          autoComplete="off"
          textContentType="none"
        />
      </Card>

      <Card style={{ marginTop: space.md }}>
        <Row
          ref={leaderRef}
          testID={`${testID}-leader-row`}
          icon="me"
          title="Leader"
          subtitle={team.leader ? team.leader.name : 'Optional. Tap to choose.'}
          accessibilityLabel={team.leader ? `Leader of team ${number}, ${team.leader.name}. Change` : `Leader of team ${number}. Choose`}
          onPress={() => onPickLeader(leaderRef)}
        />
      </Card>
      {team.leader ? (
        <View style={{ alignItems: 'flex-start' }}>
          <LinkButton
            testID={`${testID}-leader-remove`}
            label="Remove leader"
            size="sm"
            accessibilityLabel={`Remove the leader of team ${number}`}
            onPress={onClearLeader}
          />
        </View>
      ) : null}
      {errors?.leader ? (
        <Text role="caption" tone="danger" accessibilityLiveRegion="polite" testID={`${testID}-leader-error`}>
          {errors.leader}
        </Text>
      ) : null}

      {setsMembers ? (
        <>
          <Card style={{ marginTop: space.md }}>
            <Row
              ref={membersRef}
              testID={`${testID}-members-row`}
              icon="people"
              title="Members"
              value={`${team.members.length} of ${limit}`}
              subtitle={limit === 0 ? 'The leader takes the only place.' : 'Tap to choose.'}
              accessibilityLabel={`Members of team ${number}, ${team.members.length} of ${limit}. Choose`}
              onPress={() => onPickMembers(membersRef)}
            />
          </Card>
          {team.members.length > 0 ? (
            <ParticipantList
              testID={`${testID}-chosen`}
              people={team.members}
              style={{ marginHorizontal: 0, marginTop: space.md }}
              renderTrailing={(person) => (
                <LinkButton
                  testID={`${testID}-member-remove-${person.staff_id}`}
                  label="Remove"
                  size="sm"
                  accessibilityLabel={`Remove ${person.name} from team ${number}`}
                  onPress={() => onRemoveMember(person)}
                />
              )}
            />
          ) : null}
          {errors?.members ? (
            <Text role="caption" tone="danger" accessibilityLiveRegion="polite" style={{ marginTop: space.sm }} testID={`${testID}-members-error`}>
              {errors.members}
            </Text>
          ) : null}
        </>
      ) : null}
    </Section>
  );
}
