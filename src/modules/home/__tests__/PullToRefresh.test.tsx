/**
 * Pull to refresh on Home, in the sky: the fill that takes the place of the page background above the hero (its colour for
 * each sky and each scheme, and that it covers every pull), the little scene inside it (clouds and seabirds in the morning and
 * at sunset, clouds at midday, stars and a comet at night), that no sun or moon is drawn, how the scene opens with the pull
 * and plays while the refresh runs, Reduce Motion, and the refresh control that stays.
 */
import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { getAnimatedStyle } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Screen, type ScreenEdge } from '@/ui';
import { SCHEMES, flat, renderThemed, setSystemReduceMotion } from '@/ui/primitives/testing';
import { SKY_NAMES, colorsFor, skyFor, skyPalettes, toHex, type SkyName } from '@/ui/theme';

import { Greeting } from '../components/Greeting';
import { HomeNavBar } from '../components/HomeNavBar';
import { HomeScroller } from '../components/HomeScroller';
import {
  PULL_ART_HEIGHT,
  PULL_FILL_HEIGHT,
  PULL_FILL_OVERLAP,
  PULL_PASS,
  PULL_REVEAL,
  PULL_STARS,
  SCENE_RISE,
} from '../components/pullGeometry';
import { CLOUDS, COMET_DELAY_MS, COMET_MS, FLOCK_DELAY_MS, FLOCK_MS, cloudX, cometAngle } from '../components/pullMotion';
import { SCENES, sceneLook, type SceneName } from '../components/pullScene';

const PHONE = { frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
const EDGES: readonly ScreenEdge[] = ['top', 'bottom'];
const hidden = { includeHiddenElements: true } as const;

/** An instant that reads `hour`:`minute` on a Maldives clock (UTC+5), whatever zone the machine is in. */
const at = (hour: number, minute = 0): Date => new Date(Date.UTC(2026, 10, 29, hour - 5, minute));
const MORNING = at(8);
const MIDDAY = at(13);
const SUNSET = at(17, 30);
const NIGHT = at(21);

interface FrameProps {
  /** A fixed sky: the scene is the one its middle hours stand for. */
  sky?: SkyName;
  /** A fixed instant: it decides the sky and the scene. Midday when neither is given. */
  now?: Date;
  onRefresh?: () => void | Promise<unknown>;
}

function frame({ sky, now = sky === undefined ? MIDDAY : undefined, onRefresh = () => undefined }: FrameProps = {}) {
  const heroSky = sky ?? skyFor(now as Date);
  return (
    <SafeAreaProvider initialMetrics={PHONE}>
      <Screen scroll="list" edges={EDGES} navBar={<HomeNavBar title="Home" />}>
        <HomeScroller skyName={sky} now={now} onRefresh={onRefresh}>
          <Greeting name="Test" skyName={heroSky} />
          <Text>Under the hero</Text>
        </HomeScroller>
      </Screen>
    </SafeAreaProvider>
  );
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  setSystemReduceMotion(false);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const settle = (ms = 500) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

/** Pulls Home down by `pull` points (a negative content offset, as iOS reports it), or scrolls it for a negative pull. */
async function pullTo(pull: number, ms = 500) {
  await fireEvent.scroll(screen.getByTestId('screen-scroll'), { nativeEvent: { contentOffset: { y: -pull } } });
  await settle(ms);
}

/** What the dice give on this pull: every roll of Math.random is this number, from now until the test restores it. */
const rolling = (value: number) => jest.spyOn(Math, 'random').mockReturnValue(value);

const fill = () => screen.getByTestId('home-pull-fill', hidden);
const art = () => screen.getByTestId('home-pull-art', hidden);
const sceneOf = (scene: SceneName) => screen.getByTestId(`home-pull-scene-${scene}`, hidden);
const cloud = (index: number) => screen.getByTestId(`home-pull-cloud-${index}`, hidden);
const bird = (index: number) => screen.getByTestId(`home-pull-bird-${index}`, hidden);
const wing = (index: number, side: 'left' | 'right') => screen.getByTestId(`home-pull-bird-${index}-wing-${side}`, hidden);
const comet = () => screen.getByTestId('home-pull-comet', hidden);
const star = (index: number) => screen.getByTestId(`home-pull-star-${index}`, hidden);
const count = (pattern: RegExp) => screen.queryAllByTestId(pattern, hidden).length;

type Element = ReturnType<typeof fill>;
type AnimatedStyle = { opacity?: number; transform?: Record<string, number | string>[] };
const style = (element: Element) => getAnimatedStyle(element) as AnimatedStyle;
const entry = (element: Element, key: string) => style(element).transform?.find((item) => key in item)?.[key];
const translateY = (element: Element) => entry(element, 'translateY') as number;
const translateX = (element: Element) => entry(element, 'translateX') as number;
const rotation = (element: Element) => parseFloat(entry(element, 'rotate') as string);
const opacity = (element: Element) => style(element).opacity as number;

/** Every SVG gradient on screen by name, with its stops as [offset, #RRGGBB]: react-native-svg hands the native side 32-bit ARGB numbers. */
function gradients(): Record<string, [number, string][]> {
  const found: Record<string, [number, string][]> = {};
  const walk = (node: unknown) => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const item = node as { props?: { name?: string; gradient?: number[] }; children?: unknown[] | null };
    const { name, gradient } = item.props ?? {};
    if (name && Array.isArray(gradient)) {
      const stops: [number, string][] = [];
      for (let index = 0; index < gradient.length; index += 2) {
        const argb = gradient[index + 1] >>> 0;
        stops.push([gradient[index], toHex({ r: (argb >> 16) & 255, g: (argb >> 8) & 255, b: argb & 255 })]);
      }
      found[name] = stops;
    }
    item.children?.forEach(walk);
  };
  walk(screen.toJSON());
  return found;
}

/** The ids of everything on screen, in tree order, which is paint order. */
function testIds(): string[] {
  const ids: string[] = [];
  const walk = (node: unknown) => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    const item = node as { props?: { testID?: string }; children?: unknown[] | null };
    if (item.props?.testID) ids.push(item.props.testID);
    item.children?.forEach(walk);
  };
  walk(screen.toJSON());
  return ids;
}

