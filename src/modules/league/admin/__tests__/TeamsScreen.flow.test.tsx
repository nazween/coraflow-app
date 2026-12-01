/**
 * The team editor and the trophy through the harness (NL-06 to NL-08): the team sheet (name, country from the list the editors
 * get, logo), the size limits told before an upload, the refusals, and the trophy photo. The photo picker is replaced; the
 * rest is the real screen, sheets, confirms and toasts over a fake league.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { FileError, pickImage } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, validationFailed, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { team } from '../../testing/fixtures';
import { TeamsScreen } from '../screens/TeamsScreen';
import { installFakeLeague, type FakeLeagueOptions } from '../testing/fakeLeague';
import { disabledOf, renderEditor, toastText } from '../testing/helpers';

jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  pickImage: jest.fn(),
  discardPicked: jest.fn(),
}));

const pick = pickImage as jest.Mock;
const PICTURE = { uri: 'file:///cache/picture.jpg', name: 'picture.jpg', type: 'image/jpeg', width: 800, height: 800, size: 1000 };
const MB = 1024 * 1024;

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  pick.mockReset();
});

/** Six teams; team C has no country yet, so India is free for it. */
const teamsWithFreeIndia = () => [1, 2, 3, 4, 5, 6].map((n) => (n === 3 ? team(3, { country_code: null, country_name: null, flag_url: null }) : team(n)));

async function setup(options: FakeLeagueOptions = {}, render: { offline?: boolean } = {}) {
  const server = createFakeServer();
  const league = installFakeLeague(server, { teams: teamsWithFreeIndia(), ...options });
  const app = await renderEditor(<TeamsScreen />, server, render);
  return { server, league, app };
}

const openTeam = async (id: number) => fireEvent.press(await screen.findByTestId(`league-team-row-${id}`));
const calls = (server: FakeServer, pattern: string) => server.requests(pattern);

