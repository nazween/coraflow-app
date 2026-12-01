import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';

import { Card, Text, useTheme } from '@/ui';

import type { LeagueState, StandingRow } from '../schemas';
import { posLabel, signed, standingLabel, standingRows, type TeamIndex } from '../state';
import { TeamBadge } from './TeamBadge';

/** The width of the fixed team column: the place, a 28 pt badge and a team name on up to two lines. */
const TEAM_COLUMN = 168;
/**
 * At least this tall (a 44 pt touch height is not needed: the rows are not pressable). Both halves use it, and each row takes
 * the taller of its two measured halves (a name on two lines at a large text size), so the rows line up.
 */
const ROW_MIN_HEIGHT = 52;
const HEADER_MIN_HEIGHT = 36;
const BADGE = 28;
const FORM_DOT = 24;

interface Column {
  key: 'p' | 'w' | 'd' | 'l' | 'gf' | 'ga' | 'gd' | 'pts';
  label: string;
  width: number;
}

/**
 * The numbers that scroll sideways, left to right. The points come first, right after the team: they are what the table is
 * for, and on a phone the columns further right are off screen until the table is scrolled.
 */
const COLUMNS: readonly Column[] = [
  { key: 'pts', label: 'Pts', width: 52 },
  { key: 'p', label: 'P', width: 40 },
  { key: 'w', label: 'W', width: 40 },
  { key: 'd', label: 'D', width: 40 },
  { key: 'l', label: 'L', width: 40 },
  { key: 'gf', label: 'GF', width: 44 },
  { key: 'ga', label: 'GA', width: 44 },
  { key: 'gd', label: 'GD', width: 48 },
];
/** Five dots, the gaps between them and a little air at each end. */
const FORM_WIDTH = 5 * FORM_DOT + 4 * 4 + 24;

export interface StandingsTableProps {
  state: LeagueState;
  teams: TeamIndex;
  testID?: string;
}

function cellValue(row: StandingRow, key: Column['key']): string {
  return key === 'gd' ? signed(row.gd) : String(row[key]);
}

/** A place badge: coral with black ink for the Grand Final place, a sky tint for the semifinal places, plain for the rest. */
function PlaceBadge({ row, label, zoned }: { row: StandingRow; label: string; zoned: boolean }) {
  const { color } = useTheme();
  const final = zoned && row.pos === 1;
  const semifinal = zoned && (row.pos === 2 || row.pos === 3);
  return (
    <View
      testID={`standing-place-${row.team_id}`}
      style={{
        width: BADGE,
        height: BADGE,
        borderRadius: BADGE / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: final ? color.coral : semifinal ? color.skyTint : 'transparent',
      }}
    >
      <Text role="caption" tabular tone={final ? 'onCoral' : semifinal ? 'skyInk' : 'muted'} maxFontSizeMultiplier={1.2}>
        {label}
      </Text>
    </View>
  );
}

/** One of the last results: a letter in a small circle. W, D and L are letters first and tints second. */
function FormDot({ result }: { result: string }) {
  const { color } = useTheme();
  const win = result === 'W';
  const loss = result === 'L';
  return (
    <View
      style={{
        width: FORM_DOT,
        height: FORM_DOT,
        borderRadius: FORM_DOT / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: win ? color.tealTint : loss ? color.dangerTint : color.fill,
      }}
    >
      <Text role="caption" tone={win ? 'tealInk' : loss ? 'danger' : 'muted'} maxFontSizeMultiplier={1.2}>
        {result}
      </Text>
    </View>
  );
}

/**
 * The league table. The team column (place, badge, name) stays where it is; the numbers (Pts P W D L GF GA GD and the last
 * five results) scroll sideways beside it. Digits are equal-width. Every row is as tall in both halves, so the lines meet.
 *
 * A screen reader hears one sentence per team ("2nd, Team B, 6 points, played 3, won 2, ...") from the fixed column and skips
 * the scrolling numbers. The places are coloured only once a match has been played, because before that the order is just the
 * alphabet; the colour is never the only sign (the legend under the table says it in words).
 */
