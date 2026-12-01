/**
 * The mappers of the service charge (acceptance 7: "mappers"). Every answer the portal sends is read through a schema before a screen
 * sees it, in the shapes of docs/coraflow-native/api-v1/service-charge.md. Nobody here is real: people are TEST0101 style.
 */
import { z } from 'zod';

import {
  AMOUNT_MAX,
  MESSAGE_AMOUNT_DECIMALS,
  MESSAGE_AMOUNT_NUMBER,
  MESSAGE_AMOUNT_REQUIRED,
  MESSAGE_AMOUNT_TOO_LARGE,
  MESSAGE_MONTH,
  MESSAGE_NOTES_TOO_LONG,
  NOTES_MAX,
  currentChargeSchema,
  managedMonthSchema,
  monthFormSchema,
  monthSchema,
  parseCurrentCharge,
  parseManageMeta,
  parseManageRows,
  parseSaveAnswer,
  parseServiceCharge,
  personSchema,
  saveAnswerSchema,
  saveMonthBody,
  serviceChargeSchema,
  type Month,
} from '../schemas';

const ADMIN = { id: 9101, staff_id: 'TEST0101', name: 'Test Admin', avatar_url: '', department: 'Test Operations' };
const HOD = { id: 9102, staff_id: 'TEST0102', name: 'Test Hod', avatar_url: '', department: null };

/** A month as `ServiceChargeResource::from` writes it. */
const monthJson = (changes: Record<string, unknown> = {}) => ({
  id: 100,
  month: '2026-11',
  month_name: 'November 2026',
  amount: 1500.5,
  currency: 'USD',
  notes: 'Paid with the November salary',
  ...changes,
});

/** The manage shape (`ServiceChargeResource::manage`). */
const manageJson = (changes: Record<string, unknown> = {}) => ({
  ...monthJson(),
  created_by: ADMIN,
  updated_by: HOD,
  created_at: '2026-11-01T09:00:00+05:00',
  updated_at: '2026-11-12T14:30:00+05:00',
  ...changes,
});

const fails = (schema: z.ZodType, value: unknown) => expect(schema.safeParse(value).success).toBe(false);

describe('one month', () => {
  it('is read as the server writes it', () => {
    expect(monthSchema.parse(monthJson())).toEqual({
      id: 100,
      month: '2026-11',
      month_name: 'November 2026',
      amount: 1500.5,
      currency: 'USD',
      notes: 'Paid with the November salary',
    });
  });

  it('reads a blank note as no note', () => {
    expect(monthSchema.parse(monthJson({ notes: null })).notes).toBeNull();
    expect(monthSchema.parse(monthJson({ notes: '' })).notes).toBeNull();
    expect(monthSchema.parse(monthJson({ notes: '   ' })).notes).toBeNull();
  });

  it('keeps the currency the row was saved in, and falls back to USD when the server sends none', () => {
    expect(monthSchema.parse(monthJson({ currency: 'MVR' })).currency).toBe('MVR');
    expect(monthSchema.parse(monthJson({ currency: null })).currency).toBe('USD');
    expect(monthSchema.parse(monthJson({ currency: '  ' })).currency).toBe('USD');
  });

  it('writes the month name itself when the server leaves it out', () => {
    expect(monthSchema.parse(monthJson({ month_name: null })).month_name).toBe('November 2026');
    expect(monthSchema.parse(monthJson({ month: '2027-01', month_name: '' })).month_name).toBe('January 2027');
  });

  it('rounds an amount to cents, and reads one the server sent as decimal text', () => {
    expect(monthSchema.parse(monthJson({ amount: 1500.506 })).amount).toBe(1500.51);
    expect(monthSchema.parse(monthJson({ amount: 1500.504 })).amount).toBe(1500.5);
    expect(monthSchema.parse(monthJson({ amount: '1500.50' })).amount).toBe(1500.5);
    expect(monthSchema.parse(monthJson({ amount: 0 })).amount).toBe(0);
  });

  it('refuses a month that is not the contract, so a screen never shows a wrong amount', () => {
    fails(monthSchema, monthJson({ id: undefined }));
    fails(monthSchema, monthJson({ id: 'abc' }));
    fails(monthSchema, monthJson({ month: '2026-13' }));
    fails(monthSchema, monthJson({ month: '2026-1' }));
    fails(monthSchema, monthJson({ month: '2026-11-01' }));
    fails(monthSchema, monthJson({ amount: undefined }));
    fails(monthSchema, monthJson({ amount: null }));
    fails(monthSchema, monthJson({ amount: 'fifteen' }));
    fails(monthSchema, monthJson({ amount: -1 }));
    fails(monthSchema, monthJson({ amount: AMOUNT_MAX + 1 }));
    fails(monthSchema, monthJson({ amount: Number.NaN }));
    fails(monthSchema, null);
  });
});

