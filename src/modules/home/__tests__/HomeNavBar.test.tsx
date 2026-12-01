/**
 * The bar of the Home screen over the sky: "Home" and the bell stay readable on every sky in both colour schemes, at rest and
 * while the page is pulled down, and hand over to the app's own scheme once the glass bar has arrived.
 */
import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { iconInk } from '@/ui/display/testing';
import { withAlpha } from '@/ui/display/withAlpha';
import { NAV_BAR_HEIGHT, NAV_BAR_THRESHOLD, Screen } from '@/ui';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';
import { SKY_METRICS, SKY_NAMES, colorsFor, contrastRatio, parseColor, skyPalettes, toHex, type SkyName, type SkyPalette } from '@/ui/theme';

import { HomeNavBar, schemeForInk } from '../components/HomeNavBar';

const PHONE = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };

/** The instant for a Maldives clock time (UTC+5) on Sunday 22 November 2026. */
const at = (time: string) => new Date(`2026-11-22T${time}+05:00`);
const CLOCK: Record<SkyName, string> = { morning: '08:00:00', midday: '13:00:00', evening: '19:00:00' };

function home() {
  return (
    <SafeAreaProvider initialMetrics={PHONE}>
      <Screen navBar={<HomeNavBar testID="home-nav" title="Home" trailing={{ icon: 'bell', label: 'Inbox', onPress: () => undefined }} />} />
    </SafeAreaProvider>
  );
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  setSystemReduceMotion(false);
  jest.useRealTimers();
});

const settle = (ms = 400) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

/**
 * Scrolls and lets the reaction, the glass's fade and the hand-over of the ink (one `duration.fade` after the glass) play out.
 * The time passes in steps because each state change schedules the next timer only after React has rendered it.
 */
async function scrollTo(y: number, steps = 8) {
  await fireEvent.scroll(screen.getByTestId('screen-scroll'), { nativeEvent: { contentOffset: { y } } });
  for (let step = 0; step < steps; step++) await settle(100);
}

const titleColor = () => flat(screen.getByRole('header', { name: 'Home' }).props.style).color as string;

/** The colour of the sky at `y` points from its top: the gradient's stops, blended. */
function skyColorAt(palette: SkyPalette, y: number): string {
  const { colors, locations } = palette.sky;
  const at01 = Math.min(1, Math.max(0, y / SKY_METRICS.skyHeight));
  let index = 0;
  while (index < locations.length - 2 && at01 > locations[index + 1]) index++;
  const span = locations[index + 1] - locations[index];
  const k = span === 0 ? 0 : (at01 - locations[index]) / span;
  const from = parseColor(colors[index]);
  const to = parseColor(colors[index + 1]);
  const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
  return toHex({ r: mix(from.r, to.r), g: mix(from.g, to.g), b: mix(from.b, to.b) });
}

describe('the scheme that reads on a sky', () => {
  it('follows the sky\'s ink: the light scheme on the bright skies, the dark scheme on the evening one', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const palettes = skyPalettes(colorsFor(scheme), scheme);
      expect(schemeForInk(palettes.morning.ink)).toBe('light');
      expect(schemeForInk(palettes.midday.ink)).toBe('light');
      expect(schemeForInk(palettes.evening.ink)).toBe('dark');
    }
  });
});

