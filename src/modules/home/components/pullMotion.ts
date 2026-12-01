/**
 * The paths of the things that move in the Home pull-to-refresh sky: the drifting clouds, the flock of seabirds and the
 * comet. Pure functions and constants with no React, so they are unit-tested on their own; the functions the animation
 * calls on the UI thread carry the 'worklet' directive.
 *
 * Coordinates are the art layer's own: points from the top left of the screen, which is where the pull uncovers the sky.
 * The clouds and the birds stay in the first `SCENE_BAND` points, which is what a refresh holds open (about 60 pt), so a
 * pass is never cut off by the hero's edge while the refresh runs. The comet's head stays in the band until it has faded
 * to a quarter of its brightness, on every screen width; only its faint last moments can dip below it.
 */
import { smoothstep } from './pullGeometry';

/** The depth of sky the birds, the comet's start and every cloud keep to, measured from the top of the screen. */
export const SCENE_BAND = 56;

const lerp = (from: number, to: number, t: number): number => {
  'worklet';
  return from + (to - from) * t;
};

const TAU = 2 * Math.PI;

// ---------------------------------------------------------------------------------------------------------
// Clouds
// ---------------------------------------------------------------------------------------------------------

/** The drawing of a cloud is made in this box and scaled to the width of the cloud. */
export const CLOUD_VIEW = { width: 120, height: 56 } as const;
/** One turn of the drift clock. Every cloud makes a whole number of laps in it, so the loop joins up without a jump. */
export const CLOUD_LOOP_MS = 300_000;

export interface CloudSpec {
  /** Where it starts across its lap, 0 to 1. */
  x: number;
  /** Down from the top of the screen, in points. */
  y: number;
  /** Drawn width in points; the height follows the drawing's proportions. */
  width: number;
  /** Whole laps of the screen per drift clock turn: the far clouds make few and drift slowly, the near ones make many. */
  laps: number;
  /** The most opaque it gets, 0 to 1. The far clouds are fainter. */
  peak: number;
}

export function cloudHeight(width: number): number {
  return (width * CLOUD_VIEW.height) / CLOUD_VIEW.width;
}

/**
 * The clouds of each sky, far to near (the last one is drawn on top). The farther a cloud, the smaller, the fainter and the
 * slower: that is the parallax. Each one fits inside the band, and sits lower in it the farther it is, near the horizon.
 */
export const CLOUDS = {
  morning: [
    { x: 0.18, y: 28, width: 56, laps: 3, peak: 0.55 },
    { x: 0.52, y: 14, width: 84, laps: 5, peak: 0.7 },
    { x: 0.84, y: 3, width: 112, laps: 8, peak: 0.85 },
  ],
  midday: [
    { x: 0.08, y: 30, width: 54, laps: 3, peak: 0.6 },
    { x: 0.62, y: 26, width: 60, laps: 3, peak: 0.6 },
    { x: 0.3, y: 14, width: 84, laps: 5, peak: 0.78 },
    { x: 0.88, y: 12, width: 90, laps: 5, peak: 0.78 },
    { x: 0.5, y: 2, width: 114, laps: 8, peak: 0.92 },
  ],
  sunset: [
    { x: 0.7, y: 28, width: 56, laps: 3, peak: 0.5 },
    { x: 0.28, y: 14, width: 84, laps: 5, peak: 0.62 },
    { x: 0.5, y: 3, width: 112, laps: 8, peak: 0.75 },
  ],
} as const satisfies Record<string, readonly CloudSpec[]>;

/** The most a cloud's opacity can be lifted while a refresh runs (the scene brightens a little). */
export const CLOUD_LOADING_LIFT = 0.15;

/**
 * The x of a cloud's left edge, in points. `drift` is the drift clock, 0 to 1; `shift` (0 to 1) moves every cloud along its lap, which
 * is how each pull starts with the clouds somewhere else. A cloud enters fully off the left edge and leaves fully off the right
 * one, then comes round again.
 */
