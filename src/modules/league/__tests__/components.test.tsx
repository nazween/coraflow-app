import { StyleSheet } from 'react-native';
import { render, screen, within } from '@testing-library/react-native';

import { authHeaders } from '@/lib/api';
import { configureTestToken, forgetTestToken, portalAddress, portalSource } from '@/lib/api/testing/portalToken';

import { ThemeProvider } from '@/ui';
import { darkColors, lightColors } from '@/ui/theme';

import { FlagHeadersProvider } from '../components/FlagHeaders';
import { Poster } from '../components/Poster';
import { TeamBadge } from '../components/TeamBadge';
import { TrophyImage } from '../components/TrophyImage';
import { buildPoster } from '../posterModel';
import { parseLeagueState, type LeagueTeam } from '../schemas';
import { flagUrl, leagueState, team } from '../testing/fixtures';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, authHeaders: jest.fn() };
});

const headersMock = authHeaders as unknown as jest.Mock;
const HEADERS = { Authorization: 'Bearer test-token', 'User-Agent': 'CoraFlow/test', 'X-App-Version': '3.0.0' };
const HIDDEN = { includeHiddenElements: true } as const;
const LOGO = 'https://portal.example.test/storage/league/logo-a.png';

const teamOf = (n: number, overrides: Record<string, unknown> = {}): LeagueTeam =>
  parseLeagueState({ revision: 1, tournament: {}, teams: [team(n, overrides)] }).teams[0];

beforeEach(() => {
  headersMock.mockReset().mockResolvedValue(HEADERS);
});

