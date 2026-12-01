import { StyleSheet } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Sharing from 'expo-sharing';
import { ImageFormat, makeImageFromView } from '@shopify/react-native-skia';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { parseLeagueState } from '../schemas';
import { IMAGE_WAIT_MS, PosterScreen } from '../screens/PosterScreen';
import { LEAGUE_CAPS, TROPHY_URL, flagUrl, installLeagueRoutes, leagueState, team } from '../testing/fixtures';

// The Skia call is the one native thing the poster needs. It is replaced here; the flow around it is what is tested.
jest.mock('@shopify/react-native-skia', () => ({
  makeImageFromView: jest.fn(),
  ImageFormat: { JPEG: 3, PNG: 4, WEBP: 6 },
}));

const makeImage = makeImageFromView as unknown as jest.Mock;
const shareAsync = Sharing.shareAsync as unknown as jest.Mock;
const isAvailable = Sharing.isAvailableAsync as unknown as jest.Mock;
// Already 1080 pixels wide, so the share draws no smaller copy (posterShare.test.ts covers that step).
const picture = { width: () => 1080, height: () => 2000, encodeToBase64: jest.fn(() => 'UE5H'), dispose: jest.fn() };

// The saved cache of one test would reach the next one: these tests run with the league left out of it.
const testManifest = { ...manifest, persist: false };

beforeEach(() => {
  resetNetMonitor();
  picture.encodeToBase64.mockClear().mockReturnValue('UE5H');
  picture.dispose.mockClear();
  makeImage.mockReset().mockResolvedValue(picture);
  shareAsync.mockReset().mockResolvedValue(undefined);
  isAvailable.mockReset().mockResolvedValue(true);
});

async function open(server: FakeServer, type: string | undefined, options: { caps?: string[] } = {}) {
  return renderWithApp(<PosterScreen type={type} />, {
    session: 'employee',
    caps: options.caps ?? LEAGUE_CAPS,
    server,
    manifests: [testManifest],
  });
}

const HIDDEN = { includeHiddenElements: true } as const;

/** The poster that is captured, off screen (the preview has the same test ids, so every query is scoped). */
const capture = () => within(screen.getByTestId('poster-capture-host', HIDDEN));

/** Every picture of the captured poster that is loading. */
const pictures = () => capture().queryAllByTestId(/-(image|picture)$/, HIDDEN);

/** Every captured picture answers at once, in one update: the way a screen full of cached flags would. */
async function settleAll(event: 'load' | 'error') {
  await act(async () => {
    for (const image of pictures()) image.props[event === 'load' ? 'onLoad' : 'onError']?.();
  });
}

async function waitForPictures(count: number) {
  await waitFor(() => expect(pictures()).toHaveLength(count));
}

const shareButton = () => screen.getByRole('button', { name: /Share poster|Making the picture/ });