export function cloudX(cloud: Pick<CloudSpec, 'x' | 'laps' | 'width'>, drift: number, shift: number, screenWidth: number): number {
  'worklet';
  const turns = cloud.x + shift + cloud.laps * drift;
  const fraction = turns - Math.floor(turns);
  return fraction * (screenWidth + cloud.width) - cloud.width;
}

/** How fast a cloud drifts, in points per second. */
export function cloudSpeed(cloud: Pick<CloudSpec, 'laps' | 'width'>, screenWidth: number): number {
  return (cloud.laps * (screenWidth + cloud.width)) / (CLOUD_LOOP_MS / 1000);
}

// ---------------------------------------------------------------------------------------------------------
// The flock of seabirds
// ---------------------------------------------------------------------------------------------------------

/** One bird is drawn in this box: two wings, each a single stroke, meeting at the body in the middle. */
export const BIRD_VIEW = { width: 22, height: 12 } as const;

export interface BirdSpec {
  /** Along the flight, behind the leader (negative), in points. */
  dx: number;
  /** Above (negative) or below the leader, in points. */
  dy: number;
  scale: number;
  /** Where in its wing beat and its bob it starts, 0 to 1. */
  phase: number;
}

/** A loose V behind the leader. A flock of n birds is the first n. */
export const FLOCK: readonly BirdSpec[] = [
  { dx: 0, dy: 0, scale: 1, phase: 0 },
  { dx: -26, dy: -9, scale: 0.86, phase: 0.17 },
  { dx: -24, dy: 11, scale: 0.8, phase: 0.42 },
  { dx: -52, dy: -12, scale: 0.72, phase: 0.66 },
  { dx: -50, dy: 14, scale: 0.68, phase: 0.85 },
];
/** How far behind the leader the last bird can be, in points. */
export const FLOCK_TRAIL = 52;
/** The height of the leader of the flock, from a roll of 0 to 1: a little different on every pull. */
export const FLOCK_Y = { min: 22, max: 32 } as const;
/** The flight: how long the flock takes to cross, and the wait after the pull before it sets off. */
export const FLOCK_MS = 3600;
export const FLOCK_DELAY_MS = 150;
/** Wing beats in one crossing, and the wing's swing (degrees): up from the neutral line and down below it. */
export const FLAP_BEATS = 6;
export const WING_NEUTRAL = 8;
export const WING_SWING = 26;
/** The flock rides a gentle swell: its height rises and falls this far, this many times in a crossing. */
export const FLOCK_BOB = 3;
export const FLOCK_BOBS = 2;

export function flockY(roll: number): number {
  'worklet';
  return lerp(FLOCK_Y.min, FLOCK_Y.max, roll);
}

/**
 * The x of the centre of a bird, `progress` (0 to 1) of the way across. The leader starts just off one edge and flies on until
 * the last bird behind it has left by the other, so the whole flock is off screen at both ends. `direction` is 1 for left to
 * right.
 */
export function birdX(bird: Pick<BirdSpec, 'dx'>, progress: number, direction: 1 | -1, screenWidth: number): number {
  'worklet';
  const start = direction > 0 ? -BIRD_VIEW.width : screenWidth + BIRD_VIEW.width;
  const end = direction > 0 ? screenWidth + BIRD_VIEW.width + FLOCK_TRAIL : -BIRD_VIEW.width - FLOCK_TRAIL;
  return lerp(start, end, progress) + direction * bird.dx;
}

/** The y of the centre of a bird: the leader's height, the bird's own place in the V, and the swell. */
export function birdY(bird: Pick<BirdSpec, 'dy' | 'phase'>, progress: number, leaderY: number): number {
  'worklet';
  return leaderY + bird.dy + FLOCK_BOB * Math.sin(TAU * (progress * FLOCK_BOBS + bird.phase));
}

/** The angle of a wing above its neutral line, in degrees: a steady beat over the crossing. */
export function wingAngle(bird: Pick<BirdSpec, 'phase'>, progress: number): number {
  'worklet';
  return WING_NEUTRAL + WING_SWING * Math.sin(TAU * (progress * FLAP_BEATS + bird.phase));
}

