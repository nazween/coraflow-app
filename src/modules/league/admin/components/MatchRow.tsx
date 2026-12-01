import React, { useRef } from 'react';
import { View } from 'react-native';

import { Row, useTheme, type SheetProps } from '@/ui';

import { StatusPill, TeamBadge, scoreLabel, scoreText, sideName, sideTeam, whenText, type FlagHeaders, type LeagueMatch, type TeamIndex } from '../../shared';

export interface MatchRowProps {
  match: LeagueMatch;
  teams: TeamIndex;
  headers: FlagHeaders;
  disabled?: boolean;
  /** The row that was pressed is handed back, so the sheet can return screen reader focus to it. */
  onPress: (match: LeagueMatch, opener: SheetProps['opener']) => void;
}

/**
 * One match in the editor's list: the two flags, "Team A v Team B", the match label with its kick-off, the score when there
 * is one and the status pill. Pressing it opens the match editor. A screen reader hears the same sentence the viewer reads
 * for a match ("Team A 2, Team B 1, full time"), then which match it is.
 */
export function MatchRow({ match, teams, headers, disabled = false, onPress }: MatchRowProps) {
  const { space } = useTheme();
  const ref = useRef<View>(null);
  const home = sideName(match, 'home', teams);
  const away = sideName(match, 'away', teams);

  return (
    <Row
      ref={ref}
      testID={`league-match-row-${match.id}`}
      leading={
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TeamBadge team={sideTeam(match, 'home', teams)} size={30} headers={headers} testID={`league-match-row-${match.id}-home`} />
          <TeamBadge
            team={sideTeam(match, 'away', teams)}
            size={30}
            headers={headers}
            style={{ marginLeft: -space.sm }}
            testID={`league-match-row-${match.id}-away`}
          />
        </View>
      }
      separatorInset={78}
      title={`${home} v ${away}`}
      subtitle={`${match.label || `Match ${match.no}`} · ${whenText(match)}`}
      value={scoreText(match) ?? undefined}
      trailing={<StatusPill match={match} testID={`league-match-row-${match.id}-status`} />}
      disabled={disabled}
      accessibilityLabel={`${scoreLabel(match, teams)}, ${match.label || `Match ${match.no}`}, ${whenText(match)}`}
      accessibilityHint="Opens the match editor"
      onPress={() => onPress(match, ref)}
    />
  );
}