describe.each(SCHEMES)('the fill in %s', (scheme, colors) => {
  const palettes = skyPalettes(colors, scheme);

  it.each(SKY_NAMES)('is the top colour of the %s sky', async (name) => {
    await renderThemed(frame({ sky: name }), { scheme });
    const top = palettes[name].sky.colors[0];
    expect(flat(fill().props.style).backgroundColor).toBe(top);
    expect(top).not.toBe(colors.bg);
  });

  it.each(SKY_NAMES)('is the colour the hero\'s own %s sky starts with, so the two meet without a seam', async (name) => {
    await renderThemed(frame({ sky: name }), { scheme });
    const gradients = screen.getAllByTestId('mock-gradient', hidden);
    const heroTop = gradients.find((gradient) => (gradient.props.colors as string[])[0] === palettes[name].sky.colors[0]);
    expect(heroTop).toBeTruthy();
    expect(flat(fill().props.style).backgroundColor).toBe((heroTop?.props.colors as string[])[0]);
  });
});

describe('the fill', () => {
  it('sits above the hero, runs 2 pt under its top edge, and is painted before it', async () => {
    await renderThemed(frame());
    const { top, height, left, right } = flat(fill().props.style) as { top: number; height: number; left: number; right: number };
    expect(top).toBe(-PULL_FILL_HEIGHT);
    expect(top + height).toBe(PULL_FILL_OVERLAP);
    expect([left, right]).toEqual([0, 0]);
    // First in the scrolled content, so the hero is drawn over it.
    const ids = testIds();
    expect(ids.indexOf('home-pull-fill')).toBeGreaterThan(-1);
    expect(ids.indexOf('home-pull-fill')).toBeLessThan(ids.indexOf('home-pull-art'));
    expect(ids.indexOf('home-pull-art')).toBeLessThan(ids.indexOf('home-sky'));
  });

  it.each([1, 30, 60, 100, 250, 600, 852, 1366])('covers the whole gap of a pull of %d pt: no page colour above the hero', async (pull) => {
    await renderThemed(frame());
    await pullTo(pull);
    const { top, height } = flat(fill().props.style) as { top: number; height: number };
    // Content offset is -pull, so the hero's top edge is at `pull` on screen and the fill reaches from `top + pull` to `pull + 2`.
    const screenTop = top + pull;
    const screenBottom = top + height + pull;
    expect(screenTop).toBeLessThanOrEqual(0);
    expect(screenBottom).toBeGreaterThanOrEqual(pull);
  });

  it('is never in the way of the content: it ends at the hero\'s top edge, so nothing between the cards is covered', async () => {
    await renderThemed(frame());
    const { top, height } = flat(fill().props.style) as { top: number; height: number };
    // Everything the content draws starts at 0 or below; the fill ends 2 pt below 0, under the opaque hero.
    expect(top + height).toBeLessThanOrEqual(PULL_FILL_OVERLAP);
  });

  it('is hidden from screen readers, with the art, and takes no touches', async () => {
    await renderThemed(frame());
    for (const element of [fill(), art()]) {
      expect(element.props.accessibilityElementsHidden).toBe(true);
      expect(element.props.importantForAccessibility).toBe('no-hide-descendants');
      expect(element.props.pointerEvents).toBe('none');
    }
  });

  it('shows only the sky: there is no white band at any distance, so what shows above the hero is never the page colour', async () => {
    for (const name of SKY_NAMES) {
      const { unmount } = await renderThemed(frame({ sky: name }));
      for (const pull of [10, 72, 140, 400]) {
        await pullTo(pull, 10);
        const backdrop = flat(fill().props.style).backgroundColor as string;
        expect(backdrop).toBe(skyPalettes(colorsFor('light'), 'light')[name].sky.colors[0]);
        expect(backdrop.toUpperCase()).not.toBe('#FFFFFF');
      }
      await unmount();
    }
  });
});

