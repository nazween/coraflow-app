/**
 * Which scene the pulled-down Home sky shows for each sky and each minute of the Maldives day, what each scene is made of,
 * and the colours it takes from the sky palette (in both colour schemes). All pure.
 */
import { SKY_NAMES, colorsFor, compositeOver, contrastRatio, parseColor, skyFor, skyPalettes, toHex, type SkyName } from '@/ui/theme';

import * as geometry from '../components/pullGeometry';
import * as motion from '../components/pullMotion';
import { CLOUD_LOADING_LIFT } from '../components/pullMotion';
import * as sceneModule from '../components/pullScene';
import {
  FIXED_MINUTE,
  NIGHT_FROM,
  SCENES,
  SCENE_NAMES,
  SUNSET_FROM,
  maldivesMinuteOf,
  resolveScene,
  sceneAt,
  sceneFor,
  sceneLook,
  type SceneName,
} from '../components/pullScene';

/** An instant that reads `hour`:`minute` on a Maldives clock (UTC+5), whatever zone the machine is in. */
const maldives = (hour: number, minute = 0): Date => new Date(Date.UTC(2026, 10, 29, hour - 5, minute));

describe('the Maldives minute', () => {
  it('is the minute of the day on the resort clock, not the phone\'s zone', () => {
    expect(maldivesMinuteOf(maldives(0, 0))).toBe(0);
    expect(maldivesMinuteOf(maldives(5, 30))).toBe(330);
    expect(maldivesMinuteOf(maldives(23, 59))).toBe(1439);
    // 19:00 UTC is already 00:00 the next day in Maldives.
    expect(maldivesMinuteOf(new Date(Date.UTC(2026, 10, 29, 19, 0)))).toBe(0);
  });

  it('answers noon for an invalid date, as the sky answers midday', () => {
    expect(maldivesMinuteOf(new Date(Number.NaN))).toBe(720);
    expect(sceneAt(new Date(Number.NaN))).toBe('midday');
  });
});

describe('the scene for a sky and a minute', () => {
  it.each<[string, SceneName, number, number, SkyName]>([
    // The edge minutes of every boundary, with the sky the hero shows there.
    ['05:29', 'night', 5, 29, 'evening'],
    ['05:30', 'morning', 5, 30, 'morning'],
    ['10:59', 'morning', 10, 59, 'morning'],
    ['11:00', 'midday', 11, 0, 'midday'],
    ['16:59', 'midday', 16, 59, 'midday'],
    ['17:00', 'sunset', 17, 0, 'evening'],
    ['18:59', 'sunset', 18, 59, 'evening'],
    ['19:00', 'night', 19, 0, 'evening'],
    ['23:59', 'night', 23, 59, 'evening'],
    ['00:00', 'night', 0, 0, 'evening'],
    // Some in the middle of each stretch.
    ['07:45', 'morning', 7, 45, 'morning'],
    ['13:30', 'midday', 13, 30, 'midday'],
    ['17:30', 'sunset', 17, 30, 'evening'],
    ['21:15', 'night', 21, 15, 'evening'],
    ['03:00', 'night', 3, 0, 'evening'],
  ])('at %s the scene is %s', (_label, scene, hour, minute, sky) => {
    const date = maldives(hour, minute);
    expect(skyFor(date)).toBe(sky);
    expect(sceneAt(date)).toBe(scene);
    expect(sceneFor(skyFor(date), maldivesMinuteOf(date))).toBe(scene);
  });

  it('lets the sky decide the morning and the midday, and the minute split only the evening sky', () => {
    for (const minute of [0, 330, 700, 1019, 1020, 1439]) {
      expect(sceneFor('morning', minute)).toBe('morning');
      expect(sceneFor('midday', minute)).toBe('midday');
    }
    expect(sceneFor('evening', SUNSET_FROM)).toBe('sunset');
    expect(sceneFor('evening', NIGHT_FROM - 1)).toBe('sunset');
    expect(sceneFor('evening', NIGHT_FROM)).toBe('night');
    expect(sceneFor('evening', SUNSET_FROM - 1)).toBe('night');
    expect(SUNSET_FROM).toBe(17 * 60);
    expect(NIGHT_FROM).toBe(19 * 60);
  });

  it('runs through the day in order, and every minute of it has exactly one scene', () => {
    const counts: Record<SceneName, number> = { morning: 0, midday: 0, sunset: 0, night: 0 };
    const order: SceneName[] = [];
    for (let minute = 0; minute < 1440; minute++) {
      const scene = sceneAt(maldives(0, minute));
      counts[scene] += 1;
      if (order[order.length - 1] !== scene) order.push(scene);
    }
    // 05:30 to 10:59, 11:00 to 16:59, 17:00 to 18:59, and 19:00 to 05:29 across midnight.
    expect(counts).toEqual({ morning: 330, midday: 360, sunset: 120, night: 630 });
    expect(order).toEqual(['night', 'morning', 'midday', 'sunset', 'night']);
  });

  it('is the same instant whatever the phone\'s time zone says: it reads the instant', () => {
    const instant = new Date('2026-11-29T13:30:00Z'); // 18:30 in Maldives
    expect(sceneAt(instant)).toBe('sunset');
    expect(sceneAt(new Date(instant.getTime() + 30 * 60_000))).toBe('night');
  });
});

