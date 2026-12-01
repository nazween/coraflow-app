import { dayGroup, type DateInput } from '@/lib/format';

import type { NotificationItem } from './schemas';

export type DayGroupKey = 'Today' | 'Yesterday' | 'Earlier';

export interface NotificationGroup {
  key: DayGroupKey;
  /** The heading: "Today", "Yesterday" or "Earlier". */
  title: DayGroupKey;
  items: NotificationItem[];
}

const ORDER: readonly DayGroupKey[] = ['Today', 'Yesterday', 'Earlier'];

function instantOf(input: DateInput): number {
  return input === undefined || input === null ? NaN : new Date(input).getTime();
}

/**
 * Which heading a notification sits under, by the Maldives calendar day it was made on (not the phone's, not UTC): Today,
 * Yesterday, and Earlier for everything older. A time that cannot be read goes under Earlier, so a row is never lost; a
 * time a little in the future (a phone clock that runs behind the server's) counts as Today.
 */
export function groupKeyOf(createdAt: DateInput, now?: DateInput): DayGroupKey {
  const label = dayGroup(createdAt, now);
  if (label === 'Today' || label === 'Yesterday') return label;
  const made = instantOf(createdAt);
  const current = now === undefined ? Date.now() : instantOf(now);
  return Number.isFinite(made) && Number.isFinite(current) && made > current ? 'Today' : 'Earlier';
}

/**
 * Splits the list into Today, Yesterday and Earlier, in that order, each keeping the order the server sent (newest first).
 * A heading with no rows is left out.
 */
export function groupNotifications(items: readonly NotificationItem[], now?: DateInput): NotificationGroup[] {
  const buckets: Record<DayGroupKey, NotificationItem[]> = { Today: [], Yesterday: [], Earlier: [] };
  for (const item of items) buckets[groupKeyOf(item.createdAt, now)].push(item);
  return ORDER.filter((key) => buckets[key].length > 0).map((key) => ({ key, title: key, items: buckets[key] }));
}