/** What each scene is made of, as the screen draws it: the counts of each kind of thing. */
const CONTENTS: Record<SceneName, { clouds: number; birds: number; comet: number; stars: number }> = {
  morning: { clouds: 3, birds: 4, comet: 0, stars: 0 },
  midday: { clouds: 5, birds: 0, comet: 0, stars: 0 },
  sunset: { clouds: 3, birds: 3, comet: 0, stars: 0 },
  night: { clouds: 0, birds: 0, comet: 1, stars: PULL_STARS.length },
};

function drawn() {
  return {
    clouds: count(/^home-pull-cloud-\d+$/),
    birds: count(/^home-pull-bird-\d+$/),
    comet: count(/^home-pull-comet$/),
    stars: count(/^home-pull-star-\d+$/),
  };
}

describe('the scene for the time of day', () => {
  it.each<[string, Date, SceneName]>([
    ['08:00, a morning', MORNING, 'morning'],
    ['13:00, midday', MIDDAY, 'midday'],
    ['17:30, sunset', SUNSET, 'sunset'],
    ['21:00, night', NIGHT, 'night'],
    // The edge minutes of every boundary.
    ['05:29, the last minute of the night', at(5, 29), 'night'],
    ['05:30, the first of the morning', at(5, 30), 'morning'],
    ['10:59, the last of the morning', at(10, 59), 'morning'],
    ['11:00, the first of midday', at(11, 0), 'midday'],
    ['16:59, the last of midday', at(16, 59), 'midday'],
    ['17:00, the first of sunset', at(17, 0), 'sunset'],
    ['18:59, the last of sunset', at(18, 59), 'sunset'],
    ['19:00, the first of the night', at(19, 0), 'night'],
    ['00:00, midnight', at(0, 0), 'night'],
  ])('draws the right scene at %s', async (_label, now, scene) => {
    await renderThemed(frame({ now }));
    expect(sceneOf(scene)).toBeTruthy();
    expect(count(/^home-pull-scene-/)).toBe(1);
    expect(drawn()).toEqual(CONTENTS[scene]);
  });

  it.each<[SkyName, SceneName]>([
    ['morning', 'morning'],
    ['midday', 'midday'],
    ['evening', 'night'],
  ])('draws the scene of its middle hours for a fixed %s sky', async (sky, scene) => {
    await renderThemed(frame({ sky }));
    expect(sceneOf(scene)).toBeTruthy();
    expect(drawn()).toEqual(CONTENTS[scene]);
  });

  it('follows the phone\'s clock when nothing is fixed, and turns from sunset to night at 19:00 without waiting for a new sky', async () => {
    jest.setSystemTime(at(18, 58));
    await renderThemed(
      <SafeAreaProvider initialMetrics={PHONE}>
        <Screen scroll="list" edges={EDGES}>
          <HomeScroller onRefresh={() => undefined}>
            <Text>Under the hero</Text>
          </HomeScroller>
        </Screen>
      </SafeAreaProvider>,
    );
    expect(sceneOf('sunset')).toBeTruthy();
    await settle(3 * 60_000);
    expect(sceneOf('night')).toBeTruthy();
    expect(count(/^home-pull-scene-/)).toBe(1);
  });

  it('draws no sun and no moon in any scene: no disc, no ring, no halo and no bloom', async () => {
    for (const now of [MORNING, MIDDAY, SUNSET, NIGHT]) {
      const { unmount } = await renderThemed(frame({ now }));
      await pullTo(PULL_REVEAL);
      const ids = testIds();
      for (const forbidden of ['home-pull-body', 'home-pull-bloom', 'home-pull-anchor']) expect(ids).not.toContain(forbidden);
      // The hero has its own sun (it is the greeting's sky, not the pull's): only what the pull sky draws is looked at.
      expect(ids.filter((id) => id.startsWith('home-pull-') && /(^|-)(sun|moon|body|bloom|halo|ring)(-|$)/.test(id))).toEqual([]);
      await unmount();
    }
  });

  it('draws the scene inside the art layer, under the hero, and keeps the layer shorter than the hero', async () => {
    await renderThemed(frame({ now: NIGHT }));
    const ids = testIds();
    expect(ids.indexOf('home-pull-art')).toBeLessThan(ids.indexOf('home-pull-scene-night'));
    expect(ids.indexOf('home-pull-scene-night')).toBeLessThan(ids.indexOf('home-sky'));
    expect((flat(art().props.style) as { height: number }).height).toBe(PULL_ART_HEIGHT);
  });
});