export function StandingsTable({ state, teams, testID = 'standings-table' }: StandingsTableProps) {
  const { color, space } = useTheme();
  const rows = standingRows(state);
  const zoned = state.tournament.league_completed > 0;
  const line = { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.sep };

  // The measured height of each half of each row, keyed "team-<id>" and "numbers-<id>".
  const [heights, setHeights] = useState<Readonly<Record<string, number>>>({});
  const measure = useCallback((key: string, event: LayoutChangeEvent) => {
    const height = Math.ceil(event.nativeEvent.layout.height);
    setHeights((previous) => (previous[key] === height ? previous : { ...previous, [key]: height }));
  }, []);
  const rowHeight = (teamId: number) => Math.max(ROW_MIN_HEIGHT, heights[`team-${teamId}`] ?? 0, heights[`numbers-${teamId}`] ?? 0);

  return (
    <Card testID={testID}>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: TEAM_COLUMN }}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ minHeight: HEADER_MIN_HEIGHT, justifyContent: 'center', paddingLeft: space.lg }}
          >
            <Text role="caption" tone="muted">
              Team
            </Text>
          </View>
          {rows.map((row) => {
            const team = teams.get(row.team_id) ?? null;
            return (
              <View
                key={row.team_id}
                testID={`standing-team-${row.team_id}`}
                accessible
                accessibilityLabel={standingLabel(row, team, state)}
                onLayout={(event) => measure(`team-${row.team_id}`, event)}
                style={[
                  { minHeight: rowHeight(row.team_id), flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.md },
                  line,
                ]}
              >
                <PlaceBadge row={row} label={posLabel(row, state)} zoned={zoned} />
                <TeamBadge team={team} size={BADGE} testID={`standing-badge-${row.team_id}`} />
                <Text role="subhead" numberOfLines={2} style={{ flex: 1, paddingRight: space.sm, paddingVertical: space.xs }}>
                  {team ? team.name || `Team ${team.code}` : `Team ${row.code}`}
                </Text>
              </View>
            );
          })}
        </View>

        <ScrollView
          horizontal
          testID={`${testID}-numbers`}
          style={{ flex: 1 }}
          showsHorizontalScrollIndicator
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View>
            <View style={{ minHeight: HEADER_MIN_HEIGHT, flexDirection: 'row', alignItems: 'center' }}>
              {COLUMNS.map((column) => (
                <Text key={column.key} role="caption" tone="muted" style={{ width: column.width, textAlign: 'center' }}>
                  {column.label}
                </Text>
              ))}
              <Text role="caption" tone="muted" style={{ width: FORM_WIDTH, textAlign: 'center' }}>
                Form
              </Text>
            </View>
            {rows.map((row) => (
              <View
                key={row.team_id}
                testID={`standing-numbers-${row.team_id}`}
                onLayout={(event) => measure(`numbers-${row.team_id}`, event)}
                style={[{ minHeight: rowHeight(row.team_id), flexDirection: 'row', alignItems: 'center' }, line]}
              >
                {COLUMNS.map((column) => (
                  <Text
                    key={column.key}
                    testID={`standing-${row.team_id}-${column.key}`}
                    role="subhead"
                    tabular
                    tone={column.key === 'pts' ? 'lagoon' : 'text'}
                    style={{ width: column.width, textAlign: 'center' }}
                  >
                    {cellValue(row, column.key)}
                  </Text>
                ))}
                <View style={{ width: FORM_WIDTH, flexDirection: 'row', justifyContent: 'center', gap: space.xs }}>
                  {row.form.map((result, position) => (
                    <FormDot key={`${position}-${result}`} result={result} />
                  ))}
                </View>
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
    </Card>
  );
}
