import React from 'react';
import { View } from 'react-native';

import { Card, EmptyState, GlassButton, Row, Section, Text, useTheme } from '@/ui';

import type { LeagueState } from '../schemas';
import { fixturesOf, groupByDay, knockoutOf, matchStatus, ordinal, plural, resultsOf, standingRows, type TeamIndex } from '../state';
import { FixtureRow } from './FixtureRow';
import { KnockoutCard } from './KnockoutCard';
import { StandingsTable } from './StandingsTable';
import { TeamBadge } from './TeamBadge';

interface TabProps {
  state: LeagueState;
  teams: TeamIndex;
}

/** The coloured dot of the legend under the table. */
const LEGEND_DOT = 16;

function LegendDot({ kind }: { kind: 'final' | 'semifinal' }) {
  const { color } = useTheme();
  return (
    <View
      style={{
        width: LEGEND_DOT,
        height: LEGEND_DOT,
        borderRadius: LEGEND_DOT / 2,
        backgroundColor: kind === 'final' ? color.coral : color.skyTint,
        borderWidth: kind === 'final' ? 0 : 1,
        borderColor: color.skyInk,
      }}
    />
  );
}

/** The Table tab: the standings, what the coloured places mean, and a note when teams are level. */
export function TableTab({ state, teams }: TabProps) {
  const { space } = useTheme();
  if (state.standings.length === 0) {
    return <EmptyState testID="league-table-empty" icon="chart" tone="fill" title="No table yet" message="The table appears once the teams are in." />;
  }
  const zoned = state.tournament.league_completed > 0;
  const tied = state.ties.length > 0 && zoned;

  return (
    <View style={{ gap: space.md }}>
      <StandingsTable state={state} teams={teams} />
      {zoned ? (
        <View testID="league-legend" style={{ gap: space.sm, paddingHorizontal: space.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <LegendDot kind="final" />
            <Text role="caption" tone="muted" style={{ flex: 1 }}>
              1st goes straight to the Grand Final
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <LegendDot kind="semifinal" />
            <Text role="caption" tone="muted" style={{ flex: 1 }}>
              2nd and 3rd play the semifinal
            </Text>
          </View>
        </View>
      ) : null}
      {tied ? (
        <Text role="caption" tone="muted" testID="league-ties-note" style={{ paddingHorizontal: space.xs }}>
          Teams that are level on every tie-break share a place (shown with =) until the editors settle it.
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The Fixtures and Results tabs: the matches grouped by day, a card for each day. Fixtures are the matches still to play
 * (earliest first) and carry the Share button for the fixtures poster; Results are the finished ones, newest day first.
 */
export function MatchesTab({ state, teams, kind, onShare }: TabProps & { kind: 'fixtures' | 'results'; onShare?: () => void }) {
  const { space } = useTheme();
  const matches = kind === 'fixtures' ? fixturesOf(state) : resultsOf(state);
  const groups = groupByDay(matches, kind === 'fixtures' ? 'asc' : 'desc');
  // Postponed and cancelled matches are listed with their pill, but they are not "to play".
  const toPlay = matches.filter((match) => {
    const status = matchStatus(match);
    return status === 'upcoming' || status === 'live';
  }).length;

  // The fixtures poster draws every league match, played or not, so Share stays even when nothing is left to play.
  const header =
    matches.length > 0 || onShare ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Text role="subhead" tone="muted" tabular testID={`league-${kind}-count`} style={{ flex: 1 }}>
          {kind === 'fixtures' ? plural(toPlay, 'match to play', 'matches to play') : plural(matches.length, 'result', 'results')}
        </Text>
        {onShare ? (
          <GlassButton testID="league-share-fixtures" label="Share" accessibilityLabel="Share the fixtures poster" onPress={onShare} />
        ) : null}
      </View>
    ) : null;

  if (matches.length === 0) {
    return (
      <View style={{ gap: space.md }}>
        {header}
        {kind === 'fixtures' ? (
          <EmptyState
            testID="league-fixtures-empty"
            icon="cal"
            tone="fill"
            title="No fixtures to show"
            message="Every match has been played, or none are scheduled yet."
          />
        ) : (
          <EmptyState testID="league-results-empty" icon="trophy" tone="fill" title="No results yet" message="Scores appear here as soon as a match ends." />
        )}
      </View>
    );
  }

  return (
    <View style={{ gap: space.md }}>
      {header}
      {groups.map((group) => (
        <Section key={group.key} title={group.heading} variant="small" testID={`league-day-${group.key}`}>
          <Card separatorInset={space.lg}>
            {group.matches.map((match) => (
              <FixtureRow key={match.id} match={match} teams={teams} />
            ))}
          </Card>
        </Section>
      ))}
    </View>
  );
}

/**
 * The Knockout tab: the semifinal (2nd v 3rd), the Grand Final (1st v the semifinal winner), and who stands in the three
 * qualification places. The league has one semifinal; a card is drawn for every semifinal the state holds. The Share button
 * opens the knockout poster.
 */
export function KnockoutTab({ state, teams, onShare }: TabProps & { onShare?: () => void }) {
  const { space } = useTheme();
  const { semifinals, final } = knockoutOf(state);
  const rows = standingRows(state).slice(0, 3);
  const started = state.tournament.league_completed > 0;

  if (semifinals.length === 0 && final === null) {
    return <EmptyState testID="league-knockout-empty" icon="trophy" tone="fill" title="No knockout yet" message="The semifinal and the final appear here once they are set up." />;
  }

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md }}>
        <Text role="subhead" tone="muted" style={{ flex: 1 }} testID="league-knockout-status">
          {state.tournament.league_complete ? 'Qualification confirmed' : 'Provisional qualifiers'}
        </Text>
        {onShare ? (
          <GlassButton testID="league-share-knockout" label="Share" accessibilityLabel="Share the knockout poster" onPress={onShare} />
        ) : null}
      </View>

      {semifinals.map((match) => (
        <KnockoutCard key={match.id} match={match} state={state} teams={teams} />
      ))}
      {final ? <KnockoutCard match={final} state={state} teams={teams} /> : null}

      {rows.length > 0 ? (
        <Section title="Qualification" variant="small">
          <Card separatorInset={space.lg}>
            {rows.map((row, index) => {
              const team = started ? (teams.get(row.team_id) ?? null) : null;
              return (
                <Row
                  key={row.team_id}
                  testID={`league-place-${index + 1}`}
                  leading={<TeamBadge team={team} size={36} />}
                  title={team ? team.name || `Team ${team.code}` : `${ordinal(index + 1)} place`}
                  subtitle={`${index === 0 ? 'Direct to the Grand Final' : 'Semifinal'}${started ? ` · ${plural(row.pts, 'point', 'points')}` : ''}`}
                  accessibilityLabel={`${ordinal(index + 1)}, ${team ? team.name || `Team ${team.code}` : 'not decided yet'}, ${index === 0 ? 'direct to the Grand Final' : 'semifinal'}`}
                />
              );
            })}
          </Card>
          {state.tournament.league_complete ? null : (
            <Text role="caption" tone="muted" style={{ marginTop: space.sm, marginHorizontal: space.xs }}>
              These places can still change until the league is finished.
            </Text>
          )}
        </Section>
      ) : null}
    </View>
  );
}