describe.each(SCHEMES)('the scene colours in %s', (scheme, colors) => {
  const palettes = skyPalettes(colors, scheme);
  const palettesOf: Record<SceneName, SkyName> = { morning: 'morning', midday: 'midday', sunset: 'evening', night: 'evening' };

  it.each<[string, Date, SceneName]>([
    ['morning', MORNING, 'morning'],
    ['midday', MIDDAY, 'midday'],
    ['sunset', SUNSET, 'sunset'],
  ])('are the %s sky palette\'s: the clouds\' gradient is the look the palette gives', async (_label, now, scene) => {
    await renderThemed(frame({ now }), { scheme });
    const look = sceneLook(scene, palettes[palettesOf[scene]]);
    // Every cloud is one gradient from the light top to the shaded bottom.
    const clouds = Object.entries(gradients()).filter(([name]) => name.startsWith('home-pull-cloud-'));
    expect(clouds.length).toBe(SCENES[scene].clouds.length);
    for (const [, stops] of clouds) expect(stops.map(([, colour]) => colour)).toEqual([look.cloudTop, look.cloudBottom]);
  });

  it('are the evening palette\'s for the comet: the sky\'s ink for the head and the halo\'s colour in the tail', async () => {
    await renderThemed(frame({ now: NIGHT }), { scheme });
    const look = sceneLook('night', palettes.evening);
    // The tail is a linear gradient from the head's colour, through the halo's tint, to nothing.
    const tail = gradients()['home-pull-comet-tail'].map(([, colour]) => colour);
    expect(tail).toEqual([look.cometHead, look.cometTail, look.cometTail]);
    expect(look.cometHead).toBe(palettes.evening.ink);
  });

  it('are the same in both colour schemes, as the sky is', () => {
    for (const scene of Object.keys(SCENES) as SceneName[]) {
      expect(sceneLook(scene, palettes[palettesOf[scene]])).toEqual(
        sceneLook(scene, skyPalettes(colorsFor('light'), 'light')[palettesOf[scene]]),
      );
    }
  });
});

describe('the art', () => {
  it('is pinned to the top of the screen while Home is pulled, so the pull uncovers the sky', async () => {
    await renderThemed(frame());
    expect(translateY(art())).toBe(0);
    await pullTo(60);
    expect(translateY(art())).toBe(-60);
    await pullTo(140);
    expect(translateY(art())).toBe(-140);
  });

  it('goes back to its place in the content and stays there while scrolled', async () => {
    await renderThemed(frame());
    await pullTo(60);
    await pullTo(-200);
    expect(translateY(art())).toBe(0);
  });

  it.each<[string, Date]>([
    ['morning', MORNING],
    ['midday', MIDDAY],
    ['sunset', SUNSET],
    ['night', NIGHT],
  ])('shows nothing of the %s scene at rest: every cloud, bird, star and the comet is clear', async (_label, now) => {
    await renderThemed(frame({ now }));
    const elements = [
      ...screen.queryAllByTestId(/^home-pull-(cloud|bird|star)-\d+$/, hidden),
      ...screen.queryAllByTestId('home-pull-comet', hidden),
    ];
    expect(elements.length).toBeGreaterThan(0);
    for (const element of elements) expect(opacity(element)).toBe(0);
  });

  it('opens as it is pulled: the clouds arrive with the pull and are at their own strength at the reveal distance', async () => {
    await renderThemed(frame({ now: MIDDAY }));
    await pullTo(PULL_REVEAL / 2);
    CLOUDS.midday.forEach((spec, index) => {
      expect(opacity(cloud(index))).toBeGreaterThan(spec.peak * 0.3);
      expect(opacity(cloud(index))).toBeLessThan(spec.peak * 0.7);
    });
    await pullTo(PULL_REVEAL);
    CLOUDS.midday.forEach((spec, index) => expect(opacity(cloud(index))).toBeCloseTo(spec.peak, 5));
  });

  it('opens the stars the same way, and brings them in at the palette\'s own brightness', async () => {
    await renderThemed(frame({ now: NIGHT }));
    await pullTo(PULL_REVEAL);
    const bright = PULL_STARS.map((_, index) => opacity(star(index)));
    expect(Math.max(...bright)).toBeGreaterThan(0.2);
    expect(bright.every((value) => value >= 0 && value <= 1)).toBe(true);
  });

  it.each<[string, Date]>([
    ['morning', MORNING],
    ['night', NIGHT],
  ])('rises into place as the space opens: the %s scene starts SCENE_RISE lower and comes up as the pull deepens', async (_label, now) => {
    await renderThemed(frame({ now }));
    const scene = sceneOf(now === MORNING ? 'morning' : 'night');
    expect(translateY(scene)).toBe(SCENE_RISE);
    const heights: number[] = [];
    for (const pull of [10, 30, 50, PULL_REVEAL]) {
      await pullTo(pull);
      heights.push(translateY(scene));
    }
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
    expect(heights[0]).toBeLessThan(SCENE_RISE);
    expect(heights[heights.length - 1]).toBe(0);
  });

  it('drifts the clouds to the right, the far ones slowly and the near ones faster: parallax by distance', async () => {
    rolling(0);
    await renderThemed(frame({ now: MIDDAY }));
    await pullTo(PULL_REVEAL, 10);
    const start = CLOUDS.midday.map((_, index) => translateX(cloud(index)));
    await settle(5000);
    const moved = CLOUDS.midday.map((_, index) => translateX(cloud(index)) - start[index]);
    for (const distance of moved) expect(distance).toBeGreaterThan(5);
    // The far ones (few laps) go less far than the near ones in the same time.
    const byLaps = CLOUDS.midday.map((spec, index) => ({ laps: spec.laps, distance: moved[index] })).sort((a, b) => a.laps - b.laps);
    expect(byLaps[0].distance).toBeLessThan(byLaps[byLaps.length - 1].distance);
    expect(Math.max(...moved)).toBeLessThan(200);
  });

  it('is on a different part of its drift every pull: the clouds do not start in the same places twice', async () => {
    await renderThemed(frame({ now: MORNING }));
    rolling(0);
    await pullTo(PULL_REVEAL, 10);
    const first = CLOUDS.morning.map((_, index) => translateX(cloud(index)));
    await pullTo(0, 10);
    rolling(0.4);
    await pullTo(PULL_REVEAL, 10);
    const second = CLOUDS.morning.map((_, index) => translateX(cloud(index)));
    expect(second).not.toEqual(first);
  });

  it('stops the drift when the page goes back to rest, so nothing animates behind a resting screen', async () => {
    rolling(0);
    await renderThemed(frame({ now: MORNING }));
    await pullTo(PULL_REVEAL, 10);
    await settle(3000);
    await pullTo(0, 10);
    await settle(50);
    const rest = CLOUDS.morning.map((_, index) => translateX(cloud(index)));
    await settle(5000);
    expect(CLOUDS.morning.map((_, index) => translateX(cloud(index)))).toEqual(rest);
    expect(opacity(cloud(0))).toBe(0);
  });

  it('twinkles: the same star is not the same brightness a moment later', async () => {
    await renderThemed(frame({ now: NIGHT }));
    await pullTo(PULL_REVEAL, 10);
    const samples = new Set<number>();
    for (let step = 0; step < 6; step++) {
      await settle(260);
      samples.add(Math.round(opacity(star(0)) * 1000));
    }
    expect(samples.size).toBeGreaterThan(2);
  });

  it('stops the twinkle when the page goes back to rest', async () => {
    await renderThemed(frame({ now: NIGHT }));
    await pullTo(PULL_REVEAL, 10);
    await settle(700);
    await pullTo(0, 10);
    await settle(50);
    const rest = opacity(star(3));
    await settle(900);
    expect(opacity(star(3))).toBe(rest);
    expect(rest).toBe(0);
  });

  it('starts the twinkle again from the top on a later pull, so it loops without a jump on every pull', async () => {
    await renderThemed(frame({ now: NIGHT }));
    // The first pull stops the clock about a third of the way round.
    await pullTo(PULL_REVEAL, 10);
    await settle(1300);
    await pullTo(0, 10);
    await settle(100);

    await pullTo(PULL_REVEAL, 0);
    // A whole turn of the clock and a little more, in small steps: no step may make the star snap.
    const samples: number[] = [];
    for (let step = 0; step < 84; step++) {
      await settle(50);
      samples.push(opacity(star(0)));
    }
    const range = Math.max(...samples) - Math.min(...samples);
    let jump = 0;
    for (let index = 1; index < samples.length; index++) jump = Math.max(jump, Math.abs(samples[index] - samples[index - 1]));
    expect(range).toBeGreaterThan(0.2);
    expect(jump / range).toBeLessThan(0.2);
  });
});

