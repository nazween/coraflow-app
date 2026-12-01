import React from 'react';
import { act, screen, within } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { getAnimatedStyle } from 'react-native-reanimated';

import { NAV_BAR_HEIGHT, NavBar } from '@/ui/layout/NavBar';
import { Screen } from '@/ui/layout/Screen';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';
import { SKY_METRICS, SKY_NAMES, duration, sunPosition, typeSpecs, type SkyName } from '@/ui/theme';

import { Sky, SkyGreeting, SkyText, useSky } from '../Sky';
import { SKY_BODY_OVERLAP, STARS } from '../skyGeometry';

/** The instant for a Maldives clock time (UTC+5) on Sunday 22 November 2026. */
const at = (time: string) => new Date(`2026-11-22T${time}+05:00`);

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(at('12:00:00'));
});
afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const hidden = { includeHiddenElements: true } as const;
const layer = (kind: 'layer' | 'sea' | 'villas', name: SkyName) => screen.getByTestId(`sky-${kind}-${name}`, hidden);
const opacity = (kind: 'layer' | 'sea' | 'villas', name: SkyName) => getAnimatedStyle(layer(kind, name)).opacity as number;
const zIndex = (kind: 'layer' | 'sea' | 'villas', name: SkyName) => getAnimatedStyle(layer(kind, name)).zIndex as number;

/** Which of the three skies is fully showing and on top. */
function showing(kind: 'layer' | 'sea' | 'villas' = 'layer'): SkyName[] {
  return SKY_NAMES.filter((name) => opacity(kind, name) === 1 && zIndex(kind, name) === 2);
}

const advance = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

describe('which sky shows', () => {
  it.each([
    ['06:00:00', 'morning'],
    ['12:00:00', 'midday'],
    ['19:00:00', 'evening'],
  ] as const)('at %s Maldives time it is the %s sky, on every layer', async (clock, expected) => {
    jest.setSystemTime(at(clock));
    await renderThemed(<Sky />);
    for (const kind of ['layer', 'sea', 'villas'] as const) {
      expect(showing(kind)).toEqual([expected]);
      for (const other of SKY_NAMES.filter((name) => name !== expected)) {
        expect(opacity(kind, other)).toBe(0);
        expect(zIndex(kind, other)).toBe(1);
      }
    }
  });

  it('follows the phone\'s zone-free clock: a sky is chosen by the instant, not by the local hour', async () => {
    // 06:00 in Malé is 01:00 UTC; a phone set to UTC would say 01:00 and a local-time sky would show evening.
    jest.setSystemTime(new Date('2026-11-22T01:00:00Z'));
    await renderThemed(<Sky />);
    expect(showing()).toEqual(['morning']);
  });

  it('shows the sky it is told to instead of the clock', async () => {
    jest.setSystemTime(at('12:00:00'));
    await renderThemed(<Sky name="evening" />, { reduceMotion: true });
    expect(showing()).toEqual(['evening']);
    // And it does not look at the clock at all.
    await advance(61_000);
    expect(showing()).toEqual(['evening']);
  });

  it('looks again every minute and cross-fades to the new sky over 1.2 s, keeping the old one underneath until then', async () => {
    jest.setSystemTime(at('10:59:30'));
    await renderThemed(<Sky />);
    expect(showing()).toEqual(['morning']);

    await advance(31_000);
    // The new sky is on top and still fading in; the old one is still fully there.
    expect(zIndex('layer', 'midday')).toBe(2);
    expect(zIndex('layer', 'morning')).toBe(1);
    expect(opacity('layer', 'morning')).toBe(1);
    expect(opacity('layer', 'midday')).toBeLessThan(1);

    await advance(duration.sky + 100);
    expect(showing()).toEqual(['midday']);
    expect(opacity('layer', 'morning')).toBe(0);
    expect(opacity('layer', 'evening')).toBe(0);
  });

  it('draws the new sun look over the old one, whichever way the day turns', async () => {
    const look = (name: SkyName) => getAnimatedStyle(screen.getByTestId(`sky-sun-look-${name}`, hidden)) as { opacity: number; zIndex: number };
    // Evening into morning: the morning look comes earlier in the list than the evening one, and must still be on top.
    jest.setSystemTime(at('05:29:30'));
    await renderThemed(<Sky />);
    expect(look('evening')).toMatchObject({ opacity: 1, zIndex: 2 });
    await advance(31_000);
    expect(look('morning').zIndex).toBe(2);
    expect(look('evening').zIndex).toBe(1);
    expect(look('evening').opacity).toBe(1);
    expect(look('morning').opacity).toBeLessThan(1);
    await advance(duration.sky + 100);
    expect(look('morning')).toMatchObject({ opacity: 1, zIndex: 2 });
    expect(look('evening').opacity).toBe(0);
  });

  it('looks again when the app returns to the foreground', async () => {
    let onChange: ((state: string) => void) | undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, listener: (state: string) => void) => {
      onChange = listener;
      return { remove: jest.fn() };
    }) as never);
    jest.setSystemTime(at('08:00:00'));
    await renderThemed(<Sky />);
    expect(showing()).toEqual(['morning']);
    jest.setSystemTime(at('18:00:00'));
    await act(async () => {
      onChange?.('active');
    });
    expect(zIndex('layer', 'evening')).toBe(2);
    await advance(duration.sky + 100);
    expect(showing()).toEqual(['evening']);
  });

  it('under Reduce Motion the change is instant', async () => {
    setSystemReduceMotion(true);
    jest.setSystemTime(at('10:59:30'));
    await renderThemed(<Sky />, { reduceMotion: true });
    await advance(31_000);
    expect(showing()).toEqual(['midday']);
    expect(opacity('layer', 'morning')).toBe(0);
  });
});

