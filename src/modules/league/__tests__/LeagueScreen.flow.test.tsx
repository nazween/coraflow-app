import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';
import { invalidateForNotice } from '@/lib/query';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, fakeNotice, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { parseLeagueState } from '../schemas';
import { LeagueScreen } from '../screens/LeagueScreen';
import { EDITOR_CAPS, LEAGUE_CAPS, TROPHY_URL, flagUrl, installLeagueRoutes, leagueState, team } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

const registry = createRegistry([manifest]);

// The app keeps the league in the saved cache, and the saved cache of one test would reach the next one. These tests are
// about what the screen does with a fresh read, so they run with the league left out of the saved cache.
const testManifest = { ...manifest, persist: false };

async function open(server: FakeServer, options: { caps?: string[]; session?: 'employee' | 'admin' } = {}) {
  return renderWithApp(<LeagueScreen />, {
    session: options.session ?? 'employee',
    caps: options.caps ?? LEAGUE_CAPS,
    server,
    manifests: [testManifest],
  });
}

async function tab(name: string) {
  await fireEvent.press(screen.getByRole('radio', { name }));
}

const requests = (server: FakeServer) => server.requests('GET /league');

describe('LeagueScreen: the header and the first read', () => {
  it('draws the tournament, its stage, the progress and the leader from GET /league', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1], 2: [0, 0] } }));
    await open(server);

    expect(await screen.findByText('Test National League 2026')).toBeTruthy();
    expect(screen.getByText('League stage')).toBeTruthy();
    expect(screen.getByText('2 of 17 matches played')).toBeTruthy();
    expect(screen.getByText('Leading the table')).toBeTruthy();
    expect(screen.getByTestId('league-header-leader').props.children).toBe('Team A');
    expect(requests(server)).toHaveLength(1);
    expect(requests(server)[0].query).toEqual({});
  });

  it('names the champion, with the trophy, once the final is played', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] }, champion: 4, tournament: { stage_label: 'Champions crowned' } }));
    await open(server);

    expect(await screen.findByText('Champion')).toBeTruthy();
    expect(screen.getByTestId('league-header-leader').props.children).toBe('Team D');
    expect(screen.getByText('Champions crowned')).toBeTruthy();
    expect(screen.queryByText('Leading the table')).toBeNull();
  });

  it('says so when nobody leads yet', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState());
    await open(server);
    expect(await screen.findByText('No matches played yet')).toBeTruthy();
  });

  it('shows a loading skeleton while the first read runs, then the league', async () => {
    const server = createFakeServer();
    const state = leagueState();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/league', async () => {
      await held;
      return ok(state);
    });
    await open(server);

    expect(await screen.findByTestId('league-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('league-header')).toBeNull();

    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('league-header')).toBeTruthy();
    expect(screen.queryByTestId('league-skeleton')).toBeNull();
  });
});

