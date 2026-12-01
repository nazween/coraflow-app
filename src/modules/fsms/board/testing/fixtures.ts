/**
 * The made-up data of the food safety tests: form definitions (copies of what the tests need from the website's `FsmsForms`, in the
 * shape `json_encode` gives, with `[]` where PHP has an empty map), tiles, lines and records in the shape of the portal's answers.
 * The routes that answer with them are in portal.ts. Everything here is made up: the people, the kitchens and the numbers belong to
 * nobody.
 */
import { todayYmd } from '@/features/datetime';

import { parseBoard, type FsmsEntry, type FsmsTile } from '../../schemas';

export type Raw = Record<string, any>;

export const TODAY = todayYmd();
export const META = { tz: 'Indian/Maldives', datetime_format: 'Y-m-d H:i:s' };

export const OUTLETS = [
  { id: 2, name: 'Test Kitchen' },
  { id: 3, name: 'Test Bakery' },
];

// ---------------------------------------------------------------------------------------------------------
// Form definitions (a copy of what the tests need from FsmsForms::publicDefs())
// ---------------------------------------------------------------------------------------------------------

const t = (name = 'check_time', label = 'Check done at') => ({ name, label, type: 'time', required: true, now: true });
const n = (name: string, label: string, unit = '°C', required = true, step = 0.1) => ({ name, label, type: 'number', unit, required, step });
const b = (name: string, label: string) => ({ name, label, type: 'bool' });

export const FORMS: Record<string, Raw> = {
  temp_log: {
    type: 'temp_log',
    label: 'Chiller / freezer temperature',
    short: 'Temperature',
    ref: 'FSMS_REC_08.B',
    group: 'Chillers and freezers',
    icon: 'thermo',
    scope: 'unit',
    unit_types: ['chiller', 'freezer'],
    cadence: 'day',
    schedule: { times: ['06:00', '14:00', '22:00'] },
    slot_labels: ['1st check', '2nd check', '3rd check'],
    time_field: 'check_time',
    fields: [t(), n('display_temp', 'Display (EXT)', '°C', false), n('actual_temp', 'Actual (INT)')],
    summary: ['display_temp', 'actual_temp'],
    rule: 'Chillers: target below 5°C, operational limit 8°C.',
  },
  dishwasher_temp: {
    type: 'dishwasher_temp',
    label: 'Dishwasher temperature',
    short: 'Dishwasher',
    ref: 'FSMS_REC_22.A / 22.B',
    group: 'Stores and machines',
    icon: 'drop',
    scope: 'unit',
    unit_types: ['dishwasher'],
    cadence: 'day',
    schedule: { times: ['10:00', '15:00'] },
    slot_labels: ['AM', 'PM'],
    time_field: 'check_time',
    fields: [
      t(),
      { ...n('wash_temp', 'Wash'), when: 'has_display' },
      { ...n('rinse_temp', 'Final rinse'), when: 'has_display' },
      { ...n('surface_temp', 'Surface (DishTemp)', '°C', false), help: 'Weekly, and every time the final rinse is below 82°C.' },
    ],
    summary: ['wash_temp', 'rinse_temp', 'surface_temp'],
    rule: 'Wash 55 to 70°C, final rinse at least 82°C.',
  },
  cooking: {
    type: 'cooking',
    label: 'Cooking and reheating',
    short: 'Cooking',
    ref: 'FSMS_REC_11',
    group: 'Service',
    icon: 'flame',
    scope: 'outlet',
    unit_types: [],
    cadence: 'service',
    schedule: { count: 3 },
    slot_labels: ['1st item', '2nd item', '3rd item'],
    time_field: 'check_time',
    fields: [
      t(),
      { name: 'product', label: 'Product', type: 'text', required: true },
      { name: 'kind', label: 'Cook or reheat', type: 'select', required: true, options: { cook: 'Cook', reheat: 'Reheat' } },
      {
        name: 'category',
        label: 'Food',
        type: 'select',
        required: true,
        options: { poultry: 'Poultry (74°C)', ground: 'Ground meat or seafood (68°C)', rice_veg_pasta: 'Rice, vegetables, pasta (57°C)' },
      },
      n('temp', 'Core temperature'),
    ],
    summary: ['product', 'temp'],
    rule: 'Record at least 3 high-risk foods per service.',
  },
  thawing: {
    type: 'thawing',
    label: 'Thawing record',
    short: 'Thawing',
    ref: 'FSMS_REC_10',
    group: 'Kitchen daily',
    icon: 'snow',
    scope: 'outlet',
    unit_types: [],
    cadence: 'day',
    schedule: [],
    slot_labels: [],
    time_field: 'out_time',
    fields: [
      { name: 'food', label: 'Food', type: 'text', required: true },
      { name: 'expiry', label: 'Original expiry', type: 'date', required: false },
      { name: 'method', label: 'Method', type: 'select', required: true, options: { chiller: 'Thawing chiller', running_water: 'Under running water' } },
      t('out_time', 'Out of the freezer at'),
      n('out_temp', 'Temperature out of the freezer'),
      { ...n('defrosted_temp', 'Core temperature when defrosted', '°C', false), fill: 'later' },
    ],
    summary: ['food', 'defrosted_temp'],
    rule: 'Thawed when the core reads 1 to 5°C.',
  },
  cleaning_checklist: {
    type: 'cleaning_checklist',
    label: 'Cleaning checklist',
    short: 'Cleaning checklist',
    ref: 'FSMS_REC_18',
    group: 'Kitchen daily',
    icon: 'sparkle',
    scope: 'outlet',
    unit_types: [],
    cadence: 'day',
    schedule: { count: 1 },
    slot_labels: ['Today'],
    time_field: 'check_time',
    fields: [t('check_time', 'Checked at'), { name: 'items', label: 'Areas cleaned', type: 'checklist' }],
    summary: [],
    rule: 'Tick each area once it is clean.',
  },
  personal_hygiene: {
    type: 'personal_hygiene',
    label: 'Daily personal hygiene',
    short: 'Personal hygiene',
    ref: 'FSMS_REC_29',
    group: 'Kitchen daily',
    icon: 'user',
    scope: 'outlet',
    unit_types: [],
    cadence: 'day',
    schedule: { count: 'roster' },
    slot_labels: [],
    time_field: 'check_time',
    fields: [t(), { name: 'member', label: 'Team member', type: 'staff', required: true }, b('h1', 'Clean uniform'), b('h2', 'No jewellery')],
    summary: ['member'],
    rule: 'Check every team member before work.',
  },
  ice_machine_monthly: {
    type: 'ice_machine_monthly',
    label: 'Ice machine monthly service',
    short: 'Monthly service',
    ref: 'FSMS_REC_21',
    group: 'Weekly and monthly',
    icon: 'snow',
    scope: 'unit',
    unit_types: ['ice_machine'],
    cadence: 'month',
    schedule: { count: 1 },
    slot_labels: ['This month'],
    fields: [b('condenser', 'Condenser cleaned'), { name: 'engineer', label: 'Engineer', type: 'text', required: true }],
    summary: ['engineer'],
    rule: 'Monthly servicing by the Engineering department.',
  },
};