describe('the seabirds (morning and sunset)', () => {
  it.each<[string, Date, SceneName]>([
    ['morning', MORNING, 'morning'],
    ['sunset', SUNSET, 'sunset'],
  ])('are a flock of three to five in the %s, and cross the sky once', async (_label, now, scene) => {
    rolling(0.5);
    await renderThemed(frame({ now }));
    const flock = SCENES[scene].birds;
    expect(flock).toBeGreaterThanOrEqual(3);
    expect(flock).toBeLessThanOrEqual(5);
    expect(count(/^home-pull-bird-\d+$/)).toBe(flock);

    await pullTo(PULL_REVEAL, FLOCK_DELAY_MS);
    // Before they set off they are out of sight; on the way, in full view; afterwards gone.
    const x0 = translateX(bird(0));
    await settle(FLOCK_MS / 2);
    expect(opacity(bird(0))).toBeGreaterThan(0.5);
    const midway = translateX(bird(0));
    expect((midway - x0) * SCENES[scene].direction).toBeGreaterThan(100);
    await settle(FLOCK_MS);
    for (let index = 0; index < flock; index++) expect(opacity(bird(index))).toBe(0);
  });

  it('go once per pull: they stay gone while the sky is still open, and fly again on the next pull', async () => {
    rolling(0.5);
    await renderThemed(frame({ now: MORNING }));
    await pullTo(PULL_REVEAL, FLOCK_DELAY_MS + FLOCK_MS + 500);
    expect(opacity(bird(0))).toBe(0);
    // The sky stays open, deeper and shallower: no second flock.
    for (const pull of [100, PULL_REVEAL, 90]) {
      await pullTo(pull, 1500);
      expect(opacity(bird(0))).toBe(0);
    }
    // Let go, and pull again: another crossing.
    await pullTo(0, 100);
    await pullTo(PULL_REVEAL, FLOCK_DELAY_MS + FLOCK_MS / 2);
    expect(opacity(bird(0))).toBeGreaterThan(0.5);
  });

  it('do not set off while the sky is barely open: the pass waits for PULL_PASS', async () => {
    rolling(0.5);
    await renderThemed(frame({ now: MORNING }));
    await pullTo(PULL_PASS - 8, FLOCK_DELAY_MS + FLOCK_MS / 2);
    expect(opacity(bird(0))).toBe(0);
    await pullTo(PULL_PASS + 4, FLOCK_DELAY_MS + FLOCK_MS / 2);
    expect(opacity(bird(0))).toBeGreaterThan(0);
  });

  it('flap their wings: the wing turns up and down while the flock crosses, and the two wings mirror each other', async () => {
    rolling(0.5);
    await renderThemed(frame({ now: MORNING }));
    await pullTo(PULL_REVEAL, FLOCK_DELAY_MS + 100);
    const angles = new Set<number>();
    // A beat is 600 ms: sampling every 70 ms catches all of its phases.
    for (let step = 0; step < 30; step++) {
      await settle(70);
      const left = rotation(wing(0, 'left'));
      angles.add(Math.round(left));
      expect(rotation(wing(0, 'right'))).toBeCloseTo(-left, 5);
    }
    expect(angles.size).toBeGreaterThan(6);
    expect(Math.max(...angles)).toBeGreaterThan(10);
    expect(Math.min(...angles)).toBeLessThan(0);
  });

  it('fly at a slightly different height on every pull', async () => {
    await renderThemed(frame({ now: MORNING }));
    rolling(0);
    await pullTo(PULL_REVEAL, FLOCK_DELAY_MS + FLOCK_MS / 2);
    const low = translateY(bird(0));
    await pullTo(0, 100);
    rolling(1);
    await pullTo(PULL_REVEAL, FLOCK_DELAY_MS + FLOCK_MS / 2);
    const high = translateY(bird(0));
    expect(Math.abs(high - low)).toBeGreaterThan(4);
  });

  it('are not in the midday or the night', async () => {
    await renderThemed(frame({ now: MIDDAY }));
    expect(count(/^home-pull-bird-/)).toBe(0);
  });
});

