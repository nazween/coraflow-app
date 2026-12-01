/**
 * The words and the shapes of the settings screens (pure functions): counts, labels, services and check times in words, the units
 * of every limit the server defines, how the limits are laid out in rows (a minimum and a maximum together), the forms by
 * group (every form for a person, the kitchen forms for an outlet), and the fields of the times screen.
 */
import { FORMS } from '../../board/testing/fixtures';
import type { FormDef, FsmsBootstrap } from '../../schemas';
import { parseSettings } from '../schemas';
import {
  checkTimesText,
  countText,
  equipmentText,
  formsByGroup,
  frequencyLabel,
  humanize,
  limitGroups,
  limitUnit,
  limitsText,
  outletFormsByGroup,
  sameValues,
  servicesText,
  timesFields,
} from '../format';
import { LIMITS, LIMIT_DEFAULTS } from '../testing/fixtures';
import { copySettings } from '../testing/portal';

/** The made-up settings as the app reads them. */
const settings = () => {
  const parsed = parseSettings(copySettings());
  if (!parsed) throw new Error('the settings did not parse');
  return parsed;
};

/** The form definitions of the stand-in bootstrap, as the app reads them. */
const DEFS = FORMS as unknown as Record<string, FormDef>;

/** Every limit `FsmsForms::defaultLimits()` defines, with its default: the whole table of the server. */
const EVERY_LIMIT = {
  chiller: { target: 5, op_limit: 8 },
  freezer: { target: -18, op_limit: -15 },
  dry_store: { temp_min: 16, temp_max: 21, temp_op: 24, rh_max: 60, rh_op: 65 },
  dishwasher: { wash_min: 55, wash_max: 70, rinse_min: 82, surface_target: 71, surface_op: 68 },
  sanitizer: { ppm_min: 100, ppm_max: 200 },
  veg_sanitising: { veg_ppm: 100, egg_ppm: 200, afvt_min: 0.75, afvt_max: 1.0 },
  sushi: { target: 4.0, cl: 4.4 },
  ph_meter: { tolerance: 0.1 },
  thawing: { min: 1, max: 5, use_days: 3 },
  cooling: { start_min: 57, two_hour_max: 21, end_max: 5, total_hours: 6 },
  blast: { start_min: 57, end_max: 5, minutes: 90 },
  cooking: { poultry: 74, ground: 68, whole: 63, rice_veg_pasta: 57, reheat: 74 },
  buffet_cold: { max: 5, discard: 21 },
  buffet_hot: { min: 57, reheat: 74 },
  thermometer: { ip_min: -1, ip_max: 1, bp_min: 99, bp_max: 101 },
};

describe('words', () => {
  it('counts with the right plural, and says how many are switched off only when some are', () => {
    expect(countText(2, 1, 'outlet')).toBe('2 outlets · 1 switched off');
    expect(countText(1, 0, 'outlet')).toBe('1 outlet');
    expect(countText(4, 0, 'area')).toBe('4 areas');
    expect(equipmentText(3, 1)).toBe('3 pieces of equipment · 1 switched off');
    expect(equipmentText(1, 0)).toBe('1 piece of equipment');
  });

  it("turns a server word into a label the way the website does", () => {
    expect(humanize('dry_store')).toBe('Dry store');
    expect(humanize('temp_min')).toBe('Temp min');
    expect(humanize('  ice_machine_monthly ')).toBe('Ice machine monthly');
    expect(humanize('')).toBe('');
    expect(frequencyLabel('D')).toBe('Daily');
    expect(frequencyLabel('W')).toBe('Weekly');
    expect(frequencyLabel('M')).toBe('Monthly');
    expect(frequencyLabel('X')).toBe('X');
  });

  it("names an outlet's services, or says it runs none", () => {
    const labels = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' };
    expect(servicesText(['breakfast', 'lunch'], labels)).toBe('Breakfast, Lunch');
    expect(servicesText([], labels)).toBe('no services');
    expect(servicesText(['brunch'], labels)).toBe('Brunch');
  });

  it("writes a piece of equipment's check times, or says it uses the form's", () => {
    expect(checkTimesText(['06:00', '14:00'])).toBe('06:00, 14:00');
    expect(checkTimesText([])).toBe("the form's check times");
  });

  it('says whether two lists hold the same values, whatever their order', () => {
    expect(sameValues(['cooking', 'thawing'], ['thawing', 'cooking'])).toBe(true);
    expect(sameValues([], [])).toBe(true);
    expect(sameValues(['cooking'], ['cooking', 'thawing'])).toBe(false);
    expect(sameValues(['cooking'], ['thawing'])).toBe(false);
  });
});