describe('resolving the scene for the screen', () => {
  const clock = maldives(7, 0);

  it('follows the clock when nothing is fixed', () => {
    expect(resolveScene({ clock: maldives(7, 0) })).toEqual({ name: 'morning', scene: 'morning' });
    expect(resolveScene({ clock: maldives(18, 0) })).toEqual({ name: 'evening', scene: 'sunset' });
    expect(resolveScene({ clock: maldives(23, 0) })).toEqual({ name: 'evening', scene: 'night' });
  });

  it('lets a fixed instant decide both the sky and the scene', () => {
    expect(resolveScene({ now: maldives(17, 30), clock })).toEqual({ name: 'evening', scene: 'sunset' });
    expect(resolveScene({ now: maldives(19, 0), clock })).toEqual({ name: 'evening', scene: 'night' });
    expect(resolveScene({ now: maldives(12, 0), clock })).toEqual({ name: 'midday', scene: 'midday' });
  });

  it('gives a fixed sky alone the scene of its middle hours, so a test never depends on the real clock', () => {
    expect(resolveScene({ skyName: 'morning', clock: maldives(18, 0) })).toEqual({ name: 'morning', scene: 'morning' });
    expect(resolveScene({ skyName: 'midday', clock: maldives(18, 0) })).toEqual({ name: 'midday', scene: 'midday' });
    // The evening sky of a test is the night, even at 18:00 on the real clock.
    expect(resolveScene({ skyName: 'evening', clock: maldives(18, 0) })).toEqual({ name: 'evening', scene: 'night' });
    for (const name of SKY_NAMES) expect(skyFor(maldives(0, FIXED_MINUTE[name]))).toBe(name);
  });
});