describe('PosterScreen: the poster view', () => {
  it('draws the poster as a view 1080 points wide, off screen, that keeps its own native view', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] } }));
    await open(server, 'fixtures');

    const host = await screen.findByTestId('poster-capture-host', HIDDEN);
    const poster = within(host).getByTestId('poster-capture', HIDDEN);
    expect(StyleSheet.flatten(poster.props.style).width).toBe(1080);
    // Android must keep a real view for the snapshot.
    expect(poster.props.collapsable).toBe(false);
    // Off screen, and out of the way of touches and screen readers.
    const hostStyle = StyleSheet.flatten(host.props.style);
    expect(hostStyle.position).toBe('absolute');
    expect(hostStyle.left).toBeLessThan(-1080);
    expect(host.props.pointerEvents).toBe('none');
    expect(host.props.accessibilityElementsHidden).toBe(true);
  });

  it('shows a preview of the same poster, scaled to the width of the screen', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server, 'fixtures');

    const scaled = await screen.findByTestId('poster-preview-scaled', HIDDEN);
    const style = StyleSheet.flatten(scaled.props.style);
    expect(style.width).toBe(1080);
    const [{ scale }] = style.transform as [{ scale: number }];
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThan(1);
    const preview = screen.getByTestId('poster-preview');
    expect(preview.props.accessibilityLabel).toBe('Test National League 2026 poster: 15 league matches');
    expect(StyleSheet.flatten(preview.props.style).width).toBeCloseTo(1080 * scale, 3);
  });

  it('puts the title, the date, the matches with their scores, and the trophy on the fixtures poster', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ results: { 1: [2, 1] }, live: { 2: [0, 0] } }));
    await open(server, 'fixtures');
    await screen.findByTestId('poster-capture-host', HIDDEN);

    expect(capture().getByTestId('poster-capture-heading', HIDDEN).props.children).toBe('TEST NATIONAL LEAGUE 2026');
    expect(capture().getByTestId('poster-capture-title', HIDDEN).props.children).toBe('MATCH FIXTURES');
    expect(capture().getByTestId('poster-capture-date', HIDDEN).props.children).toMatch(/^Updated \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(capture().getAllByTestId(/^poster-fixture-\d+$/, HIDDEN)).toHaveLength(15);
    const first = capture().getByTestId('poster-fixture-101', HIDDEN);
    expect(within(first).getByText('2 – 1', HIDDEN)).toBeTruthy();
    expect(within(first).getByText('MATCH 01', HIDDEN)).toBeTruthy();
    expect(within(first).getByText('Mon 23 Nov · 18:00 · FT', HIDDEN)).toBeTruthy();
    expect(within(first).getByText('Team A', HIDDEN)).toBeTruthy();
    expect(within(capture().getByTestId('poster-fixture-102', HIDDEN)).getByText('Mon 23 Nov · 19:00 · LIVE', HIDDEN)).toBeTruthy();
    expect(within(capture().getByTestId('poster-fixture-103', HIDDEN)).getByText('VS', HIDDEN)).toBeTruthy();
    expect(capture().getByTestId('poster-capture-trophy', HIDDEN)).toBeTruthy();
    expect(capture().queryByTestId('poster-capture-champion', HIDDEN)).toBeNull();
  });

  it('draws the knockout poster: the places, the semifinal, the final and the champion', async () => {
    const server = createFakeServer();
    installLeagueRoutes(
      server,
      leagueState({
        results: { 1: [2, 1] },
        champion: 1,
        knockout: { semifinal: { teams: [2, 3], score: [1, 0] }, final: { teams: [1, 2], score: [3, 2] } },
      }),
    );
    await open(server, 'knockout');
    await screen.findByTestId('poster-capture-host', HIDDEN);

    expect(capture().getByTestId('poster-capture-title', HIDDEN).props.children).toBe('KNOCKOUT STAGE');
    expect(capture().queryAllByTestId(/^poster-fixture-\d+$/, HIDDEN)).toHaveLength(0);
    expect(capture().getByTestId('poster-place-1', HIDDEN)).toBeTruthy();
    expect(within(capture().getByTestId('poster-place-1', HIDDEN)).getByText('Team A', HIDDEN)).toBeTruthy();
    expect(capture().getByTestId('poster-semifinal', HIDDEN)).toBeTruthy();
    expect(within(capture().getByTestId('poster-grand-final', HIDDEN)).getByText('Team A', HIDDEN)).toBeTruthy();
    expect(capture().getByTestId('poster-capture-champion-name', HIDDEN).props.children).toBe('Team A');
    expect(capture().getByTestId('poster-capture-champion-trophy', HIDDEN)).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Knockout poster' })).toBeTruthy();
  });
});