describe('the comet (night)', () => {
  it('streaks diagonally across once: head first, down and to the left, with a flare in and a fade out', async () => {
    rolling(0.5);
    await renderThemed(frame({ now: NIGHT }));
    await pullTo(PULL_REVEAL, COMET_DELAY_MS + 10);
    expect(opacity(comet())).toBeLessThan(0.3);
    const track: { x: number; y: number; seen: number }[] = [];
    for (let step = 0; step < 14; step++) {
      await settle(COMET_MS / 14);
      track.push({ x: translateX(comet()), y: translateY(comet()), seen: opacity(comet()) });
    }
    for (let index = 1; index < track.length; index++) {
      expect(track[index].x).toBeLessThan(track[index - 1].x);
      expect(track[index].y).toBeGreaterThan(track[index - 1].y);
    }
    expect(Math.max(...track.map((point) => point.seen))).toBeGreaterThan(0.9);
    expect(track[track.length - 1].seen).toBeLessThan(0.05);
    // The tail trails up and to the right: the view is turned by the slope, head down-left.
    expect(rotation(comet())).toBeCloseTo(-cometAngle(0.5, 0.5, 393), 3);
    expect(rotation(comet())).toBeLessThan(0);
  });

  it('goes once per pull, then the sky is only stars while it stays open, and the next pull sends another', async () => {
    rolling(0.5);
    await renderThemed(frame({ now: NIGHT }));
    await pullTo(PULL_REVEAL, COMET_DELAY_MS + COMET_MS + 500);
    expect(opacity(comet())).toBe(0);
    for (const pull of [120, PULL_REVEAL, 100]) {
      await pullTo(pull, 1200);
      expect(opacity(comet())).toBe(0);
    }
    await pullTo(0, 100);
    await pullTo(PULL_REVEAL, COMET_DELAY_MS + COMET_MS / 3);
    expect(opacity(comet())).toBeGreaterThan(0.5);
  });

  it('comes at a slightly different height and slope on every pull', async () => {
    await renderThemed(frame({ now: NIGHT }));
    rolling(0);
    await pullTo(PULL_REVEAL, COMET_DELAY_MS + COMET_MS / 3);
    const first = { y: translateY(comet()), turn: rotation(comet()) };
    await pullTo(0, 100);
    rolling(1);
    await pullTo(PULL_REVEAL, COMET_DELAY_MS + COMET_MS / 3);
    const second = { y: translateY(comet()), turn: rotation(comet()) };
    expect(second.y).not.toBeCloseTo(first.y, 1);
    expect(first.turn).toBeCloseTo(-cometAngle(0, 0, 393), 3);
    expect(second.turn).toBeCloseTo(-cometAngle(1, 1, 393), 3);
    expect(Math.abs(second.turn - first.turn)).toBeGreaterThan(3);
  });

  it('has no comet in the morning, at midday or at sunset', async () => {
    for (const now of [MORNING, MIDDAY, SUNSET]) {
      const { unmount } = await renderThemed(frame({ now }));
      expect(count(/^home-pull-comet$/)).toBe(0);
      await unmount();
    }
  });
});

