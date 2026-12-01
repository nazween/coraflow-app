/**
 * The Home sky: three looks (morning, midday, evening) and the rule for which one shows.
 *
 * The sky follows the phone's clock in Maldives time (UTC+5, no daylight saving) and has no manual control:
 * 05:30-10:59 morning, 11:00-16:59 midday, 17:00-05:29 evening. It reads the instant, never the phone's time zone,
 * so a staff member whose phone is set to another zone still sees the resort's day.
 *
 * Geometry is the mockup's, in points on a 393 pt wide screen (SKY_METRICS). The Home sky is an illustration and
 * does not change with the colour scheme, with one exception: the sea band fades into the screen background (bg)
 * of the current scheme. The greeting ink is fixed per sky (dark teal on the bright skies, white on the evening
 * one) and is checked against the gradient behind the greeting in contrast.test.ts.
 *
 * The sign-in wash is different: it is the background of a screen full of theme-coloured text (the lagoon title,
 * the muted subtitle, the keypad), so it follows the scheme. In light it is the mockup's wash, ending in card
 * (the mockup's #fff). In dark each of the three light stops is drawn over the dark card at 18 %, 10 % and 4 %
 * (DARK_WASH_ALPHAS), the way the dark tints are made, and the wash ends in the dark card. contrast.test.ts
 * holds theme lagoon and muted at 4.5:1 over the title and subtitle in both schemes.
 */
import type { ColorSchemeName, Colors } from './color';
import { compositeOver, parseColor, toHex } from './contrast';

export const SKY_NAMES = ['morning', 'midday', 'evening'] as const;
export type SkyName = (typeof SKY_NAMES)[number];

export interface Gradient {
  /** Colour stops, top to bottom. */
  colors: readonly [string, string, ...string[]];
  /** Where each stop sits, 0 to 1 down the layer. Same length as colors; pass both to LinearGradient. */
  locations: readonly [number, number, ...number[]];
}

export interface SkyPalette {
  /** The 262 pt sky behind the greeting. */
  sky: Gradient;
  /** The 82 pt sea band under it; its last stop is the screen background of the current scheme. */
  sea: Gradient;
  /**
   * The 300 pt wash behind the sign-in screen. Follows the scheme: its last stop is the scheme's card, and in dark
   * its upper stops are low-alpha versions of the light ones over that card.
   */
  signIn: Gradient;
  sun: {
    fill: string;
    /** Position along SUN_ARC as a fraction of its length: 0.12 low in the morning, 0.5 at noon, 0.89 at dusk. */
    distance: number;
    /** The soft disc around the sun: colour and how far it spreads beyond the 52 pt sun. */
    ring: { color: string; spread: number };
    /** The halo: colour, blur radius and spread, as in the CSS box-shadow. */
    halo: { color: string; blur: number; spread: number };
  };
  /** Greeting text colour. Fixed per sky, not per colour scheme. */
  ink: string;
  /** Silhouette of the villas on the water. */
  villas: string;
  /** Opacity of the stars; 0 hides them. One star in three is drawn at 0.5 of this value. */
  stars: number;
  /** The shimmer on the water under the sun: centre x in points and colour. */
  glow: { x: number; color: string };
}

/** Sizes and positions of the sky parts, in points on a 393 pt wide screen. */
export const SKY_METRICS = {
  referenceWidth: 393,
  skyHeight: 262,
  seaHeight: 82,
  /** Sky plus sea band: the height of the whole header block. */
  totalHeight: 344,
  /** Where the greeting text starts. */
  greetingTop: 104,
  sunSize: 52,
  signInHeight: 300,
} as const;

/** The sun's path: a cubic Bézier in sky coordinates (x across, y down from the top of the sky). */
export const SUN_ARC = {
  start: { x: 262, y: 300 },
  control1: { x: 310, y: 120 },
  control2: { x: 372, y: 120 },
  end: { x: 356, y: 300 },
} as const;

