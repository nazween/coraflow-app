/**
 * The small rules the profile screens share: countdown text, tenure, numbers, the sign-in rows and the sentences for failures.
 */
import { ApiError } from '@/lib/api';
import type { SigninState } from '@/lib/auth';

import {
  birthdayText,
  describeFailure,
  dotted,
  fieldMessage,
  formatClock,
  formatPhone,
  isFullSigninRequired,
  joinedText,
  monthText,
  NEEDS_PASSWORD_SENTENCE,
  periodText,
  retryWait,
  roleLabelOf,
  secondsUntil,
  showsRoleRow,
  signinRows,
  signinSummary,
  tenure,
  waitSentence,
} from '../components/format';
import { islandRows } from '../components/IslandRows';
import type { Profile } from '../api';

// 12 Nov 2026, 10:00 in Maldives (05:00 UTC).
const NOW = Date.UTC(2026, 10, 12, 5, 0);

describe('countdown text', () => {
  it('writes minutes and two-digit seconds, never negative', () => {
    expect(formatClock(600)).toBe('10:00');
    expect(formatClock(598)).toBe('9:58');
    expect(formatClock(59)).toBe('0:59');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(-4)).toBe('0:00');
    expect(formatClock(Number.NaN)).toBe('0:00');
  });

  it('rounds the seconds left up, so it shows 0:59 first and 0:00 only at the end', () => {
    expect(secondsUntil(NOW + 59_000, NOW)).toBe(59);
    expect(secondsUntil(NOW + 58_001, NOW)).toBe(59);
    expect(secondsUntil(NOW + 1, NOW)).toBe(1);
    expect(secondsUntil(NOW, NOW)).toBe(0);
    expect(secondsUntil(NOW - 5_000, NOW)).toBe(0);
    expect(secondsUntil(null, NOW)).toBe(0);
  });

  it('says how long to wait', () => {
    expect(waitSentence(30)).toBe('Try again in 0:30.');
  });
});

describe('tenure and dates', () => {
  it('counts whole months in Maldives time', () => {
    expect(tenure('2019-03-05', NOW)).toBe('7 years');
    expect(tenure('2025-11-12', NOW)).toBe('1 year');
    expect(tenure('2025-11-13', NOW)).toBe('11 months');
    expect(tenure('2026-10-12', NOW)).toBe('1 month');
    expect(tenure('2026-10-13', NOW)).toBe('Less than a month');
    expect(tenure('2026-11-12', NOW)).toBe('Less than a month');
  });

  it('gives nothing for a date that is not one or lies ahead', () => {
    expect(tenure(null, NOW)).toBe('');
    expect(tenure('soon', NOW)).toBe('');
    expect(tenure('2027-01-01', NOW)).toBe('');
  });

  it('writes the join date with its tenure', () => {
    expect(joinedText('2019-03-05', NOW)).toBe('5 Mar 2019 · 7 years');
    expect(joinedText(null, NOW)).toBe('');
  });

  it('writes the birthday as a day and a month, never a year', () => {
    expect(birthdayText({ day: 14, month: 3 })).toBe('14 March');
    expect(birthdayText({ day: 8, month: 6 })).toBe('8 June');
    expect(birthdayText(null)).toBe('');
  });

  it('writes a month and a billing period', () => {
    expect(monthText('2026-10')).toBe('October 2026');
    expect(monthText('x')).toBe('');
    expect(periodText({ from: '2026-11-21', to: '2026-12-20' })).toBe('21 Nov to 20 Dec');
    expect(periodText(null)).toBe('');
  });
});

describe('people and numbers', () => {
  it('groups a whole Maldives number and leaves other text alone', () => {
    expect(formatPhone('+9607000101')).toBe('+960 700 0101');
    expect(formatPhone('+960 *** 0202')).toBe('+960 *** 0202');
    expect(formatPhone('+441234567890')).toBe('+441234567890');
    expect(formatPhone(null)).toBe('');
  });

  it('says the role and hides the role row for an Employee', () => {
    expect(roleLabelOf('HOD')).toBe('Head of Department');
    expect(roleLabelOf('Admin')).toBe('Administrator');
    expect(roleLabelOf('Employee')).toBe('Employee');
    expect(roleLabelOf(null)).toBe('');
    expect(showsRoleRow('Employee')).toBe(false);
    expect(showsRoleRow('HOD')).toBe(true);
    expect(showsRoleRow(null)).toBe(false);
  });

  it('joins the words with a middle dot and skips the empty ones', () => {
    expect(dotted('Test Kitchen', 'Head of Department')).toBe('Test Kitchen · Head of Department');
    expect(dotted('Test Kitchen', null, '  ')).toBe('Test Kitchen');
    expect(dotted(null, undefined)).toBe('');
  });
});