describe('GET /service-charge', () => {
  it('reads the last six months, the latest, this month and the manage rule', () => {
    const november = monthJson();
    const october = monthJson({ id: 99, month: '2026-10', month_name: 'October 2026', amount: 1490, notes: null });

    expect(parseServiceCharge({ current_month: november, latest: november, months: [november, october], can_manage: true })).toEqual({
      current_month: monthSchema.parse(november),
      latest: monthSchema.parse(november),
      months: [monthSchema.parse(november), monthSchema.parse(october)],
      can_manage: true,
    });
  });

  it('reads "nothing published": no latest, no current month, an empty list', () => {
    expect(parseServiceCharge({ current_month: null, latest: null, months: [], can_manage: false })).toEqual({
      current_month: null,
      latest: null,
      months: [],
      can_manage: false,
    });
  });

  it('reads a month ahead as the latest, with this month still not published', () => {
    const december = monthJson({ month: '2026-12', month_name: 'December 2026' });
    const answer = parseServiceCharge({ current_month: null, latest: december, months: [december], can_manage: false });
    expect(answer.latest?.month).toBe('2026-12');
    expect(answer.current_month).toBeNull();
  });

  it('reads a missing list and a missing flag as empty and false', () => {
    const answer = parseServiceCharge({ current_month: null, latest: null });
    expect(answer.months).toEqual([]);
    expect(answer.can_manage).toBe(false);
  });

  it('refuses an answer that is not the contract (a screen then shows the error state, not a guess)', () => {
    fails(serviceChargeSchema, null);
    fails(serviceChargeSchema, {});
    fails(serviceChargeSchema, { current_month: null, latest: null, months: 'none', can_manage: false });
    fails(serviceChargeSchema, { current_month: null, latest: null, months: [monthJson(), { id: 99 }], can_manage: false });
    fails(serviceChargeSchema, { current_month: null, latest: monthJson({ amount: 'lots' }), months: [], can_manage: false });
  });
});

describe('GET /service-charge/current (the first paint)', () => {
  it('reads the newest month', () => {
    expect(parseCurrentCharge({ has_data: true, month: '2026-11', month_name: 'November 2026', amount: 1500.5, currency: 'USD' })).toEqual({
      has_data: true,
      month: '2026-11',
      month_name: 'November 2026',
      amount: 1500.5,
      currency: 'USD',
    });
  });

  it('reads nothing recorded as one fact, so the hero cannot paint an amount from it', () => {
    expect(parseCurrentCharge({ has_data: false, month: null, month_name: null, amount: null, currency: null })).toEqual({ has_data: false });
  });

  it('writes the month name and the currency itself when the server leaves them out', () => {
    expect(parseCurrentCharge({ has_data: true, month: '2026-12', amount: 1600 })).toEqual({
      has_data: true,
      month: '2026-12',
      month_name: 'December 2026',
      amount: 1600,
      currency: 'USD',
    });
  });

  it('refuses "has data" without a month or an amount, and an unreadable amount', () => {
    fails(currentChargeSchema, { has_data: true, month: null, month_name: null, amount: null, currency: null });
    fails(currentChargeSchema, { has_data: true, month: '2026-11', amount: null });
    fails(currentChargeSchema, { has_data: true, month: 'November', amount: 1500 });
    fails(currentChargeSchema, { has_data: true, month: '2026-11', amount: 'soon' });
    fails(currentChargeSchema, null);
  });
});

