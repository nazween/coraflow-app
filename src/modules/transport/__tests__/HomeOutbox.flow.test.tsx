/**
 * What the outbox lays over the home of the transport log (acceptance 3, 5 and 9): a trip or a refuel logged with no signal is on
 * screen at once with "Waiting to send", reaches the server exactly once when the phone is back online (also when the first answer
 * is lost), and is then the server's row. A refuel the tank refuses, and a queued trip that meets a locked month, come back with the
 * server's own sentence and can be fixed and sent again or thrown away. A refuel logged in another month than today's is filed in
 * the month on screen.
 *
 * The form that queues a trip is in TripFormScreen.flow.test.tsx; here the entries are queued as that form does.
 */
import React from 'react';
import { configure, screen, waitFor, within } from '@testing-library/react-native';

import { getOutbox } from '@/lib/outbox';
import { resetNetMonitor } from '@/lib/net';
import { resetToasts } from '@/ui/overlays/toast';

import { refuelCreateEntry, tripCreateEntry } from '../api';
import { resetTransportOutbox } from '../outbox';
import { TransportHomeScreen } from '../screens/TransportHomeScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { openScreen, waiting, type Opened } from '../testing/open';
import { LOCKED_ADD_TRIP, MONTH, TANK_SENTENCE } from '../testing/portal';
import { press, pressNamed, type } from '../testing/ui';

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

const TRIP = { date: '2026-11-22', departure: '10:00', arrival: '10:40', route: 'Jetty run', fuel_liters: 15 };
const REFUEL = { date: '2026-11-22', requested_amount: 300, actual_amount: 58 };
const TOO_MUCH = { date: '2026-11-22', requested_amount: 800, actual_amount: 800 };

/** Opens the home online and reads the running month and the one before, then drops the connection: the log is on the phone. */
async function atTheJetty(): Promise<Opened> {
  const opened = await openScreen(<TransportHomeScreen />);
  await screen.findByTestId('transport-trip-502');
  await press('month-stepper-previous');
  await screen.findByTestId('transport-trip-400');
  await press('month-stepper-next');
  await screen.findByTestId('transport-trip-502');
  await opened.app.setOnline(false);
  expect(await screen.findByTestId('transport-offline')).toBeTruthy();
  return opened;
}

const requestsOn = (opened: Opened, path: string) => opened.server.requests(`POST ${path}`);
const appliedOn = (opened: Opened, path: string) => opened.server.applied(`POST ${path}`);
const deadIds = async (opened: Opened) => (await opened.app.outbox().list({ module: 'transport', states: ['dead'] })).map((entry) => entry.id);
/** The test ids of the trip rows on screen, top to bottom. */
const tripRows = () => screen.getAllByTestId(/^transport-trip-(\d+|waiting-.+)$/).map((row) => row.props.testID);

