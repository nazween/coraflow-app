/**
 * The arithmetic and the sentences of the city ledger: the period maths at the 20th and the 21st, the gauge tone thresholds (in cents),
 * the legend and banner sentences, "days left", typed amounts, and the grouping of charges by day.
 */
import { currentPeriodMonth, periodBounds } from '@/features/opskit';
import { gaugeTone } from '@/ui';

import {
  WARN_AT,
  amountText,
  bannerOf,
  chargeCount,
  chargeLabel,
  dayHeading,
  daysLeftIn,
  gaugeLabel,
  groupByDay,
  isNearLimit,
  legendOf,
  outletName,
  parseAmount,
  periodCountLine,
  readLimit,
  spokenMoney,
  syncedLine,
  timeAndCheck,
  toCents,
  toneOf,
} from '../ledgerMath';
import type { LedgerTransaction } from '../types';

const at = (iso: string) => Date.parse(iso);
const LIMIT = { enabled: true, limit: 60 };

describe('the period at the 20th and the 21st', () => {
  it('keeps the 20th in the running period and moves the 21st to the next', () => {
    expect(currentPeriodMonth(at('2026-11-20T23:59:00+05:00'))).toBe('2026-11');
    expect(currentPeriodMonth(at('2026-11-21T00:00:00+05:00'))).toBe('2026-12');
    expect(periodBounds('2026-12')).toEqual({ start: '2026-11-21', end: '2026-12-20' });
  });

  it('crosses the year end', () => {
    expect(currentPeriodMonth(at('2026-12-21T09:00:00+05:00'))).toBe('2027-01');
    expect(periodBounds('2027-01')).toEqual({ start: '2026-12-21', end: '2027-01-20' });
  });

  it('counts the days left of the running period: day 2 of 30 leaves 28, the 20th leaves 0', () => {
    expect(daysLeftIn('2026-12', at('2026-11-22T09:40:00+05:00'))).toBe(28);
    expect(daysLeftIn('2026-12', at('2026-11-21T00:05:00+05:00'))).toBe(29);
    expect(daysLeftIn('2026-12', at('2026-12-19T12:00:00+05:00'))).toBe(1);
    expect(daysLeftIn('2026-12', at('2026-12-20T12:00:00+05:00'))).toBe(0);
  });

  it('has no days left for a closed or a not yet started period', () => {
    const now = at('2026-11-22T09:40:00+05:00');
    expect(daysLeftIn('2026-11', now)).toBeNull();
    expect(daysLeftIn('2027-01', now)).toBeNull();
  });
});

