import { formatDate } from '@/lib/format';

/** A token that runs out within this many days needs a look (Instagram long-lived tokens last about 60 days). */
export const EXPIRY_WARNING_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export type ExpiryState = 'unknown' | 'ok' | 'soon' | 'expired';

export interface Expiry {
  state: ExpiryState;
  /** Whole days left, 0 on the last day, negative once it has expired. Null when the date is unknown. */
  days: number | null;
}

/** How long the token has left. `now` is a parameter so a test does not need the clock. */
export function expiryOf(iso: string | null | undefined, now: number = Date.now()): Expiry {
  if (!iso) return { state: 'unknown', days: null };
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return { state: 'unknown', days: null };
  const days = Math.floor((at - now) / DAY_MS);
  if (at <= now) return { state: 'expired', days };
  return { state: days <= EXPIRY_WARNING_DAYS ? 'soon' : 'ok', days };
}

/** "Expires 12 Jan 2027", "Expired 3 Nov 2026" or the dash of an unknown date. */
export function expiryLine(iso: string | null | undefined, now: number = Date.now()): string {
  const { state } = expiryOf(iso, now);
  const date = formatDate(iso, { year: 'always' });
  if (state === 'unknown' || date === '') return '–';
  return state === 'expired' ? `Expired ${date}` : `Expires ${date}`;
}

/** The words of the pill beside the expiry: "9 days left", "Last day", "Expired". Null when nothing needs saying. */
export function expiryWords(expiry: Expiry): string | null {
  if (expiry.state === 'unknown' || expiry.days === null) return null;
  if (expiry.state === 'expired') return 'Expired';
  if (expiry.days <= 0) return 'Last day';
  return expiry.days === 1 ? '1 day left' : `${expiry.days} days left`;
}