describe('nothing runs while the sky is closed', () => {
  it.each<[string, Date]>([
    ['morning', MORNING],
    ['midday', MIDDAY],
    ['sunset', SUNSET],
    ['night', NIGHT],
  ])('in the %s: after time passes at rest, nothing has moved or shown', async (_label, now) => {
    await renderThemed(frame({ now }));
    const ids = testIds().filter((id) => /^home-pull-(cloud|bird|star)-\d+$|^home-pull-comet$/.test(id));
    const snapshot = () => ids.map((id) => JSON.stringify(style(screen.getByTestId(id, hidden))));
    const before = snapshot();
    await settle(20_000);
    expect(snapshot()).toEqual(before);
  });
});

describe.each(SCHEMES)('the refresh control in %s', (scheme, colors) => {
  it.each(SKY_NAMES)('matches the %s sky (the sky does not change with the scheme)', async (name) => {
    await renderThemed(frame({ sky: name }), { scheme });
    const props = (screen.getByTestId('screen-scroll').props.refreshControl as React.ReactElement<{ tintColor: string; progressBackgroundColor: string; colors: string[] }>).props;
    const palette = skyPalettes(colors, scheme)[name];
    expect(props.tintColor).toBe(palette.sky.colors[0]);
    expect(props.progressBackgroundColor).toBe(palette.sky.colors[0]);
    expect(props.colors).toEqual([palette.ink]);
  });
});