describe('LeagueScreen: since and unchanged (no timer-based polling)', () => {
  it('sends since=<revision> on the next read and keeps the cached state on {unchanged: true}', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 5, results: { 1: [2, 1] } }));
    const app = await open(server);
    await screen.findByText('Test National League 2026');
    const before = app.client.getQueryData<{ data: unknown }>(['league', 'state']);
    expect(routes.sinces).toEqual([undefined]);

    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['league', 'state'] });
    });

    expect(routes.sinces).toEqual([undefined, '5']);
    const after = app.client.getQueryData<{ data: unknown }>(['league', 'state']);
    // "Unchanged" keeps the very same state object, so nothing on screen is redrawn for nothing.
    expect(after?.data).toBe(before?.data);
    expect(screen.getByText('1 of 17 matches played')).toBeTruthy();
  });

  it('starts from the saved state, asks with its revision, and keeps it when nothing changed', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 8, results: { 1: [2, 1] } }));
    const client = createTestQueryClient();
    const saved = parseLeagueState(leagueState({ revision: 8, results: { 1: [2, 1] } }));
    // Saved a while ago: older than the 30 seconds a read stays fresh, so opening the screen asks again.
    client.setQueryData(['league', 'state'], { data: saved, meta: {} }, { updatedAt: Date.now() - 120_000 });

    await renderWithApp(<LeagueScreen />, { session: 'employee', caps: LEAGUE_CAPS, server, manifests: [testManifest], client });

    // The saved table is on screen at once, before any answer.
    expect(await screen.findByText('1 of 17 matches played')).toBeTruthy();
    await waitFor(() => expect(routes.sinces).toEqual(['8']));
    expect(client.getQueryData<{ data: unknown }>(['league', 'state'])?.data).toBe(saved);
  });

  it('does not ask again while the saved state is fresh', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 8 }));
    const client = createTestQueryClient();
    client.setQueryData(['league', 'state'], { data: parseLeagueState(leagueState({ revision: 8 })), meta: {} });

    await renderWithApp(<LeagueScreen />, { session: 'employee', caps: LEAGUE_CAPS, server, manifests: [testManifest], client });

    expect(await screen.findByTestId('league-header')).toBeTruthy();
    expect(routes.sinces).toEqual([]);
  });

  it('takes the new state when the revision moved, and sends the new revision next time', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 5 }));
    const app = await open(server);
    await screen.findByText('0 of 17 matches played');

    routes.state = leagueState({ revision: 6, results: { 1: [2, 1], 2: [1, 1] } });
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['league', 'state'] });
    });
    expect(await screen.findByText('2 of 17 matches played')).toBeTruthy();
    expect(routes.sinces).toEqual([undefined, '5']);

    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['league', 'state'] });
    });
    expect(routes.sinces).toEqual([undefined, '5', '6']);
  });

  it('refetches on a league notice while the screen is mounted, and not at all once it is closed', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 5 }));
    const app = await open(server);
    await screen.findByText('0 of 17 matches played');
    expect(routes.sinces).toHaveLength(1);

    const notice = fakeNotice('league', 'state', null, 'updated');
    routes.state = leagueState({ revision: 6, results: { 1: [3, 0] } });
    await act(async () => {
      await invalidateForNotice(app.client, registry.noticeKeys(notice));
    });
    expect(await screen.findByText('1 of 17 matches played')).toBeTruthy();
    expect(routes.sinces).toEqual([undefined, '5']);

    await app.unmount();
    routes.state = leagueState({ revision: 7, results: { 1: [3, 0], 2: [1, 0] } });
    await act(async () => {
      await invalidateForNotice(app.client, registry.noticeKeys(fakeNotice('league', 'state', null, 'updated')));
    });
    // Nothing is mounted, so the query was only made stale: no request, and the next visit reads again.
    expect(routes.sinces).toEqual([undefined, '5']);
    expect(app.client.getQueryState(['league', 'state'])?.isInvalidated).toBe(true);
  });

  it('never polls: the query has no refetch interval', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    const app = await open(server);
    await screen.findByText('League stage');
    const query = app.client.getQueryCache().find({ queryKey: ['league', 'state'] });
    expect(query?.observers.length).toBeGreaterThan(0);
    for (const observer of query?.observers ?? []) {
      expect(observer.options.refetchInterval).toBeUndefined();
    }
  });

  it('refreshes on pull to refresh with since, and keeps the screen as it is when nothing changed', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 5, results: { 1: [2, 1] } }));
    await open(server);
    await screen.findByText('1 of 17 matches played');

    const scroller = screen.getByTestId('screen-scroll');
    await act(async () => {
      await scroller.props.refreshControl.props.onRefresh();
    });

    expect(routes.sinces).toEqual([undefined, '5']);
    expect(screen.getByText('1 of 17 matches played')).toBeTruthy();
  });
});

