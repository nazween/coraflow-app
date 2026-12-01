/**
 * The schemas of the transport module: the answers are checked before a screen sees them (mappers), and the forms refuse what the
 * server would refuse, before anything is queued.
 */
import type { z } from 'zod';

import {
  MAX_COUNT,
  MAX_DEPARTMENTS,
  MAX_DEPARTMENT_NAME,
  MAX_LITERS,
  MAX_RPM,
  MESSAGE_ACTUAL_ABOVE_ZERO,
  MESSAGE_ACTUAL_REQUIRED,
  MESSAGE_ARRIVAL_REQUIRED,
  MESSAGE_DATE_INVALID,
  MESSAGE_DATE_REQUIRED,
  MESSAGE_DEPARTURE_REQUIRED,
  MESSAGE_REFUEL_DATE_OUTSIDE,
  MESSAGE_REFUEL_DATE_REQUIRED,
  MESSAGE_REQUESTED_REQUIRED,
  MESSAGE_ROUTE_LONG,
  MESSAGE_TRIP_DEPARTMENT_LONG,
  changedTripFields,
  departmentProblem,
  emptyRefuelFormValues,
  emptyTripFormValues,
  normalizeDepartment,
  parseCloseAnswer,
  parseMonth,
  parseRefuel,
  parseRefuelAnswer,
  parseReport,
  parseSettings,
  parseTrip,
  parseTripAnswer,
  refuelBody,
  refuelFormSchema,
  refuelFormSchemaOf,
  settingsBody,
  settingsFormSchema,
  settingsFormValuesOf,
  tripBody,
  tripEditSchemaOf,
  tripFormSchema,
  tripFormValuesOf,
} from '../schemas';
import { MONTH, PREVIOUS, createPortal, monthAnswer, rawRefuel, rawTrip, reportAnswer, settingsAnswer } from '../testing/portal';

/** The issues of a form schema as `[field, sentence]` pairs, in the order the schema reports them. */
function issuesOf(schema: z.ZodType, values: unknown): [string, string][] {
  const result = schema.safeParse(values);
  if (result.success) return [];
  return result.error.issues.map((issue) => [issue.path.map(String).join('.'), issue.message]);
}

const filled = { ...emptyTripFormValues('2026-11-22'), departure: '08:00', arrival: '09:05', route: 'Resort to airport' };