describe.each(SCHEMES)('the Home bar in %s', (scheme, appColors) => {
  const palettes = skyPalettes(appColors, scheme);

  describe.each(SKY_NAMES)('over the %s sky', (name) => {
    const readable = schemeForInk(palettes[name].ink);
    const readableColors = colorsFor(readable);

    beforeEach(() => {
      jest.setSystemTime(at(CLOCK[name]));
    });

    it('draws "Home" in the ink that reads on the sky at rest, at 4.5:1 over the sky from its top to the bottom of the bar', async () => {
      await renderThemed(home(), { scheme });
      expect(titleColor()).toBe(readableColors.text);
      // The sky behind the title runs from its top colour to the colour at the bottom of the bar.
      const barBottom = PHONE.insets.top + NAV_BAR_HEIGHT;
      for (const y of [0, PHONE.insets.top + NAV_BAR_HEIGHT / 2, barBottom]) {
        expect(contrastRatio(titleColor(), skyColorAt(palettes[name], y))).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('keeps the bell in the same scheme, so its glass and glyph read on the sky too', async () => {
      await renderThemed(home(), { scheme });
      expect(iconInk('bell')?.toLowerCase()).toBe(readableColors.lagoon.toLowerCase());
      expect(contrastRatio(readableColors.lagoon, skyColorAt(palettes[name], PHONE.insets.top + NAV_BAR_HEIGHT / 2))).toBeGreaterThanOrEqual(3);
    });

    it('stays readable while the page is pulled down, whatever the distance', async () => {
      await renderThemed(home(), { scheme });
      for (const pull of [10, 60, 140, 400]) {
        await scrollTo(-pull);
        expect(titleColor()).toBe(readableColors.text);
        expect(contrastRatio(titleColor(), palettes[name].sky.colors[0])).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('hands over to the app\'s own scheme once the content has scrolled past the threshold and the glass has arrived', async () => {
      await renderThemed(home(), { scheme });
      await scrollTo(NAV_BAR_THRESHOLD + 40);
      expect(titleColor()).toBe(appColors.text);
      // On the glass bar, which is the page colour: the app's own text reads on it.
      expect(contrastRatio(titleColor(), appColors.bg)).toBeGreaterThanOrEqual(4.5);
      expect(iconInk('bell')?.toLowerCase()).toBe(appColors.lagoon.toLowerCase());
    });

    it('goes back to the sky\'s ink when the page returns to the top', async () => {
      await renderThemed(home(), { scheme });
      await scrollTo(NAV_BAR_THRESHOLD + 40);
      await scrollTo(0);
      expect(titleColor()).toBe(readableColors.text);
    });
  });

  /** The colours the glass bar is drawn in: its fill, its opaque page colour (if any) and the start of the edge fade. */
  const glassColors = () => {
    const bar = screen.getByTestId('nav-bar-glass', { includeHiddenElements: true });
    const fill = within(bar).queryByTestId('glass-fill', { includeHiddenElements: true });
    return {
      fill: fill ? (flat(fill.props.style).backgroundColor as string) : undefined,
      page: flat(bar.props.style).backgroundColor as string | undefined,
      fade: (screen.getByTestId('nav-bar-fade', { includeHiddenElements: true }).props.colors as string[])[0],
    };
  };

  describe.each(SKY_NAMES)('while the glass fades in and out over the %s sky', (name) => {
    beforeEach(() => {
      jest.setSystemTime(at(CLOCK[name]));
    });

    it('draws the blurred glass in the app\'s own scheme from the first frame past the threshold, never in the sky\'s', async () => {
      await renderThemed(home(), { scheme });
      // One step: the glass has only begun to arrive (it takes `duration.fade`).
      await scrollTo(NAV_BAR_THRESHOLD + 40, 1);
      expect(glassColors().fill).toBe(appColors.sheetBg);
      expect(glassColors().fade).toBe(withAlpha(appColors.bg, 0.8));
      expect(titleColor()).toBe(appColors.text);
    });

    it('draws the opaque glass (Reduce Transparency) in the app\'s page colour from the first frame past the threshold', async () => {
      await renderThemed(home(), { scheme, reduceTransparency: true });
      await scrollTo(NAV_BAR_THRESHOLD + 40, 1);
      expect(glassColors().page).toBe(appColors.bg);
      expect(glassColors().fade).toBe(withAlpha(appColors.bg, 0.8));
    });

    it('keeps the app\'s scheme while the glass fades out on the way back, then goes back to the sky\'s ink', async () => {
      await renderThemed(home(), { scheme, reduceTransparency: true });
      await scrollTo(NAV_BAR_THRESHOLD + 40);
      // One step back at the top: the glass is still fading out, so it (and the title on it) stays in the app's scheme.
      await scrollTo(0, 1);
      expect(glassColors().page).toBe(appColors.bg);
      expect(titleColor()).toBe(appColors.text);
      for (let step = 0; step < 8; step++) await settle(100);
      expect(titleColor()).toBe(colorsFor(schemeForInk(palettes[name].ink)).text);
    });
  });
});

describe('the Home bar', () => {
  it('is the standard bar: the title is one header and the bell is a button the person can press', async () => {
    const onPress = jest.fn();
    await renderThemed(
      <SafeAreaProvider initialMetrics={PHONE}>
        <Screen navBar={<HomeNavBar testID="home-nav" title="Home" trailing={{ icon: 'bell', label: 'Inbox, 3 waiting', onPress, badge: 3 }} />} />
      </SafeAreaProvider>,
    );
    expect(screen.getAllByRole('header')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Inbox, 3 waiting' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not remount when its scheme changes: the pull and the scroll go through the same bar', async () => {
    jest.setSystemTime(at(CLOCK.evening));
    await renderThemed(home());
    const before = screen.getByTestId('home-nav');
    await scrollTo(NAV_BAR_THRESHOLD + 40);
    expect(screen.getByTestId('home-nav')).toBe(before);
  });

  it('takes the colour scheme from the sky also under Reduce Motion', async () => {
    setSystemReduceMotion(true);
    jest.setSystemTime(at(CLOCK.evening));
    await renderThemed(home(), { reduceMotion: true });
    expect(titleColor()).toBe(colorsFor('dark').text);
  });
});
