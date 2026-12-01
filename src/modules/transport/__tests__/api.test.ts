/**
 * The calls of the transport module (api.ts): every path, query and body the module sends, checked against the stand-in portal, and
 * the two writes that may wait on the phone as outbox entries.
 */
import { configureApi, isApiError, type FetchLike } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { FAKE_BASE_URL, createFakeServer, type FakeServer } from '@/testing/fakeServer';

import {
  BASE,
  KIND_REFUEL_CREATE,
  KIND_TRIP_CREATE,
  TRANSPORT_MODULE,
  UnreadableAnswerError,
  closeMonth,
  deleteRefuel,
  deleteTrip,
  exportDownload,
  fetchMonth,
  fetchReport,
  fetchSettings,
  refuelCreateEntry,
  saveSettings,
  tripCreateEntry,
  unlockMonth,
  updateTrip,
} from '../api';
import { MONTH, XLSX_MIME, createPortal, installTransportRoutes, type TransportPortal } from '../testing/portal';

let server: FakeServer;
let portal: TransportPortal;
let token: string;

beforeEach(() => {
  server = createFakeServer();
  portal = installTransportRoutes(server, createPortal());
  token = server.issueToken('admin');
  configureApi({
    baseUrl: FAKE_BASE_URL,
    appVersion: '3.0.0',
    buildNumber: '200',
    platform: 'ios',
    fetch: server.fetch as FetchLike,
    getToken: () => token,
    random: () => 0,
  });
});

afterEach(() => {
  resetApiConfig();
});