describe('the answers of the portal, read tolerantly', () => {
  it('reads a month as the contract of transport.md, and a number that arrives as text as a number', () => {
    const portal = createPortal();
    const month = parseMonth(monthAnswer(portal, MONTH));
    expect(month).not.toBeNull();
    expect(month!.month).toBe(MONTH);
    expect(month!.locked).toBe(false);
    expect(month!.opening_fuel).toBe(320);
    expect(month!.current_fuel).toBeCloseTo(320 + 380 - 28 - 30, 2);
    expect(month!.available_months).toEqual([PREVIOUS, MONTH]);
    expect(month!.totals).toEqual({ trips: 2, fuel: 58, cost: 87, guests: 14, staff: 3, refueled: 380 });
    expect(month!.trips.map((trip) => trip.id)).toEqual([501, 502]);
    expect(month!.refuels.map((refuel) => refuel.id)).toEqual([77]);

    const asText = parseMonth({
      ...monthAnswer(portal, MONTH),
      current_fuel: '642',
      opening_fuel: '320.00',
      totals: { trips: '2', fuel: '58', cost: '87', guests: '14', staff: '3', refueled: '380' },
      trips: [{ ...rawTrip(), id: '501', fuel_liters: '30', engine_hours: '0.75', rpm: '3200' }],
    });
    expect(asText).not.toBeNull();
    expect(asText!.current_fuel).toBe(642);
    expect(asText!.opening_fuel).toBe(320);
    expect(asText!.totals.trips).toBe(2);
    expect(asText!.trips[0]).toMatchObject({ id: 501, fuel_liters: 30, engine_hours: 0.75, rpm: 3200 });
  });

  it('keeps every field of a trip and a refuel, and an empty text or a missing moment as empty', () => {
    const trip = parseTrip(rawTrip({ route: null, remarks: undefined, created_at: null }))!;
    expect(trip).toEqual({
      id: 501,
      date: '2026-11-20',
      route: '',
      departure: '08:00',
      arrival: '08:45',
      engine_hours: 0.75,
      fuel_liters: 30,
      fuel_cost: 45,
      fuel_cost_per_liter: 1.5,
      rpm: 3200,
      guests: 6,
      staff: 2,
      department: 'FO',
      remarks: '',
      fuel_balance: 0,
      created_at: null,
    });

    const refuel = parseRefuel({ ...rawRefuel(), amount: 380, remarks: null })!;
    expect(refuel).toEqual({
      id: 77,
      date: '2026-11-18',
      requested_amount: 400,
      actual_amount: 380,
      remarks: '',
      created_at: '2026-11-18T09:05:00+05:00',
    });
  });

  it('leaves out a trip or a refuel with no id, and refuses one whose litres are not a number', () => {
    expect(parseTrip(rawTrip({ id: 0 }))).toBeNull();
    expect(parseTrip(rawTrip({ id: null }))).toBeNull();
    expect(parseTrip(rawTrip({ fuel_liters: 'a lot' }))).toBeNull();
    expect(parseRefuel(rawRefuel({ id: -3 }))).toBeNull();
    expect(parseRefuel(rawRefuel({ actual_amount: {} }))).toBeNull();
  });

  it('a month with a broken row keeps the other rows; an answer with no trips list is not a month', () => {
    const portal = createPortal();
    const month = parseMonth({ ...monthAnswer(portal, MONTH), trips: [rawTrip(), { no: 'id' }, rawTrip({ id: 7, date: null })], locked: true });
    expect(month!.trips.map((trip) => trip.id)).toEqual([501, 7]);
    expect(month!.trips[1].date).toBe('');
    expect(month!.locked).toBe(true);

    expect(parseMonth({ month: MONTH, locked: false, opening_fuel: 0, current_fuel: 700 })).toBeNull();
    expect(parseMonth(null)).toBeNull();
    expect(parseMonth('trips')).toBeNull();
    // Missing lists and totals read as empty and zero, so a screen shows an empty month instead of failing.
    const bare = parseMonth({ month: MONTH, trips: [], refuels: 'none', totals: null, available_months: null, opening_fuel: null })!;
    expect(bare).toMatchObject({ refuels: [], totals: { trips: 0, fuel: 0, cost: 0, guests: 0, staff: 0, refueled: 0 }, available_months: [], opening_fuel: 0 });
  });

  it('reads the settings, the report and the answers of the writes', () => {
    const portal = createPortal();
    const settings = parseSettings(settingsAnswer(portal))!;
    expect(settings).toEqual({
      fuel_cost_per_liter: 1.5,
      avg_fuel_usage_per_hour: 40,
      current_fuel: 642,
      tank_capacity: 500,
      reserve_capacity: 200,
      departments: ['FO', 'HR', 'ENG', 'HK'],
      fuel_cost_history: [
        { date: '2026-06-01', cost: 1.2 },
        { date: '2026-10-01', cost: 1.5 },
      ],
    });
    expect(parseSettings({ fuel_cost_per_liter: '1.75', departments: ['FO', 3, null, ''], fuel_cost_history: [{ date: null, cost: '2' }, 'x'] })!).toEqual({
      fuel_cost_per_liter: 1.75,
      avg_fuel_usage_per_hour: 0,
      current_fuel: 0,
      tank_capacity: 0,
      reserve_capacity: 0,
      departments: ['FO', '3'],
      fuel_cost_history: [{ date: null, cost: 2 }],
    });

    const report = parseReport(reportAnswer(portal, MONTH))!;
    expect(report.month).toBe(MONTH);
    expect(report.total_trips).toBe(2);
    expect(report.total_cost).toBe(87);
    expect(report.current_fuel_cost).toBe(1.5);
    expect(report.department_stats).toEqual({
      FO: { trips: 2, fuel_used: 58, cost: 87, guests: 14, staff: 3 },
    });
    expect(report.monthly_summary).toEqual({
      [PREVIOUS]: { trips: 1, fuel_used: 80, cost: 120 },
      [MONTH]: { trips: 2, fuel_used: 58, cost: 87 },
    });
    // The keys of both maps are data: a department with a dot or a space in its name stays as it was typed.
    const keyed = parseReport(reportAnswer({ ...createPortal(), trips: [rawTrip({ department: 'Front Office' })] }, MONTH))!;
    expect(Object.keys(keyed.department_stats)).toEqual(['Front Office']);
    // An empty month has empty maps, never a broken answer.
    const emptyMonth = parseReport(reportAnswer(portal, '2027-03'));
    expect(emptyMonth!.department_stats).toEqual({});
    expect(parseReport(null)).toBeNull();

    expect(parseTripAnswer({ trip: rawTrip({ id: 9 }), current_fuel: '12.5' })).toEqual({ trip: expect.objectContaining({ id: 9 }), current_fuel: 12.5 });
    expect(parseTripAnswer({ current_fuel: 12.5 })).toBeNull();
    expect(parseTripAnswer({ trip: rawTrip({ id: 9 }) })).toBeNull();
    expect(parseRefuelAnswer({ refuel: rawRefuel({ id: 4 }), current_fuel: 700 })).toEqual({ refuel: expect.objectContaining({ id: 4 }), current_fuel: 700 });
    expect(parseRefuelAnswer({ refuel: rawRefuel({ id: 4 }) })).toBeNull();
    expect(parseCloseAnswer({ closing_fuel: '320.5', next_month: '2026-12' })).toEqual({ closing_fuel: 320.5, next_month: '2026-12' });
    expect(parseCloseAnswer({ closing_fuel: 1 })).toBeNull();
    expect(parseCloseAnswer({ closing_fuel: 1, next_month: 'December' })).toBeNull();
  });
});

