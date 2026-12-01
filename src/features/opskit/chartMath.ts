/**
 * The arithmetic and the words of the charts, apart from drawing: scales, which labels to show, and the one sentence a
 * screen reader gets. Plain functions, tested without a screen.
 */
import type { Colors } from '@/ui/theme';

/** One value of a chart: the label under it and its number. */
export interface ChartPoint {
  label: string;
  value: number;
}

/** A chart writes its values as text above the points only up to this many points; past it the labels would collide. */
export const MAX_VALUE_LABELS = 12;
/** A chart with more points than this thins its labels under the axis. */
export const MAX_AXIS_LABELS = 12;
/** About this many labels are left on an axis once it has been thinned. */
export const THINNED_AXIS_LABELS = 6;

/** The colour families a chart can be drawn in, each a theme ink that holds 3:1 or more against the card in both schemes. */
export type ChartTone = 'sky' | 'teal' | 'coral' | 'lagoon';

const TONE_TOKEN: Record<ChartTone, keyof Colors> = {
  sky: 'skyInk',
  teal: 'tealInk',
  coral: 'coralInk',
  lagoon: 'lagoon',
};

export function chartInk(colors: Colors, tone: ChartTone): string {
  return colors[TONE_TOKEN[tone]];
}

/** The points with every value made a finite number (a missing or broken one is 0) and every label a text. */
export function cleanPoints(data: readonly ChartPoint[] | null | undefined): ChartPoint[] {
  if (!Array.isArray(data)) return [];
  return data.map((point) => ({
    label: typeof point?.label === 'string' ? point.label : String(point?.label ?? ''),
    value: typeof point?.value === 'number' && Number.isFinite(point.value) ? point.value : 0,
  }));
}

/**
 * The top of a scale that starts at zero: the next "round" number above the biggest value (1, 2, 2.5, 5 or 10 times a power
 * of ten), so that the tallest bar stops a little short of the top. A biggest value of 0 or less gives 1.
 */
export function niceCeil(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const exponent = Math.floor(Math.log10(max));
  const base = 10 ** exponent;
  const fraction = max / base;
  const step = [1, 2, 2.5, 5, 10].find((candidate) => fraction <= candidate + 1e-9) ?? 10;
  return step * base;
}

/**
 * The lowest and highest value of a line chart's scale. By default it starts at 0 (or at the lowest value when that is below
 * zero) and ends at a round number above the highest value, so a line never exaggerates a small change; pass `min` or `max`
 * to fix either end, for example 0 and 100 for a score.
 */
export function chartDomain(values: readonly number[], fixed: { min?: number; max?: number } = {}): [number, number] {
  const finite = values.filter((value) => Number.isFinite(value));
  const lowest = finite.length > 0 ? Math.min(...finite) : 0;
  const highest = finite.length > 0 ? Math.max(...finite) : 0;
  const lo = typeof fixed.min === 'number' && Number.isFinite(fixed.min) ? fixed.min : Math.min(0, lowest);
  let hi = typeof fixed.max === 'number' && Number.isFinite(fixed.max) ? fixed.max : niceCeil(highest);
  if (hi <= lo) hi = lo + 1;
  return [lo, hi];
}

/** Where `value` falls between `lo` and `hi`, from 0 to 1 (held to the ends). */
export function fraction(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value) || hi <= lo) return 0;
  return Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
}

/** Which labels to draw under the axis: every one up to 12 points, then about six of them, evenly spaced from the first. */
export function axisLabelStep(count: number): number {
  if (count <= MAX_AXIS_LABELS) return 1;
  return Math.ceil(count / THINNED_AXIS_LABELS);
}

/** Whether the label of point `index` is drawn. */
export function showsAxisLabel(index: number, count: number): boolean {
  return index % axisLabelStep(count) === 0;
}

/** Whether a chart of this many points writes its values as text. */
export function showsValues(count: number): boolean {
  return count > 0 && count <= MAX_VALUE_LABELS;
}

/** A number as text: thousands commas, no decimals for a whole number, otherwise up to two without trailing zeros. */
export function formatChartValue(value: number): string {
  if (!Number.isFinite(value)) return '';
  const decimals = Number.isInteger(value) ? 0 : 2;
  const fixed = Math.abs(value).toFixed(decimals);
  const trimmed = fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
  const [whole, rest] = trimmed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const text = rest === undefined ? grouped : `${grouped}.${rest}`;
  return value < 0 && Number(fixed) !== 0 ? `-${text}` : text;
}

/**
 * The one sentence for a screen reader: "Trips by department. Bar chart, 3 values. Front Office 12, Housekeeping 8, Spa 5." The
 * values are written with the chart's own formatter, so a chart of money says "$1,200" and not "1200".
 */
export function describeChart(
  kind: 'Bar chart' | 'Line chart',
  points: readonly ChartPoint[],
  format: (value: number) => string,
  title?: string,
): string {
  const heading = title && title.trim() !== '' ? `${title.trim()}. ` : '';
  if (points.length === 0) return `${heading}${kind}. No data.`;
  const list = points.map((point) => `${point.label} ${format(point.value)}`.trim()).join(', ');
  return `${heading}${kind}, ${points.length} ${points.length === 1 ? 'value' : 'values'}. ${list}.`;
}
