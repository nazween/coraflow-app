/**
 * The numbers behind the Home pull-to-refresh sky: how far the sky has opened, how the scene rises into it, which stars
 * twinkle where. Pure functions and constants with no React, so they are unit-tested on their own. The functions that
 * the animation calls on the UI thread carry the 'worklet' directive. The scene itself (which one shows for the time of
 * day, and its colours) is in `pullScene.ts`; the paths of the clouds, the birds and the comet are in `pullMotion.ts`.
 *
 * Everything is in the screen's own coordinates. The art layer is pinned to the top of the screen while Home is pulled
 * down, and the hero slides down over it, so the open gap (`pull` points high) shows the first `pull` points of this
 * layer: the sky is uncovered, not stretched.
 */

/** How far above the hero the solid fill reaches: taller than the tallest iPad screen (1366 pt), and an over-scroll never passes the screen. */
export const PULL_FILL_HEIGHT = 2000;
/** The fill runs this far under the hero's top edge, so no hairline can show between them. */
export const PULL_FILL_OVERLAP = 2;
/** The height of the layer that carries the scene. A deeper pull shows plain sky. Under the 344 pt hero. */
export const PULL_ART_HEIGHT = 240;

/** The pull (points) at which the sky is fully revealed. A phone starts a refresh at about this distance. */
export const PULL_REVEAL = 72;
/**
 * The pull at which the bird flock or the comet sets off: far enough that the sky is mostly open and the pass is seen, not spent
 * while a slow drag is still uncovering it.
 */
export const PULL_PASS = 40;
/** How far below its place the scene starts: it rises this far as the sky opens, out from behind the hero's edge. */
export const SCENE_RISE = 14;

/** One twinkle cycle, in milliseconds. Each star takes one to three turns of it, so the loop joins up without a jump. */
export const PULL_CLOCK_MS = 3600;
/** How the refresh state fades in and out (the scene lifting a little, then settling back). */
export const LOADING_IN_MS = 280;
export const LOADING_OUT_MS = 420;

const clamp01 = (value: number): number => {
  'worklet';
  return value < 0 ? 0 : value > 1 ? 1 : value;
};

/** 0 to 1 with a soft start and a soft end. */
export function smoothstep(t: number): number {
  'worklet';
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/** How far Home is pulled down, in points: 0 at rest and while scrolled. */
export function pullOf(scrollY: number): number {
  'worklet';
  return scrollY < 0 ? -scrollY : 0;
}

/** How much of the sky is shown, 0 to 1. */
export function revealOf(pull: number): number {
  'worklet';
  return smoothstep(pull / PULL_REVEAL);
}

/** How far below its place the scene stands for a reveal of 0 to 1: all of `SCENE_RISE` at rest, none when the sky is open. */
export function sceneLowerOf(reveal: number): number {
  'worklet';
  return (1 - reveal) * SCENE_RISE;
}

/** The brightness of a twinkling star, 0 to 1, for a clock position 0 to 1. A smooth swing, `rate` turns per clock turn. */
export function twinkleOf(clock: number, rate: number, phase: number): number {
  'worklet';
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * ((clock * rate + phase) % 1));
}

export interface PullStar {
  /** Across the screen, 0 to 1. */
  x: number;
  /** Down from the top of the screen, in points. */
  y: number;
  /** Width and height in points. */
  size: number;
  /** Where in its swing the star starts, 0 to 1. */
  phase: number;
  /** Turns per clock turn. */
  rate: 1 | 2 | 3;
}

/** The stars of the night sky: most of them in the first 90 points (where a refresh holds the sky open), a few lower for a deep pull. */
export const PULL_STARS: readonly PullStar[] = [
  { x: 0.06, y: 14, size: 2, phase: 0.05, rate: 1 },
  { x: 0.14, y: 44, size: 1.5, phase: 0.62, rate: 2 },
  { x: 0.21, y: 9, size: 2.5, phase: 0.31, rate: 1 },
  { x: 0.33, y: 30, size: 1.5, phase: 0.8, rate: 3 },
  { x: 0.41, y: 12, size: 2, phase: 0.18, rate: 2 },
  { x: 0.47, y: 52, size: 1.5, phase: 0.47, rate: 1 },
  { x: 0.55, y: 20, size: 2.5, phase: 0.9, rate: 2 },
  { x: 0.62, y: 40, size: 1.5, phase: 0.25, rate: 3 },
  { x: 0.69, y: 8, size: 2, phase: 0.55, rate: 1 },
  { x: 0.76, y: 34, size: 2.5, phase: 0.72, rate: 2 },
  { x: 0.83, y: 16, size: 1.5, phase: 0.12, rate: 3 },
  { x: 0.9, y: 46, size: 2, phase: 0.4, rate: 1 },
  { x: 0.95, y: 22, size: 1.5, phase: 0.85, rate: 2 },
  { x: 0.09, y: 78, size: 1.5, phase: 0.5, rate: 2 },
  { x: 0.28, y: 66, size: 2, phase: 0.1, rate: 3 },
  { x: 0.5, y: 84, size: 2, phase: 0.68, rate: 1 },
  { x: 0.64, y: 72, size: 1.5, phase: 0.35, rate: 2 },
  { x: 0.8, y: 88, size: 2, phase: 0.95, rate: 3 },
  { x: 0.92, y: 70, size: 1.5, phase: 0.2, rate: 1 },
  { x: 0.18, y: 112, size: 1.5, phase: 0.78, rate: 1 },
  { x: 0.58, y: 120, size: 2, phase: 0.43, rate: 2 },
  { x: 0.86, y: 128, size: 1.5, phase: 0.6, rate: 3 },
];

/** Every third star is dimmer, as in the hero (the mockup's ".stars i:nth-child(3n)"). */
export function pullStarPeak(index: number, peak: number): number {
  return (index + 1) % 3 === 0 ? peak * 0.5 : peak;
}

/** The white of the stars, as in the hero. */
export const PULL_SPARKLE = '#FFFFFF';