describe('the trip form', () => {
  it('starts a new trip on the day given, with nothing else filled in', () => {
    expect(emptyTripFormValues('2026-11-22')).toEqual({
      date: '2026-11-22',
      route: '',
      departure: '',
      arrival: '',
      fuel_liters: '',
      rpm: '',
      guests: '',
      staff: '',
      department: '',
      remarks: '',
    });
  });

  it('is happy with a full trip and with every optional field left empty', () => {
    expect(issuesOf(tripFormSchema, filled)).toEqual([]);
    expect(issuesOf(tripFormSchema, { ...filled, route: '', fuel_liters: '', rpm: '', guests: '', staff: '', department: '', remarks: '' })).toEqual([]);
    expect(issuesOf(tripFormSchema, { ...filled, fuel_liters: '12.75', rpm: '3200', guests: '0', staff: ' 2 ' })).toEqual([]);
  });

  it('names the date, the departure and the arrival that are missing, and only them', () => {
    expect(issuesOf(tripFormSchema, emptyTripFormValues('2026-11-22'))).toEqual([
      ['departure', MESSAGE_DEPARTURE_REQUIRED],
      ['arrival', MESSAGE_ARRIVAL_REQUIRED],
    ]);
    expect(issuesOf(tripFormSchema, { ...emptyTripFormValues(''), route: 'x' })).toEqual([
      ['date', MESSAGE_DATE_REQUIRED],
      ['departure', MESSAGE_DEPARTURE_REQUIRED],
      ['arrival', MESSAGE_ARRIVAL_REQUIRED],
    ]);
  });

  it('refuses a day or a clock that does not exist', () => {
    expect(issuesOf(tripFormSchema, { ...filled, date: '2026-02-30' }).map(([field]) => field)).toEqual(['date']);
    expect(issuesOf(tripFormSchema, { ...filled, date: '22-11-2026' }).map(([field]) => field)).toEqual(['date']);
    expect(issuesOf(tripFormSchema, { ...filled, departure: '8:00' }).map(([field]) => field)).toEqual(['departure']);
    expect(issuesOf(tripFormSchema, { ...filled, departure: '24:10' }).map(([field]) => field)).toEqual(['departure']);
    expect(issuesOf(tripFormSchema, { ...filled, arrival: '09:60' }).map(([field]) => field)).toEqual(['arrival']);
    // An arrival earlier than the departure is a run that crosses midnight: the server accepts it, so does the form.
    expect(issuesOf(tripFormSchema, { ...filled, departure: '23:30', arrival: '00:15' })).toEqual([]);
  });

  it("refuses what the server refuses: a negative or odd number, a count that is not whole, a text that is too long", () => {
    expect(issuesOf(tripFormSchema, { ...filled, fuel_liters: '-5' }).map(([field]) => field)).toEqual(['fuel_liters']);
    expect(issuesOf(tripFormSchema, { ...filled, fuel_liters: 'five' }).map(([field]) => field)).toEqual(['fuel_liters']);
    expect(issuesOf(tripFormSchema, { ...filled, fuel_liters: String(MAX_LITERS + 1) }).map(([field]) => field)).toEqual(['fuel_liters']);
    expect(issuesOf(tripFormSchema, { ...filled, rpm: '3200.5' }).map(([field]) => field)).toEqual(['rpm']);
    expect(issuesOf(tripFormSchema, { ...filled, guests: '-1' }).map(([field]) => field)).toEqual(['guests']);
    expect(issuesOf(tripFormSchema, { ...filled, staff: 'half' }).map(([field]) => field)).toEqual(['staff']);
    expect(issuesOf(tripFormSchema, { ...filled, route: 'x'.repeat(256) }).map(([field]) => field)).toEqual(['route']);
    // Each too-long text is named under its own field, in words for that field.
    expect(issuesOf(tripFormSchema, { ...filled, route: 'x'.repeat(256) })).toEqual([['route', MESSAGE_ROUTE_LONG]]);
    expect(issuesOf(tripFormSchema, { ...filled, department: 'x'.repeat(256) })).toEqual([['department', MESSAGE_TRIP_DEPARTMENT_LONG]]);
    expect(issuesOf(tripFormSchema, { ...filled, department: 'x'.repeat(255) })).toEqual([]);
    expect(issuesOf(tripFormSchema, { ...filled, remarks: 'x'.repeat(501) }).map(([field]) => field)).toEqual(['remarks']);
    expect(issuesOf(tripFormSchema, { ...filled, department: 'x'.repeat(256) }).map(([field]) => field)).toEqual(['department']);
  });

  it("keeps to the server's limits: RPM may go higher than guests and staff, but no further than the server holds", () => {
    expect(issuesOf(tripFormSchema, { ...filled, rpm: String(MAX_COUNT + 1) })).toEqual([]);
    expect(issuesOf(tripFormSchema, { ...filled, rpm: String(MAX_RPM) })).toEqual([]);
    expect(issuesOf(tripFormSchema, { ...filled, rpm: String(MAX_RPM + 1) }).map(([field]) => field)).toEqual(['rpm']);
    expect(issuesOf(tripFormSchema, { ...filled, guests: String(MAX_COUNT + 1) }).map(([field]) => field)).toEqual(['guests']);
    expect(issuesOf(tripFormSchema, { ...filled, staff: String(MAX_COUNT + 1) }).map(([field]) => field)).toEqual(['staff']);
  });

  it('writes the body the server reads: numbers as numbers, nothing for what was left empty', () => {
    expect(tripBody({ ...filled, fuel_liters: ' 12.5 ', rpm: '3200', guests: '6', staff: '0', department: 'FO', remarks: '  Slow crossing  ' })).toEqual({
      date: '2026-11-22',
      departure: '08:00',
      arrival: '09:05',
      route: 'Resort to airport',
      fuel_liters: 12.5,
      rpm: 3200,
      guests: 6,
      department: 'FO',
      remarks: 'Slow crossing',
    });
    expect(tripBody({ ...filled, fuel_liters: '0', rpm: '', guests: '0', staff: '', department: '', remarks: '' })).toEqual({
      date: '2026-11-22',
      departure: '08:00',
      arrival: '09:05',
      route: 'Resort to airport',
    });
    // A department typed on this phone is sent in capitals, as the settings keep their names.
    expect(tripBody({ ...filled, department: ' front office ' }).department).toBe('FRONT OFFICE');
  });

  it('fills the form from a trip, and sends only the fields that were changed by the edit', () => {
    const trip = parseTrip(rawTrip({ fuel_liters: 30, rpm: 3200, guests: 6, staff: 2, remarks: 'Morning run' }))!;
    const values = tripFormValuesOf(trip);
    expect(values).toEqual({
      date: '2026-11-20',
      route: 'Resort to airport',
      departure: '08:00',
      arrival: '08:45',
      fuel_liters: '30',
      rpm: '3200',
      guests: '6',
      staff: '2',
      department: 'FO',
      remarks: 'Morning run',
    });
    expect(issuesOf(tripFormSchema, values)).toEqual([]);
    // Nothing changed: nothing to send (the server refuses a patch that carries nothing).
    expect(changedTripFields(trip, values)).toEqual({});
    // A changed time; a cleared number is a real 0; a cleared text is a real empty text.
    expect(changedTripFields(trip, { ...values, arrival: '09:00', fuel_liters: '', route: '  ', department: '', guests: '5' })).toEqual({
      arrival: '09:00',
      fuel_liters: 0,
      route: '',
      department: '',
      guests: 5,
    });
    // "30.0" is the same number as 30: it is not a change.
    expect(changedTripFields(trip, { ...values, fuel_liters: '30.0', staff: ' 2 ' })).toEqual({});
    // A department that was changed goes in capitals, as on a new trip.
    expect(changedTripFields(trip, { ...values, department: ' eng ' })).toEqual({ department: 'ENG' });
    // One the website stored in other case is left as it is when it was not touched.
    const stored = parseTrip(rawTrip({ department: 'Front Office' }))!;
    expect(changedTripFields(stored, tripFormValuesOf(stored))).toEqual({});
    expect(changedTripFields(stored, { ...tripFormValuesOf(stored), department: 'FRONT OFFICE' })).toEqual({ department: 'FRONT OFFICE' });
  });

  it('sends a department picked from the chips exactly as the settings hold it, and only a typed one in capitals', () => {
    const chips = ['FO', 'Front Office'];
    expect(tripBody({ ...filled, department: 'Front Office' }, chips).department).toBe('Front Office');
    expect(tripBody({ ...filled, department: 'front desk' }, chips).department).toBe('FRONT DESK');
    const trip = parseTrip(rawTrip({ department: 'Spa' }))!;
    expect(changedTripFields(trip, { ...tripFormValuesOf(trip), department: 'Front Office' }, chips)).toEqual({ department: 'Front Office' });
    // The trip's own department, picked again after another chip, is not rewritten either.
    const kept = parseTrip(rawTrip({ department: 'Old Name' }))!;
    expect(changedTripFields(kept, { ...tripFormValuesOf(kept), department: 'Old Name' }, chips)).toEqual({});
  });

  it('lets an edit keep a time the website left blank, and still checks what is typed', () => {
    const trip = parseTrip(rawTrip({ arrival: '' }))!;
    const values = tripFormValuesOf(trip);
    const edit = tripEditSchemaOf(trip);
    // The website does not require an arrival: a change to something else is not blocked, and the blank is not sent.
    expect(issuesOf(edit, { ...values, guests: '9' })).toEqual([]);
    expect(changedTripFields(trip, { ...values, guests: '9' })).toEqual({ guests: 9 });
    // A new trip still needs it, and a time that is typed must be a real one.
    expect(issuesOf(tripFormSchema, values)).toEqual([['arrival', MESSAGE_ARRIVAL_REQUIRED]]);
    expect(issuesOf(edit, { ...values, arrival: '25:00' }).map(([field]) => field)).toEqual(['arrival']);
    // A time the server holds may not be cleared.
    const full = parseTrip(rawTrip())!;
    expect(issuesOf(tripEditSchemaOf(full), { ...tripFormValuesOf(full), arrival: '' })).toEqual([['arrival', MESSAGE_ARRIVAL_REQUIRED]]);
  });
});

