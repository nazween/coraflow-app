/**
 * The answers of the admin side as the app reads them (acceptance 5): the settings, the report and the access list in the shape
 * the website sends them, and the form schemas that refuse with the website's own sentences.
 */
import {
  LIMIT_MAX,
  LIMIT_MIN,
  areaFormSchema,
  isValidClock,
  isLimitText,
  limitsFormSchema,
  outletFormSchema,
  parseAccess,
  parseReport,
  parseSettings,
  parseClockList,
  rosterFormSchema,
  timesFormSchema,
  unitFormSchema,
  type LimitField,
} from '../schemas';
import { CHECK_ITEMS, FORM_TIMES, LIMITS, PEOPLE, ROSTER, SERVICE_TIMES, SETTINGS_OUTLETS, SETTINGS_UNITS, copySettings, rawReport } from '../testing/portal';

const messageOf = (result: { success: boolean; error?: { issues: { message: string }[] } }): string | undefined =>
  result.success ? undefined : result.error?.issues[0]?.message;

describe('parseSettings', () => {
  it("reads the website's answer: 0 and 1 as ticks, an empty list as an empty map, numbers as numbers", () => {
    const settings = parseSettings(copySettings());
    expect(settings).not.toBeNull();
    if (!settings) return;
    expect(settings.outlets).toEqual(SETTINGS_OUTLETS);
    expect(settings.units).toEqual(SETTINGS_UNITS);
    expect(settings.check_items[0]).toStrictEqual({ id: 21, outlet_id: 2, name: 'Test prep table', frequency: 'D', sort_order: 0, is_active: true });
    expect(settings.check_items[2].is_active).toBe(false);
    expect(settings.staff).toStrictEqual(ROSTER.map((member) => ({ id: member.id, outlet_id: member.outlet_id, name: member.name, is_active: member.is_active === 1 })));
    expect(settings.limits).toEqual(LIMITS);
    expect(settings.service_times).toEqual(SERVICE_TIMES);
    expect(settings.form_times).toEqual(FORM_TIMES);
  });

  it("reads PHP's empty list where a map belongs as an empty map", () => {
    const settings = parseSettings({ ...copySettings(), form_times: [] });
    expect(settings?.form_times).toEqual({});
  });

  it('is null for an answer that is not the settings', () => {
    expect(parseSettings(null)).toBeNull();
    expect(parseSettings({})).toBeNull();
    expect(parseSettings([])).toBeNull();
    expect(parseSettings({ outlets: 'none' })).toBeNull();
  });

  it('leaves out a row it cannot make sense of and keeps the rest', () => {
    const settings = parseSettings({
      ...copySettings(),
      units: [{ id: 7, outlet_id: 2, name: 'Test Chiller 1', type: 'chiller', has_display: true, check_times: [], is_active: true }, { name: 'No id' }],
    });
    expect(settings?.units).toHaveLength(1);
    expect(settings?.outlets).toHaveLength(2);
  });

  it('does not fail when a cleaning area or a team member row has no id at all', () => {
    const settings = parseSettings({ ...copySettings(), check_items: [...CHECK_ITEMS, { outlet_id: 2, name: 'Broken row' }] });
    expect(settings?.check_items).toHaveLength(4);
  });
});