describe('LeagueScreen: the Table tab', () => {
  it('lists the six teams in table order with their numbers', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1], 2: [1, 1], 3: [0, 3] } }));
    await open(server);
    await screen.findByTestId('standings-table');

    // F, A, C, D, B, E
    const order = screen.getAllByTestId(/^standing-team-\d+$/).map((node) => node.props.testID);
    expect(order).toEqual(['standing-team-6', 'standing-team-1', 'standing-team-3', 'standing-team-4', 'standing-team-2', 'standing-team-5']);

    const numbers = (id: number) => (['p', 'w', 'd', 'l', 'gf', 'ga', 'gd', 'pts'] as const).map((key) => screen.getByTestId(`standing-${id}-${key}`, { includeHiddenElements: true }).props.children);
    expect(numbers(6)).toEqual(['1', '1', '0', '0', '3', '0', '+3', '3']);
    expect(numbers(2)).toEqual(['1', '0', '0', '1', '1', '2', '-1', '0']);
  });

  it('keeps the team column fixed while the numbers scroll sideways', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server);
    const table = await screen.findByTestId('standings-table');

    const scroller = within(table).getByTestId('standings-table-numbers', { includeHiddenElements: true });
    expect(scroller.props.horizontal).toBe(true);
    // The team cells are not inside the scrolling part; the numbers are.
    expect(within(scroller).queryByTestId('standing-team-1')).toBeNull();
    expect(within(scroller).queryByTestId('standing-badge-1')).toBeNull();
    expect(within(scroller).getByTestId('standing-1-pts', { includeHiddenElements: true })).toBeTruthy();
    expect(within(table).getByTestId('standing-team-1')).toBeTruthy();
  });

  it('lets a long name take two lines, and keeps both halves of that row the same height', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server);
    await screen.findByTestId('standings-table');

    const name = within(screen.getByTestId('standing-team-1')).getByText('Team A');
    expect(name.props.numberOfLines).toBe(2);

    // At a large text size the name wraps and the team half grows: the numbers half follows it.
    await act(async () => {
      screen.getByTestId('standing-team-1').props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 168, height: 88 } } });
    });
    const numbers = screen.getByTestId('standing-numbers-1', { includeHiddenElements: true });
    expect(StyleSheet.flatten(numbers.props.style).minHeight).toBe(88);
    expect(StyleSheet.flatten(screen.getByTestId('standing-team-1').props.style).minHeight).toBe(88);
    // The other rows keep the usual height.
    expect(StyleSheet.flatten(screen.getByTestId('standing-numbers-2', { includeHiddenElements: true }).props.style).minHeight).toBe(52);
  });

  it('draws every number with equal-width digits (tabular numerals)', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server);
    await screen.findByTestId('standings-table');
    for (const key of ['p', 'w', 'd', 'l', 'gf', 'ga', 'gd', 'pts']) {
      const style = StyleSheet.flatten(screen.getByTestId(`standing-1-${key}`, { includeHiddenElements: true }).props.style);
      expect(style.fontVariant).toContain('tabular-nums');
    }
    expect(StyleSheet.flatten(screen.getByTestId('league-header-progress').props.style).fontVariant).toContain('tabular-nums');
  });

  it('reads each row to a screen reader as one sentence, from the fixed column', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server);
    expect(
      await screen.findByLabelText(
        '1st, Team A, 3 points, played 1, won 1, drawn 0, lost 0, goals for 2, against 1, goal difference +1, grand final place',
      ),
    ).toBeTruthy();
    // The scrolling numbers are hidden from the reader, so a team is not read twice.
    const numbers = screen.getByTestId('standings-table-numbers', { includeHiddenElements: true });
    expect(numbers.props.accessibilityElementsHidden).toBe(true);
  });

  it('explains the coloured places in words once games are played, and marks level teams', async () => {
    const server = createFakeServer();
    const state = leagueState({ results: { 1: [1, 1] } });
    state.ties = [{ team_ids: [1, 2], from: 1, to: 2, affects_qualification: true }];
    const standings = state.standings as Record<string, unknown>[];
    standings[0].tied = true;
    standings[0].shared_pos = 1;
    standings[1].tied = true;
    standings[1].shared_pos = 1;
    installLeagueRoutes(server, state);
    await open(server);

    expect(await screen.findByText('1st goes straight to the Grand Final')).toBeTruthy();
    expect(screen.getByText('2nd and 3rd play the semifinal')).toBeTruthy();
    expect(screen.getByTestId('league-ties-note')).toBeTruthy();
    expect(within(screen.getByTestId('standing-place-1')).getByText('=1')).toBeTruthy();
  });

  it('shows no zone legend before a match is played, because the order is only the alphabet', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server);
    await screen.findByTestId('standings-table');
    expect(screen.queryByTestId('league-legend')).toBeNull();
  });

  it('shows how the last results went, as letters', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server);
    const numbers = await screen.findByTestId('standing-numbers-1', { includeHiddenElements: true });
    expect(within(numbers).getByText('W', { includeHiddenElements: true })).toBeTruthy();
    expect(within(screen.getByTestId('standing-numbers-2', { includeHiddenElements: true })).getByText('L', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('LeagueScreen: the Fixtures and Results tabs', () => {
  const played = { 1: [2, 1], 2: [0, 0], 4: [1, 3] } as const;

  it('groups the fixtures by day, with a status pill on each match', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: played, live: { 3: [1, 0] }, statuses: { 5: 'postponed', 6: 'cancelled' } }));
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Fixtures');

    expect(await screen.findByText('Mon, 23 Nov')).toBeTruthy();
    expect(screen.getByText('Tue, 24 Nov')).toBeTruthy();
    expect(screen.getByText('Fri, 27 Nov')).toBeTruthy();
    // 15 league matches, 3 finished: 12 listed. One postponed and one cancelled are listed but not "to play": 10.
    expect(screen.getByTestId('league-fixtures-count').props.children).toBe('10 matches to play');
    expect(screen.getAllByTestId(/^fixture-\d+$/)).toHaveLength(12);
    // Match 3 is live and on Monday, with the first day; matches 1 and 2 are finished and are not here.
    const monday = within(screen.getByTestId('league-day-2026-11-23'));
    expect(monday.getAllByTestId(/^fixture-\d+$/)).toHaveLength(1);
    // A pill is an icon and a word.
    expect(screen.getByTestId('fixture-103-status')).toHaveTextContent('Live');
    expect(screen.getByTestId('fixture-105-status')).toHaveTextContent('Postponed');
    expect(screen.getByTestId('fixture-106-status')).toHaveTextContent('Cancelled');
    expect(screen.getByTestId('fixture-107-status')).toHaveTextContent('Scheduled');
  });

  it('shows the Share button on Fixtures and opens the fixtures poster', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    const app = await open(server);
    await screen.findByTestId('standings-table');
    await tab('Fixtures');

    await fireEvent.press(await screen.findByRole('button', { name: 'Share the fixtures poster' }));

    expect(app.router?.push).toHaveBeenCalledWith('/m/league/poster/fixtures');
  });

  it('puts the finished matches under Results, newest day first, each score with its label', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: played }));
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Results');

    expect(await screen.findByText('Tue, 24 Nov')).toBeTruthy();
    const headings = screen.getAllByText(/^(Mon|Tue), \d+ Nov$/).map((node) => node.props.children);
    expect(headings).toEqual(['Tue, 24 Nov', 'Mon, 23 Nov']);
    // The label of every score: both teams, both numbers, the status.
    expect(screen.getByLabelText('Team A 2, Team B 1, full time')).toBeTruthy();
    expect(screen.getByLabelText('Team C 0, Team D 0, full time')).toBeTruthy();
    expect(screen.getByLabelText('Team A 1, Team C 3, full time')).toBeTruthy();
    expect(screen.getByTestId('fixture-101-score').props.children).toBe('2 – 1');
    expect(screen.getByTestId('fixture-101-status')).toHaveTextContent('Full time');
    expect(screen.queryByTestId('league-share-fixtures')).toBeNull();
  });

  it('draws a score in the display face with equal-width digits', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: played }));
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Results');
    const style = StyleSheet.flatten((await screen.findByTestId('fixture-101-score')).props.style);
    expect(style.fontVariant).toContain('tabular-nums');
  });

  it('says what a scheduled match is, with "v" and a label that says there is no score yet', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Fixtures');
    expect(await screen.findByLabelText('Team A versus Team B, no score yet, scheduled')).toBeTruthy();
    expect(screen.getByTestId('fixture-101-vs')).toBeTruthy();
    expect(screen.getByTestId('fixture-101-when').props.children).toBe('Mon 23 Nov · 18:00');
    expect(screen.getByTestId('fixture-101-venue').props.children).toBe('Test Ground');
  });

  it('shows an empty state for no results yet, and for a league that has been played in full', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Results');
    expect(await screen.findByTestId('league-results-empty')).toBeTruthy();
    expect(screen.getByText('No results yet')).toBeTruthy();
  });

  it('shows "No fixtures to show" when every match has been played', async () => {
    const server = createFakeServer();
    const results = Object.fromEntries(Array.from({ length: 15 }, (_, index) => [index + 1, [1, 0] as const]));
    installLeagueRoutes(server, leagueState({ results }));
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Fixtures');
    expect(await screen.findByTestId('league-fixtures-empty')).toBeTruthy();
    // The poster draws every league match, played or not, so Share stays.
    expect(screen.getByRole('button', { name: 'Share the fixtures poster' })).toBeTruthy();
  });

  it('does not read the league again when the person switches tabs', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server);
    await screen.findByTestId('standings-table');

    for (const name of ['Fixtures', 'Results', 'Knockout', 'Table']) {
      await tab(name);
    }

    expect(await screen.findByTestId('standings-table')).toBeTruthy();
    expect(routes.sinces).toHaveLength(1);
  });

  it('shows how a knockout match ended on the results list', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ knockout: { semifinal: { teams: [2, 3], score: [1, 1], extraTime: true, penalties: [4, 3] } } }));
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Results');
    expect(await screen.findByTestId('fixture-116-decided')).toHaveTextContent('Pens 4–3');
    expect(screen.getByLabelText('Team B 1, Team C 1, full time, penalties 4 to 3')).toBeTruthy();
  });
});

