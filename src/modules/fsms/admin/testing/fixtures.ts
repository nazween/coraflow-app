/**
 * The made-up data of the reports, settings and access tests (C-APP-FSMS-02), in the shape of the portal's answers. The routes that
 * answer with them are in portal.ts. Everything here belongs to nobody: the people, the kitchens, the equipment and the numbers
 * are invented, as in the board's fixtures (../../board/testing/fixtures.ts).
 */
import { monthName } from '../../board/dates';
import { OUTLETS, TODAY } from '../../board/testing/fixtures';

export type Raw = Record<string, any>;

export { OUTLETS, TODAY };

export const THIS_MONTH = TODAY.slice(0, 7);

// ---------------------------------------------------------------------------------------------------------
// Settings (the answer of `settings_get`)
// ---------------------------------------------------------------------------------------------------------

export const SETTINGS_OUTLETS: Raw[] = [
  {
    id: 2,
    name: 'Test Kitchen',
    sort_order: 1,
    is_active: true,
    forms: ['cooking', 'thawing', 'cleaning_checklist', 'personal_hygiene'],
    services: ['breakfast', 'lunch', 'dinner'],
  },
  { id: 3, name: 'Test Bakery', sort_order: 2, is_active: false, forms: ['thawing'], services: ['breakfast'] },
];

export const SETTINGS_UNITS: Raw[] = [
  { id: 7, outlet_id: 2, name: 'Test Chiller 1', type: 'chiller', has_display: true, check_times: [], is_active: true },
  { id: 8, outlet_id: 2, name: 'Test Freezer 1', type: 'freezer', has_display: true, check_times: [], is_active: true },
  { id: 9, outlet_id: 3, name: 'Test Dishwasher', type: 'dishwasher', has_display: false, check_times: ['10:00', '15:00'], is_active: false },
];

/** Rows of `fsms_check_items` as the query builder returns them: `is_active` is 0 or 1, not true or false. */
export const CHECK_ITEMS: Raw[] = [
  { id: 21, outlet_id: 2, name: 'Test prep table', frequency: 'D', sort_order: 0, is_active: 1, created_at: '2026-11-01 08:00:00', updated_at: null },
  { id: 22, outlet_id: 2, name: 'Test oven', frequency: 'W', sort_order: 1, is_active: 1, created_at: '2026-11-01 08:00:00', updated_at: null },
  { id: 23, outlet_id: 2, name: 'Test hood', frequency: 'M', sort_order: 2, is_active: 0, created_at: '2026-11-01 08:00:00', updated_at: null },
  { id: 24, outlet_id: 3, name: 'Test counter', frequency: 'D', sort_order: 0, is_active: 1, created_at: '2026-11-01 08:00:00', updated_at: null },
];

/** Rows of `fsms_staff`, the hygiene roster, as the query builder returns them. */
export const ROSTER: Raw[] = [
  { id: 31, outlet_id: 2, name: 'Test Cook', is_active: 1, created_at: '2026-11-01 08:00:00', updated_at: null },
  { id: 32, outlet_id: 2, name: 'Test Steward', is_active: 0, created_at: '2026-11-01 08:00:00', updated_at: null },
];

export const LIMIT_DEFAULTS: Raw = {
  chiller: { target: 5, op_limit: 8 },
  freezer: { target: -18, op_limit: -15 },
  dishwasher: { wash_min: 55, wash_max: 70, rinse_min: 82, surface_target: 71, surface_op: 68 },
  ph_meter: { tolerance: 0.1 },
  thawing: { min: 1, max: 5, use_days: 3 },
};

/** The limits in force: the chiller target and the pH meter tolerance were changed from their defaults. */
export const LIMITS: Raw = {
  chiller: { target: 4, op_limit: 8 },
  freezer: { target: -18, op_limit: -15 },
  dishwasher: { wash_min: 55, wash_max: 70, rinse_min: 82, surface_target: 71, surface_op: 68 },
  ph_meter: { tolerance: 0.2 },
  thawing: { min: 1, max: 5, use_days: 3 },
};

export const SERVICE_TIMES: Raw = { breakfast: '06:30', lunch: '12:00', dinner: '18:30' };

export const FORM_TIMES: Raw = { temp_log: ['06:00', '14:00', '22:00'], dishwasher_temp: ['10:00', '15:00'] };

