/**
 * The rules of the entry form: starting values, what is missing, what a number is, and the reason rule (a change to a recorded value
 * needs a reason; filling in a later reading or changing the corrective action does not), mirrored from the website's save_entry.
 */
import { parseBootstrap, type FieldDef, type FormDef } from '../schemas';
import {
  buildSaveBody,
  checkEdit,
  correctiveOk,
  changesOf,
  fieldError,
  fieldsFor,
  initialValues,
  missingRequired,
  numberInput,
  parseNumber,
  reasonOk,
  type FormState,
} from '../board/entryForm';
import { FORMS, entryOf, rawBoard, tileOf } from '../board/testing/fixtures';

const bootstrap = parseBootstrap({
  me: { id: 1, name: 'Test Cook', is_admin: false, can_verify: false, forms: [], outlets: null },
  outlets: [],
  forms: FORMS,
  unit_types: [],
  services: [],
  today: '2026-11-22',
});
const forms = bootstrap?.forms ?? {};
const form = (key: string): FormDef => forms[key];
const field = (key: string, name: string): FieldDef => form(key).fields.find((item) => item.name === name) as FieldDef;

describe('which fields apply', () => {
  it('drops a field that is for the other kind of machine', () => {
    const withDisplay = fieldsFor(form('dishwasher_temp'), { has_display: true }).map((item) => item.name);
    const noDisplay = fieldsFor(form('dishwasher_temp'), { has_display: false }).map((item) => item.name);
    expect(withDisplay).toEqual(['check_time', 'wash_temp', 'rinse_temp', 'surface_temp']);
    expect(noDisplay).toEqual(['check_time', 'surface_temp']);
    // A tile that says nothing about a display is a machine with one (the website's rule).
    expect(fieldsFor(form('dishwasher_temp'), null)).toHaveLength(4);
  });
});

describe('the starting values', () => {
  const fields = fieldsFor(form('temp_log'), null);

  it('starts a new line empty, with the resort time in a time field that says now', () => {
    expect(initialValues(fields, { today: true, now: '14:05' })).toEqual({ check_time: '14:05', display_temp: '', actual_temp: '' });
  });

  it('starts a past day with the time of the check it is for, or empty', () => {
    expect(initialValues(fields, { today: false, now: '14:05', slot: { time: '06:00', member: null } }).check_time).toBe('06:00');
    expect(initialValues(fields, { today: false, now: '14:05' }).check_time).toBe('');
  });

  it('starts a tick off, a checklist empty, and a team member from the check it is for', () => {
    const hygiene = fieldsFor(form('personal_hygiene'), null);
    expect(initialValues(hygiene, { today: true, now: '09:00', slot: { time: null, member: 6 } })).toEqual({ check_time: '09:00', member: '6', h1: false, h2: false });
    expect(initialValues(fieldsFor(form('cleaning_checklist'), null), { today: true, now: '09:00' }).items).toEqual([]);
  });

  it('starts a saved line from its values, as the form holds them', () => {
    const values = initialValues(fields, { entry: entryOf({ data: { check_time: '06:05', display_temp: 4.5, actual_temp: -18 } }), today: true });
    expect(values).toEqual({ check_time: '06:05', display_temp: '4.5', actual_temp: '-18' });
    const hygiene = initialValues(fieldsFor(form('personal_hygiene'), null), { entry: { data: { member: 6, h1: true } }, today: true });
    expect(hygiene).toMatchObject({ member: '6', h1: true, h2: false });
  });

  it('starts a refused line from the values that were sent', () => {
    expect(initialValues(fields, { values: { check_time: '07:00', actual_temp: '9' }, today: true })).toEqual({ check_time: '07:00', display_temp: '', actual_temp: '9' });
  });
});