describe('the refuel form', () => {
  it('starts on the day given with nothing else filled in', () => {
    expect(emptyRefuelFormValues('2026-11-22')).toEqual({ date: '2026-11-22', requested_amount: '', actual_amount: '', remarks: '' });
  });

  it('needs the date, the requested litres and the actual litres, and the actual litres above zero', () => {
    const good = { date: '2026-11-22', requested_amount: '400', actual_amount: '380', remarks: '' };
    expect(issuesOf(refuelFormSchema, good)).toEqual([]);
    expect(issuesOf(refuelFormSchema, { ...good, requested_amount: '0' })).toEqual([]);
    expect(issuesOf(refuelFormSchema, { ...emptyRefuelFormValues(''), requested_amount: '0', actual_amount: '' })).toEqual([
      ['date', MESSAGE_REFUEL_DATE_REQUIRED],
      ['actual_amount', MESSAGE_ACTUAL_REQUIRED],
    ]);
    expect(issuesOf(refuelFormSchema, { ...good, requested_amount: '', actual_amount: '' })).toEqual([
      ['requested_amount', MESSAGE_REQUESTED_REQUIRED],
      ['actual_amount', MESSAGE_ACTUAL_REQUIRED],
    ]);
    expect(issuesOf(refuelFormSchema, { ...good, requested_amount: '-1' }).map(([field]) => field)).toEqual(['requested_amount']);
    expect(issuesOf(refuelFormSchema, { ...good, actual_amount: '0' })).toEqual([['actual_amount', MESSAGE_ACTUAL_ABOVE_ZERO]]);
    expect(issuesOf(refuelFormSchema, { ...good, actual_amount: '-9' }).map(([field]) => field)).toEqual(['actual_amount']);
    expect(issuesOf(refuelFormSchema, { ...good, actual_amount: 'a lot' }).map(([field]) => field)).toEqual(['actual_amount']);
    expect(issuesOf(refuelFormSchema, { ...good, date: '2026-13-01' }).map(([field]) => field)).toEqual(['date']);
    expect(issuesOf(refuelFormSchema, { ...good, remarks: 'x'.repeat(501) }).map(([field]) => field)).toEqual(['remarks']);
  });

  it('refuses a day outside the month the refuel belongs to, naming the date; a bound left out is open', () => {
    const good = { date: '2026-10-22', requested_amount: '400', actual_amount: '380', remarks: '' };
    const october = refuelFormSchemaOf('2026-10-01', '2026-10-31');
    // The first and the last day of the month are inside it.
    expect(issuesOf(october, good)).toEqual([]);
    expect(issuesOf(october, { ...good, date: '2026-10-01' })).toEqual([]);
    expect(issuesOf(october, { ...good, date: '2026-10-31' })).toEqual([]);
    // The day after the last one, the day before the first one and today of the demo date: all outside.
    expect(issuesOf(october, { ...good, date: '2026-11-01' })).toEqual([['date', MESSAGE_REFUEL_DATE_OUTSIDE]]);
    expect(issuesOf(october, { ...good, date: '2026-11-22' })).toEqual([['date', MESSAGE_REFUEL_DATE_OUTSIDE]]);
    expect(issuesOf(october, { ...good, date: '2026-09-30' })).toEqual([['date', MESSAGE_REFUEL_DATE_OUTSIDE]]);
    // A day that is not a date is said to be that.
    expect(issuesOf(october, { ...good, date: '2026-14-01' })).toEqual([['date', MESSAGE_DATE_INVALID]]);
    expect(issuesOf(refuelFormSchemaOf('2026-10-01'), { ...good, date: '2026-11-22' })).toEqual([]);
    expect(issuesOf(refuelFormSchemaOf(undefined, '2026-10-31'), { ...good, date: '2026-09-30' })).toEqual([]);
    // Without bounds any real day passes.
    expect(issuesOf(refuelFormSchema, { ...good, date: '2020-01-01' })).toEqual([]);
  });

  it('writes the body with numbers, and the remarks left out when empty', () => {
    expect(refuelBody({ date: '2026-11-22', requested_amount: ' 400.5 ', actual_amount: '380', remarks: ' At the jetty ' })).toEqual({
      date: '2026-11-22',
      requested_amount: 400.5,
      actual_amount: 380,
      remarks: 'At the jetty',
    });
    expect(refuelBody({ date: '2026-11-22', requested_amount: '400', actual_amount: '380', remarks: '   ' })).toEqual({
      date: '2026-11-22',
      requested_amount: 400,
      actual_amount: 380,
    });
  });
});

