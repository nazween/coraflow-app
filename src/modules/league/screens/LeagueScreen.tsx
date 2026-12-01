import React, { useMemo, useState } from 'react';
import { View } from 'react-native';

import { useCan } from '@/lib/modules';
import { useIsOnline } from '@/lib/net';
import {
  Banner,
  Card,
  EmptyState,
  ErrorState,
  ForbiddenState,
  Group,
  NavBar,
  OfflineBanner,
  Row,
  Screen,
  Segmented,
  SkeletonRow,
  useTheme,
  type ErrorLike,
} from '@/ui';

import { FlagHeadersProvider } from '../components/FlagHeaders';
import { LeagueHeader } from '../components/LeagueHeader';
import { KnockoutTab, MatchesTab, TableTab } from '../components/Tabs';
import { isForbiddenError, useGo, useGoBack, useLeagueState } from '../hooks';
import type { LeagueState, LeagueTeam } from '../schemas';
import { teamIndex, type TeamIndex } from '../state';

/** Where Back goes when nothing is under this screen (a link or a push opened it): the Home tab. */
const HOME = '/(tabs)/home';

/** The editor screens (task D-APP-07) live under this route. */
export const ADMIN_ROUTE = '/m/league/admin';

export type LeagueTab = 'table' | 'fixtures' | 'results' | 'knockout';

const TABS = [
  { value: 'table', label: 'Table' },
  { value: 'fixtures', label: 'Fixtures' },
  { value: 'results', label: 'Results' },
  { value: 'knockout', label: 'Knockout' },
] as const;

function isTab(value: string): value is LeagueTab {
  return TABS.some((tab) => tab.value === value);
}

/**
 * `/m/league` (NL-01 to NL-04): the National League on one screen. A header card (the tournament, its stage, and the leader or
 * the champion with the trophy), a segmented control, and under it the Table, the Fixtures (grouped by day), the Results or
 * the Knockout. Everything is drawn from the one `GET /league` state; the screen never polls (a change notice or a pull to
 * refresh asks again, and an "unchanged" answer keeps what is on screen).
 *
 * A row "Manage league" shows only when the state says `can_edit`, and opens the editor screens at /m/league/admin. The
 * Share buttons open the posters at /m/league/poster/fixtures and /m/league/poster/knockout.
 *
 * States: skeleton while the first read runs, an error with "Try again" when it failed and nothing is saved, the saved state
 * with the offline banner when there is no connection, and a "no access" card for a person without `league.access`.
 */
export function LeagueScreen() {
  const { space } = useTheme();
  const allowed = useCan('league.access');
  const online = useIsOnline();
  const go = useGo();
  const goBack = useGoBack(HOME);
  const [tab, setTab] = useState<LeagueTab>('table');

  const query = useLeagueState({ enabled: allowed });
  const state = query.data?.data;
  const teams = useMemo<TeamIndex>(() => (state ? teamIndex(state) : new Map<number, LeagueTeam>()), [state]);

  const forbidden = !allowed || (state === undefined && query.isError && isForbiddenError(query.error));
  const navBar = <NavBar testID="league-nav" title="National League" largeTitle leading={{ icon: 'chev-l', label: 'Back', onPress: goBack }} />;

  let body: React.ReactNode;
  if (forbidden) {
    body = <ForbiddenState testID="league-forbidden" />;
  } else if (state === undefined && query.isError) {
    body = (
      <ErrorState
        testID="league-error"
        title="Couldn't load the league"
        error={query.error as ErrorLike}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  } else if (state === undefined && query.fetchStatus === 'paused') {
    // Offline with nothing saved: the query waits for a connection, so say so instead of a skeleton that never ends.
    body = (
      <ErrorState
        testID="league-offline-empty"
        title="Couldn't load the league"
        error={{ code: 'network', status: 0 }}
        onRetry={() => void query.refetch()}
        retrying={false}
      />
    );
  } else if (state === undefined) {
    body = <SkeletonRow testID="league-skeleton" count={4} leading="none" lines={2} card />;
  } else if (state.teams.length === 0 && state.matches.length === 0) {
    body = (
      <EmptyState
        testID="league-empty"
        icon="trophy"
        tone="fill"
        title="The league isn't set up yet"
        message="The teams and fixtures appear here once they are added."
      />
    );
  } else {
    body = (
      <LeagueBody
        state={state}
        teams={teams}
        tab={tab}
        onTab={setTab}
        onManage={state.can_edit ? () => go(ADMIN_ROUTE) : undefined}
        onShare={(type) => go(`/m/league/poster/${type}`)}
      />
    );
  }

  const showOffline = !online && !forbidden;
  // A failed refresh with a state still on screen: say so, keep the saved state.
  const refreshFailed = state !== undefined && query.isError && online;

  return (
    <Screen testID="league-screen" navBar={navBar} onRefresh={forbidden ? undefined : () => query.refetch()}>
      <Group>
        <FlagHeadersProvider>
          <View style={{ gap: space.md }}>
            {showOffline ? <OfflineBanner status="offline" /> : null}
            {refreshFailed ? (
              <Banner
                testID="league-refresh-failed"
                tone="warn"
                title="Couldn't refresh the league"
                message="You are seeing the last saved table."
                action={{ label: 'Try again', onPress: () => void query.refetch() }}
              />
            ) : null}
            {body}
          </View>
        </FlagHeadersProvider>
      </Group>
    </Screen>
  );
}

interface LeagueBodyProps {
  state: LeagueState;
  teams: TeamIndex;
  tab: LeagueTab;
  onTab: (tab: LeagueTab) => void;
  onManage?: () => void;
  onShare: (type: 'fixtures' | 'knockout') => void;
}

function LeagueBody({ state, teams, tab, onTab, onManage, onShare }: LeagueBodyProps) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <LeagueHeader state={state} teams={teams} />

      {onManage ? (
        <Card testID="league-manage-card">
          <Row
            testID="league-manage"
            icon="gear"
            iconTone="sky"
            title="Manage league"
            subtitle="Enter results, edit teams and tie-breaks"
            onPress={onManage}
          />
        </Card>
      ) : null}

      <Segmented
        testID="league-tabs"
        accessibilityLabel="League view"
        options={TABS}
        value={tab}
        onChange={(value) => {
          if (isTab(value)) onTab(value);
        }}
      />

      {tab === 'table' ? <TableTab state={state} teams={teams} /> : null}
      {tab === 'fixtures' ? <MatchesTab state={state} teams={teams} kind="fixtures" onShare={() => onShare('fixtures')} /> : null}
      {tab === 'results' ? <MatchesTab state={state} teams={teams} kind="results" /> : null}
      {tab === 'knockout' ? <KnockoutTab state={state} teams={teams} onShare={() => onShare('knockout')} /> : null}
    </View>
  );
}