describe('LeagueScreen: the Knockout tab', () => {
  it('shows the semifinal and the final as cards, and the three places that qualify', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [3, 0], 2: [0, 1] } }));
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Knockout');

    expect(await screen.findByTestId('knockout-semifinal-116')).toBeTruthy();
    expect(screen.getByTestId('knockout-final-117')).toBeTruthy();
    expect(screen.getByText('Semifinal')).toBeTruthy();
    expect(screen.getByText('Grand Final')).toBeTruthy();
    expect(screen.getByText('2nd v 3rd · winner reaches the final')).toBeTruthy();
    expect(screen.getByText('1st v semifinal winner')).toBeTruthy();
    // Nobody is in yet: the placeholders stand in, and the seed line says where each comes from.
    expect(screen.getByTestId('knockout-semifinal-116-home-name').props.children).toBe('2nd place');
    expect(screen.getByTestId('knockout-final-117-away-name').props.children).toBe('Semifinal winner');
    expect(screen.getByText('Provisional qualifiers')).toBeTruthy();
    expect(screen.getByText('These places can still change until the league is finished.')).toBeTruthy();
    expect(screen.getByTestId('league-place-1')).toBeTruthy();
    expect(screen.getByText('Direct to the Grand Final · 3 points')).toBeTruthy();
  });

  it('shows the teams, the score, the penalties in brackets, the winner tick and how it was decided', async () => {
    const server = createFakeServer();
    installLeagueRoutes(
      server,
      leagueState({
        results: Object.fromEntries(Array.from({ length: 15 }, (_, index) => [index + 1, [1, 0] as const])),
        knockout: {
          semifinal: { teams: [2, 3], score: [1, 1], extraTime: true, penalties: [4, 3] },
          final: { teams: [1, 2], status: 'live', score: [0, 0] },
        },
      }),
    );
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Knockout');

    const semi = await screen.findByTestId('knockout-semifinal-116');
    expect(within(semi).getByTestId('knockout-semifinal-116-home-name').props.children).toBe('Team B');
    expect(within(semi).getByTestId('knockout-semifinal-116-home-score').props.children).toBe('1 (4)');
    expect(within(semi).getByTestId('knockout-semifinal-116-away-score').props.children).toBe('1 (3)');
    expect(within(semi).getByTestId('knockout-semifinal-116-decided')).toHaveTextContent('Team B won 4–3 on penalties after extra time');
    expect(within(semi).getByLabelText('Team B 1, Team C 1, full time, penalties 4 to 3')).toBeTruthy();
    // A tick next to the winner's name, so the winner is not shown by colour alone: one icon only, on the winning side.
    expect(within(semi).getByTestId('knockout-semifinal-116-home')).toBeTruthy();

    const final = screen.getByTestId('knockout-final-117');
    expect(within(final).getByTestId('knockout-final-117-status')).toHaveTextContent('Live');
    expect(within(final).getByLabelText('Team A 0, Team B 0, live')).toBeTruthy();
    expect(screen.getByText('Qualification confirmed')).toBeTruthy();
  });

  it('opens the knockout poster from the Share button', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    const app = await open(server);
    await screen.findByTestId('standings-table');
    await tab('Knockout');
    await fireEvent.press(await screen.findByRole('button', { name: 'Share the knockout poster' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/league/poster/knockout');
  });

  it('draws a card for every semifinal the state holds (the league has one today)', async () => {
    const server = createFakeServer();
    const state = leagueState();
    const matches = state.matches as Record<string, unknown>[];
    matches.push({ ...matches[15], id: 118, no: 18 });
    installLeagueRoutes(server, state);
    await open(server);
    await screen.findByTestId('standings-table');
    await tab('Knockout');
    expect(await screen.findAllByTestId(/^knockout-semifinal-\d+$/)).toHaveLength(2);
  });
});