/** How visible a flock is, 0 to 1, over its crossing: nothing before and after it, and a soft start and end. */
export function flockEnvelope(progress: number): number {
  'worklet';
  return smoothstep(progress / 0.1) * (1 - smoothstep((progress - 0.9) / 0.1));
}

// ---------------------------------------------------------------------------------------------------------
// The comet
// ---------------------------------------------------------------------------------------------------------

/** The comet is drawn in this box, tail to the right: the head is at (headX, headY) and the tail runs to the far edge. */
export const COMET_VIEW = { width: 96, height: 16, headX: 8, headY: 8 } as const;
/** The height of the head when it enters, from a roll of 0 to 1. */
export const COMET_Y = { min: 4, max: 14 } as const;
/**
 * How far the head drops, from a roll of 0 to 1: the share of the band left below its entry height that it has used up by
 * the time it has faded (`COMET_FADED`). The drop is in points, not a share of the screen width, so on every screen the head
 * is still inside `SCENE_BAND` while it is bright; the wider the screen, the shallower the slope.
 */
export const COMET_DROP = { min: 0.4, max: 1 } as const;
/** How far through the streak the comet has faded to a quarter of its brightness or less (see `cometEnvelope`). */
export const COMET_FADED = 0.9;
/** How far across the screen the head travels, as a fraction of its width, from just off the right edge. */
export const COMET_TRAVEL = 0.78;
export const COMET_START = 1.04;
/** The streak: how long it takes, and the wait after the pull before it sets off. */
export const COMET_MS = 1500;
export const COMET_DELAY_MS = 250;

/** How far the head drops over the whole streak, in points. `rollY` and `rollAngle` are the two rolls of the pull (0 to 1). */
export function cometDrop(rollY: number, rollAngle: number): number {
  'worklet';
  const entry = lerp(COMET_Y.min, COMET_Y.max, rollY);
  return (lerp(COMET_DROP.min, COMET_DROP.max, rollAngle) * (SCENE_BAND - entry)) / COMET_FADED;
}

/** The slope of the comet's way, in degrees below horizontal: its drop over its travel across a screen this wide. */
export function cometAngle(rollY: number, rollAngle: number, screenWidth: number): number {
  'worklet';
  return (Math.atan2(cometDrop(rollY, rollAngle), screenWidth * COMET_TRAVEL) * 180) / Math.PI;
}

/** The x of the comet's head: from just off the right edge, down and to the left. */
export function cometHeadX(progress: number, screenWidth: number): number {
  'worklet';
  return screenWidth * (COMET_START - COMET_TRAVEL * progress);
}

/** The y of the comet's head, `progress` (0 to 1) of the way along its streak. */
export function cometHeadY(rollY: number, rollAngle: number, progress: number): number {
  'worklet';
  return lerp(COMET_Y.min, COMET_Y.max, rollY) + cometDrop(rollY, rollAngle) * progress;
}

/**
 * Where to put the comet's view so that its head is at (`headX`, `headY`) and its tail trails up and to the right along its
 * way. The view turns about its own middle, so the translation moves the middle to where it belongs: the head's offset from
 * the middle is turned with it.
 */
export function cometTranslate(headX: number, headY: number, angleDegrees: number): { x: number; y: number } {
  'worklet';
  const radians = (angleDegrees * Math.PI) / 180;
  const arm = COMET_VIEW.width / 2 - COMET_VIEW.headX;
  return {
    x: headX + arm * Math.cos(radians) - COMET_VIEW.width / 2,
    y: headY - arm * Math.sin(radians) - COMET_VIEW.height / 2,
  };
}

/** How visible the comet is, 0 to 1, over its streak: it flares in, and its head fades out as it goes. */
export function cometEnvelope(progress: number): number {
  'worklet';
  return smoothstep(progress / 0.12) * (1 - smoothstep((progress - 0.68) / 0.32));
}
