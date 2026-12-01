/**
 * How the boat log is written: litres, hours, money and the reading of the fuel gauge. Plain functions, no React.
 *
 * The website shows money with a dollar sign and two decimals, and litres without decimals unless they have some. Money goes through
 * the app's `money()` (USD, the currency the website's transport page shows).
 */
import { money } from '@/lib/format';
import { formatCount } from '@/ui';

/** A number with up to two decimals and thousands separators, without trailing zeros: 25, 12.5, 1,234.25. */
export function numberText(value: number): string {
  if (!Number.isFinite(value)) return '';
  const rounded = Math.round(value * 100) / 100;
  const text = formatCount(Math.abs(rounded), 2);
  const trimmed = text.replace(/\.?0+$/, '');
  return `${rounded < 0 ? '-' : ''}${trimmed}`;
}

/** "25 L", "12.5 L". An empty text for a number that is not one. */
export function litres(value: number): string {
  const text = numberText(value);
  return text === '' ? '' : `${text} L`;
}

/** "0.75 h", "2 h". */
export function hours(value: number): string {
  const text = numberText(value);
  return text === '' ? '' : `${text} h`;
}

/** "$45.00", as the website's transport page shows a cost. */
export function dollars(value: number): string {
  return money(value);
}

/** A price per litre: "$1.50", or "–" when there is none. */
export function price(value: number): string {
  return value > 0 ? money(value) : '–';
}

/** "1 guest", "8 guests", "1 staff", "3 staff". */
export function peopleText(guests: number, staff: number): string {
  const parts: string[] = [];
  if (guests > 0) parts.push(`${formatCount(guests)} ${guests === 1 ? 'guest' : 'guests'}`);
  if (staff > 0) parts.push(`${formatCount(staff)} staff`);
  return parts.join(' · ');
}

/** The fuel gauge of one month: how full the tank is, and whether it is under the reserve. */
export interface FuelReading {
  /** The tank and its reserve together. */
  capacity: number;
  /** The part of the capacity that is in the tank, from 0 to 1. 0 when the capacity is not known (0). */
  ratio: number;
  /** Whole percent of the capacity, 0 to 100. */
  percent: number;
  /** Where the reserve line sits on the gauge (the reserve's share of the capacity), or null when it cannot be drawn. */
  reserveAt: number | null;
  /**
   * The reserve capacity when the fuel is below it (the gauge turns coral and a banner says so), or null when it is not, or when
   * there is no reserve.
   */
  underReserve: number | null;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * The reading of the gauge for a month. The gauge shows the current fuel of the tank plus its reserve capacity (the server counts
 * a refuel up to that total). It is under the reserve when the current fuel is below the reserve capacity; with no reserve there is
 * no line and no warning.
 */
export function fuelReading(current: number, tank: number, reserve: number): FuelReading {
  const safe = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);
  const capacity = safe(tank) + safe(reserve);
  const line = safe(reserve);
  const ratio = capacity > 0 ? clamp01(safe(current) / capacity) : 0;
  return {
    capacity,
    ratio,
    percent: Math.round(ratio * 100),
    reserveAt: capacity > 0 && line > 0 ? clamp01(line / capacity) : null,
    underReserve: line > 0 && safe(current) < line ? line : null,
  };
}

/** What a screen reader says for the gauge. It carries the value, because the colour alone says nothing. */
export function fuelGaugeLabel(reading: FuelReading, current: number): string {
  if (reading.capacity <= 0) return 'The tank size is not set.';
  const full = `${numberText(current)} litres of ${numberText(reading.capacity)} in the tank, ${reading.percent} percent.`;
  if (reading.underReserve !== null) return `${full} Below the reserve of ${numberText(reading.underReserve)} litres.`;
  return reading.reserveAt !== null ? `${full} Above the reserve line.` : full;
}