describe('a trip logged with no signal', () => {
  it('is on screen at once with "Waiting to send", among the trips of its day, with none of the numbers the server works out', async () => {
    const { app } = await atTheJetty();
    const id = await app.outbox().enqueue(tripCreateEntry(TRIP));
    const row = await screen.findByTestId(`transport-trip-waiting-${id}`);
    expect(within(row).getByText('Jetty run')).toBeTruthy();
    expect(within(row).getByText('22 Nov · 10:00–10:40\n15 L · No department')).toBeTruthy();
    expect(within(row).getByText('Waiting to send')).toBeTruthy();
    expect(within(row).getByText('–')).toBeTruthy();
    // It is not a button: there is nothing on the server to open yet.
    expect(row.props.accessibilityRole).not.toBe('button');
    // Newest first, by day and by departure: the 15:30 trip, this one at 10:00, then yesterday's.
    expect(tripRows()).toEqual(['transport-trip-502', `transport-trip-waiting-${id}`, 'transport-trip-501']);
    // The count and the offline banner include it; the fuel gauge does not move (the server owns the balance).
    expect(screen.getByText('3 this month')).toBeTruthy();
    expect(screen.getByText('Offline · 1 change waiting')).toBeTruthy();
    expect(screen.getByLabelText('642 litres of 700 in the tank, 92 percent. Above the reserve line.')).toBeTruthy();
  });

  it("is sent exactly once when the phone is back online, and the server's row takes its place", async () => {
    const opened = await atTheJetty();
    const { app } = opened;
    const id = await app.outbox().enqueue(tripCreateEntry(TRIP));
    await screen.findByTestId(`transport-trip-waiting-${id}`);
    expect(requestsOn(opened, '/transport/trips')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(appliedOn(opened, '/transport/trips')).toHaveLength(1));
    // One request, with the outbox entry's own id as its key, and the body the form wrote.
    const [sent] = requestsOn(opened, '/transport/trips');
    expect(sent.idempotencyKey).toBe(id);
    expect(sent.body).toEqual(TRIP);
    expect(sent.status).toBe(201);
    expect(await screen.findByText('Trip added')).toBeTruthy();

    // The waiting row is gone and the server's trip is in the list, with the cost the server worked out.
    await waitFor(() => expect(screen.queryByTestId(`transport-trip-waiting-${id}`)).toBeNull());
    const row = await screen.findByTestId('transport-trip-1000');
    expect(within(row).getByText('Jetty run')).toBeTruthy();
    expect(within(row).getByText('$22.50')).toBeTruthy();
    expect(row.props.accessibilityLabel).toBe('Jetty run, 22 Nov, 10:00 to 10:40, 15 litres, no department, $22.50');
    expect(within(row).queryByText('Waiting to send')).toBeNull();
    // The totals now count it, and the balance is the server's: 642 - 15.
    expect(screen.getByLabelText('Trips: 3.')).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText('627 litres of 700 in the tank, 90 percent. Above the reserve line.')).toBeTruthy());
    expect(await waiting(app)).toHaveLength(0);
  });

  it('is still sent exactly once when the first answer is lost on the way back', async () => {
    const opened = await atTheJetty();
    const { app, server } = opened;
    server.dropResponse({ match: 'POST /transport/trips' });
    const id = await app.outbox().enqueue(tripCreateEntry(TRIP));
    await screen.findByTestId(`transport-trip-waiting-${id}`);

    await app.setOnline(true);
    // The outbox waits out its back-off and tries again with the same key: the server replays its first answer.
    await waitFor(() => expect(requestsOn(opened, '/transport/trips')).toHaveLength(2), { timeout: 8000 });
    const [first, again] = requestsOn(opened, '/transport/trips');
    expect(first.idempotencyKey).toBe(id);
    expect(again.idempotencyKey).toBe(id);
    expect(again.replayed).toBe(true);
    expect(appliedOn(opened, '/transport/trips')).toHaveLength(1);
    await waitFor(() => expect(screen.queryByTestId(`transport-trip-waiting-${id}`)).toBeNull());
    expect(screen.getAllByTestId('transport-trip-1000')).toHaveLength(1);
  });

  it('is only shown in the month it was logged for', async () => {
    const { app } = await atTheJetty();
    const id = await app.outbox().enqueue(tripCreateEntry({ ...TRIP, date: '2026-10-30' }));
    // November does not show it.
    await waitFor(async () => expect((await waiting(app)).length).toBe(1));
    expect(screen.queryByTestId(`transport-trip-waiting-${id}`)).toBeNull();
    await press('month-stepper-previous');
    expect(await screen.findByTestId(`transport-trip-waiting-${id}`)).toBeTruthy();
    await press('month-stepper-next');
    await screen.findByText('November 2026');
    await waitFor(() => expect(screen.queryByTestId(`transport-trip-waiting-${id}`)).toBeNull());
  });

  it("meets a locked month: the server's sentence is said and kept on the row, which can be thrown away after a question", async () => {
    const opened = await atTheJetty();
    const { app, portal } = opened;
    const id = await app.outbox().enqueue(tripCreateEntry(TRIP));
    await screen.findByTestId(`transport-trip-waiting-${id}`);
    // The month was locked on the website while the phone had no signal.
    portal.months[MONTH].locked = true;

    await app.setOnline(true);
    const card = await screen.findByTestId(`transport-trip-refused-${id}`);
    expect(within(card).getByText('Not sent')).toBeTruthy();
    expect(within(card).getByText(LOCKED_ADD_TRIP)).toBeTruthy();
    // Said once too, as a toast, for the person who has moved on.
    expect(screen.getAllByText(LOCKED_ADD_TRIP)).toHaveLength(2);
    expect(screen.queryByTestId(`transport-trip-waiting-${id}`)).toBeNull();
    // The month itself now says that it is locked, and nothing was stored.
    expect(await screen.findByTestId('transport-locked')).toBeTruthy();
    expect(appliedOn(opened, '/transport/trips')).toHaveLength(1);
    expect(portal.trips.map((trip) => trip.route)).not.toContain('Jetty run');

    await press(`transport-trip-throw-${id}`);
    expect(await screen.findByText('Throw this trip away?')).toBeTruthy();
    await pressNamed('Throw away');
    await waitFor(() => expect(screen.queryByTestId(`transport-trip-refused-${id}`)).toBeNull());
    expect(await deadIds(opened)).not.toContain(id);
  });
});

