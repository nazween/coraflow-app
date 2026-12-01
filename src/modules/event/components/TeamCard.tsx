import React from 'react';
import { View } from 'react-native';

import { Avatar, Button, Card, Pill, ProgressBar, Row, Text, useTheme } from '@/ui';

import { memberBarText, teamFraction } from '../format';
import type { EventTeam } from '../types';

export interface TeamCardProps {
  team: EventTeam;
  /** The signed-in person is on this team. */
  mine?: boolean;
  /** "Join this team" shows: the event can be joined through a team, the person has not joined, and this team has a place. */
  canJoin: boolean;
  /** A join through this team is being sent. */
  joining?: boolean;
  onJoin: (team: EventTeam) => void;
  testID?: string;
}

/**
 * One team of a team event: its name, its leader, how full it is ("3 of 5" with a bar) and who is on it, with "Join this team"
 * when the person can choose it. "Your team" and "Full" are pills (an icon and a word), never colour alone. The button hides on a
 * full team: the server would refuse it with a 409 `team_full`, and its sentence is shown if a place goes while the person
 * is looking.
 */
export function TeamCard({ team, mine = false, canJoin, joining = false, onJoin, testID = `team-card-${team.id}` }: TeamCardProps) {
  const { space } = useTheme();
  const leader = team.leader?.name?.trim();
  const showJoin = canJoin && !team.is_full;

  return (
    <Card style={{ marginBottom: space.md }} testID={testID}>
      <View style={{ padding: space.lg, gap: space.sm }} testID={`${testID}-header`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
          <Text role="section" tone="lagoon" accessibilityRole="header" numberOfLines={2} style={{ flex: 1 }} testID={`${testID}-name`}>
            {team.name}
          </Text>
          {mine ? <Pill tone="teal" icon="check" label="Your team" testID={`${testID}-mine`} /> : null}
          {!mine && team.is_full ? <Pill tone="coral" icon="alert" label="Full" testID={`${testID}-full`} /> : null}
        </View>
        <Text role="subhead" tone="muted" testID={`${testID}-leader`}>
          {leader ? `Led by ${leader}` : 'No leader yet'}
        </Text>
        <View style={{ gap: space.xs + 2 }}>
          <ProgressBar
            testID={`${testID}-bar`}
            height={6}
            value={teamFraction(team)}
            accessibilityLabel="Places taken on this team"
            valueText={`${memberBarText(team)} places taken`}
          />
          <Text role="caption" tone="muted" tabular testID={`${testID}-count`}>
            {memberBarText(team)}
          </Text>
        </View>
      </View>

      {team.members.map((member) => (
        <Row
          key={member.person.staff_id}
          testID={`${testID}-member`}
          separatorInset={72}
          leading={<Avatar name={member.person.name} uri={member.person.avatar_url} size={44} />}
          title={member.person.name}
          subtitle={member.person.department ?? undefined}
          trailing={member.role === 'leader' ? <Pill tone="lagoon" icon="shield" label="Leader" /> : undefined}
          chevron={false}
          accessibilityRole="text"
          accessibilityLabel={[member.person.name, member.role === 'leader' ? 'team leader' : null, member.person.department].filter(Boolean).join(', ')}
        />
      ))}
      {team.members.length === 0 ? (
        <View style={{ paddingHorizontal: space.lg, paddingVertical: space.md }}>
          <Text role="subhead" tone="muted" testID={`${testID}-nobody`}>
            Nobody has joined this team yet.
          </Text>
        </View>
      ) : null}

      {showJoin ? (
        <View style={{ padding: space.lg }}>
          <Button
            testID={`${testID}-join`}
            label="Join this team"
            accessibilityLabel={`Join this team, ${team.name}`}
            icon="plus"
            variant="primary"
            block
            loading={joining}
            onPress={() => onJoin(team)}
          />
        </View>
      ) : null}
    </Card>
  );
}
