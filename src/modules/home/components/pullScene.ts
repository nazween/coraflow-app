/**
 * Which little scene the pulled-down Home sky shows, and the colours it is drawn in. Pure functions with no React.
 *
 * The scene follows the time of day in Maldives time, and the hero's sky (which has three looks) is its first cut:
 *
 *   morning  05:30 to 10:59   soft clouds, and a flock of seabirds
 *   midday   11:00 to 16:59   a few white clouds at different distances, no birds
 *   sunset   17:00 to 18:59   soft clouds, and a flock of seabirds (the first two hours of the evening sky)
 *   night    19:00 to 05:29   the twinkling stars, and a comet (the rest of the evening sky)
 *
 * There is no sun and no moon: the pull shows the sky itself. Every colour comes from the sky palette that is showing, so
 * the scene matches the hero in both colour schemes.
 */
import { parseColor, skyFor, toHex, type SkyName, type SkyPalette } from '@/ui/theme';

import { CLOUDS, type CloudSpec } from './pullMotion';

export const SCENE_NAMES = ['morning', 'midday', 'sunset', 'night'] as const;
export type SceneName = (typeof SCENE_NAMES)[number];

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_DAY = 1440;
/** Maldives Time is UTC+5 all year. */
const MALDIVES_OFFSET_MINUTES = 5 * 60;
/** The first minute of the day (Maldives time) of the sunset scene and of the night scene. */
export const SUNSET_FROM = 17 * 60;
export const NIGHT_FROM = 19 * 60;

/**
 * The minute of the day (0 to 1439) in Maldives time at this instant. It reads the instant, never the phone's time zone, as the
 * sky does. An invalid date answers noon, as `skyFor` answers 'midday'.
 */
export function maldivesMinuteOf(date: Date): number {
  const time = date.getTime();
  if (Number.isNaN(time)) return 12 * 60;
  const minute = Math.floor(time / MS_PER_MINUTE) + MALDIVES_OFFSET_MINUTES;
  return ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/**
 * The scene for a sky and a minute of the day. The sky decides the morning and the midday; the evening sky is the sunset until
 * 19:00 and the night after it (the minute only matters there).
 */
export function sceneFor(name: SkyName, minute: number): SceneName {
  if (name === 'morning') return 'morning';
  if (name === 'midday') return 'midday';
  return minute >= SUNSET_FROM && minute < NIGHT_FROM ? 'sunset' : 'night';
}

/** The scene at an instant. */
export function sceneAt(date: Date): SceneName {
  return sceneFor(skyFor(date), maldivesMinuteOf(date));
}

/**
 * The minute a fixed sky stands for when a caller names a sky and no instant (tests, a gallery): the middle of its hours, so the
 * evening sky is the night.
 */
export const FIXED_MINUTE: Readonly<Record<SkyName, number>> = {
  morning: 8 * 60,
  midday: 14 * 60,
  evening: 21 * 60,
};

export interface ResolvedScene {
  name: SkyName;
  scene: SceneName;
}

/**
 * The sky and the scene to draw. A fixed instant decides both; a fixed sky alone decides the sky and takes the scene of its
 * `FIXED_MINUTE`; with neither, the phone's clock decides.
 */
export function resolveScene({ skyName, now, clock }: { skyName?: SkyName; now?: Date; clock: Date }): ResolvedScene {
  const instant = now ?? (skyName === undefined ? clock : undefined);
  const name = skyName ?? skyFor(instant ?? clock);
  const minute = instant === undefined ? FIXED_MINUTE[name] : maldivesMinuteOf(instant);
  return { name, scene: sceneFor(name, minute) };
}

export interface SceneSpec {
  /** The clouds to draw, far to near; none for the night. */
  clouds: readonly CloudSpec[];
  /** How many seabirds in the flock (3 to 5), or 0. */
  birds: number;
  /** Which way the flock flies: 1 for left to right. */
  direction: 1 | -1;
  /** A comet streaks across once per pull. */
  comet: boolean;
  /** The stars twinkle. */
  stars: boolean;
}

export const SCENES: Readonly<Record<SceneName, SceneSpec>> = {
  morning: { clouds: CLOUDS.morning, birds: 4, direction: 1, comet: false, stars: false },
  midday: { clouds: CLOUDS.midday, birds: 0, direction: 1, comet: false, stars: false },
  sunset: { clouds: CLOUDS.sunset, birds: 3, direction: -1, comet: false, stars: false },
  night: { clouds: [], birds: 0, direction: 1, comet: true, stars: true },
};

export interface SceneLook {
  /** The top and the bottom of a cloud's gradient: opaque, so the cloud's own opacity makes it soft. */
  cloudTop: string;
  cloudBottom: string;
  /** The seabirds' stroke. */
  bird: string;
  /** The comet's head, and the tint its tail takes on the way to nothing. */
  cometHead: string;
  cometTail: string;
}

/** Two opaque colours blended, `t` of the way from `a` to `b`. */
function blend(a: string, b: string, t: number): string {
  const from = parseColor(a);
  const to = parseColor(b);
  const channel = (x: number, y: number) => x + (y - x) * t;
  return toHex({ r: channel(from.r, to.r), g: channel(from.g, to.g), b: channel(from.b, to.b) });
}

/**
 * The colours of a scene on a palette. On the bright skies the clouds are the sun's own light on white; at sunset they are the
 * dusk sky warmed by the last of the sun, dark enough that the greeting's white ink reads over them at their most opaque.
 * The birds are the sky's ink in the morning, and catch the last light (the sun's colour) at sunset. The comet is the sky's ink
 * with the halo's colour in its tail, the colours of the hero's own evening.
 */
export function sceneLook(scene: SceneName, palette: SkyPalette): SceneLook {
  const [, second, third] = palette.sky.colors;
  const sunset = scene === 'sunset';
  const halo = toHex(parseColor(palette.sun.halo.color));
  return {
    cloudTop: sunset ? blend(second, palette.sun.fill, 0.3) : blend(palette.sun.fill, '#FFFFFF', 0.6),
    cloudBottom: sunset ? blend(second, third, 0.6) : blend(palette.sun.fill, third, 0.5),
    bird: sunset ? palette.sun.fill : palette.ink,
    cometHead: palette.ink,
    cometTail: blend(halo, '#FFFFFF', 0.25),
  };
}