describe('a refuel logged with no signal', () => {
  it('waits on the phone with "Waiting to send" and is sent once when the phone is back online', async () => {
    const opened = await atTheJetty();
    const { app } = opened;
    const id = await app.outbox().enqueue(refuelCreateEntry(REFUEL));
    const row = await screen.findByTestId(`transport-refuel-waiting-${id}`);
    expect(within(row).getByText('58 L added')).toBeTruthy();
    expect(within(row).getByText('22 Nov · 300 L requested')).toBeTruthy();
    expect(within(row).getByText('Waiting to send')).toBeTruthy();
    expect(requestsOn(opened, '/transport/refuels')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(appliedOn(opened, '/transport/refuels')).toHaveLength(1));
    expect(requestsOn(opened, '/transport/refuels')[0]).toMatchObject({ idempotencyKey: id, body: REFUEL, status: 201 });
    expect(await screen.findByText('Refuel added')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId(`transport-refuel-waiting-${id}`)).toBeNull());
    expect(await screen.findByTestId('transport-refuel-1000')).toBeTruthy();
    // The answer's refuel went into the month: the refuelled litres count it.
    await waitFor(() => expect(screen.getByLabelText('Refuelled: 438 L.')).toBeTruthy());
    // The balance is the server's, and it did not move: the website fills the tank to its 700 L and then takes the trips off.
    expect(screen.getByLabelText('642 litres of 700 in the tank, 92 percent. Above the reserve line.')).toBeTruthy();
  });
});

describe('a refuel in another month', () => {
  /** What the date box of the refuel sheet says to a screen reader: the label and the day. */
  const dateBox = () => screen.getByTestId('transport-refuel-date-box').props.accessibilityLabel as string;

  it('starts on today in the running month', async () => {
    await openScreen(<TransportHomeScreen />);
    await screen.findByTestId('transport-refuel-77');
    await press('transport-refuel');
    await screen.findByTestId('transport-refuel-sheet');
    expect(screen.getByText('The litres go into the tank for November 2026.')).toBeTruthy();
    expect(dateBox()).toBe('Date, Sun 22 Nov 2026');
  });

  it('starts on a day of the month before, and the server is asked to file it in that month, not in today\'s', async () => {
    const opened = await openScreen(<TransportHomeScreen />);
    await screen.findByTestId('transport-refuel-77');
    await press('month-stepper-previous');
    expect(await screen.findByText('October 2026')).toBeTruthy();
    await press('transport-refuel');
    await screen.findByTestId('transport-refuel-sheet');
    // The sheet is for October, and its date is a day of October (the last one), not today, 22 November.
    expect(screen.getByText('The litres go into the tank for October 2026.')).toBeTruthy();
    expect(dateBox()).toBe('Date, Sat 31 Oct 2026');

    await type('transport-refuel-requested', '300');
    await type('transport-refuel-actual', '250');
    await press('transport-refuel-save');
    await waitFor(() => expect(screen.queryByTestId('transport-refuel-sheet')).toBeNull());
    await waitFor(() => expect(appliedOn(opened, '/transport/refuels')).toHaveLength(1));
    expect(requestsOn(opened, '/transport/refuels')[0].body).toEqual({ date: '2026-10-31', requested_amount: 300, actual_amount: 250 });

    // It is in the list of the month on screen, with the server's row, and only there.
    const row = await screen.findByTestId('transport-refuel-1000');
    expect(within(row).getByText('250 L added')).toBeTruthy();
    expect(within(row).getByText('31 Oct · 300 L requested')).toBeTruthy();
    expect(screen.getByText('2 this month')).toBeTruthy();
    await press('month-stepper-next');
    expect(await screen.findByTestId('transport-refuel-77')).toBeTruthy();
    expect(screen.queryByTestId('transport-refuel-1000')).toBeNull();
    expect(screen.getByText('1 this month')).toBeTruthy();
  });

  it('starts on the first day of a month to come', async () => {
    await openScreen(<TransportHomeScreen month="2026-12" />);
    expect(await screen.findByText('December 2026')).toBeTruthy();
    await press('transport-refuel');
    await screen.findByTestId('transport-refuel-sheet');
    expect(screen.getByText('The litres go into the tank for December 2026.')).toBeTruthy();
    expect(dateBox()).toBe('Date, Tue 1 Dec 2026');
  });
});