describe('a person', () => {
  it('is read with exactly the five keys of PersonRef; anything else in the answer never reaches a screen', () => {
    const person = personSchema.parse({ ...ADMIN, email: 'private.address@example.test', phone: '0000000' });
    expect(person).toEqual(ADMIN);
    expect(Object.keys(person).sort()).toEqual(['avatar_url', 'department', 'id', 'name', 'staff_id']);
  });

  it('refuses a person without an id', () => {
    fails(personSchema, { ...ADMIN, id: null });
    fails(personSchema, { ...ADMIN, id: 0 });
  });

  it('reads a blank name or staff code as empty text, as the other modules read a person', () => {
    expect(personSchema.parse({ ...ADMIN, name: '', staff_id: undefined })).toEqual({ ...ADMIN, name: '', staff_id: '' });
  });
});

describe('the manage page (GET /admin/service-charge)', () => {
  it('reads who created and who last updated each month, and when', () => {
    const [row] = parseManageRows([manageJson()]);
    expect(row.created_by).toEqual(ADMIN);
    expect(row.updated_by).toEqual(HOD);
    expect(row.created_at).toBe('2026-11-01T09:00:00+05:00');
    expect(row.updated_at).toBe('2026-11-12T14:30:00+05:00');
  });

  it('reads nobody recorded, or a person who left, as null', () => {
    const rows = parseManageRows([manageJson({ created_by: null, updated_by: null }), manageJson({ id: 99, created_by: undefined })]);
    expect(rows[0].created_by).toBeNull();
    expect(rows[0].updated_by).toBeNull();
    expect(rows[1].created_by).toBeNull();
    expect(rows[1].updated_by).toEqual(HOD);
  });

  it('reads a month with no times as null times', () => {
    expect(parseManageRows([manageJson({ created_at: null, updated_at: undefined })])[0].created_at).toBeNull();
  });

  it('reads a month whose maker has a blank name or staff code: one such month must not fail the page', () => {
    const blank = { ...ADMIN, name: '' };
    const [row] = parseManageRows([manageJson({ created_by: blank, updated_by: { ...HOD, staff_id: null } })]);
    expect(row.created_by).toEqual(blank);
    expect(row.updated_by).toEqual({ ...HOD, staff_id: '' });
  });

  it('reads a person whose shape is not a person as nobody, in the list and in the answer of a save', () => {
    const odd = { created_by: 'TEST0101', updated_by: { id: 'two', name: 'Test Hod' } };
    const [row] = parseManageRows([manageJson(odd)]);
    expect(row).toMatchObject({ id: 100, month: '2026-11', created_by: null, updated_by: null });
    // A save that went through must not look failed because of who made the month.
    expect(parseSaveAnswer({ charge: manageJson({ created_by: { id: null }, updated_by: 'TEST0102' }), created: true })).toMatchObject({
      created: true,
      charge: { created_by: null, updated_by: null },
    });
  });

  it('still refuses a row that is not a month', () => {
    fails(z.array(managedMonthSchema), [manageJson(), { id: 98, month: '2026-10' }]);
  });

  it('reads the paging: the page, its fixed size and how many months there are', () => {
    expect(parseManageMeta({ page: 2, per_page: 12, total: 14 })).toEqual({ page: 2, per_page: 12, total: 14 });
    expect(parseManageMeta({ page: 9, per_page: 12, total: 14 })).toEqual({ page: 9, per_page: 12, total: 14 });
  });

  it('refuses paging that is not the contract', () => {
    expect(() => parseManageMeta(undefined)).toThrow();
    expect(() => parseManageMeta({ page: 0, per_page: 12, total: 14 })).toThrow();
    expect(() => parseManageMeta({ page: 1.5, per_page: 12, total: 14 })).toThrow();
    expect(() => parseManageMeta({ page: 1, per_page: 0, total: -1 })).toThrow();
  });
});