// ---------------------------------------------------------------------------------------------------------
// Entries, tiles, records
// ---------------------------------------------------------------------------------------------------------

export const COOK = { id: 9004, name: 'Test Cook' };

/** A line as the board and the record send it. */
export function rawEntry(overrides: Raw = {}): Raw {
  const id = overrides.id ?? 11;
  return {
    id,
    data: { check_time: '06:05', display_temp: 4.5, actual_temp: 3.5 },
    flag: 'ok',
    corrective_action: null,
    check_time: '06:05',
    is_late: false,
    by: COOK.name,
    by_id: COOK.id,
    entered_at: '06:07',
    entered_on: TODAY,
    edited: false,
    edited_by: null,
    summary: '4.5° · 3.5°',
    ...overrides,
  };
}

export function rawSlot(overrides: Raw = {}): Raw {
  return { label: '1st check', time: '06:00', member: null, status: 'due', entry_id: null, ...overrides };
}

/** A tile of the board; `temp_log` for Chiller 1 unless overridden. */
export function rawTile(overrides: Raw = {}): Raw {
  return {
    key: 'temp_log:u7',
    form: 'temp_log',
    title: 'Test Chiller 1',
    subtitle: 'Chiller / freezer temperature',
    group: 'Chillers and freezers',
    icon: 'thermo',
    ref: 'FSMS_REC_08.B',
    cadence: 'day',
    unit_id: 7,
    unit_type: 'chiller',
    has_display: null,
    service: null,
    date: TODAY,
    period_end: TODAY,
    record: null,
    slots: [rawSlot({ label: '1st check', time: '06:00', status: 'due' }), rawSlot({ label: '2nd check', time: '14:00', status: 'upcoming' })],
    entries: [],
    state: 'due',
    as_needed: false,
    can_enter: true,
    ...overrides,
  };
}

export function rawRecord(overrides: Raw = {}): Raw {
  return { id: 501, status: 'open', verified_by: null, verified_at: null, submitted_by: null, reject_reason: null, ...overrides };
}

/** The answer of the `record` read. */
export function rawRecordAnswer(overrides: Raw = {}): Raw {
  const id = overrides.id ?? 501;
  const { id: _ignored, ...rest } = overrides;
  return {
    record: {
      id,
      status: 'open',
      form: 'temp_log',
      date: TODAY,
      service: null,
      unit: 'Test Chiller 1',
      outlet: 'Test Kitchen',
      verified_by: null,
      verified_at: null,
      submitted_by: null,
      reject_reason: null,
      ...(rest.record ?? {}),
    },
    entries: rest.entries ?? [rawEntry()],
    history: rest.history ?? [
      { action: 'created', by: 'Test Cook', at: '22 Nov 06:07', entry_id: null, lines: [] },
      { action: 'entry_added', by: 'Test Cook', at: '22 Nov 06:07', entry_id: 11, lines: ['4.5° · 3.5°'] },
    ],
    can_verify: rest.can_verify ?? false,
    can_reopen: rest.can_reopen ?? false,
    can_submit: rest.can_submit ?? true,
  };
}

