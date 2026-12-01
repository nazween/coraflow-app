import React from 'react';
import { View } from 'react-native';

import { Card, Icon, Text, useTheme } from '@/ui';

import type { LeagueMatch, LeagueState } from '../schemas';
import {
  codeLabel,
  decidedLine,
  hasScore,
  knockoutTitle,
  matchStatus,
  scoreLabel,
  seedLabel,
  sideName,
  sideScoreText,
  sideTeam,
  whenText,
  type Side,
  type TeamIndex,
} from '../state';
import { StatusPill } from './StatusPill';
import { TeamBadge } from './TeamBadge';

export interface KnockoutCardProps {
  /** The semifinal or the final. */
  match: LeagueMatch;
  state: LeagueState;
  teams: TeamIndex;
  testID?: string;
}

function SideRow({ match, side, state, teams, testID }: { match: LeagueMatch; side: Side; state: LeagueState; teams: TeamIndex; testID: string }) {
  const { space } = useTheme();
  const team = sideTeam(match, side, teams);
  const id = side === 'home' ? match.home_team_id : match.away_team_id;
  const winner = id !== null && matchStatus(match) === 'completed' && match.winner_team_id === id;
  const detail = [codeLabel(team), seedLabel(match, side, state, teams)].filter((part) => part !== '').join(' · ');

  return (
    <View testID={`${testID}-${side}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: space.rowMinHeight }}>
      <TeamBadge team={team} size={40} testID={`${testID}-${side}-badge`} />
      <View style={{ flex: 1 }}>
        <Text role="callout" tone={team ? (winner ? 'lagoon' : 'text') : 'muted'} numberOfLines={2} testID={`${testID}-${side}-name`}>
          {sideName(match, side, teams)}
        </Text>
        <Text role="caption" tone="muted" testID={`${testID}-${side}-seed`}>
          {detail}
        </Text>
      </View>
      {winner ? <WinnerMark /> : null}
      {hasScore(match) ? (
        <Text role="title2" tabular tone={winner ? 'lagoon' : 'text'} testID={`${testID}-${side}-score`}>
          {sideScoreText(match, side)}
        </Text>
      ) : null}
    </View>
  );
}

function WinnerMark() {
  const { color } = useTheme();
  return <Icon name="check-circle" size={20} color={color.tealInk} />;
}

/**
 * A knockout match as a card: its name and the line about where the teams come from, the status pill, the two sides with
 * their scores (and penalties in brackets), the kick-off and the venue, and how it was decided. The winner of a finished match
 * has a tick next to the name, so it is not shown by colour alone. The two sides and their scores are one element for a
 * screen reader: "Team A 2, Team B 1, full time".
 */
export function KnockoutCard({ match, state, teams, testID = `knockout-${match.stage}-${match.id}` }: KnockoutCardProps) {
  const { space } = useTheme();
  const { title, subtitle } = knockoutTitle(match);
  const decided = decidedLine(match, teams);

  return (
    <Card padded testID={testID}>
      <View style={{ gap: space.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Text role="section" accessibilityRole="header" testID={`${testID}-title`}>
              {title}
            </Text>
            <Text role="caption" tone="muted">
              {subtitle}
            </Text>
          </View>
          <StatusPill match={match} testID={`${testID}-status`} />
        </View>

        <View accessible accessibilityLabel={scoreLabel(match, teams)} testID={`${testID}-teams`}>
          <SideRow match={match} side="home" state={state} teams={teams} testID={testID} />
          <SideRow match={match} side="away" state={state} teams={teams} testID={testID} />
        </View>

        <Text role="caption" tone="muted" testID={`${testID}-when`}>
          {match.venue ? `${whenText(match)} · ${match.venue}` : whenText(match)}
        </Text>
        {decided !== '' ? (
          <Text role="subhead" tone="lagoon" testID={`${testID}-decided`}>
            {decided}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}
