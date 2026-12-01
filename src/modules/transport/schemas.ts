/**
 * The transport module's data rules (wave C plan section 8; `docs/coraflow-native/api-v1/transport.md` of the portal).
 *
 * The first half reads the portal's answers with zod before a screen sees them. They are read tolerantly, as the other operations
 * modules read theirs: a number may arrive as a JSON number or as a decimal text; a key a newer server adds is ignored; a trip or a
 * refuel that cannot be drawn (no id, litres that are not a number) is left out of its list instead of failing the whole month; but an
 * answer that is not the contract at all (no object, a month with no trips list) fails the load. The keys of the report's two maps are
 * data (a department as it was typed, a month) and are never rewritten.
 *
 * The second half is the forms: the rules of the trip form, the refuel sheet and the settings screen, each mirroring what the server
 * accepts (validation happens here first, so nothing the server would refuse is ever queued), and the bodies they send.
 */
import { z } from 'zod';

import { isValidYmd } from '@/features/datetime';
import { isMonthKey } from '@/features/opskit';

// ---------------------------------------------------------------------------------------------------------
// Limits the server keeps (TransportRequest of the portal)
// ---------------------------------------------------------------------------------------------------------

/** Litres of one trip: a decimal(10,2) column. */
export const MAX_LITERS = 10_000;
/** Guests and staff of one trip. */
export const MAX_COUNT = 10_000;
/** RPM of one trip: the server's limit is higher than the one for the other counts. */
export const MAX_RPM = 100_000;
/** Litres of one refuel. */
export const MAX_AMOUNT = 100_000;
/** Dollars per litre. */
export const MAX_PRICE = 1000;
/** The tank, the reserve and the average use per hour. */
export const MAX_CAPACITY = 100_000;
/** Route, department (of a trip) and remarks. */
export const MAX_NAME = 255;
export const MAX_REMARKS = 500;
/** The department list of the settings. */
export const MAX_DEPARTMENTS = 50;
export const MAX_DEPARTMENT_NAME = 50;

/** A clock as the server reads it: "HH:MM", 24 hours. */
export const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

// ---------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------

/** One trip of the log. `date` is "YYYY-MM-DD", the clocks "HH:MM"; an empty text where the website stored none. */
export interface Trip {
  id: number;
  date: string;
  route: string;
  departure: string;
  arrival: string;
  /** The server's arithmetic: the time between the two clocks, 0 for a run that crosses midnight. */
  engine_hours: number;
  fuel_liters: number;
  /** The server's arithmetic: the litres at the price of the trip's date. */
  fuel_cost: number;
  fuel_cost_per_liter: number;
  rpm: number;
  guests: number;
  staff: number;
  department: string;
  remarks: string;
  /** The value stored with the trip (the website's own field; the app never sends it). */
  fuel_balance: number;
  created_at: string | null;
}

export interface Refuel {
  id: number;
  date: string;
  requested_amount: number;
  actual_amount: number;
  remarks: string;
  created_at: string | null;
}

export interface MonthTotals {
  trips: number;
  fuel: number;
  cost: number;
  guests: number;
  staff: number;
  refueled: number;
}

/** What `GET /transport/trips?month=` answers: one month of the log. */
export interface TransportMonth {
  /** "YYYY-MM". */
  month: string;
  /** True only when the month's row has its locked flag set (nothing in the portal sets it by closing a month). */
  locked: boolean;
  opening_fuel: number;
  /** The balance of this month: opening, plus refuels up to the tank, minus the litres used, never below 0. */
  current_fuel: number;
  trips: Trip[];
  refuels: Refuel[];
  /** Every month with a row, oldest first, and always the month asked for. */
  available_months: string[];
  totals: MonthTotals;
}

export interface FuelPrice {
  /** "YYYY-MM-DD", or null when the server could not read its date. */
  date: string | null;
  cost: number;
}

export interface TransportSettings {
  fuel_cost_per_liter: number;
  avg_fuel_usage_per_hour: number;
  /** The balance the website last stored for the running month. The month screen shows the month's own `current_fuel`. */
  current_fuel: number;
  tank_capacity: number;
  reserve_capacity: number;
  departments: string[];
  fuel_cost_history: FuelPrice[];
}

