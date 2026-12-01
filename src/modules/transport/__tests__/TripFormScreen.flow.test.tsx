/**
 * The trip form (`/m/transport/trip/new` and `/m/transport/trip/[id]`) against the stand-in portal (acceptance 3, 4 and 9): a new
 * trip marks what is missing before anything is queued, goes through the outbox (sent at once, or once when the phone is back
 * online), an edit sends only what changed and is online only, delete asks first, a locked month is read only and a 409 says so in
 * the server's words, and a refused trip can be fixed and sent again.
 */
import React from 'react';
import { configure, screen, waitFor, within } from '@testing-library/react-native';

import { getOutbox } from '@/lib/outbox';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createTestQueryClient, type FakeServer, type ScreenHarness } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { tripCreateEntry } from '../api';
import { transportKeys } from '../keys';
import { resetTransportOutbox } from '../outbox';
import { TripFormScreen } from '../screens/TripFormScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { openScreen, waiting, type OpenOptions } from '../testing/open';
import { LOCKED_DELETE_TRIP, LOCKED_EDIT_TRIP, MONTH, createPortal, monthAnswer, rawTrip } from '../testing/portal';
import { pick, pickDay, press, pressNamed, type, typeTime } from '../testing/ui';

configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetTransportOutbox();
  resetToasts();
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

interface FormOptions extends OpenOptions {
  id?: string;
  month?: string;
  date?: string;
  from?: string;
}

const openForm = (options: FormOptions = {}) =>
  openScreen(<TripFormScreen id={options.id} month={options.month} date={options.date} from={options.from} />, options);

type TripInput = Partial<{
  route: string;
  departure: [string, string];
  arrival: [string, string];
  fuel: string;
  rpm: string;
  guests: string;
  staff: string;
  department: string;
  remarks: string;
}>;

/** Types a trip into the form. The date stays on the day the form started with. */
async function fillTrip(input: TripInput): Promise<void> {
  if (input.route !== undefined) await type('transport-trip-route', input.route);
  if (input.departure) await typeTime('transport-trip-departure-box', input.departure[0], input.departure[1]);
  if (input.arrival) await typeTime('transport-trip-arrival-box', input.arrival[0], input.arrival[1]);
  if (input.fuel !== undefined) await type('transport-trip-fuel', input.fuel);
  if (input.rpm !== undefined) await type('transport-trip-rpm', input.rpm);
  if (input.guests !== undefined) await type('transport-trip-guests', input.guests);
  if (input.staff !== undefined) await type('transport-trip-staff', input.staff);
  if (input.department !== undefined) await pick(input.department);
  if (input.remarks !== undefined) await type('transport-trip-remarks', input.remarks);
}

/** Opens the date picker of the form (a sheet with a month grid). */
async function openDatePicker(): Promise<void> {
  await press('transport-trip-date-box');
  await screen.findByTestId('date-field-sheet');
}

// A route of its own: the stand-in portal already holds a trip called "Resort to airport", and a test must not find that one.
const FULL: TripInput = {
  route: 'Sandbank picnic',
  departure: ['08', '00'],
  arrival: ['08', '45'],
  fuel: '12.5',
  rpm: '3200',
  guests: '6',
  staff: '2',
  department: 'FO',
  remarks: 'Morning run',
};
const FULL_BODY = {
  date: '2026-11-22',
  departure: '08:00',
  arrival: '08:45',
  route: 'Sandbank picnic',
  fuel_liters: 12.5,
  rpm: 3200,
  guests: 6,
  staff: 2,
  department: 'FO',
  remarks: 'Morning run',
};

const creates = (server: FakeServer) => server.requests('POST /transport/trips');
/** The title the navigation bar shows. It is a view of its own, so the words are looked for inside it. */
const titleOf = (title: string) => within(screen.getByTestId('nav-bar-title')).getByText(title);
const deadIds = async (app: Pick<ScreenHarness, 'outbox'>) => (await app.outbox().list({ module: 'transport', states: ['dead'] })).map((entry) => entry.id);
const LOCKED_MONTHS = { [MONTH]: { opening_fuel: 320, closing_fuel: null, locked: true } };

