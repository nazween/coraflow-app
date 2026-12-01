/**
 * Who sees the editor screens (NL-05 to NL-13, plan section 5.5): only a person whose league state says `can_edit`. Every route
 * of the editor shows the "no access" state otherwise, with no control that writes, and asks for nothing but the league.
 * The menu is the one door in: four rows, each a route string.
 */
import type React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { LogScreen } from '../screens/LogScreen';
import { MatchesScreen } from '../screens/MatchesScreen';
import { MenuScreen } from '../screens/MenuScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TeamsScreen } from '../screens/TeamsScreen';
import { auditEntry, installFakeLeague } from '../testing/fakeLeague';
import { renderEditor } from '../testing/helpers';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

const SCREENS: [string, () => React.ReactElement, string[]][] = [
  ['/m/league/admin', () => <MenuScreen />, ['league-admin-matches-row', 'league-admin-log-row']],
  ['/m/league/admin/matches', () => <MatchesScreen />, ['league-match-row-101']],
  ['/m/league/admin/teams', () => <TeamsScreen />, ['league-team-row-1', 'league-trophy-pick']],
  ['/m/league/admin/settings', () => <SettingsScreen />, ['league-tiebreaks', 'league-reseed']],
  ['/m/league/admin/log', () => <LogScreen />, ['league-log-list']],
];

function requestedPaths(server: FakeServer): string[] {
  return server.requests(() => true).map((request) => `${request.method} ${request.path}`);
}

describe.each(SCREENS)('%s', (_route, screenOf, controls) => {
  it('shows the "no access" state, with no control, to a person who cannot edit the league', async () => {
    const server = createFakeServer();
    installFakeLeague(server, { canEdit: false, audit: [auditEntry(1)] });
    await renderEditor(screenOf(), server, { caps: ['league.access', 'league.menu'] });

    expect(await screen.findByTestId('league-admin-forbidden')).toBeTruthy();
    expect(screen.getByText("You can't change the league")).toBeTruthy();
    for (const testID of controls) expect(screen.queryByTestId(testID)).toBeNull();
    // Of everything the league has, only the league itself was read: no change log, and no write.
    expect(requestedPaths(server).filter((path) => path.includes(' /league'))).toEqual(['GET /league']);
  });

  it('shows the "no access" state when the server refuses the read (403)', async () => {
    const server = createFakeServer();
    installFakeLeague(server, { audit: [auditEntry(1)] });
    server.failNext(apiError('forbidden', "You don't have access to this.", 403), { match: 'GET /league', times: 5 });
    await renderEditor(screenOf(), server);

    expect(await screen.findByTestId('league-admin-forbidden')).toBeTruthy();
    for (const testID of controls) expect(screen.queryByTestId(testID)).toBeNull();
  });

  it('shows its controls to an editor', async () => {
    const server = createFakeServer();
    installFakeLeague(server, { audit: [auditEntry(1)] });
    await renderEditor(screenOf(), server);

    expect(await screen.findByTestId(controls[0])).toBeTruthy();
    expect(screen.queryByTestId('league-admin-forbidden')).toBeNull();
  });
});

describe('a person who stops being an editor', () => {
  it('sees the "no access" state once the league is read again', async () => {
    const server = createFakeServer();
    const league = installFakeLeague(server, { audit: [] });
    const app = await renderEditor(<MatchesScreen />, server);
    await screen.findByTestId('league-match-row-101');

    league.state.can_edit = false;
    league.bump();
    await app.client.invalidateQueries({ queryKey: ['league', 'state'] });

    expect(await screen.findByTestId('league-admin-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('league-match-row-101')).toBeNull();
  });
});

describe('the menu', () => {
  it('has a row for each editor screen, each opening its route', async () => {
    const server = createFakeServer();
    installFakeLeague(server, { audit: [] });
    const app = await renderEditor(<MenuScreen />, server);
    await screen.findByTestId('league-admin-matches-row');

    expect(screen.getByText('Manage league')).toBeTruthy();
    expect(screen.getByTestId('league-admin-name').props.children).toBe('Test National League 2026');

    const rows: [string, string][] = [
      ['league-admin-matches-row', '/m/league/admin/matches'],
      ['league-admin-teams-row', '/m/league/admin/teams'],
      ['league-admin-settings-row', '/m/league/admin/settings'],
      ['league-admin-log-row', '/m/league/admin/log'],
    ];
    for (const [testID, route] of rows) {
      await fireEvent.press(screen.getByTestId(testID));
      await waitFor(() => expect(app.router?.push).toHaveBeenCalledWith(route));
    }
  });

  it('says in words when the picks are locked and how many teams are tied', async () => {
    const server = createFakeServer();
    installFakeLeague(server, { teamsLocked: true, ties: [{ team_ids: [1, 2], from: 2, to: 3 }] });
    await renderEditor(<MenuScreen />, server);

    expect(await screen.findByText('Locked')).toBeTruthy();
    expect(screen.getByText('1 tied')).toBeTruthy();
  });
});