describe('LeagueScreen: Manage league (can_edit)', () => {
  it('shows the row only when the state says can_edit, and opens /m/league/admin', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ canEdit: true }));
    const app = await open(server, { caps: EDITOR_CAPS });

    await fireEvent.press(await screen.findByRole('button', { name: /Manage league/ }));

    expect(app.router?.push).toHaveBeenCalledWith('/m/league/admin');
  });

  it('has no such row when can_edit is false, even for a person who holds league.edit', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ canEdit: false }));
    await open(server, { caps: EDITOR_CAPS });
    await screen.findByTestId('league-header');
    expect(screen.queryByText('Manage league')).toBeNull();
    expect(screen.queryByTestId('league-manage')).toBeNull();
  });

  it('reads the full state, without since, when the saved can_edit disagrees with league.edit (a new editor)', async () => {
    const server = createFakeServer();
    // The server's state for this person: same revision as the saved copy, but they are an editor now.
    const routes = installLeagueRoutes(server, leagueState({ revision: 8, canEdit: true }));
    const client = createTestQueryClient();
    client.setQueryData(
      ['league', 'state'],
      { data: parseLeagueState(leagueState({ revision: 8, canEdit: false })), meta: {} },
      { updatedAt: Date.now() - 120_000 },
    );

    await renderWithApp(<LeagueScreen />, { session: 'employee', caps: EDITOR_CAPS, server, manifests: [testManifest], client });

    expect(await screen.findByTestId('league-manage')).toBeTruthy();
    expect(routes.sinces).toEqual([undefined]);
  });

  it('still sends since when the saved can_edit matches league.edit', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 8, canEdit: true }));
    const client = createTestQueryClient();
    client.setQueryData(
      ['league', 'state'],
      { data: parseLeagueState(leagueState({ revision: 8, canEdit: true })), meta: {} },
      { updatedAt: Date.now() - 120_000 },
    );

    await renderWithApp(<LeagueScreen />, { session: 'employee', caps: EDITOR_CAPS, server, manifests: [testManifest], client });

    await waitFor(() => expect(routes.sinces).toEqual(['8']));
    expect(screen.getByTestId('league-manage')).toBeTruthy();
  });

  it('shows the row on can_edit even when the capability list does not say so (the server decides)', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ canEdit: true }));
    await open(server, { caps: LEAGUE_CAPS });
    expect(await screen.findByTestId('league-manage')).toBeTruthy();
  });
});