describe('a new trip', () => {
  it('starts on the day it was opened for with nothing else filled in, and offers the departments of the settings as chips', async () => {
    const { server } = await openForm({ date: '2026-11-20' });
    expect(await screen.findByTestId('transport-trip-route')).toBeTruthy();
    expect(titleOf('New trip')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-date-box').props.accessibilityLabel).toBe('Date, Fri 20 Nov 2026');
    expect(screen.getByTestId('transport-trip-departure-box').props.accessibilityLabel).toBe('Departure, not set');
    for (const name of ['FO', 'HR', 'ENG', 'HK', 'No department']) expect(screen.getByRole('radio', { name })).toBeTruthy();
    // The settings were read for the list.
    expect(server.requests('GET /transport/settings')).toHaveLength(1);
  });

  it('marks the date, the departure and the arrival that are missing before anything is queued', async () => {
    const { app, server } = await openForm();
    await screen.findByTestId('transport-trip-route');
    // The date is cleared, so all three are missing.
    await openDatePicker();
    await pressNamed('Clear');
    await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());

    await pressNamed('Save trip');
    expect(await screen.findByText('Choose the date of the trip.')).toBeTruthy();
    expect(screen.getByText('Choose the departure time.')).toBeTruthy();
    expect(screen.getByText('Choose the arrival time.')).toBeTruthy();
    // Nothing else is complained about: the rest may stay empty.
    expect(screen.queryByText('Enter the fuel used as a number, 0 or more.')).toBeNull();
    expect(await waiting(app)).toHaveLength(0);
    expect(server.requests('POST /transport/trips')).toHaveLength(0);
    expect(app.router?.back).not.toHaveBeenCalled();

    // With the three filled in, the same trip goes through.
    await pickDay('transport-trip-date-box', '2026-11-21');
    await fillTrip({ departure: ['07', '15'], arrival: ['07', '40'] });
    await pressNamed('Save trip');
    await waitFor(() => expect(server.applied('POST /transport/trips')).toHaveLength(1));
    expect(creates(server)[0].body).toEqual({ date: '2026-11-21', departure: '07:15', arrival: '07:40' });
  });

  it('refuses an amount that is not a number, a negative one, or a count that is not whole', async () => {
    const { app, server } = await openForm();
    await screen.findByTestId('transport-trip-route');
    await fillTrip({ ...FULL, fuel: 'a lot', guests: '-1', rpm: '3200.5', route: undefined, department: undefined });
    await pressNamed('Save trip');
    expect(await screen.findByText('Enter the fuel used as a number, 0 or more.')).toBeTruthy();
    expect(screen.getAllByText('Enter a whole number, 0 or more.')).toHaveLength(2);
    expect(screen.queryByText('Choose the departure time.')).toBeNull();
    expect(await waiting(app)).toHaveLength(0);
    expect(server.requests('POST /transport/trips')).toHaveLength(0);
  });

  it('is saved through the outbox: one request with the typed values, then the screen closes', async () => {
    const { app, server, portal } = await openForm();
    await screen.findByTestId('transport-trip-route');
    await fillTrip(FULL);
    await pressNamed('Save trip');
    await waitFor(() => expect(server.applied('POST /transport/trips')).toHaveLength(1));
    const [sent] = creates(server);
    expect(sent.body).toEqual(FULL_BODY);
    expect(sent.status).toBe(201);
    expect(sent.idempotencyKey).toBeTruthy();
    // The server worked out the engine hours and the cost.
    expect(portal.trips.find((trip) => trip.route === 'Sandbank picnic')).toMatchObject({ engine_hours: 0.75, fuel_cost: 18.75, fuel_cost_per_liter: 1.5 });
    expect(await screen.findByText('Trip added')).toBeTruthy();
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
  });

  it("logged with no signal: saved on the phone, the department typed as text, and sent exactly once when the phone is back", async () => {
    const { app, server, portal } = await openForm({ offline: true });
    await screen.findByTestId('transport-trip-route');
    // No settings with no signal and nothing saved: the department is typed.
    expect(screen.queryByRole('radio', { name: 'FO' })).toBeNull();
    await fillTrip({ ...FULL, department: undefined });
    await type('transport-trip-department-text', 'Front Office');
    await pressNamed('Save trip');

    expect(await screen.findByText("Saved on this phone. It sends when you're back online.")).toBeTruthy();
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(await waiting(app)).toHaveLength(1);
    expect(server.requests('POST /transport/trips')).toHaveLength(0);
    expect(portal.trips.map((trip) => trip.route)).not.toContain('Sandbank picnic');

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /transport/trips')).toHaveLength(1));
    // The department typed as text is sent in capitals, as the settings keep their names, so the report counts the trip with them.
    expect(creates(server)[0].body).toEqual({ ...FULL_BODY, department: 'FRONT OFFICE' });
    expect(portal.trips.find((trip) => trip.route === 'Sandbank picnic')).toMatchObject({ engine_hours: 0.75, fuel_cost: 18.75 });
    await waitFor(async () => expect(await waiting(app)).toHaveLength(0));
  });

  it('asks before throwing away what was typed', async () => {
    const { app } = await openForm();
    await screen.findByTestId('transport-trip-route');
    await type('transport-trip-route', 'Half typed');
    await pressNamed('Cancel');
    expect(await screen.findByText('Discard this trip?')).toBeTruthy();
    await pressNamed('Keep editing');
    await waitFor(() => expect(screen.queryByText('Discard this trip?')).toBeNull());
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('transport-trip-route').props.value).toBe('Half typed');

    await pressNamed('Cancel');
    await pressNamed('Discard');
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
  });

  it('is closed at once by Cancel when nothing was typed', async () => {
    const { app } = await openForm();
    await screen.findByTestId('transport-trip-route');
    await pressNamed('Cancel');
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(screen.queryByText('Discard this trip?')).toBeNull();
  });

  it("shows the forbidden state without asking the server when the person does not hold transport.access", async () => {
    const { server } = await openForm({ caps: [] });
    expect(await screen.findByTestId('transport-trip-forbidden')).toBeTruthy();
    expect(server.requests('GET /transport/settings')).toHaveLength(0);
    expect(server.requests('GET /transport/trips')).toHaveLength(0);
  });

  it('says so, and will not save, when the month of its day is locked', async () => {
    const { server } = await openForm({ portal: { months: LOCKED_MONTHS } });
    await screen.findByTestId('transport-trip-route');
    expect(await screen.findByTestId('transport-trip-locked')).toBeTruthy();
    expect(screen.getByText('Month locked')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save trip' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(server.requests('POST /transport/trips')).toHaveLength(0);
  });
});