describe('the picture', () => {
  it('is 344 pt high, hidden from screen readers, and leaves the greeting readable', async () => {
    await renderThemed(
      <Sky>
        <SkyGreeting name="Alex" line="Front Office, 07:00 to 16:00" lineIcon="clock" />
      </Sky>,
    );
    expect(flat(screen.getByTestId('sky').props.style).height).toBe(344);
    expect(SKY_METRICS.totalHeight).toBe(344);
    const art = screen.getByTestId('sky-art', hidden);
    expect(art.props).toMatchObject({ accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none' });
    // Nothing of the art is reachable, and the greeting is.
    expect(screen.queryByTestId('sky-sun')).toBeNull();
    expect(screen.getByText('Sunday, 22 November')).toBeTruthy();
    expect(screen.getByText(/Good afternoon,/)).toBeTruthy();
    expect(screen.getByText('Front Office, 07:00 to 16:00')).toBeTruthy();
  });

  it('draws stars only in the evening, eleven of them, a third at half strength', async () => {
    await renderThemed(<Sky name="evening" />);
    const stars = screen.getAllByTestId('sky-stars', hidden);
    expect(stars).toHaveLength(1);
    expect(within(layer('layer', 'evening')).getByTestId('sky-stars', hidden)).toBe(stars[0]);
    const dots = (stars[0].props.children as React.ReactElement<{ style: { opacity: number; left: number } }>[]).map((dot) => dot.props.style);
    expect(dots).toHaveLength(STARS.length);
    expect(dots.map((style) => style.opacity)).toEqual([0.85, 0.85, 0.425, 0.85, 0.85, 0.425, 0.85, 0.85, 0.425, 0.85, 0.85]);
  });

  it('puts the sun at the sky\'s place on its arc: low in the morning, high at noon, low in the evening', async () => {
    const centre = (name: SkyName) => {
      const style = getAnimatedStyle(screen.getByTestId('sky-sun', hidden)) as { width: number; transform: [{ translateX: number }, { translateY: number }] };
      return { x: style.transform[0].translateX + style.width / 2, y: style.transform[1].translateY + style.width / 2, name };
    };
    for (const [name, distance] of [['morning', 0.12], ['midday', 0.5], ['evening', 0.89]] as const) {
      await renderThemed(<Sky name={name} />);
      const point = sunPosition(distance);
      expect(centre(name).x).toBeCloseTo(point.x, 0);
      expect(centre(name).y).toBeCloseTo(point.y, 0);
      await screen.unmount();
    }
  });

  it('scales the horizontal positions to the width it is laid out at', async () => {
    await renderThemed(<Sky name="midday" />);
    const before = getAnimatedStyle(screen.getByTestId('sky-sun', hidden)) as { transform: [{ translateX: number }] };
    await act(async () => {
      screen.getByTestId('sky-art', hidden).props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 430, height: 344 } } });
    });
    await advance(50);
    const after = getAnimatedStyle(screen.getByTestId('sky-sun', hidden)) as { width: number; transform: [{ translateX: number }] };
    const centreBefore = before.transform[0].translateX + after.width / 2;
    const centreAfter = after.transform[0].translateX + after.width / 2;
    expect(centreAfter / centreBefore).toBeCloseTo(430 / 393, 2);
  });

  describe.each(SCHEMES)('in %s', (scheme, colors) => {
    it.each(SKY_NAMES)('fades the %s sea into the screen background', async (name) => {
      await renderThemed(<Sky name={name} />, { scheme });
      const gradient = within(layer('sea', name)).getByTestId('mock-gradient', hidden);
      const stops = gradient.props.colors as string[];
      expect(stops[stops.length - 1]).toBe(colors.bg);
    });

    it('keeps the sky itself the same in light and dark', async () => {
      await renderThemed(<Sky name="midday" />, { scheme });
      const gradient = within(layer('layer', 'midday')).getByTestId('mock-gradient', hidden);
      expect(gradient.props.colors).toEqual(['#78C6EE', '#A0DBF8', '#DCF1FB']);
    });
  });

  it('is still under Reduce Motion: the glints do not move', async () => {
    await renderThemed(<Sky name="midday" />, { reduceMotion: true });
    const read = () => getAnimatedStyle(screen.getByTestId('sky-glint-1', hidden)) as { opacity: number; transform: [{ translateX: number }] };
    const first = read();
    await advance(1_500);
    expect(read()).toEqual(first);
  });

  it('shimmers when motion is allowed: the glints swing over a 5.5 s loop', async () => {
    await renderThemed(<Sky name="midday" />);
    const read = () => getAnimatedStyle(screen.getByTestId('sky-glint-0', hidden)) as { opacity: number; transform: [{ translateX: number }] };
    const seen = new Set<number>();
    for (let i = 0; i < 6; i++) {
      seen.add(Number(read().opacity.toFixed(3)));
      await advance(900);
    }
    expect(seen.size).toBeGreaterThan(3);
    for (const value of seen) {
      expect(value).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(value).toBeLessThanOrEqual(0.85 + 1e-9);
    }
  });
});