describe('the gauge tone', () => {
  it('is ok below 80 %, warn from 80 % and over from 100 %', () => {
    expect(toneOf(0)).toBe('ok');
    expect(toneOf(0.799)).toBe('ok');
    expect(toneOf(0.8)).toBe('warn');
    expect(toneOf(0.999)).toBe('warn');
    expect(toneOf(1)).toBe('over');
    expect(toneOf(1.25)).toBe('over');
    expect(WARN_AT).toBe(0.8);
  });

  it('is the same rule as the gauge of the design system', () => {
    for (const ratio of [0, 0.4, 0.79, 0.8, 0.85, 0.99, 1, 1.5]) expect(toneOf(ratio)).toBe(gaugeTone(ratio));
  });

  it('compares whole cents, so exactly 80 % is warn however the float is written', () => {
    expect(readLimit(48, LIMIT).tone).toBe('warn');
    expect(readLimit(47.99, LIMIT).tone).toBe('ok');
    // 4.8 / 6 is 0.7999999999999999 in floating point; in cents it is 480 / 600.
    expect(readLimit(4.8, { enabled: true, limit: 6 }).tone).toBe('warn');
    expect(readLimit(60, LIMIT).tone).toBe('over');
    expect(readLimit(59.99, LIMIT).tone).toBe('warn');
  });

  it('turns 51.20 of 60.00 into 85 % and warn', () => {
    const reading = readLimit(51.2, LIMIT);
    expect(reading).toMatchObject({ hasLimit: true, totalCents: 5120, limitCents: 6000, percent: 85, tone: 'warn', leftCents: 880, overCents: 0 });
  });

  it('never says 100 % before the limit is reached', () => {
    expect(readLimit(59.7, LIMIT).percent).toBe(99);
    expect(readLimit(60, LIMIT).percent).toBe(100);
  });

  it('never says 80 % while the gauge is still teal: 47.80 of 60.00 is 79 % and ok', () => {
    expect(readLimit(47.8, LIMIT)).toMatchObject({ percent: 79, tone: 'ok' });
    expect(legendOf(readLimit(47.8, LIMIT))?.left).toBe('79% of your $60.00 limit');
    expect(gaugeLabel(readLimit(47.8, LIMIT))).toBe('79 percent of your limit of 60 dollars used, 12 dollars 20 cents left');
    expect(readLimit(48, LIMIT)).toMatchObject({ percent: 80, tone: 'warn' });
  });

  it('rounds from the limit up: 51.20 of 45.00 is 114 %', () => {
    expect(readLimit(51.2, { enabled: true, limit: 45 })).toMatchObject({ percent: 114, tone: 'over' });
  });

  it('has no gauge without a limit: alerts off, or a limit of 0', () => {
    expect(readLimit(51.2, { enabled: false, limit: 60 }).hasLimit).toBe(false);
    expect(readLimit(51.2, { enabled: true, limit: 0 }).hasLimit).toBe(false);
    expect(readLimit(51.2, { enabled: false, limit: 0 })).toMatchObject({ ratio: 0, percent: 0, tone: 'ok', leftCents: 0, overCents: 0 });
  });

  it('turns cents without float noise', () => {
    expect(toCents(51.2)).toBe(5120);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(Number.NaN)).toBe(0);
  });
});

describe('the legend sentences', () => {
  it('reads "85% of your $60.00 limit" and "$8.80 left"', () => {
    expect(legendOf(readLimit(51.2, LIMIT))).toEqual({ left: '85% of your $60.00 limit', right: '$8.80 left' });
  });

  it('reads "114% of your $45.00 limit" and "$6.20 over" past the limit', () => {
    expect(legendOf(readLimit(51.2, { enabled: true, limit: 45 }))).toEqual({ left: '114% of your $45.00 limit', right: '$6.20 over' });
  });

  it('reads 0 % and everything left at the start', () => {
    expect(legendOf(readLimit(0, LIMIT))).toEqual({ left: '0% of your $60.00 limit', right: '$60.00 left' });
  });

  it('reads exactly at the limit as 100 % with $0.00 left', () => {
    expect(legendOf(readLimit(60, LIMIT))).toEqual({ left: '100% of your $60.00 limit', right: '$0.00 left' });
  });

  it('has no legend without a limit', () => {
    expect(legendOf(readLimit(51.2, { enabled: false, limit: 0 }))).toBeNull();
  });

  it('never says credit', () => {
    const words = [legendOf(readLimit(51.2, LIMIT)), bannerOf(readLimit(51.2, LIMIT), 28), bannerOf(readLimit(70, LIMIT), 28)];
    expect(JSON.stringify(words).toLowerCase()).not.toContain('credit');
  });
});

describe('the banner', () => {
  it('has none under 80 % and none without a limit', () => {
    expect(bannerOf(readLimit(10, LIMIT), 28)).toBeNull();
    expect(bannerOf(readLimit(10, { enabled: false, limit: 0 }), 28)).toBeNull();
  });

  it('says "Approaching your limit" with the days left from 80 %', () => {
    expect(bannerOf(readLimit(51.2, LIMIT), 28)).toEqual({
      tone: 'warn',
      title: 'Approaching your limit',
      message: "You've used 85%, with 28 days left in this period.",
    });
    expect(bannerOf(readLimit(51.2, LIMIT), 1)?.message).toBe("You've used 85%, with 1 day left in this period.");
    expect(bannerOf(readLimit(51.2, LIMIT), 0)?.message).toBe("You've used 85%, and today is the last day of this period.");
  });

  it('talks about a closed period in the past tense', () => {
    expect(bannerOf(readLimit(51.2, LIMIT), null)?.message).toBe('You used 85% of your limit in this period.');
  });

  it('says how far over from 100 %, in the danger tone', () => {
    expect(bannerOf(readLimit(51.2, { enabled: true, limit: 45 }), 28)).toEqual({
      tone: 'danger',
      title: 'Over your limit by $6.20',
      message: 'This is your own alert limit. Change it under Limit.',
    });
  });

  it('says "reached" rather than "over by $0.00" at exactly the limit', () => {
    expect(bannerOf(readLimit(60, LIMIT), 28)).toMatchObject({ tone: 'danger', title: "You've reached your limit" });
  });
});