describe('what is missing and what is wrong', () => {
  const fields = fieldsFor(form('thawing'), null);

  it('lists the required fields that are empty, in the order of the form', () => {
    const values: FormState = { food: '', expiry: '', method: '', out_time: '09:00', out_temp: '', defrosted_temp: '' };
    expect(missingRequired(fields, values).map((item) => item.name)).toEqual(['food', 'method', 'out_temp']);
    expect(missingRequired(fields, { ...values, food: 'Test fish', method: 'chiller', out_temp: '-18' })).toEqual([]);
  });

  it('counts a tick and a checklist as filled, even when empty', () => {
    expect(missingRequired(fieldsFor(form('cleaning_checklist'), null), { check_time: '09:00', items: [] })).toEqual([]);
    expect(missingRequired(fieldsFor(form('ice_machine_monthly'), null), { condenser: false, engineer: '  ' }).map((item) => item.name)).toEqual(['engineer']);
  });

  it('reads a number the way the server does: a comma is a decimal point', () => {
    expect(parseNumber('4,5')).toBe(4.5);
    expect(parseNumber('-18')).toBe(-18);
    expect(parseNumber('.5')).toBe(0.5);
    expect(parseNumber('4.')).toBe(4);
    expect(parseNumber('-')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('')).toBeNull();
  });

  it('refuses a number that is not one and one outside -60 to 1000, with the sentence of the server', () => {
    const temp = field('thawing', 'out_temp');
    expect(fieldError(temp, '-')).toBe('Temperature out of the freezer must be a number');
    expect(fieldError(temp, '1001')).toBe('Temperature out of the freezer: that value is not possible');
    expect(fieldError(temp, '-61')).toBe('Temperature out of the freezer: that value is not possible');
    expect(fieldError(temp, '-60')).toBeNull();
    expect(fieldError(temp, '1000')).toBeNull();
    expect(fieldError(temp, '')).toBeNull();
    expect(fieldError(field('thawing', 'food'), 'anything')).toBeNull();
  });

  it('lets only a number be typed into a number field', () => {
    expect(numberInput('1a2.3.4')).toBe('12.34');
    expect(numberInput('-18')).toBe('-18');
    expect(numberInput('1-8')).toBe('18');
    expect(numberInput('4,5')).toBe('4,5');
    expect(numberInput('−18')).toBe('-18');
  });

  it('wants three characters for a reason and four for a corrective action', () => {
    expect(reasonOk('ab')).toBe(false);
    expect(reasonOk(' abc ')).toBe(true);
    expect(correctiveOk('abc')).toBe(false);
    expect(correctiveOk('abcd')).toBe(true);
  });
});