export function rawSettings(overrides: Raw = {}): Raw {
  return {
    outlets: SETTINGS_OUTLETS,
    units: SETTINGS_UNITS,
    check_items: CHECK_ITEMS,
    staff: ROSTER,
    limits: LIMITS,
    limit_defaults: LIMIT_DEFAULTS,
    service_times: SERVICE_TIMES,
    form_times: FORM_TIMES,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The report (the answer of the `report` read)
// ---------------------------------------------------------------------------------------------------------

const day = (index: number): string => `${THIS_MONTH}-${String(index).padStart(2, '0')}`;

export function rawReport(month: string = THIS_MONTH, overrides: Raw = {}): Raw {
  return {
    month: monthName(month),
    to: TODAY,
    per: [
      {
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
      },
      {
        key: 'temp_log:u8',
        title: 'Test Freezer 1',
        subtitle: 'Temperature',
        ref: 'FSMS_REC_08.B',
        form: 'temp_log',
        expected: 22,
        done: 22,
        missed: 0,
        deviations: 0,
        late: 2,
        as_needed: false,
      },
      {
        key: 'thawing',
        title: 'Thawing record',
        subtitle: 'Kitchen daily',
        ref: 'FSMS_REC_12.A',
        form: 'thawing',
        expected: 5,
        done: 5,
        missed: 0,
        deviations: 0,
        late: 0,
        as_needed: true,
      },
    ],
    missed: [
      { date: day(3), title: 'Test Chiller 1', subtitle: 'Temperature', check: '2nd check', due: '14:00', still_open: false, cadence: 'day' },
      { date: TODAY, title: 'Test Chiller 1', subtitle: 'Temperature', check: '3rd check', due: '22:00', still_open: true, cadence: 'day' },
    ],
    deviations: [
      {
        date: day(5),
        title: 'Test Chiller 1',
        subtitle: 'Temperature',
        ref: 'FSMS_REC_08.B',
        summary: '4° · 12°',
        time: '14:05',
        corrective: 'Moved the food to another chiller.',
        by: 'Test Cook',
      },
    ],
    people: [
      { id: 9004, name: 'Test Cook', entries: 40, late: 3, deviations: 1 },
      { id: 9005, name: 'Test Steward', entries: 5, late: 0, deviations: 0 },
    ],
    totals: { expected: 47, done: 45, missed: 2, deviations: 1, late: 3, done_on_schedule: 45, completion: 95.7, entries: 45, records: 10, verified: 6 },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Access (the answer of the `access_list` read) and the staff search
// ---------------------------------------------------------------------------------------------------------

export const PEOPLE: Raw[] = [
  {
    id: 7001,
    name: 'Test Admin',
    employee_no: 'TEST0001',
    department: 'Test Kitchen',
    position: 'Test manager',
    status: 'Active',
    portal_admin: true,
    has_access: true,
    fsms_role: 'admin',
    can_verify: true,
    forms: [],
    outlets: [],
  },
  {
    id: 7002,
    name: 'Test Verifier',
    employee_no: 'TEST0002',
    department: 'Test Kitchen',
    position: 'Test supervisor',
    status: 'Active',
    portal_admin: false,
    has_access: true,
    fsms_role: 'user',
    can_verify: true,
    forms: ['temp_log'],
    outlets: [2],
  },
  {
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
  },
  {
    id: 7004,
    name: 'Test Steward',
    employee_no: 'TEST0004',
    department: 'Test Kitchen',
    position: 'Test steward',
    status: 'Active',
    portal_admin: false,
    has_access: false,
    fsms_role: null,
    can_verify: false,
    forms: [],
    outlets: [],
  },
];

/** What `GET /events/staff-search` answers: active staff, made up. The last one has no portal account. */
export const STAFF_SEARCH: Raw[] = [
  { id: 7003, staff_id: 'TEST0003', name: 'Test Cook', department: 'Test Kitchen', position: 'Test cook', avatar_url: null },
  { id: 7010, staff_id: 'TEST0010', name: 'Test Gardener', department: 'Test Grounds', position: 'Test gardener', avatar_url: null },
  { id: null, staff_id: 'TEST0011', name: 'Test Visitor', department: null, position: null, avatar_url: null },
];