describe('the words for a screen reader', () => {
  it('reads money aloud', () => {
    expect(spokenMoney(60)).toBe('60 dollars');
    expect(spokenMoney(1)).toBe('1 dollar');
    expect(spokenMoney(8.8)).toBe('8 dollars 80 cents');
    expect(spokenMoney(11.01)).toBe('11 dollars 1 cent');
    expect(spokenMoney(0.05)).toBe('5 cents');
    expect(spokenMoney(0)).toBe('0 dollars');
    expect(spokenMoney(-3.5)).toBe('minus 3 dollars 50 cents');
  });

  it('gives the gauge one label with the percent, the limit, what is left and the tone in words', () => {
    expect(gaugeLabel(readLimit(51.2, LIMIT))).toBe('85 percent of your limit of 60 dollars used, 8 dollars 80 cents left, near your limit');
    expect(gaugeLabel(readLimit(10, LIMIT))).toBe('16 percent of your limit of 60 dollars used, 50 dollars left');
    expect(gaugeLabel(readLimit(51.2, { enabled: true, limit: 45 }))).toBe('114 percent of your limit of 45 dollars used, 6 dollars 20 cents over your limit');
    expect(gaugeLabel(readLimit(1, { enabled: false, limit: 0 }))).toBe('');
  });

  it('reads a charge as one sentence', () => {
    const charge: LedgerTransaction = {
      id: 1,
      postedAt: '2026-11-22T09:15:00+05:00',
      outlet: 'Freedom Shop',
      checkNumber: '48302',
      amount: 11.3,
      items: ['Shampoo', 'Phone top-up card'],
    };
    expect(chargeLabel(charge)).toBe('Freedom Shop, 11 dollars 30 cents, Shampoo, Phone top-up card, 09:15, check 48302');
    expect(chargeLabel({ ...charge, items: [], checkNumber: null, postedAt: null, outlet: null })).toBe('Other outlet, 11 dollars 30 cents');
  });
});

describe('the "Near limit" rule', () => {
  it('marks a limit_ratio of 0.8 or more, and nothing else', () => {
    expect(isNearLimit(0.8)).toBe(true);
    expect(isNearLimit(0.92)).toBe(true);
    expect(isNearLimit(1.25)).toBe(true);
    expect(isNearLimit(0.79)).toBe(false);
    expect(isNearLimit(0)).toBe(false);
    expect(isNearLimit(null)).toBe(false);
    expect(isNearLimit(undefined)).toBe(false);
  });
});