export interface DepartmentStat {
  trips: number;
  fuel_used: number;
  cost: number;
  guests: number;
  staff: number;
}

export interface MonthSummary {
  trips: number;
  fuel_used: number;
  cost: number;
}

/** What `GET /transport/report?month=` answers. */
export interface TransportReport {
  month: string;
  /** Keyed by the department as it was typed on the trip ("Unassigned" for none). */
  department_stats: Record<string, DepartmentStat>;
  total_trips: number;
  total_cost: number;
  fuel_cost_history: FuelPrice[];
  current_fuel_cost: number;
  /** Keyed by month. Covers every month there is. */
  monthly_summary: Record<string, MonthSummary>;
}

/** 201 of `POST /transport/trips`: the trip as the server stored it, and the balance of its month. */
export interface TripAnswer {
  trip: Trip;
  current_fuel: number;
}

export interface RefuelAnswer {
  refuel: Refuel;
  current_fuel: number;
}

/** `POST /transport/months/{month}/close`. */
export interface CloseAnswer {
  closing_fuel: number;
  /** "YYYY-MM". */
  next_month: string;
}

/** The body of `POST /transport/trips`. The date and the two clocks are required; the rest is optional. */
export interface NewTripBody {
  date: string;
  departure: string;
  arrival: string;
  route?: string;
  fuel_liters?: number;
  rpm?: number;
  guests?: number;
  staff?: number;
  department?: string;
  remarks?: string;
}

/** The body of `PATCH /transport/trips/{id}`: the fields that changed, each only when sent. */
export type PatchTripBody = Partial<NewTripBody>;

export interface NewRefuelBody {
  date: string;
  requested_amount: number;
  actual_amount: number;
  remarks?: string;
}

export interface SettingsBody {
  fuel_cost_per_liter?: number;
  avg_fuel_usage_per_hour?: number;
  tank_capacity?: number;
  reserve_capacity?: number;
  /** Replaces the whole list. */
  departments?: string[];
}

// ---------------------------------------------------------------------------------------------------------
// Reading the answers
// ---------------------------------------------------------------------------------------------------------

const text = z.string().catch('');
const optionalText = z.string().nullable().catch(null);

/** A number from a JSON number or a decimal text. Missing, null or empty is 0. Anything else fails the parse. */
const amount = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((value) => {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'string') return value.trim() === '' ? 0 : Number(value);
    return value;
  })
  .refine((value) => Number.isFinite(value), { message: 'Not a number' });

/** Like `amount`, but a number the screen can draw without (a total, a balance): what cannot be read is 0. */
const lenientAmount = amount.catch(0);
const whole = amount.transform((value) => Math.trunc(value));

const tripSchema = z.object({
  id: z.coerce.number().int().positive(),
  date: optionalText,
  route: text,
  departure: text,
  arrival: text,
  engine_hours: amount,
  fuel_liters: amount,
  fuel_cost: amount,
  fuel_cost_per_liter: amount,
  rpm: whole,
  guests: whole,
  staff: whole,
  department: text,
  remarks: text,
  fuel_balance: lenientAmount,
  created_at: optionalText,
});

const refuelSchema = z.object({
  id: z.coerce.number().int().positive(),
  date: optionalText,
  requested_amount: amount,
  actual_amount: amount,
  remarks: text,
  created_at: optionalText,
});

/** One trip from an answer, or null when it is not one (no id, a number that cannot be read). */
export function parseTrip(raw: unknown): Trip | null {
  const parsed = tripSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { ...parsed.data, date: parsed.data.date ?? '' };
}

export function parseRefuel(raw: unknown): Refuel | null {
  const parsed = refuelSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { ...parsed.data, date: parsed.data.date ?? '' };
}

const totalsSchema = z
  .object({
    trips: lenientAmount,
    fuel: lenientAmount,
    cost: lenientAmount,
    guests: lenientAmount,
    staff: lenientAmount,
    refueled: lenientAmount,
  })
  .nullish()
  .transform((totals) => totals ?? { trips: 0, fuel: 0, cost: 0, guests: 0, staff: 0, refueled: 0 });

