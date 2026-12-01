/**
 * Motion tokens. Reanimated 4 only (plan section 10): use these with withTiming, never with React Native's
 * Animated. The curves are the mockup's CSS cubic-béziers; the "spring" ones overshoot on purpose and are quiet.
 *
 * Reduce Motion (theme.reduceMotion) removes travel and scale and keeps fades; spinners keep turning. That rule is
 * applied by components, not here.
 */
import { Easing, type EasingFunction, type EasingFunctionFactory } from 'react-native-reanimated';

type Bezier = readonly [x1: number, y1: number, x2: number, y2: number];

/** The raw control points, for code that wants numbers (tests, Skia, CSS-like helpers). */
export const bezier = {
  /** Quint out: the default for most transitions. */
  ease: [0.22, 1, 0.36, 1],
  /** Pop and morph. */
  spring: [0.34, 1.56, 0.64, 1],
  /** Switch knob, segmented thumb, toast in. */
  springSoft: [0.34, 1.25, 0.64, 1],
  /** Sheet rise. */
  sheet: [0.32, 0.72, 0, 1],
  /** PIN dot fill. */
  pinPop: [0.34, 1.9, 0.5, 1],
  /** Wrong PIN and wrong code. */
  shake: [0.36, 0.07, 0.19, 0.97],
} as const satisfies Record<string, Bezier>;

export type EasingName = keyof typeof bezier;

const make = (b: Bezier) => Easing.bezier(b[0], b[1], b[2], b[3]);

/** The same curves as Reanimated easings: withTiming(value, { duration: duration.standard, easing: easing.ease }). */
export const easing = {
  ease: make(bezier.ease),
  spring: make(bezier.spring),
  springSoft: make(bezier.springSoft),
  sheet: make(bezier.sheet),
  pinPop: make(bezier.pinPop),
  shake: make(bezier.shake),
} satisfies Record<EasingName, EasingFunction | EasingFunctionFactory>;

/** Durations in milliseconds. */
export const duration = {
  /** Press scale. */
  press: 140,
  /** Fades. */
  fade: 200,
  /** FLIP reflow of tiles and rows. */
  flip: 260,
  /** The approve/reject morph and the Face ID check spring (plan section 10, the mockup's .32s). */
  morph: 320,
  /** Standard enter, zoom and toast. */
  standard: 340,
  /** Sheet rise and the shake. */
  sheet: 360,
  /** Count-up numerals. */
  countUp: 500,
  /** The Home sky cross-fade between morning, midday and evening. */
  sky: 1200,
} as const;

export type DurationName = keyof typeof duration;

export const motion = { bezier, easing, duration } as const;

/** Turns a Reanimated easing (a function or a factory, depending on the version) into a plain function. */
export function resolveEasing(value: EasingFunction | EasingFunctionFactory): (t: number) => number {
  return typeof value === 'function' ? value : value.factory();
}