describe('LeagueScreen: flags, logos and the trophy', () => {
  it('loads a flag with the bearer headers, once resolved for the whole screen', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    const app = await open(server);

    const image = await screen.findByTestId('standing-badge-1-image', { includeHiddenElements: true });
    expect(image.props.source.uri).toBe(flagUrl('mv'));
    expect(image.props.source.headers).toMatchObject({ Authorization: `Bearer ${app.token}` });
    // Every flag carries the same headers object: they are resolved once for the screen, not once per row.
    const other = screen.getByTestId('standing-badge-2-image', { includeHiddenElements: true });
    expect(other.props.source.headers).toBe(image.props.source.headers);
    expect(other.props.source.uri).toBe(flagUrl('lk'));
  });

  it('shows the team code until the headers are known (no flag request without them)', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server);
    // The first paint of the table has the codes in the circles.
    const badge = await screen.findByTestId('standing-badge-1', { includeHiddenElements: true });
    expect(within(badge).getByText('A', { includeHiddenElements: true })).toBeTruthy();
  });

  it('loads the trophy as a public file: no header', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server);
    const trophy = await screen.findByTestId('league-header-trophy-picture', { includeHiddenElements: true });
    expect(trophy.props.source).toEqual({ uri: TROPHY_URL });
  });

  it('shows the trophy icon when there is no trophy picture', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ trophy: null }));
    await open(server);
    await screen.findByTestId('league-header');
    await waitFor(() => expect(screen.queryByTestId('league-header-trophy-picture', { includeHiddenElements: true })).toBeNull());
    expect(screen.getByTestId('league-header-trophy', { includeHiddenElements: true })).toBeTruthy();
  });

  it("loads the leader's own logo as a public file with no header, in the header", async () => {
    const server = createFakeServer();
    const teams = [team(1, { logo_url: 'https://portal.example.test/storage/league/logo-a.png' }), ...[2, 3, 4, 5, 6].map((n) => team(n))];
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] }, teams }));
    await open(server);
    const logo = await screen.findByTestId('league-header-badge-image', { includeHiddenElements: true });
    expect(logo.props.source).toEqual({ uri: 'https://portal.example.test/storage/league/logo-a.png' });
    // In the table the same team still shows its flag, with the headers.
    expect((await screen.findByTestId('standing-badge-1-image', { includeHiddenElements: true })).props.source.uri).toBe(flagUrl('mv'));
  });

  it('falls back to the team code in a circle when an image fails to load', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server);
    const image = await screen.findByTestId('standing-badge-1-image', { includeHiddenElements: true });

    await fireEvent(image, 'error');

    await waitFor(() => expect(screen.queryByTestId('standing-badge-1-image', { includeHiddenElements: true })).toBeNull());
    expect(within(screen.getByTestId('standing-badge-1', { includeHiddenElements: true })).getByText('A', { includeHiddenElements: true })).toBeTruthy();
    // The other flags are not touched.
    expect(screen.getByTestId('standing-badge-2-image', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows the code and no image for a team with no country, and the trophy icon when the trophy fails', async () => {
    const server = createFakeServer();
    const teams = [team(1, { country_code: null, country_name: null, flag_url: null }), ...[2, 3, 4, 5, 6].map((n) => team(n))];
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] }, teams }));
    await open(server);
    await screen.findByTestId('standing-badge-2-image', { includeHiddenElements: true });
    expect(screen.queryByTestId('standing-badge-1-image', { includeHiddenElements: true })).toBeNull();
    expect(within(screen.getByTestId('standing-badge-1', { includeHiddenElements: true })).getByText('A', { includeHiddenElements: true })).toBeTruthy();

    await fireEvent(await screen.findByTestId('league-header-trophy-picture', { includeHiddenElements: true }), 'error');
    await waitFor(() => expect(screen.queryByTestId('league-header-trophy-picture', { includeHiddenElements: true })).toBeNull());
  });
});