const SKY_H = SKY_METRICS.skyHeight;
const SEA_H = SKY_METRICS.seaHeight;
const WASH_H = SKY_METRICS.signInHeight;
const WASH_LOCATIONS = [0, 96 / WASH_H, 190 / WASH_H, 1] as const;

/** Alpha of each upper sign-in stop when it is drawn over the dark card. */
export const DARK_WASH_ALPHAS = [0.18, 0.1, 0.04] as const;

/**
 * The sign-in wash for a scheme. `stops` are the mockup's three upper stops (light values); the fourth stop is
 * the scheme's card. In dark the upper stops are flattened over the card so every stop is opaque.
 */
function signInWash(
  stops: readonly [string, string, string],
  colors: Pick<Colors, 'card'>,
  scheme: ColorSchemeName,
): Gradient {
  if (scheme === 'light') return { colors: [...stops, colors.card], locations: WASH_LOCATIONS };
  const card = parseColor(colors.card);
  const dim = (stop: string, alpha: number) => toHex(compositeOver({ ...parseColor(stop), a: alpha }, card));
  const [a0, a1, a2] = DARK_WASH_ALPHAS;
  return {
    colors: [dim(stops[0], a0), dim(stops[1], a1), dim(stops[2], a2), colors.card],
    locations: WASH_LOCATIONS,
  };
}

/**
 * The three skies for one colour scheme. Only the sea band (into bg) and the sign-in wash (into card, and dimmed
 * in dark) depend on the scheme; everything else is the mockup's illustration.
 */