/** A list where a row that cannot be drawn is left out; a list that is not a list is empty. */
function rowsOf<T>(row: (raw: unknown) => T | null, emptyWhenMissing = false) {
  const list = z.array(z.unknown());
  return (emptyWhenMissing ? list.catch([]) : list).transform((rows) => rows.map(row).filter((item): item is T => item !== null));
}

/** A list of trips: a trip that cannot be read is left out. A missing or broken list is what makes an answer "not a month". */
const tripList = rowsOf<Trip>(parseTrip);

const monthSchema = z.object({
  month: text,
  locked: z.boolean().catch(false),
  opening_fuel: lenientAmount,
  current_fuel: lenientAmount,
  trips: tripList,
  refuels: rowsOf<Refuel>(parseRefuel, true),
  available_months: z.array(z.string()).nullish().transform((list) => list ?? []),
  totals: totalsSchema,
});

/** A month of the log, or null when the answer is not one (no object, no trips list). */
export function parseMonth(raw: unknown): TransportMonth | null {
  const parsed = monthSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const priceSchema = z.object({
  date: optionalText,
  cost: amount,
});

function parsePrice(raw: unknown): FuelPrice | null {
  const parsed = priceSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Like `amount`, for a setting the server may leave out of its answer: a missing key reads as 0. (A plain `amount` under a key makes
 * zod 4 demand the key.)
 */
const amountOrZero = amount
  .optional()
  .transform((value) => value ?? 0);

const priceList = rowsOf<FuelPrice>(parsePrice, true);

const settingsSchema = z.object({
  fuel_cost_per_liter: amountOrZero,
  avg_fuel_usage_per_hour: amountOrZero,
  current_fuel: lenientAmount,
  tank_capacity: amountOrZero,
  reserve_capacity: amountOrZero,
  departments: z
    .array(z.unknown())
    .nullish()
    .transform((list) =>
      (list ?? []).filter((item) => typeof item === 'string' || typeof item === 'number').map(String).filter((item) => item.trim() !== ''),
    ),
  fuel_cost_history: priceList,
});

export function parseSettings(raw: unknown): TransportSettings | null {
  const parsed = settingsSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const departmentStatSchema = z.object({
  trips: lenientAmount,
  fuel_used: lenientAmount,
  cost: lenientAmount,
  guests: lenientAmount,
  staff: lenientAmount,
});

const monthSummarySchema = z.object({
  trips: lenientAmount,
  fuel_used: lenientAmount,
  cost: lenientAmount,
});

const reportSchema = z.object({
  month: text,
  department_stats: z.record(z.string(), departmentStatSchema).catch({}),
  total_trips: lenientAmount,
  total_cost: lenientAmount,
  fuel_cost_history: priceList,
  current_fuel_cost: lenientAmount,
  monthly_summary: z.record(z.string(), monthSummarySchema).catch({}),
});

export function parseReport(raw: unknown): TransportReport | null {
  const parsed = reportSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const currentFuel = z.union([z.number(), z.string()]).transform((value) => Number(value)).refine((value) => Number.isFinite(value), { message: 'Not a number' });

/** `POST /transport/trips`: the trip and the balance, or null when either is missing. */
export function parseTripAnswer(raw: unknown): TripAnswer | null {
  const parsed = z
    .object({ trip: z.unknown().transform((value) => parseTrip(value)), current_fuel: currentFuel })
    .safeParse(raw);
  const trip = parsed.success ? parsed.data.trip : null;
  if (!parsed.success || trip === null) return null;
  return { trip, current_fuel: parsed.data.current_fuel };
}

export function parseRefuelAnswer(raw: unknown): RefuelAnswer | null {
  const parsed = z
    .object({ refuel: z.unknown().transform((value) => parseRefuel(value)), current_fuel: currentFuel })
    .safeParse(raw);
  const refuel = parsed.success ? parsed.data.refuel : null;
  if (!parsed.success || refuel === null) return null;
  return { refuel, current_fuel: parsed.data.current_fuel };
}

const nextMonth = z.string().refine((value) => isMonthKey(value), { message: 'Not a month' });

export function parseCloseAnswer(raw: unknown): CloseAnswer | null {
  const parsed = z
    .object({ closing_fuel: z.union([z.number(), z.string()]).transform(Number).refine(Number.isFinite), next_month: nextMonth })
    .safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** A queued body as this module wrote it, or null (a body another version of the app queued is not shown as a row). */
export function parseQueuedTrip(raw: unknown): NewTripBody | null {
  const parsed = z
    .object({ date: z.string(), departure: z.string(), arrival: z.string(), route: text.optional(), fuel_liters: z.number().optional(), rpm: z.number().optional(), guests: z.number().optional(), staff: z.number().optional(), department: text.optional(), remarks: text.optional() })
    .safeParse(raw);
  if (!parsed.success || parsed.data.date.slice(0, 7).length !== 7 || !isMonthKey(parsed.data.date.slice(0, 7))) return null;
  return parsed.data;
}

export function parseQueuedRefuel(raw: unknown): NewRefuelBody | null {
  const parsed = z
    .object({ date: z.string(), requested_amount: z.number(), actual_amount: z.number(), remarks: text.optional() })
    .safeParse(raw);
  if (!parsed.success || !isMonthKey(parsed.data.date.slice(0, 7))) return null;
  return parsed.data;
}

// ---------------------------------------------------------------------------------------------------------
// Reading what a person typed
// ---------------------------------------------------------------------------------------------------------

/** A non-negative decimal as typed: digits, optional decimals, no sign ("12", "12.5", " 400.50 "). */
const DECIMAL_TEXT = /^\d+(?:\.\d+)?$/;

/** What is wrong with a number a person typed. */
export type AmountProblem = 'empty' | 'not-a-number' | 'not-whole' | 'below-minimum' | 'above-maximum';

export interface AmountRule {
  /** Whole numbers only (RPM, guests, staff). */
  integer?: boolean;
  /** The smallest value allowed, including it. Default 0. */
  minimum?: number;
  /** The largest value allowed, including it. */
  maximum: number;
}

/** What is wrong with a number as typed, or null when it is fine. An empty text is "empty". */
export function amountProblem(text: string, rule: AmountRule): AmountProblem | null {
  const trimmed = text.trim();
  if (trimmed === '') return 'empty';
  if (!DECIMAL_TEXT.test(trimmed)) return 'not-a-number';
  const value = Number(trimmed);
  if (rule.integer && !Number.isInteger(value)) return 'not-whole';
  if (value < (rule.minimum ?? 0)) return 'below-minimum';
  if (value > rule.maximum) return 'above-maximum';
  return null;
}

/** The number a person typed (nothing wrong with it: check it with `amountProblem` first). An empty text is null. */
export function readAmount(text: string): number | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : Number(trimmed);
}

// ---------------------------------------------------------------------------------------------------------
// The trip form
// ---------------------------------------------------------------------------------------------------------

/** The trip form as the person fills it in. Numbers are text, so a decimal can be typed and cleared. */
export interface TripFormValues {
  /** "YYYY-MM-DD". */
  date: string;
  route: string;
  /** "HH:MM". */
  departure: string;
  arrival: string;
  fuel_liters: string;
  rpm: string;
  guests: string;
  staff: string;
  /** "" for no department. */
  department: string;
  remarks: string;
}

export const MESSAGE_DATE_REQUIRED = 'Choose the date of the trip.';
export const MESSAGE_DATE_INVALID = 'That is not a real date.';
export const MESSAGE_DEPARTURE_REQUIRED = 'Choose the departure time.';
export const MESSAGE_ARRIVAL_REQUIRED = 'Choose the arrival time.';
export const MESSAGE_CLOCK_INVALID = 'Use a 24-hour time, from 00:00 to 23:59.';
export const MESSAGE_FUEL_INVALID = 'Enter the fuel used as a number, 0 or more.';
export const MESSAGE_COUNT_INVALID = 'Enter a whole number, 0 or more.';
export const MESSAGE_ROUTE_LONG = `Keep the route to ${MAX_NAME} characters.`;
export const MESSAGE_TRIP_DEPARTMENT_LONG = `Keep the department to ${MAX_NAME} characters.`;
export const MESSAGE_REMARKS_LONG = `Keep the remarks to ${MAX_REMARKS} characters.`;

export function emptyTripFormValues(today: string): TripFormValues {
  return { date: today, route: '', departure: '', arrival: '', fuel_liters: '', rpm: '', guests: '', staff: '', department: '', remarks: '' };
}

/** Writes a number a trip holds as the text of its field: nothing for zero. */
const fieldText = (value: number) => (value > 0 ? String(value) : '');

/** The form as an edit starts: the trip as the server holds it. */
export function tripFormValuesOf(trip: Trip): TripFormValues {
  return {
    date: trip.date,
    route: trip.route,
    departure: trip.departure,
    arrival: trip.arrival,
    fuel_liters: fieldText(trip.fuel_liters),
    rpm: fieldText(trip.rpm),
    guests: fieldText(trip.guests),
    staff: fieldText(trip.staff),
    department: trip.department,
    remarks: trip.remarks,
  };
}

type Issue = { path: (string | number)[]; message: string };

/**
 * A form rule in words: the fields of a form and what is wrong with them, in reading order. Used by the zod schemas below.
 *
 * `stored` is the trip as the server holds it, for an edit. The website does not require an arrival, so a trip it saved may have
 * an empty one. A date or time that was blank on the server and is still blank is then not asked for: the edit does not send it,
 * and the server checks only what is sent. Anything typed must still be a real date or a 24-hour time.
 */
function tripProblems(values: TripFormValues, stored?: Pick<Trip, 'date' | 'departure' | 'arrival'>): Issue[] {
  const issues: Issue[] = [];
  const fail = (path: keyof TripFormValues, message: string) => issues.push({ path: [path], message });
  const blankBefore = (field: 'date' | 'departure' | 'arrival') => stored !== undefined && stored[field].trim() === '';

  const date = values.date.trim();
  if (date === '') {
    if (!blankBefore('date')) fail('date', MESSAGE_DATE_REQUIRED);
  } else if (!isValidYmd(date)) fail('date', MESSAGE_DATE_INVALID);

  for (const field of ['departure', 'arrival'] as const) {
    const clock = values[field].trim();
    if (clock === '') {
      if (!blankBefore(field)) fail(field, field === 'departure' ? MESSAGE_DEPARTURE_REQUIRED : MESSAGE_ARRIVAL_REQUIRED);
    } else if (!CLOCK.test(clock)) fail(field, MESSAGE_CLOCK_INVALID);
  }

  if (values.route.trim().length > MAX_NAME) fail('route', MESSAGE_ROUTE_LONG);

  const fuel = amountProblem(values.fuel_liters, { maximum: MAX_LITERS });
  if (fuel !== null && fuel !== 'empty') fail('fuel_liters', MESSAGE_FUEL_INVALID);
  for (const field of ['rpm', 'guests', 'staff'] as const) {
    const problem = amountProblem(values[field], { integer: true, maximum: field === 'rpm' ? MAX_RPM : MAX_COUNT });
    if (problem !== null && problem !== 'empty') fail(field, MESSAGE_COUNT_INVALID);
  }

  if (values.department.trim().length > MAX_NAME) fail('department', MESSAGE_TRIP_DEPARTMENT_LONG);
  if (values.remarks.trim().length > MAX_REMARKS) fail('remarks', MESSAGE_REMARKS_LONG);
  return issues;
}

const tripFormShape = z.object({
  date: z.string(),
  route: z.string(),
  departure: z.string(),
  arrival: z.string(),
  fuel_liters: z.string(),
  rpm: z.string(),
  guests: z.string(),
  staff: z.string(),
  department: z.string(),
  remarks: z.string(),
});

/** The rule of the new trip form: what the server would refuse is named under its field, before anything is queued. */
export const tripFormSchema = tripFormShape.superRefine((values, context) => {
  for (const issue of tripProblems(values)) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
});

/**
 * The rule of the edit form of `trip`: as a new trip's, except that a date, departure or arrival the server holds blank may stay
 * blank (the website does not require an arrival, and the edit sends only what changed).
 */
export function tripEditSchemaOf(trip: Pick<Trip, 'date' | 'departure' | 'arrival'>) {
  return tripFormShape.superRefine((values, context) => {
    for (const issue of tripProblems(values, trip)) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  });
}

/**
 * The department to send. A name picked from the chips (`chips`: the settings' list, and for an edit the department the trip
 * already has) is sent exactly as it is held, so the report never splits one department in two by its case. A name typed into the
 * text field the form shows when the list did not load is sent in capitals, as the settings keep their names.
 */
function departmentToSend(text: string, chips: readonly string[] = []): string {
  const trimmed = text.trim();
  return chips.includes(trimmed) ? trimmed : normalizeDepartment(trimmed);
}

/**
 * The body of a new trip: the numbers the person typed as numbers, and nothing for what was left empty. A department picked from
 * `chips` (the settings' list) is sent as the list holds it; one that was typed is sent in capitals, as the settings keep their
 * names: the report counts trips by the department as it was written on the trip, so "front office" and "FRONT OFFICE" would be
 * two departments.
 */
export function tripBody(values: TripFormValues, chips?: readonly string[]): NewTripBody {
  const body: NewTripBody = { date: values.date.trim(), departure: values.departure.trim(), arrival: values.arrival.trim() };
  const route = values.route.trim();
  if (route !== '') body.route = route;
  for (const field of ['fuel_liters', 'rpm', 'guests', 'staff'] as const) {
    const value = readAmount(values[field]);
    if (value !== null && value > 0) body[field] = value;
  }
  const department = departmentToSend(values.department, chips);
  if (department !== '') body.department = department;
  const remarks = values.remarks.trim();
  if (remarks !== '') body.remarks = remarks;
  return body;
}

/**
 * The body of an edit: only the fields that changed. A date or time the website left blank and that is still blank is not sent
 * (and `tripEditSchemaOf` lets it stay blank), so it never blocks a change to something else.
 * A number that was cleared is a real 0 and a text that was cleared a real "", which is how the server is told to clear them.
 * A department changed to one of `chips` (the settings' list), or back to the trip's own, is sent exactly as it is held; one that
 * was typed is sent in capitals, as a new trip's is. One that was left alone is not sent, so it stays as it is.
 * The app never sends `fuel_balance`: the website's own value stays as it is.
 */
export function changedTripFields(trip: Trip, values: TripFormValues, chips: readonly string[] = []): PatchTripBody {
  const same = (a: string, b: string) => a.trim() === b.trim();
  const body: PatchTripBody = {};
  if (!same(values.date, trip.date)) body.date = values.date.trim();
  if (!same(values.departure, trip.departure)) body.departure = values.departure.trim();
  if (!same(values.arrival, trip.arrival)) body.arrival = values.arrival.trim();
  if (!same(values.route, trip.route)) body.route = values.route.trim();
  if (!same(values.department, trip.department)) body.department = departmentToSend(values.department, [...chips, trip.department]);
  if (!same(values.remarks, trip.remarks)) body.remarks = values.remarks.trim();
  for (const field of ['fuel_liters', 'rpm', 'guests', 'staff'] as const) {
    const typed = readAmount(values[field]) ?? 0;
    if (typed !== trip[field]) body[field] = typed;
  }
  return body;
}

// ---------------------------------------------------------------------------------------------------------
// The refuel sheet
// ---------------------------------------------------------------------------------------------------------

export interface RefuelFormValues {
  /** "YYYY-MM-DD". Always sent: a refuel queued at the jetty must keep the day it happened, not the day it was sent. */
  date: string;
  requested_amount: string;
  actual_amount: string;
  remarks: string;
}

export const MESSAGE_REFUEL_DATE_REQUIRED = 'Choose the date of the refuel.';
export const MESSAGE_REFUEL_DATE_OUTSIDE = 'That day is outside this month. Choose a day in it.';
export const MESSAGE_REQUESTED_REQUIRED = 'Enter the requested litres.';
export const MESSAGE_REQUESTED_INVALID = 'Requested litres must be a number, 0 or more.';
export const MESSAGE_ACTUAL_REQUIRED = 'Enter the actual litres.';
export const MESSAGE_ACTUAL_ABOVE_ZERO = 'Actual litres must be above 0.';
export const MESSAGE_ACTUAL_INVALID = 'Actual litres must be a number above 0.';

export function emptyRefuelFormValues(today: string): RefuelFormValues {
  return { date: today, requested_amount: '', actual_amount: '', remarks: '' };
}

/**
 * The rule of the refuel sheet for the month that runs from `first` to `last` ("YYYY-MM-DD"; a bound left out is open): what the
 * server would refuse is named under its field, and so is a day outside the month. The server files a refuel under the month of
 * its date, while the home lists it in the month the sheet was opened on, so the two must be the same month.
 */
export function refuelFormSchemaOf(first?: string, last?: string) {
  return z
    .object({ date: z.string(), requested_amount: z.string(), actual_amount: z.string(), remarks: z.string() })
    .superRefine((values, context) => {
      for (const issue of refuelProblems(values, first, last)) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    });
}

/** The same rule for a refuel that may fall on any day. */
export const refuelFormSchema = refuelFormSchemaOf();

function refuelProblems(values: RefuelFormValues, first?: string, last?: string): Issue[] {
  const issues: Issue[] = [];
  const fail = (path: string, message: string) => issues.push({ path: [path], message });

  const date = values.date.trim();
  if (date === '') fail('date', MESSAGE_REFUEL_DATE_REQUIRED);
  else if (!isValidYmd(date)) fail('date', MESSAGE_DATE_INVALID);
  // "YYYY-MM-DD" days compare as texts.
  else if ((first !== undefined && date < first) || (last !== undefined && date > last)) fail('date', MESSAGE_REFUEL_DATE_OUTSIDE);

  const requested = amountProblem(values.requested_amount, { maximum: MAX_AMOUNT });
  if (requested === 'empty') fail('requested_amount', MESSAGE_REQUESTED_REQUIRED);
  else if (requested !== null) fail('requested_amount', MESSAGE_REQUESTED_INVALID);

  const actual = amountProblem(values.actual_amount, { minimum: 0, maximum: MAX_AMOUNT });
  if (actual === 'empty') fail('actual_amount', MESSAGE_ACTUAL_REQUIRED);
  else if (actual !== null) fail('actual_amount', MESSAGE_ACTUAL_INVALID);
  else if (readAmount(values.actual_amount) === 0) fail('actual_amount', MESSAGE_ACTUAL_ABOVE_ZERO);

  if (values.remarks.trim().length > MAX_REMARKS) fail('remarks', MESSAGE_REMARKS_LONG);
  return issues;
}

export function refuelBody(values: RefuelFormValues): NewRefuelBody {
  const body: NewRefuelBody = {
    date: values.date.trim(),
    requested_amount: readAmount(values.requested_amount) ?? 0,
    actual_amount: readAmount(values.actual_amount) ?? 0,
  };
  const remarks = values.remarks.trim();
  if (remarks !== '') body.remarks = remarks;
  return body;
}

// ---------------------------------------------------------------------------------------------------------
// The settings screen
// ---------------------------------------------------------------------------------------------------------

export interface SettingsFormValues {
  fuel_cost_per_liter: string;
  avg_fuel_usage_per_hour: string;
  tank_capacity: string;
  reserve_capacity: string;
  departments: string[];
}

export const MESSAGE_PRICE_INVALID = 'Enter the price per litre as a number, 0 or more.';
export const MESSAGE_PRICE_MAXIMUM = `The price per litre can be at most ${MAX_PRICE}.`;
export const MESSAGE_USAGE_INVALID = 'Enter the average use per hour as a number, 0 or more.';
export const MESSAGE_TANK_INVALID = 'Enter the tank capacity as a number, 0 or more.';
export const MESSAGE_RESERVE_INVALID = 'Enter the reserve capacity as a number, 0 or more.';
export const MESSAGE_CAPACITY_MAXIMUM = 'That is more than the server can hold.';
export const MESSAGE_DEPARTMENTS_INVALID = 'Each department needs a short name, once.';

export function settingsFormValuesOf(settings: TransportSettings): SettingsFormValues {
  return {
    fuel_cost_per_liter: String(settings.fuel_cost_per_liter),
    avg_fuel_usage_per_hour: String(settings.avg_fuel_usage_per_hour),
    tank_capacity: String(settings.tank_capacity),
    reserve_capacity: String(settings.reserve_capacity),
    departments: [...settings.departments],
  };
}

/** A department name as the website stores it: trimmed and in capitals ("Front Office" is "FRONT OFFICE"). Empty stays empty. */
export function normalizeDepartment(text: string): string {
  return text.trim().toUpperCase();
}

export const MESSAGE_DEPARTMENT_NAME_REQUIRED = 'Type a name for the department.';
export const MESSAGE_DEPARTMENT_LONG = `Keep the name to ${MAX_DEPARTMENT_NAME} characters.`;
export const MESSAGE_DEPARTMENTS_FULL = `The list can hold ${MAX_DEPARTMENTS} departments.`;

/** "HR is already on the list." */
export const departmentThereAlready = (name: string): string => `${name} is already on the list.`;

/**
 * What is wrong with a department about to join the list, in words for under the field, or null when it may join. The list is the
 * one the form holds now (what the person has added and has not yet removed).
 */
export function departmentProblem(text: string, list: readonly string[]): string | null {
  const name = normalizeDepartment(text);
  if (name === '') return MESSAGE_DEPARTMENT_NAME_REQUIRED;
  if (name.length > MAX_DEPARTMENT_NAME) return MESSAGE_DEPARTMENT_LONG;
  if (list.some((item) => normalizeDepartment(item) === name)) return departmentThereAlready(name);
  if (list.length >= MAX_DEPARTMENTS) return MESSAGE_DEPARTMENTS_FULL;
  return null;
}

function settingsProblems(values: SettingsFormValues): Issue[] {
  const issues: Issue[] = [];
  const fail = (path: string, message: string) => issues.push({ path: [path], message });

  const price = amountProblem(values.fuel_cost_per_liter, { maximum: MAX_PRICE });
  if (price !== null) fail('fuel_cost_per_liter', price === 'above-maximum' ? MESSAGE_PRICE_MAXIMUM : MESSAGE_PRICE_INVALID);

  const usage = amountProblem(values.avg_fuel_usage_per_hour, { maximum: MAX_CAPACITY });
  if (usage !== null) fail('avg_fuel_usage_per_hour', usage === 'above-maximum' ? MESSAGE_CAPACITY_MAXIMUM : MESSAGE_USAGE_INVALID);

  const tank = amountProblem(values.tank_capacity, { maximum: MAX_CAPACITY });
  if (tank !== null) fail('tank_capacity', tank === 'above-maximum' ? MESSAGE_CAPACITY_MAXIMUM : MESSAGE_TANK_INVALID);

  const reserve = amountProblem(values.reserve_capacity, { maximum: MAX_CAPACITY });
  if (reserve !== null) fail('reserve_capacity', reserve === 'above-maximum' ? MESSAGE_CAPACITY_MAXIMUM : MESSAGE_RESERVE_INVALID);

  const names = values.departments.map(normalizeDepartment);
  const tooMany = names.length > MAX_DEPARTMENTS;
  const bad = names.some((name, index) => name === '' || name.length > MAX_DEPARTMENT_NAME || names.indexOf(name) !== index);
  if (tooMany || bad) fail('departments', MESSAGE_DEPARTMENTS_INVALID);
  return issues;
}

export const settingsFormSchema = z
  .object({
    fuel_cost_per_liter: z.string(),
    avg_fuel_usage_per_hour: z.string(),
    tank_capacity: z.string(),
    reserve_capacity: z.string(),
    departments: z.array(z.string()),
  })
  .superRefine((values, context) => {
    for (const issue of settingsProblems(values)) context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  });

/**
 * The body of `PUT /transport/settings`: every setting. The departments go as the form holds them: the names the server sent are
 * not rewritten (a name the website stored in other case stays, so trips filed under it keep matching it), and a name added on
 * this phone is already in capitals (`addDepartment`), as the website keeps the ones it adds.
 */
export function settingsBody(values: SettingsFormValues): SettingsBody {
  return {
    fuel_cost_per_liter: readAmount(values.fuel_cost_per_liter) ?? 0,
    avg_fuel_usage_per_hour: readAmount(values.avg_fuel_usage_per_hour) ?? 0,
    tank_capacity: readAmount(values.tank_capacity) ?? 0,
    reserve_capacity: readAmount(values.reserve_capacity) ?? 0,
    departments: [...values.departments],
  };
}