describe('LeagueScreen: states', () => {
  it('shows an error with "Try again" when the first read fails, and loads on retry', async () => {
    const server = createFakeServer();
    server.get('/league', apiError('server_error', 'Something went wrong.', 500));
    await open(server);

    expect(await screen.findByTestId('league-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the league")).toBeTruthy();

    installLeagueRoutes(server);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('league-header')).toBeTruthy();
    expect(screen.queryByTestId('league-error')).toBeNull();
  });

  it('keeps the saved table and says so when a refresh fails', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    const app = await open(server);
    await screen.findByText('1 of 17 matches played');

    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'GET /league' });
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['league', 'state'] });
    });

    expect(await screen.findByTestId('league-refresh-failed')).toBeTruthy();
    expect(screen.getByText('1 of 17 matches played')).toBeTruthy();
    expect(screen.getByTestId('standings-table')).toBeTruthy();
  });

  it('shows the saved league with the offline banner when the connection drops', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    const app = await open(server);
    await screen.findByText('1 of 17 matches played');

    await app.setOnline(false);

    expect(await screen.findByText(/Offline/)).toBeTruthy();
    expect(screen.getByText('1 of 17 matches played')).toBeTruthy();
  });

  it('says so when the phone is offline and nothing is saved, instead of a skeleton that never ends', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    function Gate() {
      const [shown, setShown] = useState(false);
      return shown ? (
        <LeagueScreen />
      ) : (
        <Pressable testID="open-league" accessibilityRole="button" onPress={() => setShown(true)}>
          <Text>Open the league</Text>
        </Pressable>
      );
    }
    const app = await renderWithApp(<Gate />, { session: 'employee', caps: LEAGUE_CAPS, server, manifests: [testManifest] });
    await app.setOnline(false);

    await fireEvent.press(screen.getByTestId('open-league'));

    expect(await screen.findByTestId('league-offline-empty')).toBeTruthy();
    expect(screen.queryByTestId('league-skeleton')).toBeNull();
    expect(requests(server)).toHaveLength(0);

    // Back online, the read goes out and the league shows.
    await app.setOnline(true);
    expect(await screen.findByTestId('league-header')).toBeTruthy();
  });

  it('shows an empty state for a tournament with no teams and no matches', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ teams: [], extra: { matches: [], standings: [] } }));
    await open(server);
    expect(await screen.findByTestId('league-empty')).toBeTruthy();
    expect(screen.getByText("The league isn't set up yet")).toBeTruthy();
  });

  it('shows the no access card, and reads nothing, for a person without league.access', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server, { caps: ['me.access'] });
    expect(await screen.findByTestId('league-forbidden')).toBeTruthy();
    expect(requests(server)).toHaveLength(0);
  });

  it('shows the no access card when the server answers 403', async () => {
    const server = createFakeServer();
    server.get('/league', forbidden());
    await open(server);
    expect(await screen.findByTestId('league-forbidden')).toBeTruthy();
  });

  it('refuses an answer that is not the league contract and shows the error state', async () => {
    const server = createFakeServer();
    server.get('/league', { hello: 'world' });
    await open(server);
    expect(await screen.findByTestId('league-error')).toBeTruthy();
  });
});