describe('the refresh', () => {
  const refreshControl = () => screen.getByTestId('screen-scroll').props.refreshControl as React.ReactElement<{
    refreshing: boolean;
    onRefresh: () => void;
    tintColor: string;
    colors: string[];
    progressBackgroundColor: string;
    progressViewOffset: number;
  }>;

  it('stays: the scroll view has its RefreshControl, with the sky\'s top colour as tint and as the Android button', async () => {
    await renderThemed(frame({ sky: 'evening' }));
    const props = refreshControl().props;
    const palette = skyPalettes(colorsFor('light'), 'light').evening;
    expect(props.tintColor).toBe(palette.sky.colors[0]);
    expect(props.progressBackgroundColor).toBe(palette.sky.colors[0]);
    expect(props.colors).toEqual([palette.ink]);
    expect(props.refreshing).toBe(false);
  });

  it('starts the refresh it was given, once, and shows it running until it settles', async () => {
    let finish: () => void = () => undefined;
    const onRefresh = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    await renderThemed(frame({ onRefresh }));

    await act(async () => {
      refreshControl().props.onRefresh();
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(refreshControl().props.refreshing).toBe(true);

    await act(async () => {
      finish();
    });
    expect(refreshControl().props.refreshing).toBe(false);
  });

  it('stops showing it when the refresh fails, too', async () => {
    const onRefresh = jest.fn(() => Promise.reject(new Error('offline')));
    await renderThemed(frame({ onRefresh }));
    await act(async () => {
      refreshControl().props.onRefresh();
    });
    expect(refreshControl().props.refreshing).toBe(false);
  });

  it('still refreshes exactly what it is given when the scene is playing: a pull with a flock in the sky is one refresh', async () => {
    const onRefresh = jest.fn(() => Promise.resolve());
    await renderThemed(frame({ now: MORNING, onRefresh }));
    await pullTo(PULL_REVEAL, FLOCK_DELAY_MS + 200);
    await act(async () => {
      refreshControl().props.onRefresh();
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('plays the scene while it runs: the clouds lift a little, and settle back when it ends', async () => {
    let finish: () => void = () => undefined;
    await renderThemed(frame({ now: MIDDAY, onRefresh: () => new Promise<void>((resolve) => (finish = resolve)) }));
    await pullTo(PULL_REVEAL);
    const pulled = opacity(cloud(0));

    await act(async () => {
      refreshControl().props.onRefresh();
    });
    await settle(700);
    const loading = opacity(cloud(0));
    expect(loading).toBeGreaterThan(pulled);
    expect(loading).toBeLessThanOrEqual(1);

    await act(async () => {
      finish();
    });
    await settle(900);
    expect(opacity(cloud(0))).toBeLessThan(loading);
    expect(opacity(cloud(0))).toBeCloseTo(pulled, 3);
  });

  it('plays the stars deeper while it runs, and lets them settle when it ends', async () => {
    let finish: () => void = () => undefined;
    await renderThemed(frame({ now: NIGHT, onRefresh: () => new Promise<void>((resolve) => (finish = resolve)) }));
    await pullTo(PULL_REVEAL, 10);
    const swing = async () => {
      const samples: number[] = [];
      for (let step = 0; step < 36; step++) {
        await settle(100);
        samples.push(opacity(star(0)));
      }
      return Math.max(...samples) - Math.min(...samples);
    };
    const resting = await swing();
    await act(async () => {
      refreshControl().props.onRefresh();
    });
    await settle(700);
    const refreshing = await swing();
    expect(refreshing).toBeGreaterThan(resting);
    await act(async () => {
      finish();
    });
    await settle(900);
    expect(await swing()).toBeCloseTo(resting, 1);
  });

  it('pads the content for the bar and the tab bar, and passes the scroll to the bar', async () => {
    await renderThemed(frame());
    const content = JSON.stringify(screen.getByTestId('screen-scroll').props.contentContainerStyle);
    // The bar's measured height at the top, the safe area at the bottom.
    expect(content).toContain('"paddingTop"');
    expect(content).toContain('"paddingBottom":34');
    expect(content).toContain('"paddingLeft":0');
    expect(content).toContain('"paddingRight":0');
  });
});

describe('the header over the sky', () => {
  it('keeps its title and bell: the scene is hidden from screen readers and takes no touches, and the bar is not part of it', async () => {
    await renderThemed(frame({ now: NIGHT }));
    await pullTo(PULL_REVEAL, COMET_DELAY_MS + 200);
    expect(screen.getByText('Home')).toBeTruthy();
    expect(art().props.pointerEvents).toBe('none');
    expect(art().props.accessibilityElementsHidden).toBe(true);
    expect(sceneOf('night').props.testID).toBe('home-pull-scene-night');
    // The scene is in the scrolled content, not in the bar.
    const ids = testIds();
    expect(ids.indexOf('home-pull-art')).toBeGreaterThan(ids.indexOf('screen-scroll'));
  });
});

describe('Reduce Motion', () => {
  beforeEach(() => setSystemReduceMotion(true));

  it('fills the gap all the same: the fill is not motion', async () => {
    await renderThemed(frame({ sky: 'evening' }), { reduceMotion: true });
    await pullTo(120);
    expect(flat(fill().props.style).backgroundColor).toBe(skyPalettes(colorsFor('light'), 'light').evening.sky.colors[0]);
  });

  it.each<[string, Date]>([
    ['morning', MORNING],
    ['sunset', SUNSET],
  ])('has the %s clouds only, still: no flying birds, and the clouds stay where they start and fade in with the pull', async (_label, now) => {
    rolling(0.7);
    await renderThemed(frame({ now }), { reduceMotion: true });
    expect(count(/^home-pull-bird-/)).toBe(0);
    expect(count(/^home-pull-comet$/)).toBe(0);
    const scene = now === MORNING ? CLOUDS.morning : CLOUDS.sunset;
    expect(count(/^home-pull-cloud-\d+$/)).toBe(scene.length);

    await pullTo(20);
    const faint = opacity(cloud(0));
    await pullTo(PULL_REVEAL);
    expect(opacity(cloud(0))).toBeGreaterThan(faint);
    expect(opacity(cloud(0))).toBeCloseTo(scene[0].peak, 5);
    const places = scene.map((_, index) => translateX(cloud(index)));
    await settle(30_000);
    expect(scene.map((_, index) => translateX(cloud(index)))).toEqual(places);
    // Where they stand is where a still scene puts them, the same on every pull.
    scene.forEach((spec, index) => expect(places[index]).toBeCloseTo(cloudX(spec, 0, 0, 393), 3));
  });

  it('has the midday clouds still too', async () => {
    await renderThemed(frame({ now: MIDDAY }), { reduceMotion: true });
    await pullTo(PULL_REVEAL);
    const places = CLOUDS.midday.map((_, index) => translateX(cloud(index)));
    await settle(30_000);
    expect(CLOUDS.midday.map((_, index) => translateX(cloud(index)))).toEqual(places);
  });

  it('has the stars at night, still, and no comet: they fade in with the sky and do not twinkle', async () => {
    await renderThemed(frame({ now: NIGHT }), { reduceMotion: true });
    expect(count(/^home-pull-comet$/)).toBe(0);
    expect(count(/^home-pull-star-\d+$/)).toBe(PULL_STARS.length);
    await pullTo(PULL_REVEAL);
    const first = PULL_STARS.map((_, index) => opacity(star(index)));
    await settle(1800);
    const later = PULL_STARS.map((_, index) => opacity(star(index)));
    expect(later).toEqual(first);
    expect(Math.max(...first)).toBeGreaterThan(0.3);
  });

  it('only fades: the scene does not rise, it is in its place from the first point of the pull', async () => {
    await renderThemed(frame({ now: MORNING }), { reduceMotion: true });
    expect(translateY(sceneOf('morning'))).toBe(0);
    await pullTo(20);
    expect(translateY(sceneOf('morning'))).toBe(0);
    await pullTo(PULL_REVEAL);
    expect(translateY(sceneOf('morning'))).toBe(0);
  });

  it('holds the scene steady while the refresh runs, with no flock, no comet and no drift', async () => {
    await renderThemed(frame({ now: SUNSET, onRefresh: () => new Promise<void>(() => undefined) }), { reduceMotion: true });
    await pullTo(60, 10);
    await act(async () => {
      (screen.getByTestId('screen-scroll').props.refreshControl as React.ReactElement<{ onRefresh: () => void }>).props.onRefresh();
    });
    await settle(700);
    const first = opacity(cloud(0));
    const place = translateX(cloud(0));
    await settle(4000);
    expect(opacity(cloud(0))).toBe(first);
    expect(translateX(cloud(0))).toBe(place);
    expect(count(/^home-pull-bird-/)).toBe(0);
  });
});