export function skyPalettes(
  colors: Pick<Colors, 'bg' | 'card'>,
  scheme: ColorSchemeName,
): Readonly<Record<SkyName, SkyPalette>> {
  const brightSkyLocations = [0, 160 / SKY_H, 1] as const;
  return {
    morning: {
      sky: { colors: ['#F6B9CF', '#F7AE90', '#FAD0B3'], locations: brightSkyLocations },
      sea: { colors: ['#86CFCF', '#B6E0DA', colors.bg], locations: [0, 34 / SEA_H, 1] },
      signIn: signInWash(['#F6B9CF', '#FBD3C0', '#FDF1EA'], colors, scheme),
      sun: {
        fill: '#FFE9C9',
        distance: 0.12,
        ring: { color: 'rgba(255,236,206,0.35)', spread: 9 },
        halo: { color: 'rgba(255,196,150,0.55)', blur: 70, spread: 30 },
      },
      ink: '#0B3B4A',
      villas: 'rgba(11,59,74,0.34)',
      stars: 0,
      glow: { x: 272, color: 'rgba(255,240,220,0.8)' },
    },
    midday: {
      sky: { colors: ['#78C6EE', '#A0DBF8', '#DCF1FB'], locations: brightSkyLocations },
      sea: { colors: ['#22B8AE', '#86DAD2', colors.bg], locations: [0, 36 / SEA_H, 1] },
      signIn: signInWash(['#A0DBF8', '#CDEBFA', '#EEF8FD'], colors, scheme),
      sun: {
        fill: '#FFFBEA',
        distance: 0.5,
        ring: { color: 'rgba(255,255,240,0.4)', spread: 10 },
        halo: { color: 'rgba(255,255,235,0.75)', blur: 80, spread: 36 },
      },
      ink: '#0B3B4A',
      villas: 'rgba(11,59,74,0.34)',
      stars: 0,
      glow: { x: 327, color: 'rgba(255,240,220,0.8)' },
    },
    evening: {
      sky: { colors: ['#2B2858', '#554585', '#7A599A', '#B47DB0'], locations: [0, 160 / SKY_H, 240 / SKY_H, 1] },
      sea: { colors: ['#5E4C88', '#A486B4', colors.bg], locations: [0, 34 / SEA_H, 1] },
      signIn: signInWash(['#C9BDE6', '#E6D3EA', '#F7EEF5'], colors, scheme),
      sun: {
        fill: '#FFC59E',
        distance: 0.89,
        ring: { color: 'rgba(255,180,150,0.3)', spread: 9 },
        halo: { color: 'rgba(241,160,192,0.45)', blur: 60, spread: 24 },
      },
      ink: '#FFFFFF',
      villas: 'rgba(24,20,58,0.62)',
      stars: 0.85,
      glow: { x: 358, color: 'rgba(255,200,210,0.8)' },
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// Which sky is showing
// ---------------------------------------------------------------------------------------------------------

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
/** Maldives Time is UTC+5 all year. */
const MALDIVES_OFFSET_MS = 5 * 60 * MS_PER_MINUTE;
const MORNING_FROM = 5 * 60 + 30; // 05:30
const MIDDAY_FROM = 11 * 60; // 11:00
const EVENING_FROM = 17 * 60; // 17:00

const mod = (value: number, size: number) => ((value % size) + size) % size;

/** Which sky shows at this instant. An invalid date answers 'midday' rather than throwing. */
export function skyFor(date: Date): SkyName {
  const time = date.getTime();
  if (Number.isNaN(time)) return 'midday';
  const minute = mod(Math.floor((time + MALDIVES_OFFSET_MS) / MS_PER_MINUTE), 1440);
  if (minute >= MORNING_FROM && minute < MIDDAY_FROM) return 'morning';
  if (minute >= MIDDAY_FROM && minute < EVENING_FROM) return 'midday';
  return 'evening';
}

/** Milliseconds from this instant until the sky changes next (05:30, 11:00 or 17:00 Maldives time). Always above 0. */
export function msUntilNextSkyChange(date: Date): number {
  const time = date.getTime();
  if (Number.isNaN(time)) return MS_PER_MINUTE;
  const msOfDay = mod(time + MALDIVES_OFFSET_MS, MS_PER_DAY);
  for (const from of [MORNING_FROM, MIDDAY_FROM, EVENING_FROM]) {
    const boundary = from * MS_PER_MINUTE;
    if (boundary > msOfDay) return boundary - msOfDay;
  }
  return MORNING_FROM * MS_PER_MINUTE + MS_PER_DAY - msOfDay;
}

// ---------------------------------------------------------------------------------------------------------
// The sun's arc
// ---------------------------------------------------------------------------------------------------------

export interface Point {
  x: number;
  y: number;
}

const ARC_STEPS = 256;
let arcTable: { length: number; point: Point }[] | null = null;

function arcPoint(t: number): Point {
  const { start, control1, control2, end } = SUN_ARC;
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * start.x + b * control1.x + c * control2.x + d * end.x,
    y: a * start.y + b * control1.y + c * control2.y + d * end.y,
  };
}

function buildArcTable(): { length: number; point: Point }[] {
  const table: { length: number; point: Point }[] = [];
  let length = 0;
  let previous = arcPoint(0);
  for (let i = 0; i <= ARC_STEPS; i++) {
    const point = arcPoint(i / ARC_STEPS);
    length += Math.hypot(point.x - previous.x, point.y - previous.y);
    table.push({ length, point });
    previous = point;
  }
  return table;
}

/**
 * Centre of the sun on its arc, in sky coordinates on a 393 pt screen. `distance` is a fraction of the arc's
 * length (as CSS offset-distance is), so equal steps move the sun at an equal speed.
 */
export function sunPosition(distance: number): Point {
  if (distance <= 0) return { ...SUN_ARC.start };
  if (distance >= 1) return { ...SUN_ARC.end };
  arcTable ??= buildArcTable();
  const total = arcTable[arcTable.length - 1].length;
  const target = distance * total;
  let low = 0;
  let high = arcTable.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (arcTable[mid].length < target) low = mid;
    else high = mid;
  }
  const a = arcTable[low];
  const b = arcTable[high];
  const span = b.length - a.length;
  const k = span === 0 ? 0 : (target - a.length) / span;
  return { x: a.point.x + (b.point.x - a.point.x) * k, y: a.point.y + (b.point.y - a.point.y) * k };
}
