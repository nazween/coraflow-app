import React from 'react';
import { View } from 'react-native';

import { Icon, Text, useTheme } from '@/ui';

import type { LeagueMatch, LeagueTeam } from '../schemas';
import { decidedShort, scoreLabel, scoreText, sideName, sideTeam, whenText, type Side, type TeamIndex } from '../state';
import { StatusPill } from './StatusPill';
import { TeamBadge } from './TeamBadge';

export interface FixtureRowProps {
  match: LeagueMatch;
  teams: TeamIndex;
  testID?: string;
}

function SideColumn({ match, side, teams, testID }: { match: LeagueMatch; side: Side; teams: TeamIndex; testID: string }) {
  const { space } = useTheme();
  const team: LeagueTeam | null = sideTeam(match, side, teams);
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: space.xs }}>
      <TeamBadge team={team} size={40} testID={`${testID}-${side}-badge`} />
      <Text role="subhead" numberOfLines={2} style={{ textAlign: 'center' }} testID={`${testID}-${side}-name`}>
        {sideName(match, side, teams)}
      </Text>
    </View>
  );
}

/**
 * One match in a list: "Match 01" and its status pill, the two teams with the score between them, then the kick-off and the
 * venue. A score is drawn in the display face with equal-width digits. The two teams and the score are one element for a
 * screen reader, which hears "Team A 2, Team B 1, full time" (or "Team A versus Team B, no score yet, scheduled").
 */
export function FixtureRow({ match, teams, testID = `fixture-${match.id}` }: FixtureRowProps) {
  const { space } = useTheme();
  const score = scoreText(match);
  const decided = decidedShort(match);

  return (
    <View testID={testID} style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <Text role="caption" tone="muted" testID={`${testID}-label`}>
          {match.label || `Match ${match.no}`}
        </Text>
        <StatusPill match={match} testID={`${testID}-status`} />
      </View>

      <View
        accessible
        accessibilityLabel={scoreLabel(match, teams)}
        testID={`${testID}-teams`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}
      >
        <SideColumn match={match} side="home" teams={teams} testID={testID} />
        <View style={{ minWidth: 76, alignItems: 'center' }}>
          {score !== null ? (
            <Text role="title2" tabular testID={`${testID}-score`}>
              {score}
            </Text>
          ) : (
            <Text role="callout" tone="muted" testID={`${testID}-vs`}>
              v
            </Text>
          )}
          {decided !== '' ? (
            <Text role="caption" tone="muted" style={{ textAlign: 'center' }} testID={`${testID}-decided`}>
              {decided}
            </Text>
          ) : null}
        </View>
        <SideColumn match={match} side="away" teams={teams} testID={testID} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 }}>
          <MutedIcon />
          <Text role="caption" tone="muted" testID={`${testID}-when`} style={{ flexShrink: 1 }}>
            {whenText(match)}
          </Text>
        </View>
        {match.venue ? (
          <Text role="caption" tone="muted" numberOfLines={1} style={{ flexShrink: 1, textAlign: 'right' }} testID={`${testID}-venue`}>
            {match.venue}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function MutedIcon() {
  const { color } = useTheme();
  return <Icon name="clock" size={14} color={color.muted} />;
}