describe('typed amounts', () => {
  it('reads digits with at most two decimals', () => {
    expect(parseAmount('60')).toEqual({ ok: true, value: 60 });
    expect(parseAmount('60.5')).toEqual({ ok: true, value: 60.5 });
    expect(parseAmount(' $45.00 ')).toEqual({ ok: true, value: 45 });
    expect(parseAmount('45,50')).toEqual({ ok: true, value: 45.5 });
    expect(parseAmount('1,200.25')).toEqual({ ok: true, value: 1200.25 });
    expect(parseAmount('.5')).toEqual({ ok: true, value: 0.5 });
  });

  it('refuses nothing, text, too many decimals and too large an amount, with a sentence', () => {
    expect(parseAmount('')).toEqual({ ok: false, message: 'Enter an amount.' });
    expect(parseAmount('abc')).toMatchObject({ ok: false, message: 'Use numbers only, like 60.00.' });
    expect(parseAmount('.')).toMatchObject({ ok: false });
    expect(parseAmount('12.345')).toEqual({ ok: false, message: 'Use at most two decimals.' });
    expect(parseAmount('100000000')).toEqual({ ok: false, message: 'That amount is too large.' });
  });

  it('wants a limit above 0 but allows a charge of 0', () => {
    expect(parseAmount('0')).toEqual({ ok: false, message: 'Enter an amount above $0.00.' });
    expect(parseAmount('0.00', { allowZero: true })).toEqual({ ok: true, value: 0 });
  });

  it('writes an amount for editing with two decimals', () => {
    expect(amountText(60)).toBe('60.00');
    expect(amountText(8.8)).toBe('8.80');
  });
});

describe('the charges by day', () => {
  const NOW = at('2026-11-22T09:40:00+05:00');
  const charge = (id: number, postedAt: string | null): LedgerTransaction => ({ id, postedAt, outlet: 'Freedom Shop', checkNumber: null, amount: 1, items: [] });

  it('heads a day "Today · Sun 22 Nov", "Yesterday · Sat 21 Nov" and "Fri 20 Nov"', () => {
    expect(dayHeading('2026-11-22T09:15:00+05:00', NOW)).toBe('Today · Sun 22 Nov');
    expect(dayHeading('2026-11-21T20:26:00+05:00', NOW)).toBe('Yesterday · Sat 21 Nov');
    expect(dayHeading('2026-11-20T18:05:00+05:00', NOW)).toBe('Fri 20 Nov');
    expect(dayHeading(null, NOW)).toBe('No date');
  });

  it('groups by Maldives day in the order the server sent them', () => {
    const groups = groupByDay(
      [charge(1, '2026-11-22T09:15:00+05:00'), charge(2, '2026-11-21T20:26:00+05:00'), charge(3, '2026-11-21T12:40:00+05:00'), charge(4, null)],
      NOW,
    );
    expect(groups.map((group) => group.heading)).toEqual(['Today · Sun 22 Nov', 'Yesterday · Sat 21 Nov', 'No date']);
    expect(groups.map((group) => group.transactions.map((item) => item.id))).toEqual([[1], [2, 3], [4]]);
  });

  it('puts 23:30 UTC on the Maldives next day', () => {
    // 19:30 UTC on the 21st is 00:30 on the 22nd in the Maldives.
    expect(dayHeading('2026-11-21T19:30:00Z', NOW)).toBe('Today · Sun 22 Nov');
  });

  it('writes the outlet, the time and the check number', () => {
    expect(outletName({ outlet: null })).toBe('Other outlet');
    expect(timeAndCheck({ postedAt: '2026-11-22T09:15:00+05:00', checkNumber: '48302' })).toBe('09:15 · Check 48302');
    expect(timeAndCheck({ postedAt: '2026-11-22T09:15:00+05:00', checkNumber: null })).toBe('09:15');
    expect(timeAndCheck({ postedAt: null, checkNumber: '48302' })).toBe('Check 48302');
    expect(timeAndCheck({ postedAt: null, checkNumber: null })).toBe('');
  });
});

describe('small sentences', () => {
  it('says when the agent last synced', () => {
    const now = at('2026-11-22T10:00:00+05:00');
    expect(syncedLine('2026-11-22T09:38:00+05:00', now)).toBe('Synced today 09:38');
    expect(syncedLine('2026-11-21T18:05:00+05:00', now)).toBe('Synced yesterday 18:05');
    expect(syncedLine('2026-11-18T09:38:00+05:00', now)).toBe('Synced 18 Nov, 09:38');
    expect(syncedLine(null, now)).toBe('');
  });

  it('counts charges', () => {
    expect(chargeCount(1)).toBe('1 charge');
    expect(chargeCount(9)).toBe('9 charges');
    expect(periodCountLine(3)).toBe('3 this period');
  });
});