describe('a refuel the tank cannot take', () => {
  it('needs both litres before anything is queued, then comes back with the server\'s own sentence on its row', async () => {
    const opened = await openScreen(<TransportHomeScreen />, { portal: { refuelRefusal: TANK_SENTENCE } });
    const { app, portal } = opened;
    await screen.findByTestId('transport-refuel-77');
    await press('transport-refuel');
    await screen.findByTestId('transport-refuel-sheet');
    await press('transport-refuel-save');
    expect(await screen.findByText('Enter the requested litres.')).toBeTruthy();
    expect(screen.getByText('Enter the actual litres.')).toBeTruthy();
    expect(await waiting(app)).toHaveLength(0);

    await type('transport-refuel-requested', '800');
    await type('transport-refuel-actual', '800');
    await press('transport-refuel-save');
    // The sheet closes at once; the answer comes back to the row.
    await waitFor(() => expect(screen.queryByTestId('transport-refuel-sheet')).toBeNull());
    await waitFor(() => expect(appliedOn(opened, '/transport/refuels')).toHaveLength(1));
    expect(portal.refuels).toHaveLength(2);

    const [dead] = await deadIds(opened);
    expect(dead).toBeTruthy();
    const card = await screen.findByTestId(`transport-refuel-refused-${dead}`);
    expect(within(card).getByText('Not sent')).toBeTruthy();
    expect(within(card).getByText(TANK_SENTENCE)).toBeTruthy();
    expect(within(card).getByText('800 L added')).toBeTruthy();
    // Said once too, as a toast.
    expect(screen.getAllByText(TANK_SENTENCE)).toHaveLength(2);
    expect(screen.queryByText('Waiting to send')).toBeNull();
    expect(screen.getByText('1 this month')).toBeTruthy();
  });

  it('can be fixed and sent again: the old entry is dropped and the new one is stored', async () => {
    const opened = await openScreen(<TransportHomeScreen />, { portal: { refuelRefusal: TANK_SENTENCE } });
    const { portal } = opened;
    await screen.findByTestId('transport-refuel-77');
    const refused = await getOutbox()!.enqueue(refuelCreateEntry(TOO_MUCH));
    const card = await screen.findByTestId(`transport-refuel-refused-${refused}`);
    expect(within(card).getByText(TANK_SENTENCE)).toBeTruthy();

    // The tank was filled, so there is room now.
    portal.refuelRefusal = null;
    await press(`transport-refuel-fix-${refused}`);
    expect(await screen.findByText('Fix this refuel')).toBeTruthy();
    expect(screen.getByTestId('transport-refuel-requested').props.value).toBe('800');
    expect(screen.getByTestId('transport-refuel-actual').props.value).toBe('800');
    await type('transport-refuel-actual', '58');
    await press('transport-refuel-save');

    await waitFor(() => expect(screen.queryByTestId(`transport-refuel-refused-${refused}`)).toBeNull());
    expect(await deadIds(opened)).not.toContain(refused);
    expect(await screen.findByTestId('transport-refuel-1000')).toBeTruthy();
    expect(portal.refuels.map((refuel) => refuel.actual_amount)).toEqual([400, 380, 58]);
    expect(requestsOn(opened, '/transport/refuels').map((request) => (request.body as { actual_amount: number }).actual_amount)).toEqual([800, 58]);
  });

  it('can be thrown away after a question, and stays when the person cancels', async () => {
    const opened = await openScreen(<TransportHomeScreen />, { portal: { refuelRefusal: TANK_SENTENCE } });
    const { app } = opened;
    await screen.findByTestId('transport-refuel-77');
    const refused = await app.outbox().enqueue(refuelCreateEntry(TOO_MUCH));
    await screen.findByTestId(`transport-refuel-refused-${refused}`);

    await press(`transport-refuel-throw-${refused}`);
    expect(await screen.findByText('Throw this refuel away?')).toBeTruthy();
    await pressNamed('Cancel');
    await waitFor(() => expect(screen.queryByText('Throw this refuel away?')).toBeNull());
    expect(screen.getByTestId(`transport-refuel-refused-${refused}`)).toBeTruthy();

    await press(`transport-refuel-throw-${refused}`);
    await pressNamed('Throw away');
    await waitFor(() => expect(screen.queryByTestId(`transport-refuel-refused-${refused}`)).toBeNull());
    expect(await deadIds(opened)).toEqual([]);
  });
});