describe('the greeting', () => {
  it.each([
    ['06:00:00', 'Good morning,', '#0B3B4A'],
    ['12:00:00', 'Good afternoon,', '#0B3B4A'],
    ['19:00:00', 'Good evening,', '#FFFFFF'],
  ] as const)('at %s says "%s" in the sky\'s ink %s', async (clock, words, ink) => {
    jest.setSystemTime(at(clock));
    await renderThemed(
      <Sky>
        <SkyGreeting name="Alex" />
      </Sky>,
    );
    const title = screen.getByText(new RegExp(`^${words}`));
    expect(flat(title.props.style).color).toBe(ink);
    expect(title.props.children).toBe(`${words.slice(0, -1)},\nAlex`);
    expect(title.props.accessibilityRole).toBe('header');
    expect(flat(screen.getByText('Sunday, 22 November').props.style).color).toBe(ink);
  });

  it('keeps its ink in dark: the sky is an illustration', async () => {
    jest.setSystemTime(at('12:00:00'));
    await renderThemed(
      <Sky>
        <SkyGreeting name="Alex" />
      </Sky>,
      { scheme: 'dark' },
    );
    expect(flat(screen.getByText(/^Good afternoon/).props.style).color).toBe('#0B3B4A');
  });

  it('writes the date in Maldives time and turns it over at midnight', async () => {
    jest.setSystemTime(at('23:59:30'));
    await renderThemed(
      <Sky>
        <SkyGreeting name="Alex" />
      </Sky>,
    );
    expect(screen.getByText('Sunday, 22 November')).toBeTruthy();
    await advance(31_000);
    expect(screen.getByText('Monday, 23 November')).toBeTruthy();
  });

  it('shows a line with an icon only when it is given one, and a date of its own when it is given one', async () => {
    await renderThemed(
      <Sky>
        <SkyGreeting name="Alex" date={at('09:00:00')} />
      </Sky>,
    );
    expect(screen.queryByTestId('icon-clock')).toBeNull();
    await screen.unmount();
    await renderThemed(
      <Sky>
        <SkyGreeting name="Alex" line="Until 16:00" lineIcon="clock" date={new Date('2026-03-02T09:00:00+05:00')} />
      </Sky>,
    );
    expect(screen.getByText('Monday, 2 March')).toBeTruthy();
    expect(screen.getByTestId('icon-clock', hidden)).toBeTruthy();
    expect(screen.getByText('Until 16:00')).toBeTruthy();
  });

  it('keeps a long name inside the sky at the largest text size: every part has a limit of lines and shrinks to it', async () => {
    const name = 'Alexandria-Maximiliana Fernandez-Rodriguez';
    await renderThemed(
      <Sky>
        <SkyGreeting name={name} line="Front Office and Guest Relations, 07:00 to 16:00" lineIcon="clock" />
      </Sky>,
    );
    const title = screen.getByText(new RegExp(name));
    expect(title.props).toMatchObject({ numberOfLines: 2, adjustsFontSizeToFit: true, minimumFontScale: 0.6 });
    const date = screen.getByText('Sunday, 22 November');
    expect(date.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    const line = screen.getByText('Front Office and Guest Relations, 07:00 to 16:00');
    expect(line.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });

    // At each role's largest size (its cap) those lines fit above the point where the content under the sky starts.
    const tallest = (role: 'subhead' | 'largeTitle', lines: number) => typeSpecs[role].lineHeight * typeSpecs[role].maxFontSizeMultiplier * lines;
    const greeting = tallest('subhead', 1) + 8 + tallest('largeTitle', 2) + 10 + tallest('subhead', 1);
    // The greeting starts 104 pt down, or under a nav bar that is lower; leave a tall bar of 64 pt under a 59 pt status bar.
    const top = Math.max(SKY_METRICS.greetingTop, 59 + 64 + 4);
    expect(top + greeting).toBeLessThanOrEqual(SKY_METRICS.totalHeight - SKY_BODY_OVERLAP);
  });

  it('SkyText takes the ink of the sky around it, and useSky tells a screen which sky that is', async () => {
    function Probe() {
      const sky = useSky();
      return <SkyText testID="probe">{`${sky.name} ${sky.ink}`}</SkyText>;
    }
    jest.setSystemTime(at('19:00:00'));
    await renderThemed(
      <Sky>
        <Probe />
      </Sky>,
    );
    expect(screen.getByTestId('probe').props.children).toBe('evening #FFFFFF');
    expect(flat(screen.getByTestId('probe').props.style).color).toBe('#FFFFFF');
    await screen.unmount();
    // Outside a Sky it follows the clock itself.
    jest.setSystemTime(at('06:00:00'));
    await renderThemed(<Probe />);
    expect(screen.getByTestId('probe').props.children).toBe('morning #0B3B4A');
  });
});

describe('under a NavBar', () => {
  it('starts at the top of the screen, so the bar floats over the sky, and keeps the greeting below the bar', async () => {
    await renderThemed(
      <Screen navBar={<NavBar title="Home" />}>
        <Sky name="midday">
          <SkyGreeting name="Alex" />
        </Sky>
      </Screen>,
    );
    const margin = flat(screen.getByTestId('sky').props.style).marginTop as number;
    expect(margin).toBeLessThan(0);
    expect(-margin).toBeGreaterThanOrEqual(NAV_BAR_HEIGHT);
    const top = flat(screen.getByTestId('sky-greeting').props.style).paddingTop as number;
    expect(top).toBeGreaterThanOrEqual(SKY_METRICS.greetingTop);
    expect(top).toBeGreaterThanOrEqual(-margin + 4);
  });

  it('can start at the top of its own content instead', async () => {
    await renderThemed(
      <Screen navBar={<NavBar title="Home" />}>
        <Sky name="midday" underNavBar={false} />
      </Screen>,
    );
    expect(flat(screen.getByTestId('sky').props.style).marginTop).toBe(-0);
  });
});
