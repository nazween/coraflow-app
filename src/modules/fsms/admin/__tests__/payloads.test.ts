/**
 * The bodies the settings screens send (acceptance 2 and 5): the shape the website sends, and a section that was not touched saved
 * exactly as it was loaded.
 */
import { parseSettings } from '../schemas';
import {
  accessBody,
  accessDraftOf,
  accessSummary,
  checkItemBody,
  limitValue,
  limitsPayload,
  mergeLoaded,
  newAreaBody,
  newOutletItem,
  newRosterBody,
  newUnitItem,
  outletItem,
  reorderBodies,
  replaceOutletRows,
  rosterBody,
  timesPayload,
  unitItem,
} from '../payloads';
import { CHECK_ITEMS, LIMITS, LIMIT_DEFAULTS, copySettings, parsePeople } from '../testing/portal';

const loaded = () => parseSettings(copySettings());

describe('a settings round trip: load, change a limit, save', () => {
  it('sends every group and every key back, changed only where the admin changed one', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    const before = JSON.stringify(settings.limits);

    const edited = { ...settings.limits, chiller: { ...settings.limits.chiller, target: 3 } };
    const body = limitsPayload(edited);

    expect(body.section).toBe('limits');
    expect(body.limits).toEqual({ ...LIMITS, chiller: { target: 3, op_limit: 8 } });
    // Every section that was not touched is the loaded one, key for key.
    for (const group of Object.keys(LIMITS)) {
      if (group !== 'chiller') expect(body.limits[group]).toEqual(settings.limits[group]);
    }
    expect(body.limits.freezer).toEqual({ target: -18, op_limit: -15 });
    expect(body.limits.ph_meter).toEqual({ tolerance: 0.2 });
    expect(body.limits.dishwasher).toEqual(LIMIT_DEFAULTS.dishwasher);
    // The loaded limits are not changed by making the body...
    expect(JSON.stringify(settings.limits)).toBe(before);
    // ...and the body is a copy of its own.
    body.limits.freezer.target = -99;
    expect(settings.limits.freezer.target).toBe(-18);
  });

  it('carries the numbers as the screen read them from the fields', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    const thawing = settings.limits.thawing;
    const body = limitsPayload({ ...settings.limits, thawing: { ...thawing, max: limitValue('5.5') } });
    expect(body.limits.thawing).toEqual({ min: 1, max: 5.5, use_days: 3 });
    expect(limitValue('-18')).toBe(-18);
    expect(limitValue(' 4 ')).toBe(4);
  });
});

describe('the check times', () => {
  it('send the three service starts and every record form, as they were loaded', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    const serviceTimes = { ...settings.service_times, lunch: '12:30' };
    const body = timesPayload(serviceTimes, settings.form_times);

    expect(body).toEqual({
      section: 'times',
      service_times: { breakfast: '06:30', lunch: '12:30', dinner: '18:30' },
      form_times: { temp_log: ['06:00', '14:00', '22:00'], dishwasher_temp: ['10:00', '15:00'] },
    });
    // A form that was not touched is still sent, so the server keeps its times.
    expect(body.form_times.dishwasher_temp).toEqual(settings.form_times.dishwasher_temp);
    expect(settings.service_times.lunch).toBe('12:00');
    body.form_times.temp_log.push('23:00');
    expect(settings.form_times.temp_log).toHaveLength(3);
  });
});

describe('one outlet, piece of equipment, area or team member', () => {
  it('outlet: the whole item, with the parts this screen did not open as they were loaded', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    const outlet = settings.outlets[0];
    const body = outletItem(outlet, { forms: ['cooking'] });

    expect(body).toEqual({
      id: 2,
      name: 'Test Kitchen',
      sort_order: 1,
      is_active: true,
      services: ['breakfast', 'lunch', 'dinner'],
      forms: ['cooking'],
    });
    expect(outlet.forms).toEqual(['cooking', 'thawing', 'cleaning_checklist', 'personal_hygiene']);
    expect(outletItem(outlet).forms).not.toBe(outlet.forms);
  });

  it('outlet: a new one has a name and is active, and no id', () => {
    expect(newOutletItem('  Test Grill ')).toEqual({ name: 'Test Grill', is_active: true });
  });

  it('equipment: the whole item', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    const unit = settings.units[2];
    expect(unitItem(unit, { name: 'Test Dishwasher 2' })).toEqual({
      id: 9,
      outlet_id: 3,
      name: 'Test Dishwasher 2',
      type: 'dishwasher',
      has_display: false,
      check_times: ['10:00', '15:00'],
      is_active: false,
    });
    expect(unitItem(unit, { times: '06:00, ' })).toMatchObject({ check_times: ['06:00'] });
    expect(newUnitItem({ outlet_id: 2, name: 'Test Slicer', type: 'slicer', display: true, times: '', active: true })).toEqual({
      outlet_id: 2,
      name: 'Test Slicer',
      type: 'slicer',
      has_display: true,
      check_times: [],
      is_active: true,
    });
  });

  it('cleaning area and team member: everything the website sends when one is switched on or off', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    const area = settings.check_items[2];
    const body = checkItemBody(area, { is_active: true });
    expect(body).toEqual({ id: 23, outlet_id: 2, name: 'Test hood', frequency: 'M', sort_order: 2, is_active: true });
    expect(area.is_active).toBe(false);
    expect(rosterBody(settings.staff[1], { is_active: true })).toEqual({ id: 32, outlet_id: 2, name: 'Test Steward', is_active: true });
    expect(newAreaBody({ outlet_id: 3, name: ' Test sink', frequency: 'W' })).toEqual({ outlet_id: 3, name: 'Test sink', frequency: 'W', is_active: true });
    expect(newRosterBody({ outlet_id: 2, name: 'Test Baker' })).toEqual({ outlet_id: 2, name: 'Test Baker', is_active: true });
  });
});

