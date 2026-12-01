/**
 * Every sentence of the Freedom Menu screen that is worked out from data: the line under the title, the row's second line, and
 * what a screen reader says for a row. Dates are Maldives time (`@/lib/format`).
 */
import { formatDate, money, type DateInput } from '@/lib/format';

import type { FreedomMenu, MenuItem } from './types';

/**
 * "Freedom Shop prices (USD) · updated 12 Nov" (the year is added when it is not this one). Without a date the last part is left
 * out. `now` is for tests.
 */
export function updatedLine(menu: Pick<FreedomMenu, 'currency' | 'updatedAt'> | undefined, now?: DateInput): string {
  const currency = menu?.currency ?? 'USD';
  const base = `Freedom Shop prices (${currency})`;
  const date = menu?.updatedAt ? formatDate(menu.updatedAt, { year: 'auto', now }) : '';
  return date === '' ? base : `${base} · updated ${date}`;
}

/** The second line of a row: "bottle · #1042", or just one of the two. Undefined when the article has neither. */
export function itemSubtitle(item: Pick<MenuItem, 'unit' | 'articleNo'>): string | undefined {
  const parts = [item.unit, item.articleNo ? `#${item.articleNo}` : null].filter((part): part is string => part !== null && part !== '');
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/** The price as it is drawn: "$12.50". Empty when the price is not an amount. */
export function priceText(item: Pick<MenuItem, 'price'>, currency: string): string {
  return money(item.price, currency);
}

/**
 * The price as it is spoken. Dollars are said in words and the cents as a number: "2 dollars 50", "12 dollars", "50 cents".
 * Cents under ten get their word ("2 dollars 5 cents") so that "2 dollars 5" is not heard as two dollars fifty. Any other
 * currency is read as it is written ("MVR 12.50").
 */
export function spokenPrice(price: string, currency: string): string {
  const amount = Number(price);
  if (!Number.isFinite(amount) || amount < 0) return money(price, currency);
  if (currency.trim().toUpperCase() !== 'USD') return money(price, currency);

  const cents = Math.round(amount * 100);
  const dollars = Math.floor(cents / 100);
  const rest = cents % 100;
  const dollarWords = `${dollars} ${dollars === 1 ? 'dollar' : 'dollars'}`;
  if (dollars === 0 && rest > 0) return `${rest} ${rest === 1 ? 'cent' : 'cents'}`;
  if (rest === 0) return dollarWords;
  return rest < 10 ? `${dollarWords} ${rest} ${rest === 1 ? 'cent' : 'cents'}` : `${dollarWords} ${rest}`;
}

/**
 * What a screen reader says for a row, as one sentence: "Water 500 ml, bottle, article 1042, 2 dollars 50". A part the article
 * does not have is left out.
 */
export function itemLabel(item: MenuItem, currency: string): string {
  return [
    item.name,
    item.unit,
    item.articleNo ? `article ${item.articleNo}` : null,
    spokenPrice(item.price, currency),
  ]
    .filter((part): part is string => part !== null && part !== '')
    .join(', ');
}

/** "3 of 12 items": how many a search kept. */
export function countLine(shown: number, of: number): string {
  return `${shown} of ${of} ${of === 1 ? 'item' : 'items'}`;
}
