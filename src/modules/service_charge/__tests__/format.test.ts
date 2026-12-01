/**
 * The sentences of the service charge screens that depend on the data: what goes before the digits of an amount, what a screen
 * reader says for the hero, who created and last updated a month, and the paging.
 */
import { amountPrefix, amountSpoken, heroLabel, heroOf, monthRowLabel, pageCountOf, pageLabel, totalLabel, whoLine } from '../format';
import type { CurrentCharge, ManagedMonth, Month, ServiceCharge } from '../schemas';
import { PEOPLE, seedMonths } from '../testing/portal';

/** The manage shape of a row, as the mapper gives it. */
function managed(changes: Partial<ManagedMonth> = {}): ManagedMonth {
  const [november] = seedMonths();
  return {
    id: november.id,
    month: november.month,
    month_name: 'November 2026',
    amount: november.amount,
    currency: november.currency,
    notes: november.notes,
    created_by: { ...PEOPLE.admin },
    updated_by: { ...PEOPLE.hod },
    created_at: '2026-11-01T09:00:00+05:00',
    updated_at: '2026-11-20T14:30:00+05:00',
    ...changes,
  };
}

describe('the prefix of the amount field', () => {
  it('is the symbol or code that money() puts before the number, so the field and the amounts agree', () => {
    expect(amountPrefix('USD')).toBe('$');
    expect(amountPrefix('usd')).toBe('$');
    expect(amountPrefix('EUR')).toBe('€');
    expect(amountPrefix('MVR')).toBe('MVR');
    expect(amountPrefix('')).toBe('');
    expect(amountPrefix('mvr ')).toBe('MVR');
  });
});

describe('the hero amount for a screen reader', () => {
  const month: Pick<Month, 'month_name' | 'amount' | 'currency'> = { month_name: 'November 2026', amount: 1500.5, currency: 'USD' };

  it('says what the number is, for which month, and the amount as money writes it', () => {
    expect(amountSpoken(month)).toBe('Service charge for November 2026, $1,500.50');
  });
});

describe('who created and last updated a month', () => {
  it('names both people when they differ', () => {
    expect(whoLine(managed())).toBe('Added by Test Manager One · updated by Test Manager Two, 20 Nov 2026');
  });

  it('names the one person once when they did both', () => {
    expect(whoLine(managed({ updated_by: { ...PEOPLE.admin } }))).toBe('Added and updated by Test Manager One, 20 Nov 2026');
  });

  it('names who is still known when the other has gone', () => {
    expect(whoLine(managed({ created_by: null }))).toBe('Updated by Test Manager Two, 20 Nov 2026');
    expect(whoLine(managed({ updated_by: null }))).toBe('Added by Test Manager One');
    expect(whoLine(managed({ updated_by: null, created_at: null }))).toBe('Added by Test Manager One');
  });

  it('says nothing when nobody is recorded', () => {
    expect(whoLine(managed({ created_by: null, updated_by: null }))).toBeNull();
  });

  it('leaves out a person whose name is blank, and still names the other', () => {
    expect(whoLine(managed({ created_by: { ...PEOPLE.admin, name: ' ' } }))).toBe('Updated by Test Manager Two, 20 Nov 2026');
    expect(whoLine(managed({ created_by: { ...PEOPLE.admin, name: '' }, updated_by: { ...PEOPLE.hod, name: '' } }))).toBeNull();
  });

  it('leaves the time out when the server did not send one', () => {
    expect(whoLine(managed({ updated_at: null }))).toBe('Added by Test Manager One · updated by Test Manager Two');
  });

  it('always writes the year, also for a date of this year: it is a record', () => {
    const recent = managed({ updated_at: '2026-11-30T08:00:00+05:00' });
    expect(whoLine(recent)).toBe('Added by Test Manager One · updated by Test Manager Two, 30 Nov 2026');
  });
});

describe('the paging of the manage list', () => {
  it('counts the pages from the total and the fixed size, and never fewer than one page', () => {
    expect(pageCountOf(0, 12)).toBe(1);
    expect(pageCountOf(12, 12)).toBe(1);
    expect(pageCountOf(13, 12)).toBe(2);
    expect(pageCountOf(26, 12)).toBe(3);
  });

  it('says the page in words', () => {
    expect(pageLabel(1, 3)).toBe('Page 1 of 3');
    expect(pageLabel(3, 3)).toBe('Page 3 of 3');
    expect(pageLabel(1, 1)).toBe('Page 1 of 1');
  });

  it('says how many months there are', () => {
    expect(totalLabel(0)).toBe('No months');
    expect(totalLabel(1)).toBe('1 month');
    expect(totalLabel(26)).toBe('26 months');
  });
});

describe('what the hero shows', () => {
  const november: Month = {
    id: 100,
    month: '2026-11',
    month_name: 'November 2026',
    amount: 1500.5,
    currency: 'USD',
    notes: 'Paid with the November salary',
  };
  const summaryWith = (changes: Partial<ServiceCharge> = {}): ServiceCharge => ({
    current_month: november,
    latest: november,
    months: [november],
    can_manage: false,
    ...changes,
  });
  const painted: CurrentCharge = { has_data: true, month: '2026-11', month_name: 'November 2026', amount: 1500.5, currency: 'USD' };

  it('is unknown while neither answer is in', () => {
    expect(heroOf(undefined, undefined)).toBeUndefined();
  });

  it('comes from the first paint while the list is on its way, without notes', () => {
    expect(heroOf(undefined, painted)).toEqual({ month: '2026-11', month_name: 'November 2026', amount: 1500.5, currency: 'USD', notes: null });
  });

  it('is not painted from a first paint that says nothing is recorded: only the list says that', () => {
    expect(heroOf(undefined, { has_data: false })).toBeUndefined();
  });

  it('comes from the list once the list is in, with its notes', () => {
    expect(heroOf(summaryWith(), painted)).toEqual(november);
  });

  it('is nothing published when the list says so, whatever the first paint said', () => {
    expect(heroOf(summaryWith({ current_month: null, latest: null, months: [] }), painted)).toBeNull();
  });

  it('falls back to the first of the months when the list names no latest one', () => {
    expect(heroOf(summaryWith({ latest: null }), undefined)).toEqual(november);
    expect(heroOf(summaryWith({ latest: null, months: [] }), undefined)).toBeNull();
  });

  it('is read as one sentence with the notes, or without them', () => {
    expect(heroLabel(november)).toBe('Service charge for November 2026, $1,500.50. Paid with the November salary');
    expect(heroLabel({ ...november, notes: null })).toBe('Service charge for November 2026, $1,500.50');
  });
});

describe('the label of a month row', () => {
  it('says the current month first, then the month, the amount and the notes', () => {
    const november: Month = { id: 100, month: '2026-11', month_name: 'November 2026', amount: 1500.5, currency: 'USD', notes: 'Paid with the November salary' };
    expect(monthRowLabel(november, true)).toBe('Current month. November 2026, $1,500.50. Paid with the November salary');
    expect(monthRowLabel({ ...november, notes: null }, false)).toBe('November 2026, $1,500.50');
  });
});