describe('a new order of a cleaning checklist', () => {
  it('gives every area that moved the place it has now, in steps of ten, and nothing to the others', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    // [prep table, oven, hood] -> [oven, hood, prep table]
    const bodies = reorderBodies(settings.check_items, 2, [22, 23, 21]);

    expect(bodies.map((body) => [body.item.id, body.item.sort_order])).toEqual([
      [22, 10],
      [23, 20],
      [21, 30],
    ]);
    for (const body of bodies) {
      expect(body.section).toBe('check_item');
      expect(body.item).toMatchObject({ outlet_id: 2, is_active: body.item.id === 23 ? false : true });
    }
    expect(CHECK_ITEMS.map((item) => item.sort_order)).toEqual([0, 1, 2, 0]);
  });

  it('sends nothing when the order is the one already saved', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    expect(reorderBodies(settings.check_items, 2, [21, 22, 23])).toEqual([]);
    // The areas of other outlets are not looked at.
    expect(reorderBodies(settings.check_items, 3, [24])).toEqual([]);
  });

  it('refuses an order that is not the areas of that outlet', () => {
    const settings = loaded();
    if (!settings) throw new Error('the settings did not parse');
    expect(reorderBodies(settings.check_items, 2, [22, 23])).toEqual([]);
    expect(reorderBodies(settings.check_items, 2, [22, 23, 21, 24])).toEqual([]);
  });
});

describe('access', () => {
  it('starts from what the server has for the person', () => {
    const people = parsePeople();
    expect(people).toHaveLength(4);
    expect(accessDraftOf(people[2])).toEqual({ role: 'user', verify: false, forms: ['cooking', 'thawing'], outlets: [2, 3] });
    // A portal admin is an FSMS admin whatever their FSMS role says.
    expect(accessDraftOf(people[0])).toEqual({ role: 'admin', verify: true, forms: [], outlets: [] });
    expect(accessDraftOf({ ...people[2], portal_admin: true, fsms_role: null })).toMatchObject({ role: 'admin' });
  });

  it('sends the person, their role, the forms, the outlets and whether they verify', () => {
    const body = accessBody(7003, { role: 'user', verify: true, forms: ['cooking'], outlets: [2] });
    expect(body).toEqual({ user_id: 7003, fsms_role: 'user', can_verify: true, forms: ['cooking'], outlets: [2] });
    expect(accessBody(7001, { role: 'admin', verify: false, forms: [], outlets: [] })).toEqual({
      user_id: 7001,
      fsms_role: 'admin',
      can_verify: false,
      forms: [],
      outlets: [],
    });
  });

  it('sums a person up in a line, as the website does', () => {
    const people = parsePeople();
    const outlets = loaded()?.outlets ?? [];
    expect(accessSummary(people[0], outlets)).toBe('Admin: every form, every outlet, verifies, settings');
    expect(accessSummary(people[2], outlets)).toBe('2 forms · Test Kitchen, Test Bakery');
    expect(accessSummary(people[1], outlets)).toBe('1 form · Test Kitchen · verifies');
    expect(accessSummary(people[3], outlets)).toBe('No forms yet · every outlet');
  });
});

describe('editing a list one outlet at a time', () => {
  const rows = [
    { id: 1, outlet_id: 2 },
    { id: 2, outlet_id: 2 },
    { id: 3, outlet_id: 3 },
    { id: 4, outlet_id: 2 },
  ];

  it("replaces only that outlet's rows and keeps every other outlet's", () => {
    const next = replaceOutletRows(rows, 2, [rows[3], rows[0], rows[1]]);
    expect(next.map((row) => row.id)).toEqual([4, 1, 2, 3]);
    expect(replaceOutletRows(next, 3, [{ id: 3, outlet_id: 3 }]).map((row) => row.id)).toEqual([4, 1, 2, 3]);
  });

  it('adds the rows of an outlet that had none', () => {
    expect(replaceOutletRows(rows, 9, [{ id: 5, outlet_id: 9 }]).map((row) => row.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('takes in rows added meanwhile, drops rows that are gone, and keeps the changes made', () => {
    const draft = [
      { id: 2, outlet_id: 2, on: false },
      { id: 1, outlet_id: 2, on: true },
    ];
    const server = [
      { id: 1, outlet_id: 2, on: true },
      { id: 3, outlet_id: 2, on: true },
    ];
    expect(mergeLoaded(draft, server)).toEqual([
      { id: 1, outlet_id: 2, on: true },
      { id: 3, outlet_id: 2, on: true },
    ]);
    expect(mergeLoaded([{ id: 1, outlet_id: 2, on: false }], server)).toEqual([
      { id: 1, outlet_id: 2, on: false },
      { id: 3, outlet_id: 2, on: true },
    ]);
  });
});