describe('editing a trip', () => {
  const openEdit = (options: FormOptions = {}) => openForm({ id: '501', month: MONTH, ...options });

  it('opens on the trip as the server holds it, keeps its date inside its month, and shows the numbers the server worked out', async () => {
    await openEdit();
    expect(await screen.findByTestId('transport-trip-route')).toBeTruthy();
    expect(titleOf('Edit trip')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-route').props.value).toBe('Resort to airport');
    expect(screen.getByTestId('transport-trip-date-box').props.accessibilityLabel).toBe('Date, Fri 20 Nov 2026');
    expect(screen.getByTestId('transport-trip-departure-box').props.accessibilityLabel).toBe('Departure, 08:00');
    expect(screen.getByTestId('transport-trip-arrival-box').props.accessibilityLabel).toBe('Arrival, 08:45');
    expect(screen.getByTestId('transport-trip-fuel').props.value).toBe('30');
    expect(screen.getByTestId('transport-trip-rpm').props.value).toBe('3200');
    expect(screen.getByTestId('transport-trip-remarks').props.value).toBe('');
    expect(screen.getByRole('radio', { name: 'FO' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByRole('radio', { name: 'HR' }).props.accessibilityState).toMatchObject({ checked: false });

    // The server's arithmetic, read only.
    const facts = screen.getByTestId('transport-trip-facts');
    expect(within(facts).getByText('0.75 h')).toBeTruthy();
    expect(within(facts).getByText('$1.50')).toBeTruthy();
    expect(within(facts).getByText('$45.00')).toBeTruthy();

    // A trip stays in its month: a day of the next month cannot be chosen.
    await openDatePicker();
    expect(screen.getByTestId('month-grid-day-2026-11-30').props.accessibilityState).toMatchObject({ disabled: false });
    await press('month-grid-next');
    expect((await screen.findByTestId('month-grid-day-2026-12-01')).props.accessibilityState).toMatchObject({ disabled: true });
    await pressNamed('Done');
    await waitFor(() => expect(screen.queryByTestId('date-field-sheet')).toBeNull());
  });

  it("sends only what changed, and puts the server's answer into the month", async () => {
    const { app, server } = await openEdit();
    await screen.findByTestId('transport-trip-route');
    await typeTime('transport-trip-arrival-box', '09', '00');
    await type('transport-trip-fuel', '31.5');
    await pressNamed('Save changes');
    await waitFor(() => expect(server.applied('PATCH /transport/trips/501')).toHaveLength(1));
    const [sent] = server.requests('PATCH /transport/trips/501');
    expect(sent.body).toEqual({ arrival: '09:00', fuel_liters: 31.5 });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Trip updated')).toBeTruthy();
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    // The cached month now holds the trip as the server stored it: an hour on the engine, 31.5 L at $1.50.
    const cached = app.client.getQueryData<{ data: { trips: { id: number; engine_hours: number; fuel_cost: number }[] } }>(transportKeys.month(MONTH));
    expect(cached?.data.trips.find((trip) => trip.id === 501)).toMatchObject({ engine_hours: 1, fuel_cost: 47.25 });
  });

  it('saves a change to a trip the website stored without an arrival, sending only that change', async () => {
    // The website's forms do not require an arrival, so such trips exist. The edit leaves the blank arrival alone.
    const { app, server } = await openEdit({ portal: { trips: [rawTrip({ arrival: '', engine_hours: 0 })] } });
    await screen.findByTestId('transport-trip-route');
    expect(screen.getByTestId('transport-trip-arrival-box').props.accessibilityLabel).not.toBe('Arrival, 08:45');
    await type('transport-trip-guests', '9');
    await pressNamed('Save changes');
    await waitFor(() => expect(server.applied('PATCH /transport/trips/501')).toHaveLength(1));
    expect(server.requests('PATCH /transport/trips/501')[0].body).toEqual({ guests: 9 });
    expect(screen.queryByText('Choose the arrival time.')).toBeNull();
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
  });

  it('closes without a request when nothing changed', async () => {
    const { app, server } = await openEdit();
    await screen.findByTestId('transport-trip-route');
    // "30.0" is the same number as 30.
    await type('transport-trip-fuel', '30.0');
    await pressNamed('Save changes');
    expect(await screen.findByText('Nothing to save.')).toBeTruthy();
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    expect(server.requests('PATCH /transport/trips/501')).toHaveLength(0);
  });

  it('needs a connection to save or to delete', async () => {
    const { app, server } = await openEdit();
    await screen.findByTestId('transport-trip-route');
    await app.setOnline(false);
    expect(await screen.findByTestId('transport-trip-offline')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' }).props.accessibilityState).toMatchObject({ disabled: true });
    await type('transport-trip-route', 'Changed offline');
    await pressNamed('Delete trip');
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.queryByText('Delete this trip?')).toBeNull();
    expect(server.requests('PATCH /transport/trips/501')).toHaveLength(0);
    expect(server.requests('DELETE /transport/trips/501')).toHaveLength(0);
  });

  it('deletes the trip behind a destructive confirm, with one request that carries a key', async () => {
    const { app, server, portal } = await openEdit();
    await screen.findByTestId('transport-trip-route');
    await pressNamed('Delete trip');
    expect(await screen.findByText('Delete this trip?')).toBeTruthy();
    expect(server.requests('DELETE /transport/trips/501')).toHaveLength(0);

    await pressNamed('Delete');
    await waitFor(() => expect(server.applied('DELETE /transport/trips/501')).toHaveLength(1));
    expect(server.requests('DELETE /transport/trips/501')[0].idempotencyKey).toBeTruthy();
    expect(portal.trips.map((trip) => trip.id)).not.toContain(501);
    expect(await screen.findByText('Trip deleted')).toBeTruthy();
    await waitFor(() => expect(app.router?.back).toHaveBeenCalled());
    const cached = app.client.getQueryData<{ data: { trips: { id: number }[] } }>(transportKeys.month(MONTH));
    expect(cached?.data.trips.map((trip) => trip.id)).toEqual([502]);

    // A second tap while the screen closes asks nothing and sends nothing.
    await waitFor(() => expect(screen.queryByText('Delete this trip?')).toBeNull());
    await pressNamed('Delete trip');
    expect(screen.queryByText('Delete this trip?')).toBeNull();
    expect(server.requests('DELETE /transport/trips/501')).toHaveLength(1);
  });

  it('keeps the trip when the person cancels the delete', async () => {
    const { server } = await openEdit();
    await screen.findByTestId('transport-trip-route');
    await pressNamed('Delete trip');
    await pressNamed('Keep the trip');
    await waitFor(() => expect(screen.queryByText('Delete this trip?')).toBeNull());
    expect(server.requests('DELETE /transport/trips/501')).toHaveLength(0);
    expect(screen.getByTestId('transport-trip-route')).toBeTruthy();
  });

  it("says the month is locked, in the server's words, when it refuses an edit", async () => {
    const { app, server, portal } = await openEdit();
    await screen.findByTestId('transport-trip-route');
    // The month was locked on the website while the form was open.
    portal.months[MONTH].locked = true;
    await type('transport-trip-route', 'Changed');
    await pressNamed('Save changes');
    const banner = await screen.findByTestId('transport-trip-locked');
    expect(within(banner).getByText('Month locked')).toBeTruthy();
    expect(within(banner).getByText(LOCKED_EDIT_TRIP)).toBeTruthy();
    expect(screen.getAllByText(LOCKED_EDIT_TRIP)).toHaveLength(1);
    expect(app.router?.back).not.toHaveBeenCalled();
    expect(server.applied('PATCH /transport/trips/501')).toHaveLength(1);
    // From here on the trip is read only.
    expect(screen.getByTestId('transport-trip-route').props.editable).toBe(false);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it("says the month is locked, in the server's words, when it refuses a delete", async () => {
    const { server, portal } = await openEdit();
    await screen.findByTestId('transport-trip-route');
    portal.months[MONTH].locked = true;
    await pressNamed('Delete trip');
    await pressNamed('Delete');
    const banner = await screen.findByTestId('transport-trip-locked');
    expect(within(banner).getByText(LOCKED_DELETE_TRIP)).toBeTruthy();
    expect(server.applied('DELETE /transport/trips/501')).toHaveLength(1);
    expect(screen.getByTestId('transport-trip-route')).toBeTruthy();
  });

  it('is read only in a locked month: no saving, no deleting, and the fields are off', async () => {
    const { server, portal } = await openEdit({ portal: { months: LOCKED_MONTHS } });
    await screen.findByTestId('transport-trip-route');
    expect(screen.getByTestId('transport-trip-locked')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-route').props.editable).toBe(false);
    expect(screen.getByTestId('transport-trip-fuel').props.editable).toBe(false);
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete trip' })).toBeNull();
    expect(within(screen.getByTestId('transport-trip-facts')).getByText('$45.00')).toBeTruthy();
    expect(server.requests('PATCH /transport/trips/501')).toHaveLength(0);

    // The month is unlocked elsewhere. The form looks again when asked, and opens with the month.
    portal.months[MONTH].locked = false;
    await pressNamed('Check again');
    await waitFor(() => expect(screen.queryByTestId('transport-trip-locked')).toBeNull());
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    expect(screen.getByTestId('transport-trip-route').props.editable).toBe(true);
  });

  it('keeps saying the month is locked when it looks again and the server still says so', async () => {
    const { server } = await openEdit({ portal: { months: LOCKED_MONTHS } });
    await screen.findByTestId('transport-trip-route');
    await pressNamed('Check again');
    await waitFor(() => expect(server.requests('GET /transport/trips')).toHaveLength(2));
    expect(screen.getByTestId('transport-trip-locked')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('is not found when the month does not hold it', async () => {
    await openForm({ id: '999', month: MONTH });
    expect(await screen.findByText("We can't find that trip")).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-route')).toBeNull();
  });

  it('is found by a link that names no month: the phone reads the running month', async () => {
    const { server } = await openForm({ id: '502' });
    expect(await screen.findByTestId('transport-trip-route')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-route').props.value).toBe('Airport to resort');
    expect(server.requests('GET /transport/trips').map((request) => request.query.month)).toEqual([MONTH]);
  });

  it('is found in a month the phone has already read, without reading it again', async () => {
    const client = createTestQueryClient();
    client.setQueryData(transportKeys.month(MONTH), { data: monthAnswer(createPortal(), MONTH), meta: {} });
    const { server } = await openForm({ id: '501', client });
    expect(await screen.findByTestId('transport-trip-route')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-route').props.value).toBe('Resort to airport');
    expect(server.requests('GET /transport/trips')).toHaveLength(0);
  });

  it('offers Try again when the month cannot be read', async () => {
    const { server } = await openEdit({
      customize: (fake) => fake.failNext(apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500), { match: 'GET /transport/trips' }),
    });
    expect(await screen.findByTestId('transport-trip-error')).toBeTruthy();
    await pressNamed('Try again');
    expect(await screen.findByTestId('transport-trip-route')).toBeTruthy();
    expect(server.requests('GET /transport/trips')).toHaveLength(2);
  });
});

describe('a trip the server refused', () => {
  it('starts from what was queued, and "Send again" drops the old entry and queues the new one', async () => {
    const { app, portal, rerender } = await openForm();
    await screen.findByTestId('transport-trip-route');
    // A trip queued from another screen meets a month that was locked, and dies.
    portal.months[MONTH].locked = true;
    const refused = await getOutbox()!.enqueue(
      tripCreateEntry({ date: '2026-11-22', departure: '10:00', arrival: '10:40', route: 'Jetty run', fuel_liters: 15 }),
    );
    await waitFor(async () => expect(await deadIds(app)).toEqual([refused]));

    rerender(<TripFormScreen from={refused} />);
    expect(await screen.findByText('Fix this trip')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-route').props.value).toBe('Jetty run');
    expect(screen.getByTestId('transport-trip-fuel').props.value).toBe('15');
    expect(screen.getByTestId('transport-trip-departure-box').props.accessibilityLabel).toBe('Departure, 10:00');

    // The month is open again on the server, but the form still holds it locked: it will not save until it has looked again.
    portal.months[MONTH].locked = false;
    const server = app.server;
    expect(screen.getByRole('button', { name: 'Send again' }).props.accessibilityState).toMatchObject({ disabled: true });
    await pressNamed('Check again');
    await waitFor(() => expect(screen.queryByTestId('transport-trip-locked')).toBeNull());
    expect(screen.getByRole('button', { name: 'Send again' }).props.accessibilityState).toMatchObject({ disabled: false });

    await type('transport-trip-route', 'Jetty to resort');
    await pressNamed('Send again');
    // The first request is the one that was refused; the second is the trip as it was fixed.
    await waitFor(() => expect(server.requests('POST /transport/trips')).toHaveLength(2));
    const sent = creates(server);
    expect(sent[1].status).toBe(201);
    expect(sent[1].body).toEqual({ date: '2026-11-22', departure: '10:00', arrival: '10:40', route: 'Jetty to resort', fuel_liters: 15 });
    expect(sent[1].idempotencyKey).not.toBe(refused);
    expect(portal.trips.find((trip) => trip.route === 'Jetty to resort')).toMatchObject({ fuel_liters: 15, engine_hours: 0.67 });
    await waitFor(async () => expect(await deadIds(app)).toEqual([]));
  });
});