describe('the answer of a save', () => {
  it('reads the month as it is now, and whether it was new', () => {
    expect(parseSaveAnswer({ charge: manageJson(), created: true })).toEqual({ charge: parseManageRows([manageJson()])[0], created: true });
    expect(parseSaveAnswer({ charge: manageJson(), created: false }).created).toBe(false);
  });

  it('refuses an answer without the saved month: the screen then reads the list again instead of trusting it', () => {
    fails(saveAnswerSchema, { created: true });
    fails(saveAnswerSchema, { charge: null, created: true });
    fails(saveAnswerSchema, undefined);
  });
});

describe('the month form', () => {
  const good = { month: '2026-12', amount: '1550.25', notes: 'Paid before the holidays' };

  it('takes a month, an amount typed as text and notes', () => {
    expect(monthFormSchema.safeParse(good).success).toBe(true);
    expect(monthFormSchema.safeParse({ month: '2026-12', amount: '1500', notes: '' }).success).toBe(true);
    expect(monthFormSchema.safeParse({ month: '2026-12', amount: '0', notes: ' '.repeat(10) }).success).toBe(true);
    expect(monthFormSchema.safeParse({ month: '2026-12', amount: '.5', notes: '' }).success).toBe(true);
    expect(monthFormSchema.safeParse({ month: '2026-12', amount: String(AMOUNT_MAX), notes: '' }).success).toBe(true);
  });

  it('refuses a month that is not YYYY-MM with a real month', () => {
    for (const month of ['', '2026-13', '2026-1', '2026', '2026-11-01', 'November 2026']) {
      const result = monthFormSchema.safeParse({ ...good, month });
      expect(result.success).toBe(false);
      if (!result.success) expect(result.error.issues[0].message).toBe(MESSAGE_MONTH);
    }
  });

  it('names what is wrong with the amount', () => {
    const messageOf = (amount: string) => {
      const result = monthFormSchema.safeParse({ ...good, amount });
      expect(result.success).toBe(false);
      if (result.success) return '';
      return result.error.issues[0].message;
    };
    expect(messageOf('')).toBe(MESSAGE_AMOUNT_REQUIRED);
    expect(messageOf('   ')).toBe(MESSAGE_AMOUNT_REQUIRED);
    expect(messageOf('fifteen')).toBe(MESSAGE_AMOUNT_NUMBER);
    expect(messageOf('1,500.50')).toBe(MESSAGE_AMOUNT_NUMBER);
    expect(messageOf('-5')).toBe(MESSAGE_AMOUNT_NUMBER);
    expect(messageOf('1500.')).toBe(MESSAGE_AMOUNT_NUMBER);
    expect(messageOf('1500.255')).toBe(MESSAGE_AMOUNT_DECIMALS);
    expect(messageOf('1234567890')).toBe(MESSAGE_AMOUNT_TOO_LARGE);
  });

  it('keeps the notes to 500 characters, the most the server takes', () => {
    expect(NOTES_MAX).toBe(500);
    expect(monthFormSchema.safeParse({ ...good, notes: 'n'.repeat(500) }).success).toBe(true);
    const result = monthFormSchema.safeParse({ ...good, notes: 'n'.repeat(501) });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].message).toBe(MESSAGE_NOTES_TOO_LONG);
  });
});

describe('the body of a save (POST /admin/service-charge)', () => {
  it('sends the month, the amount as a number in cents and the notes trimmed', () => {
    expect(saveMonthBody({ month: '2026-12', amount: ' 1550.25 ', notes: '  Paid before the holidays  ' })).toEqual({
      month: '2026-12',
      amount: 1550.25,
      notes: 'Paid before the holidays',
    });
    expect(saveMonthBody({ month: '2026-12', amount: '.5', notes: '' }).amount).toBe(0.5);
  });

  it('always sends the notes, and an empty text when they were cleared: that is how the website clears them', () => {
    expect(saveMonthBody({ month: '2026-12', amount: '1500', notes: '   ' })).toEqual({ month: '2026-12', amount: 1500, notes: '' });
  });

  it('sends the amount as it was typed: the phone never decides whether it changed', () => {
    const same: Month = monthSchema.parse(monthJson());
    expect(saveMonthBody({ month: same.month, amount: String(same.amount), notes: 'Only the note is new' })).toEqual({
      month: '2026-11',
      amount: 1500.5,
      notes: 'Only the note is new',
    });
  });
});
