import React from 'react';
import { View } from 'react-native';

import { Card, Pill, Text, useTheme } from '@/ui';

import type { LeagueState } from '../schemas';
import { headline, progressLine, type TeamIndex } from '../state';
import { TeamBadge } from './TeamBadge';
import { TrophyImage } from './TrophyImage';

const BADGE = 56;
const TROPHY_WIDTH = 72;
const TROPHY_HEIGHT = 96;

export interface LeagueHeaderProps {
  state: LeagueState;
  teams: TeamIndex;
  testID?: string;
}

/**
 * The card on top of the screen: the tournament's name, the stage it is in, how many matches are played, and who leads the
 * table (or, once the final is played, the champion) with the trophy beside them. The trophy is a public picture; without
 * one the trophy icon stands in. The leader's own logo is used when the team has one, else the flag.
 */
export function LeagueHeader({ state, teams, testID = 'league-header' }: LeagueHeaderProps) {
  const { space, color } = useTheme();
  const standing = headline(state, teams);
  const { tournament } = state;

  const eyebrow = standing.kind === 'champion' ? 'Champion' : 'Leading the table';
  const name =
    standing.kind === 'champion' || standing.kind === 'leader'
      ? standing.team.name || `Team ${standing.team.code}`
      : standing.kind === 'tied'
        ? 'No clear leader yet'
        : 'No matches played yet';
  const team = standing.kind === 'champion' || standing.kind === 'leader' ? standing.team : null;

  return (
    <Card padded testID={testID}>
      <View style={{ gap: space.md }}>
        <View style={{ gap: space.sm }}>
          <Text role="title2" accessibilityRole="header" testID={`${testID}-name`}>
            {tournament.name || 'National League'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm }}>
            {tournament.stage_label !== '' ? (
              <Pill label={tournament.stage_label} icon="trophy" tone="lagoon" testID={`${testID}-stage`} />
            ) : null}
            <Text role="caption" tone="muted" tabular testID={`${testID}-progress`}>
              {progressLine(state)}
            </Text>
          </View>
        </View>

        <View style={{ height: 1, backgroundColor: color.sep }} />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flex: 1 }}>
            {team ? <TeamBadge team={team} size={BADGE} prefer="logo" testID={`${testID}-badge`} /> : null}
            <View style={{ flex: 1 }}>
              <Text role="caption" tone="muted" testID={`${testID}-eyebrow`}>
                {eyebrow}
              </Text>
              <Text role="section" numberOfLines={2} testID={`${testID}-leader`}>
                {name}
              </Text>
            </View>
          </View>
          <TrophyImage uri={tournament.trophy_url} width={TROPHY_WIDTH} height={TROPHY_HEIGHT} testID={`${testID}-trophy`} />
        </View>
      </View>
    </Card>
  );
}
