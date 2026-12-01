/**
 * The arithmetic and the sentences of the city ledger, as pure functions (no React, no network), so that every threshold and every
 * legend is tested in one place. Money is compared in whole cents, so 80 % is exactly 80 % (48.00 of 60.00 is "warn", never "ok"
 * because of a float).
 */
import { dayGroup, formatDate, formatTime, money } from '@/lib/format';
import { dayOfPeriod, daysInPeriod, isCurrentPeriod, periodLabel } from '@/features/opskit';

import type { LedgerLimit, LedgerTransaction } from './types';

/** The ratio where the gauge turns coral, and where the "Near limit" pill appears. The same 0.8 as Home's "Ledger alerts" card. */
export const WARN_AT = 0.8;

export type LimitTone = 'ok' | 'warn' | 'over';

/** teal below 80 % of the limit, coral from 80 %, red from 100 %: the same thresholds as the gauge of `@/ui`. */
export function toneOf(ratio: number): LimitTone {
  if (ratio >= 1) return 'over';
  return ratio >= WARN_AT ? 'warn' : 'ok';
}

/** Whole cents of an amount of dollars (51.2 is 5120, however the float is written). */
export function toCents(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

export interface LimitReading {
  /** True when alerts are on and the limit is above 0. Without it there is no gauge, no legend and no banner. */
  hasLimit: boolean;
  totalCents: number;
  limitCents: number;
  /** Spent over limit, 0 without a limit. Not capped: 1.14 is 14 % over. */
  ratio: number;
  /**
   * The whole percent shown in words. Below the limit it is rounded down, so the words never claim a threshold the tone has not
   * crossed (47.80 of 60.00 is 79 %, never 80 %, and never 100 % before the limit). From the limit up it is rounded (51.20 of 45.00 is 114 %).
   */
  percent: number;
  tone: LimitTone;
  /** What is left of the limit, never below 0. */
  leftCents: number;
  /** How far over the limit, never below 0. */
  overCents: number;
}

/** What the person has spent against their own limit. Takes the dollars of the answer. */
export function readLimit(total: number, limit: Pick<LedgerLimit, 'enabled' | 'limit'>): LimitReading {
  const totalCents = toCents(total);
  const limitCents = toCents(limit.limit);
  const hasLimit = limit.enabled && limitCents > 0;
  const ratio = hasLimit ? totalCents / limitCents : 0;
  // Whole cents in integer maths, so 48.00 of 60.00 is exactly 80 and not 79 because of a float.
  const percent = !hasLimit ? 0 : totalCents >= limitCents ? Math.round((totalCents * 100) / limitCents) : Math.floor((totalCents * 100) / limitCents);
  return {
    hasLimit,
    totalCents,
    limitCents: hasLimit ? limitCents : 0,
    ratio,
    percent,
    tone: hasLimit ? toneOf(ratio) : 'ok',
    leftCents: hasLimit ? Math.max(0, limitCents - totalCents) : 0,
    overCents: hasLimit ? Math.max(0, totalCents - limitCents) : 0,
  };
}

const dollars = (cents: number) => money(cents / 100);

/** The two halves of the legend under the gauge: "85% of your $60.00 limit" and "$8.80 left" (or "$6.20 over"). Null without a limit. */
export function legendOf(reading: LimitReading): { left: string; right: string } | null {
  if (!reading.hasLimit) return null;
  return {
    left: `${reading.percent}% of your ${dollars(reading.limitCents)} limit`,
    right: reading.overCents > 0 ? `${dollars(reading.overCents)} over` : `${dollars(reading.leftCents)} left`,
  };
}

/** How an amount is read aloud: "60 dollars", "8 dollars 80 cents", "1 dollar", "5 cents". */
export function spokenMoney(amount: number): string {
  const cents = Math.abs(toCents(amount));
  const whole = Math.floor(cents / 100);
  const rest = cents % 100;
  const parts: string[] = [];
  if (whole > 0 || rest === 0) parts.push(`${whole} ${whole === 1 ? 'dollar' : 'dollars'}`);
  if (rest > 0) parts.push(`${rest} ${rest === 1 ? 'cent' : 'cents'}`);
  return `${amount < 0 && cents > 0 ? 'minus ' : ''}${parts.join(' ')}`;
}

/** The whole label of the gauge for a screen reader: the percent, the limit, what is left or over, and the tone in words. */
export function gaugeLabel(reading: LimitReading): string {
  if (!reading.hasLimit) return '';
  const limit = spokenMoney(reading.limitCents / 100);
  const base = `${reading.percent} percent of your limit of ${limit} used`;
  if (reading.overCents > 0) return `${base}, ${spokenMoney(reading.overCents / 100)} over your limit`;
  if (reading.tone === 'over') return `${base}, at your limit`;
  const left = `${spokenMoney(reading.leftCents / 100)} left`;
  return reading.tone === 'warn' ? `${base}, ${left}, near your limit` : `${base}, ${left}`;
}

/**
 * How many days of the running period are still to come after today: 28 on day 2 of 30. Null for a closed or a not yet started
 * period, which has no "days left".
 */
export function daysLeftIn(month: string, now?: number): number | null {
  if (!isCurrentPeriod(month, now)) return null;
  return Math.max(0, daysInPeriod(month) - dayOfPeriod(now, month));
}

export interface LimitBanner {
  tone: 'warn' | 'danger';
  title: string;
  message: string;
}

/**
 * The sentence that says the same as the gauge's colour, for the warn and over tones (nothing depends on colour alone). Null under 80 %
 * and without a limit. `daysLeft` is `daysLeftIn(...)`: null for a period that is not the running one.
 */
export function bannerOf(reading: LimitReading, daysLeft: number | null): LimitBanner | null {
  if (!reading.hasLimit || reading.tone === 'ok') return null;
  if (reading.tone === 'over') {
    return {
      tone: 'danger',
      title: reading.overCents > 0 ? `Over your limit by ${dollars(reading.overCents)}` : "You've reached your limit",
      message: 'This is your own alert limit. Change it under Limit.',
    };
  }
  let message: string;
  if (daysLeft === null) message = `You used ${reading.percent}% of your limit in this period.`;
  else if (daysLeft === 0) message = `You've used ${reading.percent}%, and today is the last day of this period.`;
  else message = `You've used ${reading.percent}%, with ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left in this period.`;
  return { tone: 'warn', title: 'Approaching your limit', message };
}

/** Whether the All staff list marks a person "Near limit": their own ratio is 0.8 or more (null: no limit, no pill). */
export function isNearLimit(ratio: number | null | undefined): boolean {
  return typeof ratio === 'number' && Number.isFinite(ratio) && ratio >= WARN_AT;
}

/** "Synced today 09:38", "Synced yesterday 18:05", "Synced 20 Nov, 09:38". Empty when the time is not known. */
export function syncedLine(iso: string | null | undefined, now?: number): string {
  const time = formatTime(iso);
  if (time === '') return '';
  const group = dayGroup(iso, now);
  if (group === 'Today' || group === 'Yesterday') return `Synced ${group.toLowerCase()} ${time}`;
  return `Synced ${group}, ${time}`;
}

/** "3 charges" in the sentence of the All staff rows, "1 charge". */
export function chargeCount(count: number): string {
  return `${count} ${count === 1 ? 'charge' : 'charges'}`;
}

/** The aside of the "Charges" heading: "3 this period". */
export function periodCountLine(count: number): string {
  return `${count} this period`;
}

/** The heading of one day of charges: "Today · Sun 22 Nov", "Yesterday · Sat 21 Nov", "Fri 20 Nov", "No date". */
export function dayHeading(iso: string | null, now?: number): string {
  if (formatTime(iso) === '') return 'No date';
  const date = formatDate(iso, { weekday: true, year: 'auto', now }).replace(',', '');
  const group = dayGroup(iso, now);
  return group === 'Today' || group === 'Yesterday' ? `${group} · ${date}` : date;
}

export interface DayGroup {
  key: string;
  heading: string;
  transactions: LedgerTransaction[];
}

/** The charges grouped by Maldives day, in the order they came (the server sorts them). A charge with no time goes in one "No date" group. */
export function groupByDay(transactions: readonly LedgerTransaction[], now?: number): DayGroup[] {
  const groups: DayGroup[] = [];
  const byKey = new Map<string, DayGroup>();
  for (const transaction of transactions) {
    const key = formatDate(transaction.postedAt, { year: 'always' }) || 'none';
    let group = byKey.get(key);
    if (!group) {
      group = { key, heading: dayHeading(transaction.postedAt, now), transactions: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.transactions.push(transaction);
  }
  return groups;
}

/** The outlet as a person reads it; a charge with no outlet name is "Other outlet". */
export function outletName(transaction: Pick<LedgerTransaction, 'outlet'>): string {
  return transaction.outlet ?? 'Other outlet';
}

/** "09:15 · Check 48302", or whichever half is known; empty when neither is. */
export function timeAndCheck(transaction: Pick<LedgerTransaction, 'postedAt' | 'checkNumber'>): string {
  const time = formatTime(transaction.postedAt);
  const check = transaction.checkNumber ? `Check ${transaction.checkNumber}` : '';
  return [time, check].filter((part) => part !== '').join(' · ');
}

/** What a screen reader says for a charge row: "Freedom Shop, 11 dollars 30 cents, shampoo and phone top-up card, 09:15, check 48302." */
export function chargeLabel(transaction: LedgerTransaction): string {
  const parts = [outletName(transaction), spokenMoney(transaction.amount)];
  if (transaction.items.length > 0) parts.push(transaction.items.join(', '));
  const time = formatTime(transaction.postedAt);
  if (time !== '') parts.push(time);
  if (transaction.checkNumber) parts.push(`check ${transaction.checkNumber}`);
  return parts.join(', ');
}

/** The words of a period for the export sheet and the titles: "21 Nov – 20 Dec". */
export function periodWords(month: string): string {
  return periodLabel(month);
}

// ------------------------------------------------------------------------------------------------ typed amounts

/** The most the portal takes for one amount. */
export const MAX_AMOUNT = 99_999_999.99;

export type AmountInput = { ok: true; value: number } | { ok: false; message: string };

/**
 * Reads what a person typed into an amount field: digits with at most two decimals (a comma is taken as the decimal point, since
 * a phone in another language shows one on the decimal keypad). A limit must be above 0; a charge may be 0.
 */
export function parseAmount(raw: string, options: { allowZero?: boolean } = {}): AmountInput {
  const trimmed = raw.trim().replace(/^\$/, '').trim();
  if (trimmed === '') return { ok: false, message: 'Enter an amount.' };
  const normal = trimmed.includes('.') ? trimmed.replace(/,/g, '') : trimmed.replace(',', '.');
  if (!/^\d*\.?\d*$/.test(normal) || normal === '.') return { ok: false, message: 'Use numbers only, like 60.00.' };
  const decimals = normal.includes('.') ? normal.split('.')[1].length : 0;
  if (decimals > 2) return { ok: false, message: 'Use at most two decimals.' };
  const value = Number(normal);
  if (!Number.isFinite(value)) return { ok: false, message: 'Use numbers only, like 60.00.' };
  if (value > MAX_AMOUNT) return { ok: false, message: 'That amount is too large.' };
  if (value === 0 && !options.allowZero) return { ok: false, message: 'Enter an amount above $0.00.' };
  return { ok: true, value: Math.round(value * 100) / 100 };
}

/** An amount as the field shows it for editing: "60.00". */
export function amountText(value: number): string {
  return (toCents(value) / 100).toFixed(2);
}
