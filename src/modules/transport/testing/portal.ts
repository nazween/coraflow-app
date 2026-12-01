/**
 * A stand-in for the transport endpoints of the portal (wave C plan section 8, task C-BE-TRN-01), for tests only. It keeps the
 * trips, refuels and months in memory and answers as the real routes do: snake_case JSON, 201 for a new trip or refuel, 204 for a
 * delete, 409 `month_locked`, 404 for an unknown record or a month with no row, 422 with the website's own sentence for a refuel
 * that does not fit. Its arithmetic is the website's simple one (engine hours from the two times, cost from the litres and the
 * price, the month balance), so a test can check that the screen shows the SERVER's numbers and not its own.
 *
 * Everything here is made up: the routes, the litres and the prices belong to nobody.
 */
import { apiError, conflict, created, noContent, notFound, ok, reply, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

export type Raw = Record<string, any>;

/** The running month of the demo data and the one before it. */
export const MONTH = '2026-11';
export const PREVIOUS = '2026-10';

/** The tank: 500 litres plus a 200 litre reserve. */
export const TANK = 500;
export const RESERVE = 200;
export const PRICE = 1.5;
export const AVG_USE_PER_HOUR = 40;
export const DEPARTMENTS = ['FO', 'HR', 'ENG', 'HK'];

/** The MIME type of the workbook the export route answers. */
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The website's own sentences (TransportMessages of the portal). */
export const LOCKED_ADD_TRIP = 'Cannot add trip to a locked month';
export const LOCKED_EDIT_TRIP = 'Cannot edit trip in locked month';
export const LOCKED_DELETE_TRIP = 'Cannot delete trip from locked month';
export const LOCKED_ADD_REFUEL = 'Cannot add refuel to locked month';
export const LOCKED_DELETE_REFUEL = 'Cannot delete refuel from locked month';
export const TANK_SENTENCE = 'Cannot add 800L. Current balance is 100L, only 600L of space available in the 700L tank.';

export interface MonthRow {
  opening_fuel: number;
  closing_fuel: number | null;
  locked: boolean;
}

export interface TransportPortal {
  price: number;
  avgUsePerHour: number;
  tank: number;
  reserve: number;
  departments: string[];
  history: { date: string; cost: number }[];
  months: Record<string, MonthRow>;
  /** Every trip, in the API's own shape. */
  trips: Raw[];
  refuels: Raw[];
  nextId: number;
  /** When set, POST /transport/refuels answers 422 with this sentence and writes nothing. */
  refuelRefusal: string | null;
  /** When true, every transport route answers 403. */
  forbidden: boolean;
  /** What the last close answered. */
  lastClose: { closing_fuel: number; next_month: string } | null;
}

const pad2 = (value: number) => String(value).padStart(2, '0');

/** `minutes` after midnight on a day, as "HH:MM". */
export function at(day: string, minutes: number): string {
  return `${day}T${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}:00+05:00`;
}

/** A trip as `GET /transport/trips` lists it. */
export function rawTrip(overrides: Raw = {}): Raw {
  return {
    id: 501,
    date: '2026-11-20',
    route: 'Resort to airport',
    departure: '08:00',
    arrival: '08:45',
    engine_hours: 0.75,
    fuel_liters: 30,
    fuel_cost: 45,
    fuel_cost_per_liter: PRICE,
    rpm: 3200,
    guests: 6,
    staff: 2,
    department: 'FO',
    remarks: '',
    fuel_balance: 0,
    created_at: at('2026-11-20', 8 * 60 + 46),
    ...overrides,
  };
}

/** A refuel as `GET /transport/trips` lists it. */
export function rawRefuel(overrides: Raw = {}): Raw {
  return {
    id: 77,
    date: '2026-11-18',
    requested_amount: 400,
    actual_amount: 380,
    remarks: 'At the jetty',
    created_at: at('2026-11-18', 9 * 60 + 5),
    ...overrides,
  };
}

const DEFAULT_MONTHS = (): Record<string, MonthRow> => ({
  [PREVIOUS]: { opening_fuel: 0, closing_fuel: 320, locked: false },
  [MONTH]: { opening_fuel: 320, closing_fuel: null, locked: false },
});

const DEFAULT_HISTORY = () => [
  { date: '2026-06-01', cost: 1.2 },
  { date: '2026-10-01', cost: PRICE },
];

const DEFAULT_TRIPS = (): Raw[] => [
  rawTrip({ id: 400, date: '2026-10-28', route: 'Supply run', engine_hours: 2, fuel_liters: 80, fuel_cost: 120, guests: 0, staff: 3, department: 'ENG' }),
  rawTrip({ id: 502, date: '2026-11-22', route: 'Airport to resort', departure: '15:30', arrival: '16:10', engine_hours: 0.67, fuel_liters: 28, fuel_cost: 42, guests: 8, staff: 1, department: 'FO' }),
  rawTrip(),
];

const DEFAULT_REFUELS = (): Raw[] => [
  rawRefuel({ id: 60, date: '2026-10-25', requested_amount: 400, actual_amount: 400, remarks: '', created_at: at('2026-10-25', 8 * 60) }),
  rawRefuel(),
];

/**
 * The portal as a test starts from it: two trips and one refuel in the running month, and a trip, a refuel and a closed month before.
 * Every list, every month row and every price is copied, so that a write in one test can never reach the objects a test holds as
 * its fixtures.
 */
export function createPortal(overrides: Partial<TransportPortal> = {}): TransportPortal {
  const { months, trips, refuels, history, departments, ...rest } = overrides;
  const copyMonths = (rows: Record<string, MonthRow>) => Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, { ...row }]));
  return {
    price: PRICE,
    avgUsePerHour: AVG_USE_PER_HOUR,
    tank: TANK,
    reserve: RESERVE,
    departments: [...(departments ?? DEPARTMENTS)],
    history: (history ?? DEFAULT_HISTORY()).map((entry) => ({ ...entry })),
    months: copyMonths({ ...DEFAULT_MONTHS(), ...months }),
    trips: (trips ?? DEFAULT_TRIPS()).map((trip) => ({ ...trip })),
    refuels: (refuels ?? DEFAULT_REFUELS()).map((refuel) => ({ ...refuel })),
    nextId: 1000,
    refuelRefusal: null,
    forbidden: false,
    lastClose: null,
    ...rest,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The answers
// ---------------------------------------------------------------------------------------------------------

const byDate = (a: Raw, b: Raw) => String(a.date).localeCompare(String(b.date)) || String(a.departure ?? '').localeCompare(String(b.departure ?? ''));

const tripsOf = (portal: TransportPortal, month: string) => portal.trips.filter((trip) => String(trip.date).startsWith(month)).sort(byDate);
const refuelsOf = (portal: TransportPortal, month: string) => portal.refuels.filter((refuel) => String(refuel.date).startsWith(month)).sort(byDate);

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The balance of a month, as the website works it out: opening, plus refuels up to the tank, minus the litres used, never below 0. */
export function currentFuel(portal: TransportPortal, month: string): number {
  const row = portal.months[month];
  if (!row) return 0;
  let fuel = row.opening_fuel;
  for (const refuel of refuelsOf(portal, month)) fuel = Math.min(fuel + Number(refuel.actual_amount), portal.tank + portal.reserve);
  for (const trip of tripsOf(portal, month)) fuel -= Number(trip.fuel_liters);
  return Math.max(0, round2(fuel));
}

/** What `GET /transport/trips?month=` answers. */
export function monthAnswer(portal: TransportPortal, month: string): Raw {
  const trips = tripsOf(portal, month);
  const refuels = refuelsOf(portal, month);
  const row = portal.months[month];
  const available = [...new Set([...Object.keys(portal.months), month])].sort();
  const sum = (list: Raw[], key: string) => round2(list.reduce((total, item) => total + Number(item[key] ?? 0), 0));
  return {
    month,
    locked: row?.locked === true,
    opening_fuel: row?.opening_fuel ?? 0,
    current_fuel: currentFuel(portal, month),
    trips,
    refuels,
    available_months: available,
    totals: {
      trips: trips.length,
      fuel: sum(trips, 'fuel_liters'),
      cost: sum(trips, 'fuel_cost'),
      guests: sum(trips, 'guests'),
      staff: sum(trips, 'staff'),
      refueled: sum(refuels, 'actual_amount'),
    },
  };
}

export function settingsAnswer(portal: TransportPortal): Raw {
  return {
    fuel_cost_per_liter: portal.price,
    avg_fuel_usage_per_hour: portal.avgUsePerHour,
    current_fuel: currentFuel(portal, MONTH),
    tank_capacity: portal.tank,
    reserve_capacity: portal.reserve,
    departments: [...portal.departments],
    fuel_cost_history: portal.history.map((entry) => ({ ...entry })),
  };
}

/** What `GET /transport/report?month=` answers. */
export function reportAnswer(portal: TransportPortal, month: string): Raw {
  const departmentStats: Raw = {};
  for (const trip of tripsOf(portal, month)) {
    const name = trip.department || 'Unassigned';
    const stat = (departmentStats[name] ??= { trips: 0, fuel_used: 0, cost: 0, guests: 0, staff: 0 });
    stat.trips += 1;
    stat.fuel_used = round2(stat.fuel_used + Number(trip.fuel_liters ?? 0));
    stat.cost = round2(stat.cost + Number(trip.fuel_cost ?? 0));
    stat.guests += Number(trip.guests ?? 0);
    stat.staff += Number(trip.staff ?? 0);
  }
  const monthlySummary: Raw = {};
  for (const key of Object.keys(portal.months).sort()) {
    const trips = tripsOf(portal, key);
    monthlySummary[key] = {
      trips: trips.length,
      fuel_used: round2(trips.reduce((total, trip) => total + Number(trip.fuel_liters ?? 0), 0)),
      cost: round2(trips.reduce((total, trip) => total + Number(trip.fuel_cost ?? 0), 0)),
    };
  }
  const trips = tripsOf(portal, month);
  return {
    month,
    department_stats: departmentStats,
    total_trips: trips.length,
    total_cost: round2(trips.reduce((total, trip) => total + Number(trip.fuel_cost ?? 0), 0)),
    fuel_cost_history: portal.history.map((entry) => ({ ...entry })),
    current_fuel_cost: portal.price,
    monthly_summary: monthlySummary,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The writes
// ---------------------------------------------------------------------------------------------------------

const locked = (reason: string, message: string) => conflict(reason, message);

function tripView(trip: Raw): Raw {
  return { ...trip };
}

/** Engine hours as the website counts them: the time between the two clocks, or 0 when the arrival is not later. */
function engineHours(departure: string, arrival: string): number {
  const minutes = (text: string) => {
    const [hh, mm] = String(text ?? '').split(':').map(Number);
    return Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : Number.NaN;
  };
  const from = minutes(departure);
  const to = minutes(arrival);
  return to > from ? round2((to - from) / 60) : 0;
}

function checkId(id: string): FakeReply | null {
  return /^\d+$/.test(id) ? null : notFound('Trip not found');
}

/** Installs every transport route on the fake server. Answers the portal, so a test can change it. */
export function installTransportRoutes(server: FakeServer, portal: TransportPortal): TransportPortal {
  const guard = (): FakeReply | null => (portal.forbidden ? apiError('forbidden', "You don't have access to this.", 403) : null);
  const monthOf = (request: FakeRequest) => (typeof request.query.month === 'string' && /^\d{4}-\d{2}$/.test(request.query.month) ? request.query.month : MONTH);
  const body = (request: FakeRequest) => (typeof request.body === 'object' && request.body !== null ? (request.body as Raw) : {});

  server.get('/transport/trips', (request) => guard() ?? ok(monthAnswer(portal, monthOf(request))));
  server.get('/transport/settings', () => guard() ?? ok(settingsAnswer(portal)));
  server.get('/transport/report', (request) => guard() ?? ok(reportAnswer(portal, monthOf(request))));
  // The XLSX: a few bytes that stand for the workbook, with the headers the real route sends.
  server.get('/transport/export', (request) =>
    guard() ??
    reply(200, new Uint8Array([80, 75, 3, 4]), {
      'content-type': XLSX_MIME,
      'content-disposition': `attachment; filename=transport-trips-${monthOf(request)}.xlsx`,
    }),
  );

  server.post(
    '/transport/trips',
    (request) => {
      const refused = guard();
      if (refused) return refused;
      const input = body(request);
      const missing = (['date', 'departure', 'arrival'] as const).filter((key) => typeof input[key] !== 'string' || input[key] === '');
      if (missing.length > 0) {
        return apiError(
          'validation_failed',
          'Please check the form.',
          422,
          { fields: Object.fromEntries(missing.map((key) => [key, ['This field is required.']])) },
        );
      }
      if (portal.months[String(input.date).slice(0, 7)]?.locked === true) return locked('month_locked', LOCKED_ADD_TRIP);
      const litres = Number(input.fuel_liters ?? 0);
      const trip = rawTrip({
        id: portal.nextId++,
        date: input.date,
        route: input.route ?? '',
        departure: input.departure,
        arrival: input.arrival,
        engine_hours: engineHours(input.departure, input.arrival),
        fuel_liters: litres,
        fuel_cost: round2(litres * portal.price),
        fuel_cost_per_liter: portal.price,
        rpm: Number(input.rpm ?? 0),
        guests: Number(input.guests ?? 0),
        staff: Number(input.staff ?? 0),
        department: input.department ?? '',
        remarks: input.remarks ?? '',
        fuel_balance: Number(input.fuel_balance ?? 0),
        created_at: at('2026-11-24', 12 * 60),
      });
      portal.trips.push(trip);
      const month = String(input.date).slice(0, 7);
      portal.months[month] ??= { opening_fuel: 0, closing_fuel: null, locked: false };
      return created({ trip: tripView(trip), current_fuel: currentFuel(portal, month) });
    },
    { idempotency: 'required' },
  );

  server.patch('/transport/trips/:id', (request) => {
    const refused = guard();
    if (refused) return refused;
    const bad = checkId(request.params.id);
    if (bad) return bad;
    const trip = portal.trips.find((item) => item.id === Number(request.params.id));
    if (!trip) return notFound('Trip not found');
    if (portal.months[String(trip.date).slice(0, 7)]?.locked === true) return locked('month_locked', LOCKED_EDIT_TRIP);
    const input = body(request);
    const date = typeof input.date === 'string' ? input.date : trip.date;
    if (date.slice(0, 7) !== String(trip.date).slice(0, 7)) return apiError('validation_failed', 'A trip stays in the month it was logged in.', 422, { fields: { date: ['A trip stays in the month it was logged in.'] } });
    trip.date = date;
    for (const key of ['route', 'departure', 'arrival', 'department', 'remarks']) if (input[key] !== undefined) trip[key] = input[key] ?? '';
    for (const key of ['fuel_liters', 'fuel_balance', 'rpm', 'guests', 'staff']) if (input[key] != null) trip[key] = Number(input[key]);
    trip.engine_hours = engineHours(trip.departure, trip.arrival);
    trip.fuel_cost = round2(Number(trip.fuel_liters) * Number(trip.fuel_cost_per_liter || portal.price));
    return ok({ trip: tripView(trip), current_fuel: currentFuel(portal, String(trip.date).slice(0, 7)) });
  });

  server.delete(
    '/transport/trips/:id',
    (request) => {
      const refused = guard();
      if (refused) return refused;
      const bad = checkId(request.params.id);
      if (bad) return bad;
      const index = portal.trips.findIndex((item) => item.id === Number(request.params.id));
      if (index < 0) return notFound('Trip not found');
      const month = String(portal.trips[index].date).slice(0, 7);
      if (portal.months[month]?.locked === true) return locked('month_locked', LOCKED_DELETE_TRIP);
      portal.trips.splice(index, 1);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.post(
    '/transport/refuels',
    (request) => {
      const refused = guard();
      if (refused) return refused;
      const input = body(request);
      const month = String(input.date ?? MONTH).slice(0, 7);
      if (portal.months[month]?.locked === true) return locked('month_locked', LOCKED_ADD_REFUEL);
      if (portal.refuelRefusal !== null) return apiError('validation_failed', portal.refuelRefusal, 422);
      const refuel = rawRefuel({
        id: portal.nextId++,
        date: input.date ?? MONTH,
        requested_amount: Number(input.requested_amount),
        actual_amount: Number(input.actual_amount),
        remarks: input.remarks ?? '',
        created_at: at('2026-11-24', 12 * 60),
      });
      portal.refuels.push(refuel);
      portal.months[month] ??= { opening_fuel: 0, closing_fuel: null, locked: false };
      return created({ refuel: { ...refuel }, current_fuel: currentFuel(portal, month) });
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/transport/refuels/:id',
    (request) => {
      const refused = guard();
      if (refused) return refused;
      if (!/^\d+$/.test(request.params.id)) return notFound('Refuel not found');
      const index = portal.refuels.findIndex((item) => item.id === Number(request.params.id));
      if (index < 0) return notFound('Refuel not found');
      const month = String(portal.refuels[index].date).slice(0, 7);
      if (portal.months[month]?.locked === true) return locked('month_locked', LOCKED_DELETE_REFUEL);
      portal.refuels.splice(index, 1);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.put('/transport/settings', (request) => {
    const refused = guard();
    if (refused) return refused;
    const input = body(request);
    if (typeof input.fuel_cost_per_liter === 'number') {
      if (input.fuel_cost_per_liter !== portal.price) portal.history.push({ date: '2026-11-24', cost: input.fuel_cost_per_liter });
      portal.price = input.fuel_cost_per_liter;
    }
    if (typeof input.avg_fuel_usage_per_hour === 'number') portal.avgUsePerHour = input.avg_fuel_usage_per_hour;
    if (typeof input.tank_capacity === 'number') portal.tank = input.tank_capacity;
    if (typeof input.reserve_capacity === 'number') portal.reserve = input.reserve_capacity;
    if (Array.isArray(input.departments)) portal.departments = input.departments.map(String);
    return ok(settingsAnswer(portal));
  });

  server.post(
    '/transport/months/:month/close',
    (request) => {
      const refused = guard();
      if (refused) return refused;
      const month = request.params.month;
      if (!/^\d{4}-\d{2}$/.test(month)) return apiError('validation_failed', 'Please check the form.', 422, { fields: { month: ['The month field must be a valid month.'] } });
      if (!portal.months[month]) return notFound('Month not found');
      const closingFuel = currentFuel(portal, month);
      portal.months[month].closing_fuel = closingFuel;
      const [year, number] = month.split('-').map(Number);
      const next = `${number === 12 ? year + 1 : year}-${pad2(number === 12 ? 1 : number + 1)}`;
      if (portal.months[next]) portal.months[next].opening_fuel = closingFuel;
      else portal.months[next] = { opening_fuel: closingFuel, closing_fuel: null, locked: false };
      portal.lastClose = { closing_fuel: closingFuel, next_month: next };
      return ok(portal.lastClose);
    },
    { idempotency: 'required' },
  );

  server.post(
    '/transport/months/:month/unlock',
    (request) => {
      const refused = guard();
      if (refused) return refused;
      const month = request.params.month;
      if (!/^\d{4}-\d{2}$/.test(month)) return apiError('validation_failed', 'Please check the form.', 422, { fields: { month: ['The month field must be a valid month.'] } });
      portal.months[month] ??= { opening_fuel: 0, closing_fuel: null, locked: false };
      portal.months[month].locked = false;
      return noContent();
    },
    { idempotency: 'required' },
  );

  return portal;
}