describe('PosterScreen: the Share button waits for the pictures (NL-02)', () => {
  it('is off while the flags and the trophy load, and on once every one has loaded', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server, 'fixtures');

    // Before the headers are known no flag can load: the button is off and says why.
    expect(await screen.findByTestId('poster-share')).toBeDisabled();
    expect(screen.getByTestId('poster-waiting')).toBeTruthy();

    // 15 matches, two flags each, and the trophy.
    await waitForPictures(31);
    const images = pictures();
    expect(screen.getByTestId('poster-share')).toBeDisabled();

    // All but the last one: still off.
    await act(async () => {
      for (const image of images.slice(0, -1)) image.props.onLoad();
    });
    expect(screen.getByTestId('poster-share')).toBeDisabled();
    expect(screen.getByText('Loading the flags and the trophy…')).toBeTruthy();

    await act(async () => {
      images[images.length - 1].props.onLoad();
    });
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
    expect(screen.queryByTestId('poster-waiting')).toBeNull();
  });

  it('waits again when a new state changes a flag while the poster is open', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ revision: 5 }));
    const app = await open(server, 'fixtures');
    await waitForPictures(31);
    await settleAll('load');
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());

    // A notice brings revision 6: Team A now plays under another flag.
    const teams = [1, 2, 3, 4, 5, 6].map((n) => (n === 1 ? team(1, { country_code: 'np', country_name: 'Nepal', flag_url: flagUrl('np') }) : team(n)));
    await act(async () => {
      app.client.setQueryData(['league', 'state'], { data: parseLeagueState(leagueState({ revision: 6, teams })), meta: {} });
    });

    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeDisabled());
    expect(screen.getByTestId('poster-waiting')).toBeTruthy();
    await waitForPictures(31);
    await settleAll('load');
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
  });

  it('stays on when a new state leaves every picture as it was', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server, leagueState({ revision: 5 }));
    const app = await open(server, 'fixtures');
    await waitForPictures(31);
    await settleAll('load');
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());

    await act(async () => {
      app.client.setQueryData(['league', 'state'], { data: parseLeagueState(leagueState({ revision: 6, results: { 1: [1, 0] } })), meta: {} });
    });

    expect(screen.getByTestId('poster-share')).toBeEnabled();
  });

  it('counts a picture that fails to load as done: the team code shows instead, and Share is on', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server, 'fixtures');
    await waitForPictures(31);

    await settleAll('error');

    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
    // The flags are gone from the captured poster and the codes are what is left.
    expect(pictures()).toHaveLength(0);
    expect(within(capture().getByTestId('poster-fixture-101-home-badge', HIDDEN)).getByText('A', HIDDEN)).toBeTruthy();
  });

  it('is on at once when there is nothing to load: no trophy picture, and teams with no flags', async () => {
    const server = createFakeServer();
    const teams = [1, 2, 3, 4, 5, 6].map((n) => ({
      id: n,
      code: 'ABCDEF'[n - 1],
      name: `Team ${'ABCDEF'[n - 1]}`,
      country_code: null,
      country_name: null,
      flag_url: null,
      logo_url: null,
    }));
    installLeagueRoutes(server, leagueState({ trophy: null, teams }));
    await open(server, 'fixtures');

    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
    expect(pictures()).toHaveLength(0);
  });

  it('turns on after the wait even if a picture never answers, so a slow network cannot lock the button', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    try {
      const server = createFakeServer();
      installLeagueRoutes(server);
      await open(server, 'fixtures');
      await waitForPictures(31);
      expect(screen.getByTestId('poster-share')).toBeDisabled();

      await act(async () => {
        jest.advanceTimersByTime(IMAGE_WAIT_MS + 100);
      });

      await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
    } finally {
      jest.useRealTimers();
    }
  });

  it('loads a flag with the headers of the signed-in person, and the trophy with none', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    const app = await open(server, 'fixtures');
    await waitForPictures(31);

    const flag = capture().getByTestId('poster-fixture-101-home-badge-image', HIDDEN);
    expect(flag.props.source.uri).toBe(flagUrl('mv'));
    expect(flag.props.source.headers).toMatchObject({ Authorization: `Bearer ${app.token}` });
    expect(capture().getByTestId('poster-capture-trophy-picture', HIDDEN).props.source).toEqual({ uri: TROPHY_URL });
  });
});

describe('PosterScreen: sharing the picture', () => {
  async function ready(server: FakeServer, type = 'fixtures') {
    const app = await open(server, type);
    await waitForPictures(type === 'fixtures' ? 31 : 2);
    await settleAll('load');
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
    return app;
  }

  it('takes a picture of the captured view, saves it as a PNG and opens the share sheet', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await ready(server);

    await fireEvent.press(screen.getByTestId('poster-share'));

    await waitFor(() => expect(shareAsync).toHaveBeenCalledTimes(1));
    // The ref of the picture is the captured poster's own view.
    expect(makeImage).toHaveBeenCalledTimes(1);
    expect(makeImage.mock.calls[0][0].current).toBeTruthy();
    expect(picture.encodeToBase64).toHaveBeenCalledWith(ImageFormat.PNG, 100);
    const [uri, options] = shareAsync.mock.calls[0];
    expect(uri).toContain('league-posters/national-league-fixtures.png');
    expect(options).toEqual({ mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Match fixtures' });
    // The button is back, and no error was shown.
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
    expect(screen.queryByText("Couldn't make the poster. Try again.")).toBeNull();
  });

  it('shares the knockout poster under its own name', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await ready(server, 'knockout');
    await fireEvent.press(screen.getByTestId('poster-share'));
    await waitFor(() => expect(shareAsync).toHaveBeenCalledTimes(1));
    expect(shareAsync.mock.calls[0][0]).toContain('national-league-knockout.png');
    expect(shareAsync.mock.calls[0][1].dialogTitle).toBe('Knockout stage');
  });

  it('shows the button as busy while the picture is made, and ignores a second press', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await ready(server);
    let release: (value: unknown) => void = () => undefined;
    makeImage.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    await fireEvent.press(screen.getByTestId('poster-share'));
    await waitFor(() => expect(shareButton().props.accessibilityState).toMatchObject({ busy: true }));
    await fireEvent.press(screen.getByTestId('poster-share'));
    expect(makeImage).toHaveBeenCalledTimes(1);

    await act(async () => {
      release(picture);
    });
    await waitFor(() => expect(shareAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());
  });

  it('says so and lets the person try again when the picture cannot be made', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await ready(server);
    makeImage.mockRejectedValueOnce(new Error('Invalid view tag'));

    await fireEvent.press(screen.getByTestId('poster-share'));

    expect(await screen.findByText("Couldn't make the poster. Try again.")).toBeTruthy();
    expect(shareAsync).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId('poster-share')).toBeEnabled());

    await fireEvent.press(screen.getByTestId('poster-share'));
    await waitFor(() => expect(shareAsync).toHaveBeenCalledTimes(1));
  });

  it('says so when the phone has no share sheet', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await ready(server);
    isAvailable.mockResolvedValue(false);

    await fireEvent.press(screen.getByTestId('poster-share'));

    expect(await screen.findByText("Sharing isn't available on this phone.")).toBeTruthy();
    expect(makeImage).not.toHaveBeenCalled();
  });
});