describe('the units of the limits', () => {
  it('are read from how the server compares each limit', () => {
    expect(limitUnit('chiller', 'target')).toBe('°C');
    expect(limitUnit('freezer', 'op_limit')).toBe('°C');
    expect(limitUnit('dry_store', 'temp_max')).toBe('°C');
    expect(limitUnit('dry_store', 'rh_max')).toBe('%');
    expect(limitUnit('dishwasher', 'rinse_min')).toBe('°C');
    expect(limitUnit('sanitizer', 'ppm_max')).toBe('ppm');
    expect(limitUnit('veg_sanitising', 'egg_ppm')).toBe('ppm');
    expect(limitUnit('sushi', 'cl')).toBe('pH');
    expect(limitUnit('ph_meter', 'tolerance')).toBe('pH');
    expect(limitUnit('thawing', 'use_days')).toBe('days');
    expect(limitUnit('cooling', 'total_hours')).toBe('hours');
    expect(limitUnit('blast', 'minutes')).toBe('minutes');
    expect(limitUnit('cooking', 'poultry')).toBe('°C');
    expect(limitUnit('thermometer', 'bp_min')).toBe('°C');
  });

  it('are left out where the server sends none, and for a limit the app does not know', () => {
    expect(limitUnit('veg_sanitising', 'afvt_min')).toBe('');
    expect(limitUnit('veg_sanitising', 'afvt_max')).toBe('');
    expect(limitUnit('new_group', 'target')).toBe('');
    expect(limitUnit('chiller', 'new_key')).toBe('°C');
  });
});

describe('the limits as rows', () => {
  const groups = limitGroups(LIMITS, LIMIT_DEFAULTS);
  const group = (name: string) => groups.find((entry) => entry.group === name);

  it('keep the groups and the keys of the server, in its order', () => {
    expect(groups.map((entry) => entry.group)).toEqual(['chiller', 'freezer', 'dishwasher', 'ph_meter', 'thawing']);
    expect(groups.map((entry) => entry.title)).toEqual(['Chiller', 'Freezer', 'Dishwasher', 'Ph meter', 'Thawing']);
  });

  it('put a minimum and a maximum on one row, with two fields and one unit', () => {
    const thawing = group('thawing');
    expect(thawing?.rows).toHaveLength(2);
    expect(thawing?.rows[0]).toMatchObject({ title: 'Thawing', unit: '°C' });
    expect(thawing?.rows[0].fields.map((field) => [field.key, field.label])).toEqual([
      ['min', 'Minimum'],
      ['max', 'Maximum'],
    ]);
    expect(thawing?.rows[1]).toMatchObject({ title: 'Use days', unit: 'days' });
    expect(thawing?.rows[1].fields[0].label).toBe('');
  });

  it("name a pair after its stem, and keep a minimum that has no maximum on a row of its own", () => {
    const dishwasher = group('dishwasher');
    expect(dishwasher?.rows.map((row) => [row.title, row.fields.length])).toEqual([
      ['Wash', 2],
      ['Rinse min', 1],
      ['Surface target', 1],
      ['Surface op', 1],
    ]);
    expect(dishwasher?.rows[0].fields.map((field) => field.key)).toEqual(['wash_min', 'wash_max']);
  });

  it('carry the limit in force and the default of the record forms, and the field name the form knows each by', () => {
    const chiller = group('chiller');
    expect(chiller?.rows[0].fields[0]).toStrictEqual({
      field: 'chiller:target',
      group: 'chiller',
      key: 'target',
      label: '',
      unit: '°C',
      value: 4,
      defaultValue: 5,
    });
  });

  it('show every limit of the whole table of the server exactly once, each with a unit except the two that have none', () => {
    const all = limitGroups(EVERY_LIMIT, EVERY_LIMIT);
    const seen = all.flatMap((entry) => entry.rows.flatMap((row) => row.fields.map((field) => `${field.group}.${field.key}`)));
    const defined = Object.entries(EVERY_LIMIT).flatMap(([name, values]) => Object.keys(values).map((key) => `${name}.${key}`));
    expect([...seen].sort()).toEqual(defined.sort());
    const withoutUnit = all.flatMap((entry) => entry.rows.flatMap((row) => row.fields)).filter((field) => field.unit === '').map((field) => `${field.group}.${field.key}`);
    expect(withoutUnit).toEqual(['veg_sanitising.afvt_min', 'veg_sanitising.afvt_max']);
    // Each pair is a row of two.
    expect(all.find((entry) => entry.group === 'thermometer')?.rows.map((row) => row.title)).toEqual(['Ip', 'Bp']);
    expect(all.find((entry) => entry.group === 'dry_store')?.rows.map((row) => row.title)).toEqual(['Temp', 'Temp op', 'Rh max', 'Rh op']);
  });

  it("is what the Limits row of the settings list says", () => {
    expect(limitsText(settings())).toBe('5 groups · 2 limits changed from the defaults');
    expect(limitsText({ limits: { chiller: { target: 5 } }, limit_defaults: { chiller: { target: 5 } } })).toBe('1 group · 0 limits changed from the defaults');
  });
});

