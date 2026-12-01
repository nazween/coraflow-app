/**
 * Sentences of the Service charge screens that depend on the data. Money always comes from `money()` of the Wave A kit and dates
 * from `formatDate()`, so every amount and date in the app is written the same way.
 */
import { formatDate, money } from '@/lib/format';

import type { CurrentCharge, ManagedMonth, Month, ServiceCharge } from './schemas';

/** What the hero card and a row show of a month. The first paint has no id and no notes. */
export type ShownMonth = Pick<Month, 'month' | 'month_name' | 'amount' | 'currency' | 'notes'>;

/**
 * What goes before the digits in the amount field: the symbol or the code that `money()` puts before the number ("$" for USD,
 * "MVR" for any other currency), so the field and the amounts on screen agree. Nothing for a currency money writes without a label.
 */
export function amountPrefix(currency: string): string {
  return money(0, currency).replace(/0\.00$/, '').trim();
}

/** What a screen reader says for the hero amount: what the number is, for which month, and the amount as money writes it. */
export function amountSpoken(month: Pick<Month, 'month_name' | 'amount' | 'currency'>): string {
  return `Service charge for ${month.month_name}, ${money(month.amount, month.currency)}`;
}

/**
 * What the hero shows.
 *
 *  - `undefined`: nothing is known yet (both reads are on their way, or failed with nothing cached): the skeleton.
 *  - `null`: nothing has been published: the empty state.
 *  - a month: the latest amount.
 *
 * The list answer is the truth whenever it has arrived. Until then the first paint of `GET /service-charge/current` paints the
 * hero, without notes. A first paint that says "nothing recorded" paints nothing on its own: only the list says that nothing is
 * published, so the empty state always waits for it.
 */
export function heroOf(summary: ServiceCharge | undefined, current: CurrentCharge | undefined): ShownMonth | null | undefined {
  if (summary) return summary.latest ?? summary.months[0] ?? null;
  if (current?.has_data) {
    return { month: current.month, month_name: current.month_name, amount: current.amount, currency: current.currency, notes: null };
  }
  return undefined;
}

/** The label of the hero for a screen reader: the amount sentence, then the notes when there are any. */
export function heroLabel(hero: ShownMonth): string {
  const sentence = amountSpoken(hero);
  return hero.notes ? `${sentence}. ${hero.notes}` : sentence;
}

/** The label of a month row for a screen reader, with what the row shows in reading order. */
export function monthRowLabel(month: Month, isCurrent: boolean): string {
  const parts = [`${month.month_name}, ${money(month.amount, month.currency)}`];
  if (month.notes) parts.push(month.notes);
  return `${isCurrent ? 'Current month. ' : ''}${parts.join('. ')}`;
}

/**
 * Who created and who last updated a month, as one line: "Added by A · updated by B, 20 Nov 2026". A person the server no longer
 * knows is left out; when nobody is known the line is null and the row says nothing about it. The time is left out when the
 * server did not send one. The year is always written: it is a record.
 */
export function whoLine(row: Pick<ManagedMonth, 'created_by' | 'updated_by' | 'updated_at'>): string | null {
  const creator = row.created_by?.name.trim() || null;
  const updater = row.updated_by?.name.trim() || null;
  if (creator === null && updater === null) return null;

  const updated = formatDate(row.updated_at);
  const when = updated === '' ? '' : `, ${updated}`;
  if (creator !== null && updater !== null) {
    return creator === updater ? `Added and updated by ${creator}${when}` : `Added by ${creator} · updated by ${updater}${when}`;
  }
  if (updater !== null) return `Updated by ${updater}${when}`;
  return `Added by ${creator}`;
}

/** The label of a manage row for a screen reader: the month and amount, who recorded it, the notes, and what a press does. */
export function managedRowLabel(row: ManagedMonth): string {
  const parts = [`${row.month_name}, ${money(row.amount, row.currency)}`];
  const who = whoLine(row);
  if (who) parts.push(who);
  if (row.notes) parts.push(row.notes);
  return `${parts.join('. ')}. Change or delete this month`;
}

/** How many pages a list of `total` rows has at the server's fixed page size; never fewer than one. */
export function pageCountOf(total: number, perPage: number): number {
  const size = Number.isFinite(perPage) && perPage > 0 ? Math.floor(perPage) : 1;
  const rows = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  return Math.max(1, Math.ceil(rows / size));
}

/** "Page 1 of 3". */
export function pageLabel(page: number, pageCount: number): string {
  return `Page ${page} of ${pageCount}`;
}

/** "26 months", "1 month", "No months". */
export function totalLabel(total: number): string {
  if (total === 1) return '1 month';
  return total > 1 ? `${total} months` : 'No months';
}