describe('the list', () => {
  it('shows every team with its country, and the trophy photo section with its size limit', async () => {
    await setup();
    const row = await screen.findByTestId('league-team-row-1');
    expect(within(row).getByText('Team A')).toBeTruthy();
    expect(within(row).getByText('Maldives')).toBeTruthy();
    expect(within(screen.getByTestId('league-team-row-3')).getByText('No country yet')).toBeTruthy();
    expect(screen.getAllByTestId(/^league-team-row-\d+$/)).toHaveLength(6);
    expect(screen.getByText('JPG, PNG or WebP, up to 8 MB.')).toBeTruthy();
  });

  it('says the picks are locked and does not open a team, while the trophy stays open', async () => {
    await setup({ teamsLocked: true });
    expect(await screen.findByText('Team picks are locked')).toBeTruthy();
    expect(screen.getByText('Team picks were locked on 20 Nov.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('league-team-row-1'));
    expect(screen.queryByTestId('league-team-save')).toBeNull();
    expect(disabledOf('league-trophy-pick')).toBe(false);
  });
});

describe('the team sheet: name and country', () => {
  it('picks the country from the list, names the team after it, and saves both', async () => {
    const { server, league, app } = await setup();
    await openTeam(3);

    expect((await screen.findByTestId('league-team-name')).props.value).toBe('Team C');
    // A country another team plays as is shown with that team's letter and cannot be picked.
    const taken = screen.getByRole('radio', { name: 'Maldives, already played by Team A' });
    expect(taken.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('radio', { name: 'No country', checked: true })).toBeTruthy();
    expect(disabledOf('league-team-save')).toBe(true);

    await fireEvent.press(screen.getByRole('radio', { name: 'India' }));
    expect(screen.getByTestId('league-team-name').props.value).toBe('India');
    await fireEvent.press(screen.getByTestId('league-team-save'));

    await waitFor(() => expect(calls(server, 'PATCH /league/teams/:id')).toHaveLength(1));
    expect(calls(server, 'PATCH /league/teams/:id')[0].path).toBe('/league/teams/3');
    expect(calls(server, 'PATCH /league/teams/:id')[0].body).toEqual({ name: 'India', country_code: 'in' });
    await waitFor(() => expect(toastText()).toBe('Team C saved.'));
    const cached = app.client.getQueryData<{ data: { revision: number; teams: { id: number; name: string; country_code: string }[] } }>(['league', 'state']);
    expect(cached?.data.revision).toBe(league.state.revision);
    expect(cached?.data.teams.find((item) => item.id === 3)).toMatchObject({ name: 'India', country_code: 'in' });
    expect(server.requests('GET /league')).toHaveLength(1);
    expect(within(screen.getByTestId('league-team-row-3')).getByText('India')).toBeTruthy();
  });

  it('keeps a name that was typed when the country is picked', async () => {
    const { server } = await setup();
    await openTeam(3);
    await fireEvent.changeText(await screen.findByTestId('league-team-name'), 'Blue Sharks');
    await fireEvent.press(screen.getByRole('radio', { name: 'India' }));
    expect(screen.getByTestId('league-team-name').props.value).toBe('Blue Sharks');
    await fireEvent.press(screen.getByTestId('league-team-save'));

    await waitFor(() => expect(calls(server, 'PATCH /league/teams/:id')).toHaveLength(1));
    expect(calls(server, 'PATCH /league/teams/:id')[0].body).toEqual({ name: 'Blue Sharks', country_code: 'in' });
  });

  it('refuses an empty name before anything is sent', async () => {
    const { server } = await setup();
    await openTeam(3);
    await fireEvent.changeText(await screen.findByTestId('league-team-name'), '   ');
    await fireEvent.press(screen.getByTestId('league-team-save'));

    expect(await screen.findByText('Enter a team name.')).toBeTruthy();
    expect(calls(server, 'PATCH /league/teams/:id')).toHaveLength(0);
  });

  it('shows the server\'s message when the team picks have been locked meanwhile (teams_locked)', async () => {
    const { server, league } = await setup();
    await openTeam(3);
    await fireEvent.changeText(await screen.findByTestId('league-team-name'), 'Blue Sharks');
    league.flags.teamsLocked = true;
    await fireEvent.press(screen.getByTestId('league-team-save'));

    await waitFor(() => expect(toastText()).toBe('The team picks are final: names, countries and logos can no longer change.'));
    expect(calls(server, 'PATCH /league/teams/:id')).toHaveLength(1);
    expect(screen.getByTestId('league-team-save')).toBeTruthy();
  });

  it('shows a message of the server next to the country when it is refused', async () => {
    const { server } = await setup();
    // Another editor gave India to another team a moment ago.
    server.failNext(validationFailed({ country_code: ['That country already plays as another team.'] }), { match: 'PATCH /league/teams/:id' });
    await openTeam(3);
    await fireEvent.press(await screen.findByRole('radio', { name: 'India' }));
    await fireEvent.press(screen.getByTestId('league-team-save'));

    expect(await screen.findByText('That country already plays as another team.')).toBeTruthy();
    expect(screen.getByTestId('league-team-save')).toBeTruthy();
  });
});

describe('the logo', () => {
  it('tells the limit before the person chooses, then uploads the picture as the part "image"', async () => {
    const { server, league } = await setup();
    pick.mockResolvedValue(PICTURE);
    await openTeam(1);

    expect(await screen.findByText('JPG, PNG or WebP, up to 4 MB.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Upload logo' }));

    await waitFor(() => expect(calls(server, 'POST /league/teams/:id/logo')).toHaveLength(1));
    expect(pick).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'library', maxBytes: 4 * MB, tooLargeMessage: 'That picture is larger than 4 MB. Choose a smaller one.' }),
    );
    expect(calls(server, 'POST /league/teams/:id/logo')[0].path).toBe('/league/teams/1/logo');
    expect(league.uploads).toEqual([{ path: '/league/teams/1/logo', parts: ['image'] }]);
    await waitFor(() => expect(toastText()).toBe('Logo uploaded.'));
    // The answer's state is in the cache: the sheet now offers Replace and Remove, with no second read of the league.
    expect(await screen.findByRole('button', { name: 'Replace logo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove logo' })).toBeTruthy();
    expect(server.requests('GET /league')).toHaveLength(1);
  });

  it('says the picture is too large, in the words of the limit, and sends nothing', async () => {
    const { server } = await setup();
    pick.mockRejectedValue(new FileError({ status: 0, code: 'file_too_large', message: 'That picture is larger than 4 MB. Choose a smaller one.' }));
    await openTeam(1);
    await fireEvent.press(await screen.findByRole('button', { name: 'Upload logo' }));

    await waitFor(() => expect(toastText()).toBe('That picture is larger than 4 MB. Choose a smaller one.'));
    expect(calls(server, 'POST /league/teams/:id/logo')).toHaveLength(0);
  });

  it('explains a refused photo permission, and sends nothing when the picker is closed', async () => {
    const { server } = await setup();
    await openTeam(1);

    pick.mockResolvedValueOnce({ denied: true, permission: 'library', canAskAgain: false });
    await fireEvent.press(await screen.findByRole('button', { name: 'Upload logo' }));
    await waitFor(() => expect(toastText()).toBe('Allow CoraFlow to use your photos in Settings, then try again.'));

    resetToasts();
    pick.mockResolvedValueOnce({ canceled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Upload logo' }));
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    expect(toastText()).toBeNull();
    expect(calls(server, 'POST /league/teams/:id/logo')).toHaveLength(0);
  });

  it('shows the server\'s message when the picks are locked (teams_locked) and keeps the sheet', async () => {
    const { server, league } = await setup();
    pick.mockResolvedValue(PICTURE);
    await openTeam(1);
    await screen.findByRole('button', { name: 'Upload logo' });
    league.flags.teamsLocked = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Upload logo' }));

    await waitFor(() => expect(toastText()).toBe('The team picks are final: names, countries and logos can no longer change.'));
    expect(calls(server, 'POST /league/teams/:id/logo')).toHaveLength(1);
  });

  it('removes the logo only after a destructive confirm', async () => {
    const { server } = await setup({ teams: [1, 2, 3, 4, 5, 6].map((n) => (n === 1 ? team(1, { logo_url: 'https://portal.example.test/storage/league/logos/a.png' }) : team(n))) });
    await openTeam(1);

    await fireEvent.press(await screen.findByRole('button', { name: 'Remove logo' }));
    expect(await screen.findByText('Remove this logo?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByText('Remove this logo?')).toBeNull());
    expect(calls(server, 'DELETE /league/teams/:id/logo')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Remove logo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(calls(server, 'DELETE /league/teams/:id/logo')).toHaveLength(1));
    expect(calls(server, 'DELETE /league/teams/:id/logo')[0].path).toBe('/league/teams/1/logo');
    await waitFor(() => expect(toastText()).toBe('Logo removed.'));
    expect(await screen.findByRole('button', { name: 'Upload logo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove logo' })).toBeNull();
  });
});

describe('the trophy photo', () => {
  it('tells the 8 MB limit, uploads the picture, and shows Replace and "Use drawn trophy" afterwards', async () => {
    const { server, league } = await setup({ trophy: null });
    pick.mockResolvedValue(PICTURE);
    await screen.findByTestId('league-admin-trophy');

    expect(screen.getByText('Until a photo is uploaded, a drawn trophy is shown.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use drawn trophy' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Upload photo' }));

    await waitFor(() => expect(calls(server, 'POST /league/trophy')).toHaveLength(1));
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ maxBytes: 8 * MB, tooLargeMessage: 'That picture is larger than 8 MB. Choose a smaller one.' }));
    expect(league.uploads).toEqual([{ path: '/league/trophy', parts: ['image'] }]);
    await waitFor(() => expect(toastText()).toBe('Trophy photo uploaded.'));
    expect(await screen.findByRole('button', { name: 'Replace photo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use drawn trophy' })).toBeTruthy();
    expect(server.requests('GET /league')).toHaveLength(1);
  });

  it('says a picture over 8 MB is too large', async () => {
    const { server } = await setup({ trophy: null });
    pick.mockRejectedValue(new FileError({ status: 0, code: 'file_too_large', message: 'That picture is larger than 8 MB. Choose a smaller one.' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Upload photo' }));

    await waitFor(() => expect(toastText()).toBe('That picture is larger than 8 MB. Choose a smaller one.'));
    expect(calls(server, 'POST /league/trophy')).toHaveLength(0);
  });

  it('goes back to the drawn trophy after a destructive confirm', async () => {
    const { server, app } = await setup();
    await fireEvent.press(await screen.findByRole('button', { name: 'Use drawn trophy' }));

    expect(await screen.findByText('Go back to the drawn trophy?')).toBeTruthy();
    expect(calls(server, 'DELETE /league/trophy')).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove photo' }));

    await waitFor(() => expect(calls(server, 'DELETE /league/trophy')).toHaveLength(1));
    await waitFor(() => expect(toastText()).toBe('Trophy photo removed.'));
    const cached = app.client.getQueryData<{ data: { tournament: { trophy_url: string | null } } }>(['league', 'state']);
    expect(cached?.data.tournament.trophy_url).toBeNull();
    expect(await screen.findByRole('button', { name: 'Upload photo' })).toBeTruthy();
  });
});

describe('without a connection', () => {
  it('greys every control that writes', async () => {
    const { app } = await setup();
    await screen.findByTestId('league-team-row-1');
    await app.setOnline(false);

    expect(await screen.findByText("Offline · the league can't be changed")).toBeTruthy();
    expect(screen.getByTestId('league-team-row-1').props.accessibilityState).toMatchObject({ disabled: true });
    expect(disabledOf('league-trophy-pick')).toBe(true);
    expect(disabledOf('league-trophy-remove')).toBe(true);
  });
});