export function rawBoard(overrides: Raw = {}): Raw {
  return {
    date: TODAY,
    today: TODAY,
    now: '14:05',
    tiles: [rawTile()],
    checklist: [
      { id: 1, name: 'Test floor', frequency: 'D', due: true },
      { id: 2, name: 'Test oven', frequency: 'W', due: false },
    ],
    staff: [
      { id: 5, name: 'Test Cook One' },
      { id: 6, name: 'Test Cook Two' },
    ],
    service_times: { breakfast: '06:30', lunch: '12:00', dinner: '18:30' },
    ...overrides,
  };
}


export function defaultEvaluate(data: Raw): Raw {
  const actual = Number(data.actual_temp);
  if (data.actual_temp !== undefined && data.actual_temp !== '' && Number.isFinite(actual) && actual > 8) {
    return { flag: 'deviation', messages: [`Actual ${actual}°C is above the operational limit of 8°C`], blocking: null };
  }
  if (data.actual_temp !== undefined && data.actual_temp !== '' && Number.isFinite(actual) && actual >= 5) return { flag: 'warning', messages: [], blocking: null };
  return { flag: 'ok', messages: [], blocking: null };
}

export function defaultMe(): Raw {
  return { id: COOK.id, name: COOK.name, is_admin: false, can_verify: false, forms: ['temp_log', 'cooking', 'thawing', 'cleaning_checklist', 'personal_hygiene', 'dishwasher_temp'], outlets: null };
}

/** Decodes the `input` parameter of a read: base64url JSON. */
export function decodeInput(value: string | string[] | undefined): Raw {
  const text = Array.isArray(value) ? value[0] : value;
  if (!text) return {};
  return JSON.parse(Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as Raw;
}


/** A row of the day log: a line plus its record, title, form name and reference. */
export function rawLogRow(overrides: Raw = {}): Raw {
  return {
    ...rawEntry(overrides),
    record_id: 501,
    title: 'Test Chiller 1',
    subtitle: 'Chiller / freezer temperature',
    ref: 'FSMS_REC_08.B',
    sort: `${TODAY} 06:07:00`,
    ...overrides,
  };
}

/** The `sheet` answer of a tile of a form with checks: one row per day of the month. */
export function rawSheet(month = TODAY.slice(0, 7), overrides: Raw = {}): Raw {
  const rows: Raw[] = Array.from({ length: 30 }, (_, index): Raw => {
    const day = index + 1;
    const date = `${month}-${String(day).padStart(2, '0')}`;
    return { date, day, slots: [], entries: [], record: null, future: false };
  });
  rows[0] = {
    date: `${month}-01`,
    day: 1,
    slots: [rawSlot({ label: '1st check', time: '06:00', status: 'ok', entry_id: 11 }), rawSlot({ label: '2nd check', time: '14:00', status: 'deviation', entry_id: 12 }), rawSlot({ label: '3rd check', time: '22:00', status: 'missed' })],
    entries: [rawEntry({ id: 11 }), rawEntry({ id: 12, flag: 'deviation', summary: '9.5° · 9.0°', check_time: '14:10' })],
    record: rawRecord({ id: 501, status: 'verified' }),
    future: false,
  };
  rows[1] = { ...rows[1], slots: [rawSlot({ label: '1st check', time: '06:00', status: 'overdue' }), rawSlot({ label: '2nd check', time: '14:00', status: 'upcoming' }), rawSlot({ label: '3rd check', time: '22:00', status: 'upcoming' })], future: true };
  return {
    title: 'Test Chiller 1',
    form: FORMS.temp_log,
    fields: FORMS.temp_log.fields,
    outlet: 'Test Kitchen',
    month: 'November 2026',
    rows,
    slot_labels: ['1st check', '2nd check', '3rd check'],
    slot_times: ['06:00', '14:00', '22:00'],
    ...overrides,
  };
}

/** A tile as the app reads it (the parsed form of rawTile), for a test of a pure function. */
export function tileOf(overrides: Raw = {}): FsmsTile {
  const board = parseBoard(rawBoard({ tiles: [rawTile(overrides)] }));
  if (!board || board.tiles.length === 0) throw new Error('The fixture tile does not parse');
  return board.tiles[0];
}

/** A line as the app reads it (the parsed form of rawEntry). */
export function entryOf(overrides: Raw = {}): FsmsEntry {
  return tileOf({ entries: [rawEntry(overrides)] }).entries[0];
}
