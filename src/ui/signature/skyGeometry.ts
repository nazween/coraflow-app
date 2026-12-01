/**
 * The numbers behind the Home sky illustration: where the stars, glints and villas sit, how the sun's glow is drawn,
 * and the small text helpers for the greeting. Pure functions and constants with no React, so they are unit-tested on
 * their own. Positions are in points on the mockup's 393 pt wide screen (SKY_METRICS.referenceWidth); the sky scales
 * the horizontal ones to the real width.
 */
import { SKY_METRICS, sunPosition, type SkyName } from '@/ui/theme';

/** Half the sun's width: the sun is drawn as a disc of this radius. */
export const SUN_RADIUS = SKY_METRICS.sunSize / 2;

/**
 * How far the content under the Sky starts above the Sky's bottom edge (22 pt): the mockup's Home body begins 60 pt under
 * the 262 pt greeting, and the sky and sea band are 344 pt, so the first card starts in the fade of the sea. Give the
 * content under a Sky `marginTop: -SKY_BODY_OVERLAP`.
 */
export const SKY_BODY_OVERLAP = SKY_METRICS.totalHeight - (SKY_METRICS.skyHeight + 60);

// ---------------------------------------------------------------------------------------------------------
// The sun's glow
// ---------------------------------------------------------------------------------------------------------

/** The error function, to within 1.5e-7 (Abramowitz and Stegun 7.1.26). Used to shape the glow. */
export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  return sign * (1 - poly * Math.exp(-a * a));
}

export interface HaloStop {
  /** 0 at the centre of the sun, 1 at the edge of the glow. */
  offset: number;
  /** How much of the glow colour is left here, 0 to 1. */
  opacity: number;
}

export interface Halo {
  /** Distance from the sun's centre where the glow has faded out, in points. */
  radius: number;
  stops: HaloStop[];
}

/**
 * A CSS box-shadow with a spread and a blur ("0 0 70px 30px"), as the stops of a radial gradient. The shadow is the
 * disc grown by `spread`, softened with a Gaussian whose standard deviation is half the blur radius, so it is half
 * strength at the grown edge and has faded out one blur radius beyond it.
 */
export function haloStops(spread: number, blur: number, steps = 8): Halo {
  const edge = SUN_RADIUS + spread;
  const radius = edge + blur;
  const sigma = Math.max(blur / 2, 0.0001);
  const stops: HaloStop[] = [];
  for (let step = 0; step <= steps; step++) {
    const distance = (radius * step) / steps;
    const opacity = step === steps ? 0 : 0.5 * (1 - erf((distance - edge) / (sigma * Math.SQRT2)));
    stops.push({ offset: step / steps, opacity });
  }
  return { radius, stops };
}

// ---------------------------------------------------------------------------------------------------------
// The sun's path
// ---------------------------------------------------------------------------------------------------------

const ARC_STEPS = 64;

/** The arc sampled at equal steps of its length, so the animation can look a position up without the Bézier maths. */
export const ARC_DISTANCE: readonly number[] = Array.from({ length: ARC_STEPS + 1 }, (_, i) => i / ARC_STEPS);
export const ARC_X: readonly number[] = ARC_DISTANCE.map((d) => sunPosition(d).x);
export const ARC_Y: readonly number[] = ARC_DISTANCE.map((d) => sunPosition(d).y);

// ---------------------------------------------------------------------------------------------------------
// Stars, glints, villas
// ---------------------------------------------------------------------------------------------------------

/** The mockup's eleven stars (".stars i"): top-left corner of a 2 pt dot, in sky coordinates. */
export const STARS: readonly { x: number; y: number }[] = [
  { x: 214, y: 62 },
  { x: 248, y: 90 },
  { x: 276, y: 58 },
  { x: 300, y: 110 },
  { x: 324, y: 72 },
  { x: 352, y: 98 },
  { x: 368, y: 60 },
  { x: 236, y: 124 },
  { x: 340, y: 136 },
  { x: 290, y: 148 },
  { x: 180, y: 70 },
];
export const STAR_SIZE = 2;

/**
 * The opacity of star `index`: the palette's value, and half of it for every third star (the mockup's
 * ".stars i:nth-child(3n)", counted from one).
 */
export function starOpacity(index: number, stars: number): number {
  return (index + 1) % 3 === 0 ? stars * 0.5 : stars;
}

/** The four glints on the water (".glint"): position in the sea band, width, and where in the 5.5 s loop each starts. */
export const GLINTS: readonly { x: number; y: number; width: number; phase: number }[] = [
  { x: 44, y: 12, width: 24, phase: 0 },
  { x: 124, y: 22, width: 16, phase: 2 / 5.5 },
  { x: 206, y: 9, width: 30, phase: 3.5 / 5.5 },
  { x: 330, y: 20, width: 18, phase: 1.2 / 5.5 },
];
export const GLINT_LOOP_MS = 5500;
export const GLINT_HEIGHT = 2;
/** How far a glint drifts and the opacity range it swings through. */
export const GLINT_TRAVEL = 10;
export const GLINT_MIN_OPACITY = 0.25;
export const GLINT_MAX_OPACITY = 0.85;

/** The shimmer under the sun: the ellipse's size, and where its top sits in the sea band. */
export const GLOW = { width: 44, height: 30, top: 2 } as const;

/** The row of villas on the water: a 150 x 22 drawing at (18, 245) in sky coordinates. */
export const VILLAS = { x: 18, y: 245, width: 150, height: 22 } as const;

/** The five villas and the waterline, in the drawing's own 150 x 22 grid (the mockup's ".villas" svg). */
export const VILLA_SHAPES = {
  waterline: { x: 0, y: 16, width: 150, height: 1.2 },
  roofs: ['M6 9.5 13.5 3l7.5 6.5z', 'M32 9.5 39.5 3l7.5 6.5z', 'M58 9.5 65.5 3l7.5 6.5z', 'M84 9.5 91.5 3l7.5 6.5z', 'M110 9.5 117.5 3l7.5 6.5z'],
  /** Each villa's body, then its two stilts. */
  bodies: [8, 34, 60, 86, 112].map((x) => ({
    body: { x, y: 9.5, width: 11, height: 5 },
    stilts: [
      { x: x + 1, y: 14.5, width: 1.3, height: 7.5 },
      { x: x + 8.7, y: 14.5, width: 1.3, height: 7.5 },
    ],
  })),
} as const;

/** The 1 pt highlight along the top of the sea, and the white of the stars and glints: illustration colours. */
export const SEA_HAIRLINE = 'rgba(255,255,255,0.75)';
export const SPARKLE = '#FFFFFF';

// ---------------------------------------------------------------------------------------------------------
// Words and dates
// ---------------------------------------------------------------------------------------------------------

const GREETINGS: Record<SkyName, string> = {
  morning: 'Good morning',
  midday: 'Good afternoon',
  evening: 'Good evening',
};

/** "Good morning", "Good afternoon" or "Good evening" for the sky that is showing (the mockup's ".tm", ".td", ".te"). */
export function greetingFor(name: SkyName): string {
  return GREETINGS[name];
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MALDIVES_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * The date as the greeting writes it, "Sunday, 22 November", in Maldives time whatever the phone's time zone is.
 * Empty for an invalid date.
 */
export function maldivesDateLabel(date: Date): string {
  const time = date.getTime();
  if (Number.isNaN(time)) return '';
  const local = new Date(time + MALDIVES_OFFSET_MS);
  return `${WEEKDAYS[local.getUTCDay()]}, ${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]}`;
}