describe('TeamBadge', () => {
  it('loads the flag as {uri, headers}', async () => {
    await render(<TeamBadge team={teamOf(1)} headers={HEADERS} />);
    const image = screen.getByTestId('team-badge-image', HIDDEN);
    expect(image.props.source).toEqual({ uri: flagUrl('mv'), headers: HEADERS });
    expect(image.props.contentFit).toBe('cover');
  });

  it('shows the team code, and loads nothing, until the flag headers are known', async () => {
    const view = await render(<TeamBadge team={teamOf(1)} headers={null} />);
    expect(screen.getByText('A', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('team-badge-image', HIDDEN)).toBeNull();

    await view.rerender(<TeamBadge team={teamOf(1)} headers={HEADERS} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source.headers).toEqual(HEADERS);
  });

  it('sends the bearer only to the portal: a flag on another host loads as it is, with no header and no waiting', async () => {
    const other = teamOf(1, { flag_url: 'https://flags.example.test/mv.png' });
    const settled = jest.fn();
    await render(<TeamBadge team={other} headers={null} onSettled={settled} />);
    const image = screen.getByTestId('team-badge-image', HIDDEN);
    expect(image.props.source).toEqual({ uri: 'https://flags.example.test/mv.png' });

    image.props.onLoad();
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('does not mistake a look-alike host for the portal', async () => {
    const tricky = teamOf(1, { flag_url: 'https://portal.coracoraresorts.com.evil.example.test/api/v1/league/flags/png/mv' });
    await render(<TeamBadge team={tricky} headers={HEADERS} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source.headers).toBeUndefined();
  });

  it('prefers the logo, which is a public file with no header, and falls back to the flag', async () => {
    const withLogo = teamOf(1, { logo_url: LOGO });
    const view = await render(<TeamBadge team={withLogo} prefer="logo" headers={HEADERS} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source).toEqual({ uri: LOGO });
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.contentFit).toBe('contain');

    await view.rerender(<TeamBadge team={teamOf(1)} prefer="logo" headers={HEADERS} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source.uri).toBe(flagUrl('mv'));
  });

  it('needs no headers for a logo on another host, even while the flag headers are not known', async () => {
    await render(<TeamBadge team={teamOf(1, { logo_url: LOGO })} prefer="logo" headers={null} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source).toEqual({ uri: LOGO });
  });

  it('loads a logo on the portal, a path or an address, as {uri, headers}: the portal serves its files to signed-in people only', async () => {
    const view = await render(<TeamBadge team={teamOf(1, { logo_url: 'uploads/league/logo-a.png' })} prefer="logo" headers={HEADERS} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source).toEqual({ uri: portalAddress('uploads/league/logo-a.png'), headers: HEADERS });

    await view.rerender(<TeamBadge team={teamOf(1, { logo_url: portalAddress('storage/league/logo-b.png') })} prefer="logo" headers={HEADERS} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source).toEqual({ uri: portalAddress('storage/league/logo-b.png'), headers: HEADERS });
  });

  it('shows the team code, and loads nothing, until the headers are known, for a logo on the portal too', async () => {
    const settled = jest.fn();
    const view = await render(<TeamBadge team={teamOf(1, { logo_url: 'uploads/league/logo-a.png' })} prefer="logo" headers={null} onSettled={settled} />);
    expect(screen.queryByTestId('team-badge-image', HIDDEN)).toBeNull();
    expect(screen.getByText('A', HIDDEN)).toBeTruthy();
    expect(settled).not.toHaveBeenCalled();

    await view.rerender(<TeamBadge team={teamOf(1, { logo_url: 'uploads/league/logo-a.png' })} prefer="logo" headers={HEADERS} onSettled={settled} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source.headers).toEqual(HEADERS);
  });

  it('never shows a logo as a flag: the flag badge of a team with no country shows its code', async () => {
    await render(<TeamBadge team={teamOf(1, { logo_url: LOGO, flag_url: null, country_code: null })} headers={HEADERS} />);
    expect(screen.queryByTestId('team-badge-image', HIDDEN)).toBeNull();
    expect(screen.getByText('A', HIDDEN)).toBeTruthy();
  });

  it('falls back to the team code in a circle when the image fails, and tells the caller once', async () => {
    const settled = jest.fn();
    await render(<TeamBadge team={teamOf(2)} headers={HEADERS} onSettled={settled} size={40} />);
    expect(settled).not.toHaveBeenCalled();

    screen.getByTestId('team-badge-image', HIDDEN).props.onError();
    await screen.findByText('B', HIDDEN);

    expect(screen.queryByTestId('team-badge-image', HIDDEN)).toBeNull();
    expect(settled).toHaveBeenCalledTimes(1);
    const circle = screen.getByTestId('team-badge', HIDDEN).props.style;
    const flat = Object.assign({}, ...(Array.isArray(circle) ? circle.flat() : [circle]));
    expect(flat).toMatchObject({ width: 40, height: 40, borderRadius: 20, overflow: 'hidden' });
  });

  it('tells the caller when the image has loaded', async () => {
    const settled = jest.fn();
    await render(<TeamBadge team={teamOf(1)} headers={HEADERS} onSettled={settled} />);
    screen.getByTestId('team-badge-image', HIDDEN).props.onLoad();
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('tells the caller at once when there is nothing to load, and not while it still waits for headers', async () => {
    const none = jest.fn();
    await render(<TeamBadge team={teamOf(1, { flag_url: null })} headers={HEADERS} onSettled={none} />);
    expect(none).toHaveBeenCalledTimes(1);

    const waiting = jest.fn();
    await render(<TeamBadge team={teamOf(2)} headers={null} onSettled={waiting} testID="waiting" />);
    expect(waiting).not.toHaveBeenCalled();
  });

  it('draws a "?" for a side that is not decided', async () => {
    const settled = jest.fn();
    await render(<TeamBadge team={null} onSettled={settled} />);
    expect(screen.getByText('?', HIDDEN)).toBeTruthy();
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('is decoration unless it is given a label', async () => {
    const view = await render(<TeamBadge team={teamOf(1)} headers={HEADERS} />);
    expect(screen.getByTestId('team-badge', HIDDEN).props.accessibilityElementsHidden).toBe(true);
    expect(screen.queryByLabelText('Flag of Maldives')).toBeNull();

    await view.rerender(<TeamBadge team={teamOf(1)} headers={HEADERS} accessibilityLabel="Flag of Maldives" />);
    expect(screen.getByLabelText('Flag of Maldives')).toBeTruthy();
    expect(screen.getByRole('image', { name: 'Flag of Maldives' })).toBeTruthy();
  });

  it('tries a new picture again after a failure (a new flag for the same badge)', async () => {
    const view = await render(<TeamBadge team={teamOf(1)} headers={HEADERS} />);
    screen.getByTestId('team-badge-image', HIDDEN).props.onError();
    await view.rerender(<TeamBadge team={teamOf(1, { flag_url: flagUrl('lk') })} headers={HEADERS} />);
    expect(screen.getByTestId('team-badge-image', HIDDEN).props.source.uri).toBe(flagUrl('lk'));
  });
});

describe('FlagHeadersProvider', () => {
  it('resolves authHeaders once for every badge below it, not once per badge', async () => {
    await render(
      <FlagHeadersProvider>
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <TeamBadge key={n} team={teamOf(n)} testID={`badge-${n}`} />
        ))}
      </FlagHeadersProvider>,
    );

    // The code shows until the headers are there.
    expect(screen.getByTestId('badge-1', HIDDEN)).toBeTruthy();
    expect((await screen.findByTestId('badge-6-image', HIDDEN)).props.source.headers).toEqual(HEADERS);
    expect(headersMock).toHaveBeenCalledTimes(1);
    for (const n of [1, 2, 3, 4, 5, 6]) {
      expect(screen.getByTestId(`badge-${n}-image`, HIDDEN).props.source.headers).toBe(HEADERS);
    }
  });

  it('gives the badges an empty set when the headers cannot be read: the flags fail and the code stays', async () => {
    headersMock.mockRejectedValue(new Error('No token store'));
    await render(
      <FlagHeadersProvider>
        <TeamBadge team={teamOf(1)} />
      </FlagHeadersProvider>,
    );
    const image = await screen.findByTestId('team-badge-image', HIDDEN);
    expect(image.props.source).toEqual({ uri: flagUrl('mv'), headers: {} });
  });

  it('does not set state after it has gone', async () => {
    let resolve: (value: Record<string, string>) => void = () => undefined;
    headersMock.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const view = await render(
      <FlagHeadersProvider>
        <TeamBadge team={teamOf(1)} />
      </FlagHeadersProvider>,
    );
    await view.unmount();
    expect(() => resolve(HEADERS)).not.toThrow();
  });

  it('keeps a badge outside any provider on its code', async () => {
    await render(<TeamBadge team={teamOf(1)} />);
    expect(screen.queryByTestId('team-badge-image', HIDDEN)).toBeNull();
    expect(screen.getByText('A', HIDDEN)).toBeTruthy();
  });

  it('reads the rest of the state fixtures as a whole (the fixture teams parse)', () => {
    expect(parseLeagueState(leagueState()).teams.map((t) => t.code)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });
});

describe('TrophyImage', () => {
  const URL = 'https://portal.example.test/storage/league/trophy.png';

  afterEach(() => forgetTestToken());

  it('loads a picture on another host as it is, with no header', async () => {
    await render(<TrophyImage uri={URL} width={72} height={96} />);
    expect(screen.getByTestId('trophy-image-picture', HIDDEN).props.source).toEqual({ uri: URL });
  });

  it('loads a picture on the portal, a path or an address, with the bearer', async () => {
    configureTestToken();
    const view = await render(<TrophyImage uri="uploads/league/trophy.png" width={72} height={96} />);
    expect((await screen.findByTestId('trophy-image-picture', HIDDEN)).props.source).toEqual(portalSource('uploads/league/trophy.png'));

    await view.rerender(<TrophyImage uri={portalAddress('storage/league/trophy-2.png')} width={72} height={96} />);
    expect((await screen.findByTestId('trophy-image-picture', HIDDEN)).props.source).toEqual(portalSource('storage/league/trophy-2.png'));
  });

  it('shows the trophy icon when there is no picture, and tells the caller at once', async () => {
    const settled = jest.fn();
    await render(<TrophyImage uri={null} width={72} height={96} onSettled={settled} />);
    expect(screen.queryByTestId('trophy-image-picture', HIDDEN)).toBeNull();
    expect(screen.getByTestId('icon-trophy', HIDDEN)).toBeTruthy();
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it('shows the trophy icon when the picture fails, and tells the caller once', async () => {
    const settled = jest.fn();
    await render(<TrophyImage uri={URL} width={72} height={96} onSettled={settled} />);
    screen.getByTestId('trophy-image-picture', HIDDEN).props.onError();
    await screen.findByTestId('icon-trophy', HIDDEN);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('trophy-image-picture', HIDDEN)).toBeNull();
  });

  it('tells the caller when the picture has loaded, and treats an empty address as no picture', async () => {
    const settled = jest.fn();
    const view = await render(<TrophyImage uri={URL} width={72} height={96} onSettled={settled} />);
    screen.getByTestId('trophy-image-picture', HIDDEN).props.onLoad();
    expect(settled).toHaveBeenCalledTimes(1);

    await view.rerender(<TrophyImage uri="" width={72} height={96} onSettled={settled} />);
    expect(screen.queryByTestId('trophy-image-picture', HIDDEN)).toBeNull();
  });

  it('is decoration: the heading beside it says what it is', async () => {
    await render(<TrophyImage uri={URL} width={72} height={96} />);
    expect(screen.getByTestId('trophy-image', HIDDEN).props.accessibilityElementsHidden).toBe(true);
  });
});

describe('Poster', () => {
  /** A colour as react-native-svg hands it to the native view: 0xAARRGGBB, opaque. */
  const argb = (hex: string) => 0xff000000 + parseInt(hex.slice(1, 7), 16);

  /** Every colour an SVG icon is drawn with (the stroke and fill of its shapes), as 0xAARRGGBB numbers. */
  function iconColors(icon: ReturnType<typeof screen.getByTestId>): number[] {
    const found = new Set<number>();
    const visit = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      const { props, children } = node as { props?: Record<string, unknown>; children?: unknown[] };
      for (const key of ['stroke', 'fill']) {
        const payload = (props?.[key] as { payload?: unknown } | undefined)?.payload;
        if (typeof payload === 'number') found.add(payload);
      }
      for (const child of children ?? []) visit(child);
    };
    visit(icon);
    return [...found];
  }

  it('draws its badges and trophy icons in the light colours on a phone in dark mode', async () => {
    // No trophy picture and teams with no country: the fallbacks are what the poster draws at the start of a season.
    const raw = leagueState({ trophy: null, champion: 1 });
    raw.teams = (raw.teams as Record<string, unknown>[]).map((t) => ({ ...t, country_code: null, country_name: null, flag_url: null }));
    const model = buildPoster(parseLeagueState(raw), 'knockout', Date.UTC(2026, 10, 23, 5, 0));
    expect(darkColors.fill).not.toBe(lightColors.fill);

    await render(
      <ThemeProvider scheme="dark">
        <Poster model={model} />
      </ThemeProvider>,
    );

    const badge = screen.getByTestId('poster-champion-badge', HIDDEN);
    expect(StyleSheet.flatten(badge.props.style).backgroundColor).toBe(lightColors.fill);
    const code = screen.getByTestId('poster-champion-badge-code', HIDDEN);
    expect(StyleSheet.flatten(code.props.style).color).toBe(lightColors.lagoon);

    // The header trophy sits on the blue-green gradient: white. The champion trophy sits on a white card: light coral ink.
    const header = within(screen.getByTestId('poster-trophy', HIDDEN)).getByTestId('icon-trophy', HIDDEN);
    expect(iconColors(header)).toContain(argb(lightColors.card));
    expect(iconColors(header)).not.toContain(argb(lightColors.coralInk));
    const champion = within(screen.getByTestId('poster-champion-trophy', HIDDEN)).getByTestId('icon-trophy', HIDDEN);
    expect(iconColors(champion)).toContain(argb(lightColors.coralInk));
    expect(iconColors(champion)).not.toContain(argb(darkColors.coralInk));
  });
});
