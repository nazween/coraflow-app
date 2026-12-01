/**
 * The words and small rules the profile screens share: how a number, a time, a role or a tenure reads, and how a failed call is
 * told to the person. Plain functions with no React, so they are tested on their own.
 */
import { isApiError } from '@/lib/api';
import { formatDate, monthName } from '@/lib/format';
import type { SigninState } from '@/lib/auth';
import { errorSentence } from '@/ui';

import type { Channel } from '../schemas';

// ---------------------------------------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------------------------------------

/** "9:58", "0:30", "10:00": minutes and two-digit seconds of a countdown. Never negative. */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Whole seconds left until `deadline` (epoch milliseconds), rounded up so a countdown shows 0:59 first and 0:00 only at the end. */
export function secondsUntil(deadline: number | null, now: number): number {
  if (deadline === null) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** Maldives has no daylight saving time: UTC+5 all year. */
const MALDIVES_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * How long the person has worked here, in words: "5 years", "1 year", "8 months", "1 month", "Less than a month". It counts
 * whole months between the join date (`YYYY-MM-DD`) and today in Maldives. An unreadable date or one in the future gives ''.
 */
export function tenure(joinDate: string | null, now: number = Date.now()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(joinDate ?? '');
  if (!match) return '';
  const [joinedYear, joinedMonth, joinedDay] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const today = new Date(now + MALDIVES_OFFSET_MS);
  const months =
    (today.getUTCFullYear() - joinedYear) * 12 + (today.getUTCMonth() + 1 - joinedMonth) - (today.getUTCDate() < joinedDay ? 1 : 0);
  if (months < 0) return '';
  if (months < 1) return 'Less than a month';
  if (months < 12) return months === 1 ? '1 month' : `${months} months`;
  const years = Math.floor(months / 12);
  return years === 1 ? '1 year' : `${years} years`;
}

/** "14 Mar 2021 · 5 years", or '' when there is no readable date. */
export function joinedText(joinDate: string | null, now: number = Date.now()): string {
  const date = formatDate(joinDate);
  if (date === '') return '';
  const length = tenure(joinDate, now);
  return length === '' ? date : `${date} · ${length}`;
}

/** "8 June": the day and the month, never the year. '' for a day or month that is not one. */
export function birthdayText(birthday: { day: number; month: number } | null): string {
  if (!birthday) return '';
  const month = monthName(birthday.month, 'long');
  return month === '' ? '' : `${birthday.day} ${month}`;
}

/** "January", "October 2026": the month of a `YYYY-MM` value. '' when it is not one. */
export function monthText(month: string): string {
  const match = /^(\d{4})-(\d{1,2})/.exec(month);
  if (!match) return '';
  const name = monthName(Number(match[2]), 'long');
  return name === '' ? '' : `${name} ${match[1]}`;
}

/** "21 Nov to 20 Dec": the billing period of the city ledger, without the year. '' when a date cannot be read. */
export function periodText(period: { from: string; to: string } | null): string {
  if (!period) return '';
  const from = formatDate(period.from, { year: 'never' });
  const to = formatDate(period.to, { year: 'never' });
  return from !== '' && to !== '' ? `${from} to ${to}` : '';
}

// ---------------------------------------------------------------------------------------------------------
// People and numbers
// ---------------------------------------------------------------------------------------------------------

/**
 * The saved phone number as people write it: `+9607000101` is "+960 700 0101". A number that is not a whole Maldives one is shown
 * as it is stored (trimmed). A masked number (`+960 *** 0202`) is shown as the server sends it.
 */
export function formatPhone(phone: string | null | undefined): string {
  const text = (phone ?? '').trim();
  const match = /^\+960(\d{3})(\d{4})$/.exec(text.replace(/[\s()-]/g, ''));
  return match ? `+960 ${match[1]} ${match[2]}` : text;
}

/** The role as the Me tab writes it when the profile has not loaded yet; the profile's own `roleLabel` wins when it is there. */
export function roleLabelOf(role: string | null | undefined): string {
  switch (role) {
    case 'Admin':
      return 'Administrator';
    case 'HOD':
      return 'Head of Department';
    default:
      return role ?? '';
  }
}

/** The role row of the personal details is left out for an Employee, as on the website. */
export function showsRoleRow(role: string | null | undefined): boolean {
  return role !== null && role !== undefined && role !== '' && role !== 'Employee';
}

/** The words joined with a middle dot, the empty ones left out: "Front Office · Head of Department". */
export function dotted(...parts: (string | null | undefined)[]): string {
  return parts
    .map((part) => (part ?? '').trim())
    .filter((part) => part !== '')
    .join(' · ');
}

// ---------------------------------------------------------------------------------------------------------
// The notification channel
// ---------------------------------------------------------------------------------------------------------

/** The line under the control: what each choice does (decision D9). */
export const CHANNEL_CAPTIONS: Record<Channel, string> = {
  whatsapp: 'WhatsApp messages as well as app notifications',
  none: 'No WhatsApp messages. App notifications continue.',
};

export const CHANNEL_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'none', label: 'Off' },
] as const;

// ---------------------------------------------------------------------------------------------------------
// How you sign in (from the cached `me`)
// ---------------------------------------------------------------------------------------------------------

export type SigninRowKey = 'password' | 'pin' | 'passkeys' | 'google' | 'apple';