describe('parseReport', () => {
  it('reads the month report as the website sends it', () => {
    const report = parseReport({ report: rawReport() });
    expect(report).not.toBeNull();
    if (!report) return;
    expect(report.per).toHaveLength(3);
    expect(report.per[0]).toStrictEqual({
      key: 'temp_log:u7',
      title: 'Test Chiller 1',
      subtitle: 'Temperature',
      ref: 'FSMS_REC_08.B',
      form: 'temp_log',
      expected: 20,
      done: 18,
      missed: 2,
      deviations: 1,
      late: 1,
      as_needed: false,
    });
    expect(report.missed).toHaveLength(2);
    expect(report.deviations[0].corrective).toBe('Moved the food to another chiller.');
    expect(report.people[1]).toStrictEqual({ id: 9005, name: 'Test Steward', entries: 5, late: 0, deviations: 0 });
    expect(report.totals).toStrictEqual({
      expected: 47,
      done: 45,
      missed: 2,
      deviations: 1,
      late: 3,
      done_on_schedule: 45,
      completion: 95.7,
      entries: 45,
      records: 10,
      verified: 6,
    });
  });

  it('keeps a null completion (nothing was expected) and an empty month', () => {
    const empty = parseReport({ report: { ...rawReport(), per: [], missed: [], deviations: [], people: [], totals: { completion: null } } });
    expect(empty?.totals.completion).toBeNull();
    expect(empty?.per).toEqual([]);
    expect(empty?.people).toEqual([]);
  });

  it('is null for an answer that is not a report', () => {
    expect(parseReport(null)).toBeNull();
    expect(parseReport({})).toBeNull();
    expect(parseReport({ per: [] })).toBeNull();
  });
});

describe('parseAccess', () => {
  it('reads every person with the forms they fill in, the outlets they work in and whether they verify', () => {
    const people = parseAccess({ people: PEOPLE });
    expect(people).toHaveLength(4);
    expect(people?.[2]).toStrictEqual({
      id: 7003,
      name: 'Test Cook',
      employee_no: 'TEST0003',
      department: 'Test Kitchen',
      position: 'Test cook',
      status: 'Active',
      portal_admin: false,
      has_access: true,
      fsms_role: 'user',
      can_verify: false,
      forms: ['cooking', 'thawing'],
      outlets: [2, 3],
    });
    expect(people?.[3].has_access).toBe(false);
    expect(people?.[3].fsms_role).toBeNull();
  });

  it('leaves out a person the answer gives no id and keeps the rest', () => {
    const people = parseAccess({ people: [...PEOPLE, { name: 'Test Nobody' }] });
    expect(people).toHaveLength(4);
  });

  it('is null for an answer that is not the list', () => {
    expect(parseAccess(null)).toBeNull();
    expect(parseAccess([])).toBeNull();
    expect(parseAccess({ people: {} })).toBeNull();
  });
});

describe('the clock and the limit rules of the server', () => {
  it('accepts a time of day written the way the server does', () => {
    expect(isValidClock('06:00')).toBe(true);
    expect(isValidClock('00:00')).toBe(true);
    expect(isValidClock('23:59')).toBe(true);
    expect(isValidClock('24:00')).toBe(false);
    expect(isValidClock('6:00')).toBe(false);
    expect(isValidClock('06:60')).toBe(false);
    expect(isValidClock('06:00:00')).toBe(false);
    expect(isValidClock('')).toBe(false);
  });

  it('splits check times on commas and spaces, as the website does', () => {
    expect(parseClockList('06:00, 14:00 22:00,,')).toEqual(['06:00', '14:00', '22:00']);
    expect(parseClockList('')).toEqual([]);
    expect(parseClockList('  10:00 ,')).toEqual(['10:00']);
  });

  it(`takes a limit from ${LIMIT_MIN} to ${LIMIT_MAX}, written as a number`, () => {
    expect(isLimitText('-60')).toBe(true);
    expect(isLimitText('1000')).toBe(true);
    expect(isLimitText('0.1')).toBe(true);
    expect(isLimitText('-59.95')).toBe(true);
    expect(isLimitText('-61')).toBe(false);
    expect(isLimitText('1001')).toBe(false);
    expect(isLimitText('')).toBe(false);
    expect(isLimitText('warm')).toBe(false);
  });
});