describe('the reads', () => {
  it('reads a month with its query, and hands the screen the checked answer', async () => {
    const { data, meta } = await fetchMonth(MONTH);
    expect(server.requests('GET /transport/trips')[0].query).toEqual({ month: MONTH });
    expect(server.requests('GET /transport/trips')[0].bearer).toBe(token);
    expect(data.month).toBe(MONTH);
    expect(data.trips.map((trip) => trip.id)).toEqual([501, 502]);
    expect(data.current_fuel).toBe(642);
    expect(meta).toEqual({});
  });

  it("reads the settings and the report of a month, each with its own path", async () => {
    const settings = await fetchSettings();
    expect(server.requests('GET /transport/settings')).toHaveLength(1);
    expect(settings.data.departments).toEqual(['FO', 'HR', 'ENG', 'HK']);
    expect(settings.data.tank_capacity).toBe(500);

    const report = await fetchReport(MONTH);
    expect(server.requests('GET /transport/report')[0].query).toEqual({ month: MONTH });
    expect(report.data.total_trips).toBe(2);
    expect(Object.keys(report.data.department_stats)).toEqual(['FO']);
  });

  it('an answer that is not what the route promises is refused with a sentence a person can read, not passed on', async () => {
    server.get('/transport/trips', { success: true, trips: 'not a list' });
    server.get('/transport/settings', 42);
    server.get('/transport/report', []);
    const waits = [fetchMonth(MONTH), fetchSettings(), fetchReport(MONTH)];
    for (const wait of waits) {
      await expect(wait).rejects.toBeInstanceOf(UnreadableAnswerError);
    }
    let caught: unknown;
    try {
      await fetchMonth(MONTH);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(UnreadableAnswerError);
    expect((caught as UnreadableAnswerError).message).toBe("We couldn't read that answer. Try again.");
    expect((caught as UnreadableAnswerError).code).toBe('unreadable');
    // It is not an API error: nothing about the session or the connection is wrong.
    expect(isApiError(caught)).toBe(false);
  });

  it('a read that is cancelled while it waits stops quietly', async () => {
    const controller = new AbortController();
    const wait = fetchMonth(MONTH, controller.signal);
    controller.abort();
    await expect(wait).rejects.toMatchObject({ code: 'aborted' });
  });
});

describe('the two writes that may wait on the phone', () => {
  it('are outbox entries: the module, the kind, a POST, and nothing else but the body', () => {
    const body = { date: '2026-11-22', departure: '08:00', arrival: '09:05', route: 'Resort to airport', fuel_liters: 12.5 };
    expect(tripCreateEntry(body)).toEqual({ module: TRANSPORT_MODULE, kind: 'trip.create', method: 'POST', path: '/transport/trips', body });
    expect(refuelCreateEntry({ date: '2026-11-22', requested_amount: 400, actual_amount: 380 })).toEqual({
      module: TRANSPORT_MODULE,
      kind: 'refuel.create',
      method: 'POST',
      path: '/transport/refuels',
      body: { date: '2026-11-22', requested_amount: 400, actual_amount: 380 },
    });
    expect(KIND_TRIP_CREATE).toBe('trip.create');
    expect(KIND_REFUEL_CREATE).toBe('refuel.create');
  });
});

describe('the writes that are online only', () => {
  it('patches a trip and answers the trip the server stored, with the balance', async () => {
    const answer = await updateTrip(501, { route: 'Resort to the airport', fuel_liters: 0 });
    const [sent] = server.requests('PATCH /transport/trips/501');
    expect(sent.body).toEqual({ route: 'Resort to the airport', fuel_liters: 0 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(answer.data.trip.route).toBe('Resort to the airport');
    expect(answer.data.trip.fuel_cost).toBe(0);
    expect(answer.data.current_fuel).toBe(672);
  });

  it('deletes a trip and a refuel, each with an Idempotency-Key', async () => {
    await deleteTrip(501);
    await deleteRefuel(77);
    expect(server.applied('DELETE /transport/trips/501')).toHaveLength(1);
    expect(server.applied('DELETE /transport/refuels/77')).toHaveLength(1);
    expect(server.requests('DELETE /transport/trips/501')[0].idempotencyKey).toBeTruthy();
    expect(portal.trips.map((trip) => trip.id)).not.toContain(501);
    // The refuel of the month before stays: only the one asked for is gone.
    expect(portal.refuels.map((refuel) => refuel.id)).toEqual([60]);
  });

  it('closes a month and answers the closing fuel and the month it carries over to; unlock clears the flag', async () => {
    portal.months[MONTH].locked = true;
    const closed = await closeMonth(MONTH);
    expect(server.applied('POST /transport/months/2026-11/close')).toHaveLength(1);
    expect(closed.data).toEqual({ closing_fuel: 642, next_month: '2026-12' });
    expect(portal.months['2026-12'].opening_fuel).toBe(642);

    await unlockMonth(MONTH);
    expect(server.applied('POST /transport/months/2026-11/unlock')).toHaveLength(1);
    expect(portal.months[MONTH].locked).toBe(false);
  });

  it('saves the settings and answers them', async () => {
    const saved = await saveSettings({ fuel_cost_per_liter: 1.75, departments: ['FO', 'DIVE'] });
    const [sent] = server.requests('PUT /transport/settings');
    expect(sent.body).toEqual({ fuel_cost_per_liter: 1.75, departments: ['FO', 'DIVE'] });
    expect(saved.data.fuel_cost_per_liter).toBe(1.75);
    expect(saved.data.departments).toEqual(['FO', 'DIVE']);
    const history = saved.data.fuel_cost_history;
    expect(history[history.length - 1]).toEqual({ date: '2026-11-24', cost: 1.75 });
  });

  it('passes a refusal on as it came, so a screen can read its status, code and reason', async () => {
    portal.months[MONTH].locked = true;
    const waits: [() => Promise<unknown>, string, string][] = [
      [() => updateTrip(501, { route: 'x' }), 'Cannot edit trip in locked month', 'month_locked'],
      [() => deleteTrip(501), 'Cannot delete trip from locked month', 'month_locked'],
      [() => deleteRefuel(77), 'Cannot delete refuel from locked month', 'month_locked'],
    ];
    for (const [wait, message, reason] of waits) {
      let caught: unknown;
      try {
        await wait();
      } catch (error) {
        caught = error;
      }
      expect(isApiError(caught)).toBe(true);
      expect(caught).toMatchObject({ status: 409, code: 'conflict', message, reason });
    }
    let caught: unknown;
    try {
      await updateTrip(999, { route: 'x' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ status: 404, code: 'not_found', message: 'Trip not found' });
  });
});

describe('the export', () => {
  it('downloads the workbook of the shown month, as a file named after it', () => {
    expect(exportDownload('2026-11')).toEqual({
      path: `${BASE}/export`,
      query: { month: '2026-11' },
      fileName: 'Transport trips, November 2026.xlsx',
      mime: XLSX_MIME,
    });
    expect(exportDownload('2027-01').fileName).toBe('Transport trips, January 2027.xlsx');
  });

  it('points at the route that answers the workbook', async () => {
    const download = exportDownload(MONTH);
    const response = await server.fetch(`https://portal.coracoraresorts.com/api/v1${download.path}?month=${MONTH}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    } as RequestInit);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(XLSX_MIME);
    expect(server.requests('GET /transport/export')[0].query).toEqual({ month: MONTH });
  });
});