describe('what each scene is made of', () => {
  it('has a scene for every name', () => {
    expect(Object.keys(SCENES).sort()).toEqual([...SCENE_NAMES].sort());
  });

  it('gives the morning two or three soft clouds and a flock of three to five seabirds, and no comet and no stars', () => {
    const { clouds, birds, comet, stars } = SCENES.morning;
    expect(clouds.length).toBeGreaterThanOrEqual(2);
    expect(clouds.length).toBeLessThanOrEqual(3);
    expect(birds).toBeGreaterThanOrEqual(3);
    expect(birds).toBeLessThanOrEqual(5);
    expect(comet).toBe(false);
    expect(stars).toBe(false);
  });

  it('gives the sunset the same: two or three clouds and a small flock', () => {
    const { clouds, birds, comet, stars } = SCENES.sunset;
    expect(clouds.length).toBeGreaterThanOrEqual(2);
    expect(clouds.length).toBeLessThanOrEqual(3);
    expect(birds).toBeGreaterThanOrEqual(3);
    expect(birds).toBeLessThanOrEqual(5);
    expect(comet).toBe(false);
    expect(stars).toBe(false);
  });

  it('gives the midday a few clouds at different distances, and no birds', () => {
    const { clouds, birds, comet, stars } = SCENES.midday;
    expect(clouds.length).toBeGreaterThanOrEqual(3);
    expect(new Set(clouds.map((cloud) => cloud.laps)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(clouds.map((cloud) => cloud.width)).size).toBeGreaterThanOrEqual(3);
    expect(birds).toBe(0);
    expect(comet).toBe(false);
    expect(stars).toBe(false);
  });

  it('gives the night the twinkling stars and a comet, and no clouds and no birds', () => {
    const { clouds, birds, comet, stars } = SCENES.night;
    expect(stars).toBe(true);
    expect(comet).toBe(true);
    expect(clouds).toHaveLength(0);
    expect(birds).toBe(0);
  });

  it('flies the flock with a direction, and the two flocks go opposite ways', () => {
    expect([1, -1]).toContain(SCENES.morning.direction);
    expect(SCENES.morning.direction).toBe(-SCENES.sunset.direction);
  });

  it('draws no sun and no moon: none of their constants or functions exist any more', () => {
    const gone = [
      'BODY_RADIUS',
      'BODY_RING_SPREAD',
      'BODY_HALO_RADIUS',
      'BODY_HALO_STOPS',
      'BODY_X',
      'BLOOM_RADIUS',
      'BLOOM_STOPS',
      'BREATH_MS',
      'MOON',
      'PULL_RISE',
      'SPARKLE_PEAK',
      'bodyLook',
      'bodyCenterY',
      'bodyScale',
      'riseOf',
      'starPeak',
    ];
    const exported = new Set([...Object.keys(geometry), ...Object.keys(motion), ...Object.keys(sceneModule)]);
    for (const name of gone) expect(exported.has(name)).toBe(false);
  });

  it('has no sun or moon in the look of any scene either', () => {
    const look = sceneLook('night', skyPalettes(colorsFor('light'), 'light').evening);
    expect(Object.keys(look).sort()).toEqual(['bird', 'cloudBottom', 'cloudTop', 'cometHead', 'cometTail']);
  });
});

describe.each(['light', 'dark'] as const)('the scene colours in the %s scheme', (scheme) => {
  const palettes = skyPalettes(colorsFor(scheme), scheme);
  const sky: Record<SceneName, SkyName> = { morning: 'morning', midday: 'midday', sunset: 'evening', night: 'evening' };
  const looks = Object.fromEntries(SCENE_NAMES.map((scene) => [scene, sceneLook(scene, palettes[sky[scene]])])) as Record<SceneName, ReturnType<typeof sceneLook>>;

  it('come from the palette that is showing, so they are the same in both schemes and match the hero', () => {
    const light = skyPalettes(colorsFor('light'), 'light');
    for (const scene of SCENE_NAMES) {
      expect(looks[scene]).toEqual(sceneLook(scene, light[sky[scene]]));
    }
    // The ink colours and the sun's light are the palette's own.
    expect(looks.morning.bird).toBe(palettes.morning.ink);
    expect(looks.sunset.bird).toBe(palettes.evening.sun.fill);
    expect(looks.night.cometHead).toBe(palettes.evening.ink);
  });

  it('are all readable colours, and opaque', () => {
    for (const scene of SCENE_NAMES) {
      for (const colour of Object.values(looks[scene])) expect(parseColor(colour).a).toBe(1);
    }
  });

  it('keep the greeting readable: its ink holds 4.5:1 over the most opaque cloud, on every part of the sky the pull shows', () => {
    for (const scene of ['morning', 'midday', 'sunset'] as const) {
      const palette = palettes[sky[scene]];
      const top = Math.max(...SCENES[scene].clouds.map((cloud) => cloud.peak));
      const opacity = Math.min(1, top * (1 + CLOUD_LOADING_LIFT));
      // The gap shows the top of the sky: its first two colour stops cover the first 160 pt.
      for (const behind of palette.sky.colors.slice(0, 2)) {
        for (const paint of [looks[scene].cloudTop, looks[scene].cloudBottom]) {
          const over = toHex(compositeOver({ ...parseColor(paint), a: opacity }, parseColor(behind)));
          expect(contrastRatio(palette.ink, over)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('keep the birds and the comet visible against the sky they cross', () => {
    const morningTop = palettes.morning.sky.colors[0];
    const eveningTop = palettes.evening.sky.colors[0];
    const bird = (paint: string, behind: string) => toHex(compositeOver({ ...parseColor(paint), a: 0.8 }, parseColor(behind)));
    expect(contrastRatio(bird(looks.morning.bird, morningTop), morningTop)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(bird(looks.sunset.bird, eveningTop), eveningTop)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(looks.night.cometHead, eveningTop)).toBeGreaterThanOrEqual(4.5);
  });
});