describe('the forms by group, and the fields of the times screen', () => {
  it('hold the outlet-level forms only, each under the group the board shows it in, in the order of the server', () => {
    const groups = outletFormsByGroup(DEFS);
    expect(groups.map((entry) => entry.group)).toEqual(['Service', 'Kitchen daily']);
    expect(groups[0].forms.map((form) => form.type)).toEqual(['cooking']);
    expect(groups[1].forms.map((form) => form.type)).toEqual(['thawing', 'cleaning_checklist', 'personal_hygiene']);
    expect(outletFormsByGroup({})).toEqual([]);
  });

  it('hold every form a person can be given, the equipment forms too, as the website person sheet lists them', () => {
    // `access_save` takes any form the server defines, so a person can be given a chiller form: the sheet must not hide it.
    const groups = formsByGroup(DEFS);
    expect(groups.map((entry) => entry.group)).toEqual(['Chillers and freezers', 'Stores and machines', 'Service', 'Kitchen daily', 'Weekly and monthly']);
    expect(groups.flatMap((entry) => entry.forms.map((form) => form.type))).toEqual([
      'temp_log',
      'dishwasher_temp',
      'cooking',
      'thawing',
      'cleaning_checklist',
      'personal_hygiene',
      'ice_machine_monthly',
    ]);
    expect(formsByGroup({})).toEqual([]);
    // The Forms page keeps the kitchen forms only.
    expect(outletFormsByGroup(DEFS).flatMap((entry) => entry.forms.map((form) => form.type))).not.toContain('temp_log');
  });

  it('name each field by the key the server uses and label it with the words of the bootstrap', () => {
    const fields = timesFields(settings(), { services: { breakfast: 'Breakfast' }, forms: { temp_log: { label: 'Temperature' } } } as unknown as FsmsBootstrap);
    expect(fields.services).toEqual([
      { key: 'breakfast', label: 'Breakfast' },
      { key: 'lunch', label: 'Lunch' },
      { key: 'dinner', label: 'Dinner' },
    ]);
    expect(fields.forms).toEqual([
      { key: 'temp_log', label: 'Temperature' },
      { key: 'dishwasher_temp', label: 'dishwasher_temp' },
    ]);
    // Before the bootstrap is on the phone the keys stand in for the words.
    expect(timesFields(settings(), null).forms[1].label).toBe('dishwasher_temp');
  });
});