describe('how you sign in', () => {
  const base: SigninState = { pin: 'none', passkeys: null, google: null, apple: null, prompt: null };
  const keys = (signin: SigninState) => signinRows(signin).map((row) => row.key);

  it('shows Password alone for an account that may use nothing else', () => {
    expect(keys({ ...base, pin: 'unavailable' })).toEqual(['password']);
  });

  it('hides a method whose value is null and shows the rest, each with a state in words', () => {
    const rows = signinRows({ pin: 'active', passkeys: 2, google: true, apple: false, prompt: null });
    expect(rows.map((row) => row.key)).toEqual(['password', 'pin', 'passkeys', 'google', 'apple']);
    expect(rows.find((row) => row.key === 'pin')?.pill?.label).toBe('On');
    expect(rows.find((row) => row.key === 'passkeys')).toMatchObject({ subtitle: '2 passkeys saved', pill: { label: '2' } });
    expect(rows.find((row) => row.key === 'google')?.pill?.label).toBe('Connected');
    expect(rows.find((row) => row.key === 'apple')?.pill?.label).toBe('Not connected');
    expect(keys({ ...base, google: false })).toEqual(['password', 'pin', 'google']);
    // Every state is an icon and a word, never colour alone.
    for (const row of rows) if (row.pill) expect(row.pill.icon).toBeTruthy();
  });

  it('tells the four PIN states apart', () => {
    const pin = (state: SigninState['pin']) => signinRows({ ...base, pin: state }).find((row) => row.key === 'pin')?.pill?.label;
    expect(pin('active')).toBe('On');
    expect(pin('none')).toBe('Off');
    expect(pin('locked')).toBe('Locked');
    expect(pin('reset')).toBe('Reset');
    expect(pin('unavailable')).toBeUndefined();
  });

  it('writes the one-line summary of the full profile', () => {
    expect(signinSummary({ pin: 'active', passkeys: 1, google: true, apple: false, prompt: null })).toBe('Password, PIN, 1 passkey, Google');
    expect(signinSummary({ ...base, pin: 'unavailable' })).toBe('Password');
  });
});

describe('failed calls in words', () => {
  const error = (init: Partial<ConstructorParameters<typeof ApiError>[0]>) =>
    new ApiError({ status: 422, code: 'validation_failed', message: 'Please check the form.', ...init });

  it('knows the sentence for a password sign-in that is needed', () => {
    const refused = error({ status: 403, code: 'forbidden', reason: 'full_signin_required', message: 'x' });
    expect(isFullSigninRequired(refused)).toBe(true);
    expect(describeFailure(refused)).toBe(NEEDS_PASSWORD_SENTENCE);
    expect(NEEDS_PASSWORD_SENTENCE).toBe('Sign in with your password to change your email or phone.');
    expect(isFullSigninRequired(error({ status: 403, code: 'forbidden', reason: 'other' }))).toBe(false);
  });

  it('shows the wait of a 429', () => {
    const limited = error({ status: 429, code: 'rate_limited', message: 'Too many tries.', retryAfter: 90 });
    expect(retryWait(limited)).toBe(90);
    expect(describeFailure(limited)).toBe('Too many tries. Try again in 1:30.');
    expect(retryWait(error({ status: 429, code: 'rate_limited', retryAfter: null }))).toBeNull();
    expect(retryWait(new Error('x'))).toBeNull();
  });

  it('reads the first message of a field', () => {
    const invalid = error({ fields: { email: ['  ', 'That email address is already in use.'] } });
    expect(fieldMessage(invalid, 'email')).toBe('That email address is already in use.');
    expect(fieldMessage(invalid, 'avatar')).toBeNull();
    expect(fieldMessage(new Error('x'), 'email')).toBeNull();
  });

  it('is plain for a lost connection and for anything that is not an API error', () => {
    expect(describeFailure(error({ status: 0, code: 'network', message: 'Network request failed' }))).toBe('Check your connection and try again.');
    expect(describeFailure(new TypeError('boom'))).toBe('Check your connection and try again.');
  });
});

describe('ON THE ISLAND', () => {
  const island: Profile['onIsland'] = {
    room: { roomNumber: '214', block: 'B' },
    serviceCharge: { month: '2026-10', amount: 412.5 },
    cityLedger: { amount: 22, period: { from: '2026-11-21', to: '2026-12-20' } },
  };

  it('shows a row for each installed module that has a value', () => {
    const rows = islandRows(island, () => true);
    expect(rows.map((row) => row.key)).toEqual(['my_room', 'service_charge', 'city_ledger']);
    expect(rows[0]).toMatchObject({ title: 'My room', subtitle: 'Room 214 · Block B', route: '/m/my_room' });
    expect(rows[1]).toMatchObject({ title: 'Service charge', subtitle: 'October 2026', value: '$412.50', route: '/m/service_charge' });
    expect(rows[2]).toMatchObject({ title: 'City ledger', subtitle: '21 Nov to 20 Dec', value: '$22.00', route: '/m/city_ledger' });
  });

  it('leaves out a module that is not installed, and a part that is null', () => {
    expect(islandRows(island, (id) => id === 'city_ledger').map((row) => row.key)).toEqual(['city_ledger']);
    expect(islandRows({ room: null, serviceCharge: null, cityLedger: null }, () => true)).toEqual([]);
    expect(islandRows(island, () => false)).toEqual([]);
  });
});