describe('the form schemas refuse with the sentences of the server', () => {
  const outlet = { outlet_id: 2, name: 'Test Chiller 2', type: 'chiller', display: true, times: '', active: true };

  it('outlet: the name', () => {
    expect(outletFormSchema.safeParse({ name: 'Test Grill', order: '2' }).success).toBe(true);
    expect(outletFormSchema.safeParse({ name: 'Test Grill', order: '' }).success).toBe(true);
    expect(messageOf(outletFormSchema.safeParse({ name: '   ', order: '1' }))).toBe('Outlet name is required');
    expect(messageOf(outletFormSchema.safeParse({ name: 'Test Grill', order: 'second' }))).toBe('Order must be a whole number');
  });

  it('equipment: the name, the kind, the outlet and the check times', () => {
    expect(unitFormSchema.safeParse(outlet).success).toBe(true);
    expect(unitFormSchema.safeParse({ ...outlet, times: '06:00, 14:00' }).success).toBe(true);
    expect(messageOf(unitFormSchema.safeParse({ ...outlet, name: '' }))).toBe('Equipment name is required');
    expect(messageOf(unitFormSchema.safeParse({ ...outlet, type: '' }))).toBe('Choose the kind of equipment');
    expect(messageOf(unitFormSchema.safeParse({ ...outlet, outlet_id: 0 }))).toBe('Choose an outlet');
    expect(messageOf(unitFormSchema.safeParse({ ...outlet, times: '06:00, 25:00' }))).toBe('25:00 is not a time like 06:00');
  });

  it('cleaning area and team member: the name, the outlet and the frequency', () => {
    expect(areaFormSchema.safeParse({ outlet_id: 2, name: 'Test sink', frequency: 'W' }).success).toBe(true);
    expect(messageOf(areaFormSchema.safeParse({ outlet_id: 2, name: '', frequency: 'W' }))).toBe('Area name is required');
    expect(messageOf(areaFormSchema.safeParse({ outlet_id: 2, name: 'Test sink', frequency: '' }))).toBe('Choose daily, weekly or monthly');
    expect(messageOf(areaFormSchema.safeParse({ outlet_id: 0, name: 'Test sink', frequency: 'D' }))).toBe('Choose an outlet');
    expect(messageOf(rosterFormSchema.safeParse({ outlet_id: 2, name: ' ' }))).toBe('Name is required');
  });

  it('limits: each one a number from -60 to 1000, named as the server names it', () => {
    const rows: LimitField[] = [
      { field: 'chiller:target', group: 'chiller', key: 'target', label: 'Target', unit: '°C', value: 4, defaultValue: 5 },
      { field: 'thawing:use_days', group: 'thawing', key: 'use_days', label: 'Use days', unit: 'days', value: 3, defaultValue: 3 },
    ];
    const schema = limitsFormSchema(rows);
    expect(schema.safeParse({ 'chiller:target': '3', 'thawing:use_days': '3' }).success).toBe(true);
    expect(schema.safeParse({ 'chiller:target': '-18', 'thawing:use_days': '3.5' }).success).toBe(true);
    expect(messageOf(schema.safeParse({ 'chiller:target': '', 'thawing:use_days': '3' }))).toBe('chiller / target must be a number');
    expect(messageOf(schema.safeParse({ 'chiller:target': '4', 'thawing:use_days': '2000' }))).toBe('thawing / use_days must be a number');
  });

  it('times: each service start a time, each record form at least one time', () => {
    const schema = timesFormSchema(
      [
        { key: 'breakfast', label: 'Breakfast' },
        { key: 'lunch', label: 'Lunch' },
        { key: 'dinner', label: 'Dinner' },
      ],
      [
        { key: 'temp_log', label: 'Chiller / freezer temperature' },
        { key: 'dishwasher_temp', label: 'Dishwasher temperature' },
      ],
    );
    const good = { breakfast: '06:30', lunch: '12:00', dinner: '18:30', temp_log: '06:00, 14:00, 22:00', dishwasher_temp: '10:00 15:00' };
    expect(schema.safeParse(good).success).toBe(true);
    expect(messageOf(schema.safeParse({ ...good, dinner: '' }))).toBe('Dinner start must be a time like 06:30');
    expect(messageOf(schema.safeParse({ ...good, dinner: '6 pm' }))).toBe('Dinner start must be a time like 06:30');
    expect(messageOf(schema.safeParse({ ...good, dishwasher_temp: '' }))).toBe('Dishwasher temperature: give at least one time');
    expect(messageOf(schema.safeParse({ ...good, dishwasher_temp: '10:00, nine' }))).toBe('nine is not a time like 06:00');
  });
});