describe('PosterScreen: states', () => {
  it('shows "not found" for a poster that does not exist, and reads nothing', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server, 'results');
    expect(await screen.findByTestId('poster-not-found')).toBeTruthy();
    expect(server.requests('GET /league')).toHaveLength(0);
  });

  it('shows "not found" when the route has no type at all', async () => {
    const server = createFakeServer();
    await open(server, undefined);
    expect(await screen.findByTestId('poster-not-found')).toBeTruthy();
  });

  it('shows the no access card for a person without league.access', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    await open(server, 'fixtures', { caps: ['me.access'] });
    expect(await screen.findByTestId('poster-forbidden')).toBeTruthy();
    expect(server.requests('GET /league')).toHaveLength(0);
  });

  it('shows the no access card when the server answers 403', async () => {
    const server = createFakeServer();
    server.get('/league', forbidden());
    await open(server, 'fixtures');
    expect(await screen.findByTestId('poster-forbidden')).toBeTruthy();
  });

  it('shows a skeleton while the league loads', async () => {
    const server = createFakeServer();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/league', async () => {
      await held;
      return ok(leagueState());
    });
    await open(server, 'fixtures');

    expect(await screen.findByTestId('poster-skeleton')).toBeTruthy();
    await act(async () => {
      release();
    });
    expect(await screen.findByTestId('poster-preview')).toBeTruthy();
  });

  it('shows an error with "Try again" when the league cannot be read', async () => {
    const server = createFakeServer();
    server.get('/league', apiError('server_error', 'Something went wrong.', 500));
    await open(server, 'fixtures');
    expect(await screen.findByTestId('poster-error')).toBeTruthy();

    installLeagueRoutes(server);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('poster-preview')).toBeTruthy();
  });

  it('draws from the state the league screen already read, with no second request while it is fresh', async () => {
    const server = createFakeServer();
    const routes = installLeagueRoutes(server, leagueState({ revision: 9, results: { 1: [2, 1] } }));
    const client = createTestQueryClient();
    client.setQueryData(['league', 'state'], { data: parseLeagueState(leagueState({ revision: 9, results: { 1: [2, 1] } })), meta: {} });

    await renderWithApp(<PosterScreen type="fixtures" />, { session: 'employee', caps: LEAGUE_CAPS, server, manifests: [testManifest], client });

    expect(await screen.findByTestId('poster-preview')).toBeTruthy();
    expect(within(await capture().findByTestId('poster-fixture-101', HIDDEN)).getByText('2 – 1', HIDDEN)).toBeTruthy();
    expect(routes.sinces).toEqual([]);
  });

  it('shows the offline banner and still draws the poster from the saved state', async () => {
    const server = createFakeServer();
    installLeagueRoutes(server);
    const app = await open(server, 'fixtures');
    await screen.findByTestId('poster-preview');

    await app.setOnline(false);

    expect(await screen.findByText(/Offline/)).toBeTruthy();
    expect(screen.getByTestId('poster-preview')).toBeTruthy();
  });
});