export interface SigninRowView {
  key: SigninRowKey;
  title: string;
  subtitle: string;
  /** The status chip; every one has an icon and a word. Null for a row without a state (Password). */
  pill: { label: string; icon: 'check' | 'minus' | 'lock' | 'alert' | 'key'; tone: 'teal' | 'grey' | 'danger' | 'coral' | 'lagoon' } | null;
  icon: 'asterisk' | 'dialpad' | 'key' | 'google' | 'apple';
  /** The Google and Apple glyphs are brand marks and keep their own look. */
  brand: boolean;
}

/**
 * The rows of "How you sign in", from what `GET /me` says. A `null` (the account may not use that method) leaves the row out; a PIN
 * that is `unavailable` does too. Password is always there.
 */
export function signinRows(signin: SigninState): SigninRowView[] {
  const rows: SigninRowView[] = [
    { key: 'password', title: 'Password', subtitle: 'Change your password', pill: null, icon: 'asterisk', brand: false },
  ];

  switch (signin.pin) {
    case 'active':
      rows.push({ key: 'pin', title: 'PIN', subtitle: 'Sign in with a short code', pill: { label: 'On', icon: 'check', tone: 'teal' }, icon: 'dialpad', brand: false });
      break;
    case 'none':
      rows.push({ key: 'pin', title: 'PIN', subtitle: 'Not set', pill: { label: 'Off', icon: 'minus', tone: 'grey' }, icon: 'dialpad', brand: false });
      break;
    case 'locked':
      rows.push({ key: 'pin', title: 'PIN', subtitle: 'Locked after too many tries', pill: { label: 'Locked', icon: 'lock', tone: 'danger' }, icon: 'dialpad', brand: false });
      break;
    case 'reset':
      rows.push({ key: 'pin', title: 'PIN', subtitle: 'Choose a new PIN', pill: { label: 'Reset', icon: 'alert', tone: 'coral' }, icon: 'dialpad', brand: false });
      break;
    default:
      // 'unavailable': the account may not have a PIN.
      break;
  }

  if (typeof signin.passkeys === 'number') {
    const count = Math.max(0, Math.floor(signin.passkeys));
    rows.push({
      key: 'passkeys',
      title: 'Passkeys',
      subtitle: count === 0 ? 'None yet' : count === 1 ? '1 passkey saved' : `${count} passkeys saved`,
      pill: count > 0 ? { label: String(count), icon: 'key', tone: 'lagoon' } : { label: 'None', icon: 'minus', tone: 'grey' },
      icon: 'key',
      brand: false,
    });
  }

  for (const [key, title, subtitle, connected, icon] of [
    ['google', 'Google', 'Sign in with your Google account', signin.google, 'google'],
    ['apple', 'Apple', 'Sign in with your Apple ID', signin.apple, 'apple'],
  ] as const) {
    if (typeof connected !== 'boolean') continue;
    rows.push({
      key,
      title,
      subtitle,
      pill: connected ? { label: 'Connected', icon: 'check', tone: 'teal' } : { label: 'Not connected', icon: 'minus', tone: 'grey' },
      icon,
      brand: true,
    });
  }

  return rows;
}

/** The line of the full profile's Sign-in row: "Password, PIN, 1 passkey, Google". */
export function signinSummary(signin: SigninState): string {
  const names = ['Password'];
  if (signin.pin === 'active') names.push('PIN');
  if (typeof signin.passkeys === 'number' && signin.passkeys > 0) names.push(signin.passkeys === 1 ? '1 passkey' : `${signin.passkeys} passkeys`);
  if (signin.google === true) names.push('Google');
  if (signin.apple === true) names.push('Apple');
  return names.join(', ');
}

// ---------------------------------------------------------------------------------------------------------
// Failed calls, in words
// ---------------------------------------------------------------------------------------------------------

/** The website's sentence for a change of e-mail address or phone number that needs a password sign-in. */
export const NEEDS_PASSWORD_SENTENCE = 'Sign in with your password to change your email or phone.';

/** 403 `full_signin_required`: the token came from a PIN or another quick sign-in. */
export function isFullSigninRequired(error: unknown): boolean {
  return isApiError(error) && error.status === 403 && error.reason === 'full_signin_required';
}

/** A 429: how long to wait, in seconds, or null when the server did not say. */
export function retryWait(error: unknown): number | null {
  return isApiError(error) && error.status === 429 && typeof error.retryAfter === 'number' && error.retryAfter > 0
    ? Math.ceil(error.retryAfter)
    : null;
}

/** The first message the server put on a field, or null. */
export function fieldMessage(error: unknown, field: string): string | null {
  if (!isApiError(error)) return null;
  const message = (error.fields[field] ?? []).find((line) => typeof line === 'string' && line.trim() !== '');
  return message ? message.trim() : null;
}

/** "Try again in 0:30." for a limiter's answer. */
export function waitSentence(seconds: number): string {
  return `Try again in ${formatClock(seconds)}.`;
}

/** The sentence for any failed call: the server's own words for the codes the app knows, a plain one for the rest. */
export function describeFailure(error: unknown): string {
  if (isFullSigninRequired(error)) return NEEDS_PASSWORD_SENTENCE;
  const wait = retryWait(error);
  if (wait !== null) {
    const base = isApiError(error) && error.message.trim() !== '' ? error.message.trim() : 'That was a lot of tries in a row.';
    return `${base.replace(/\.$/, '')}. ${waitSentence(wait)}`;
  }
  return errorSentence(isApiError(error) ? error : null);
}