describe('the settings form', () => {
  it('fills from the settings and is happy with them unchanged', () => {
    const values = settingsFormValuesOf(parseSettings(settingsAnswer(createPortal()))!);
    expect(values).toEqual({
      fuel_cost_per_liter: '1.5',
      avg_fuel_usage_per_hour: '40',
      tank_capacity: '500',
      reserve_capacity: '200',
      departments: ['FO', 'HR', 'ENG', 'HK'],
    });
    expect(issuesOf(settingsFormSchema, values)).toEqual([]);
  });

  it('needs four numbers that are 0 or more, within the limits of the server', () => {
    const values = settingsFormValuesOf(parseSettings(settingsAnswer(createPortal()))!);
    const fields = (patch: Record<string, unknown>) => issuesOf(settingsFormSchema, { ...values, ...patch }).map(([field]) => field);
    expect(fields({ fuel_cost_per_liter: '' })).toEqual(['fuel_cost_per_liter']);
    expect(fields({ fuel_cost_per_liter: '-1' })).toEqual(['fuel_cost_per_liter']);
    expect(fields({ fuel_cost_per_liter: '1000.01' })).toEqual(['fuel_cost_per_liter']);
    expect(fields({ avg_fuel_usage_per_hour: 'x' })).toEqual(['avg_fuel_usage_per_hour']);
    expect(fields({ tank_capacity: '-5' })).toEqual(['tank_capacity']);
    expect(fields({ reserve_capacity: '100001' })).toEqual(['reserve_capacity']);
    expect(fields({ fuel_cost_per_liter: '0', avg_fuel_usage_per_hour: '0.5', tank_capacity: '700', reserve_capacity: '0' })).toEqual([]);
  });

  it('refuses a department that is empty, too long or there twice', () => {
    const values = settingsFormValuesOf(parseSettings(settingsAnswer(createPortal()))!);
    expect(issuesOf(settingsFormSchema, { ...values, departments: ['FO', ''] }).map(([field]) => field)).toEqual(['departments']);
    expect(issuesOf(settingsFormSchema, { ...values, departments: ['FO', 'x'.repeat(51)] }).map(([field]) => field)).toEqual(['departments']);
    expect(issuesOf(settingsFormSchema, { ...values, departments: ['FO', 'FO'] }).map(([field]) => field)).toEqual(['departments']);
    expect(issuesOf(settingsFormSchema, { ...values, departments: Array.from({ length: 51 }, (_, index) => `D${index}`) }).map(([field]) => field)).toEqual(['departments']);
    // An empty list is allowed: it empties the department choices.
    expect(issuesOf(settingsFormSchema, { ...values, departments: [] })).toEqual([]);
  });

  it('says, in words for under the field, why a department cannot join the list', () => {
    const list = ['FO', 'HR', 'ENG', 'HK'];
    expect(departmentProblem('   ', list)).toBe('Type a name for the department.');
    expect(departmentProblem('x'.repeat(MAX_DEPARTMENT_NAME + 1), list)).toBe(`Keep the name to ${MAX_DEPARTMENT_NAME} characters.`);
    // The website keeps names in capitals, so "hr" is already there, and so is a name typed with other spaces or case.
    expect(departmentProblem(' hr ', list)).toBe('HR is already on the list.');
    expect(departmentProblem('Dive shop', list)).toBeNull();
    const full = Array.from({ length: MAX_DEPARTMENTS }, (_, index) => `DEPT ${index + 1}`);
    expect(departmentProblem('One more', full)).toBe(`The list can hold ${MAX_DEPARTMENTS} departments.`);
    // A name that is there already is said to be there before the list is said to be full.
    expect(departmentProblem('DEPT 3', full)).toBe('DEPT 3 is already on the list.');
  });

  it("writes the body the server reads, with a new department in capitals as the website gives it and the other names as the server sent them", () => {
    expect(normalizeDepartment('  front office ')).toBe('FRONT OFFICE');
    expect(normalizeDepartment('fo')).toBe('FO');
    expect(normalizeDepartment('   ')).toBe('');
    expect(settingsBody({ fuel_cost_per_liter: ' 1.75 ', avg_fuel_usage_per_hour: '40', tank_capacity: '600', reserve_capacity: '200', departments: ['FO', 'ENG'] })).toEqual({
      fuel_cost_per_liter: 1.75,
      avg_fuel_usage_per_hour: 40,
      tank_capacity: 600,
      reserve_capacity: 200,
      departments: ['FO', 'ENG'],
    });
    // A name the website stored in other case is not rewritten by a save that did not touch it: trips are counted under it as it is.
    const values = { fuel_cost_per_liter: '1.75', avg_fuel_usage_per_hour: '40', tank_capacity: '600', reserve_capacity: '200', departments: ['FO', 'Front Office'] };
    expect(settingsBody(values).departments).toEqual(['FO', 'Front Office']);
  });
});