describe('the reason rule (a recorded value changes)', () => {
  const fields = fieldsFor(form('thawing'), null);
  const saved = {
    data: { food: 'Test fish', expiry: '2026-12-01', method: 'chiller', out_time: '09:00', out_temp: -18 },
    corrective_action: null,
  };
  const same: FormState = { food: 'Test fish', expiry: '2026-12-01', method: 'chiller', out_time: '09:00', out_temp: '-18', defrosted_temp: '' };

  it('is nothing at all when nothing differs, even when a number is written another way', () => {
    expect(checkEdit(fields, saved, same, '')).toEqual({ unchanged: true, needsReason: false });
    expect(checkEdit(fields, saved, { ...same, out_temp: '-18.00' }, '')).toEqual({ unchanged: true, needsReason: false });
    expect(checkEdit(fields, saved, { ...same, out_temp: '-18,0' }, '')).toEqual({ unchanged: true, needsReason: false });
    expect(checkEdit(fields, saved, { ...same, food: '  Test fish ' }, '')).toEqual({ unchanged: true, needsReason: false });
  });

  it('needs a reason when a value that was already recorded changes', () => {
    expect(checkEdit(fields, saved, { ...same, out_temp: '-12' }, '')).toEqual({ unchanged: false, needsReason: true });
    expect(checkEdit(fields, saved, { ...same, method: 'running_water' }, '')).toEqual({ unchanged: false, needsReason: true });
    expect(checkEdit(fields, saved, { ...same, expiry: '' }, '')).toEqual({ unchanged: false, needsReason: true });
  });

  it('needs none to fill in a reading that was empty (a "later" field)', () => {
    expect(checkEdit(fields, saved, { ...same, defrosted_temp: '3.5' }, '')).toEqual({ unchanged: false, needsReason: false });
    expect(changesOf(fields, saved.data, { ...same, defrosted_temp: '3.5' })).toEqual([{ name: 'defrosted_temp', label: 'Core temperature when defrosted', wasEmpty: true }]);
  });

  it('needs none to change the corrective action alone', () => {
    expect(checkEdit(fields, saved, same, 'Informed the manager')).toEqual({ unchanged: false, needsReason: false });
    expect(checkEdit(fields, { ...saved, corrective_action: 'Old words' }, same, 'Old words')).toEqual({ unchanged: true, needsReason: false });
  });

  it('needs a reason when filling a later reading comes with a changed recorded value', () => {
    expect(checkEdit(fields, saved, { ...same, defrosted_temp: '3.5', out_temp: '-12' }, '').needsReason).toBe(true);
  });

  it('compares the ticks of a checklist in the order they were saved in', () => {
    const checklist = fieldsFor(form('cleaning_checklist'), null);
    const line = { data: { check_time: '09:00', items: [3, 1] }, corrective_action: null };
    expect(checkEdit(checklist, line, { check_time: '09:00', items: [3, 1] }, '')).toEqual({ unchanged: true, needsReason: false });
    expect(checkEdit(checklist, line, { check_time: '09:00', items: [1, 3] }, '').unchanged).toBe(false);
    expect(checkEdit(checklist, line, { check_time: '09:00', items: [3, 1, 2] }, '').needsReason).toBe(true);
  });

  it('counts a tick that is off as the same as no tick', () => {
    const hygiene = fieldsFor(form('personal_hygiene'), null);
    const line = { data: { check_time: '09:00', member: 5, h1: true }, corrective_action: null };
    expect(checkEdit(hygiene, line, { check_time: '09:00', member: '5', h1: true, h2: false }, '')).toEqual({ unchanged: true, needsReason: false });
    // A tick the line never held is "filled in" (the server finds no old value); a tick that was saved as off is a recorded value.
    expect(checkEdit(hygiene, line, { check_time: '09:00', member: '5', h1: true, h2: true }, '').needsReason).toBe(false);
    const withOff = { ...line, data: { ...line.data, h2: false } };
    expect(checkEdit(hygiene, withOff, { check_time: '09:00', member: '5', h1: true, h2: true }, '').needsReason).toBe(true);
  });
});

describe('the body of save_entry', () => {
  const fields = fieldsFor(form('temp_log'), null);
  const tile = tileOf({ unit_id: 7, service: null });
  const values: FormState = { check_time: '14:00', display_temp: '', actual_temp: '4.5' };

  it('names the form, the outlet, the day and the values, and nothing else when nothing else was given', () => {
    expect(buildSaveBody({ tile, outletId: 2, date: '2026-11-22', fields, values, corrective: '' })).toEqual({
      form: 'temp_log',
      outlet_id: 2,
      date: '2026-11-22',
      unit_id: 7,
      data: { check_time: '14:00', display_temp: '', actual_temp: '4.5' },
    });
  });

  it('adds the service of a service form, the line being changed, the corrective action and the reason (trimmed), when given', () => {
    const body = buildSaveBody({
      tile: tileOf({ key: 'cooking:slunch', form: 'cooking', unit_id: null, service: 'lunch' }),
      outletId: 3,
      date: '2026-11-20',
      fields,
      values,
      corrective: '  Food discarded ',
      reason: ' Misread the dial ',
      entryId: 12,
    });
    expect(body).toMatchObject({ form: 'cooking', outlet_id: 3, service: 'lunch', entry_id: 12, corrective_action: 'Food discarded', reason: 'Misread the dial' });
    expect(body.unit_id).toBeUndefined();
  });

  it('sends only the fields of the form', () => {
    const body = buildSaveBody({ tile, outletId: 2, date: '2026-11-22', fields, values: { ...values, stray: 'x' }, corrective: '' });
    expect(Object.keys(body.data)).toEqual(['check_time', 'display_temp', 'actual_temp']);
  });
});

describe('the board fixture', () => {
  it('is a board the app can read', () => {
    expect(rawBoard().tiles).toHaveLength(1);
  });
});
