/**
 * The home of the transport module against the stand-in portal (acceptance 2, 5, 6 and 9): one month at a time with the fuel gauge,
 * the opening fuel, the totals, the trips and the refuels; the states of a list screen (loading, empty, error, offline, forbidden);
 * the month actions behind their confirm; and deleting a refuel.
 *
 * What the outbox lays over this screen (a trip or refuel waiting with no signal, a refusal) is in HomeOutbox.flow.test.tsx.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { tripCreateEntry } from '../api';
import { transportKeys } from '../keys';
import { resetTransportOutbox } from '../outbox';
import { TransportHomeScreen } from '../screens/TransportHomeScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { openScreen, type OpenOptions } from '../testing/open';
import { MONTH, PREVIOUS, createPortal, monthAnswer, rawTrip, settingsAnswer } from '../testing/portal';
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

/** Opens the home, on the month `at` names when there is one. */
const home = ({ at, ...options }: OpenOptions & { at?: string } = {}) => openScreen(<TransportHomeScreen month={at} />, options);
const tripRows = () => screen.getAllByTestId(/^transport-trip-\d+$/).map((row) => row.props.testID);
/** The two small lines of a trip row (day and clocks, then fuel, people and department): one text, two lines. */
const twoLines = (clock: string, facts: string) => `${clock}\n${facts}`;
/** For a skeleton: it is hidden from screen readers, so it is only found among the hidden elements. */
const HIDDEN = { includeHiddenElements: true } as const;

/**
 * Holds a read back until the test lets it go, so a screen can be looked at while it is still loading (a timed delay would race
 * the render). `release` answers the read with `data`.
 */
function holdAnswer() {
  let release: (data: unknown) => void = () => undefined;
  const gate = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  return { wait: () => gate, release: (data: unknown) => release(data) };
}

describe('the month on screen', () => {
  it('shows the fuel in the tank, the opening fuel, the totals, the trips and the refuels of the running month', async () => {
    const { server } = await home();
    expect(await screen.findByText('November 2026')).toBeTruthy();
    // The two reads the home makes.
    expect(server.requests('GET /transport/trips')[0].query).toEqual({ month: MONTH });
    expect(server.requests('GET /transport/settings')).toHaveLength(1);

    // The gauge is the current fuel of the tank plus the reserve, with the litres as text and the value in its label.
    expect(screen.getByLabelText('642 litres of 700 in the tank, 92 percent. Above the reserve line.')).toBeTruthy();
    // The litres count up to their value.
    await waitFor(() => expect(screen.getByTestId('transport-fuel-value')).toHaveTextContent('642 L'));
    expect(screen.getByTestId('transport-fuel-capacity')).toHaveTextContent('of 700 L');
    expect(screen.getByLabelText('Opening fuel, 320 L')).toBeTruthy();
    expect(screen.getByLabelText('Space left, 58 L')).toBeTruthy();

    // The totals.
    for (const label of ['Trips: 2.', 'Fuel used: 58 L.', 'Cost: $87.00.', 'Guests: 14.', 'Staff: 3.', 'Refuelled: 380 L.']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }

    // The trips, newest first, each with its date, route, times, fuel, people and department.
    expect(tripRows()).toEqual(['transport-trip-502', 'transport-trip-501']);
    const latest = screen.getByTestId('transport-trip-502');
    expect(within(latest).getByText('Airport to resort')).toBeTruthy();
    expect(within(latest).getByText(twoLines('22 Nov · 15:30–16:10', '28 L · 8 guests · 1 staff · FO'))).toBeTruthy();
    expect(within(latest).getByText('$42.00')).toBeTruthy();
    expect(latest.props.accessibilityLabel).toBe('Airport to resort, 22 Nov, 15:30 to 16:10, 28 litres, 8 guests, 1 staff, FO, $42.00');
    expect(within(screen.getByTestId('transport-trip-501')).getByText(twoLines('20 Nov · 08:00–08:45', '30 L · 6 guests · 2 staff · FO'))).toBeTruthy();
    expect(screen.getByText('2 this month')).toBeTruthy();

    // The refuels.
    const refuel = screen.getByTestId('transport-refuel-77');
    expect(within(refuel).getByText('380 L added')).toBeTruthy();
    expect(within(refuel).getByText('18 Nov · 400 L requested · At the jetty')).toBeTruthy();
    expect(screen.getByText('1 this month')).toBeTruthy();
  });

  it('says in words when the website stored no route and no department, and shows a dash for no cost', async () => {
    await home({ portal: { trips: [rawTrip({ route: '', department: '', fuel_liters: 0, fuel_cost: 0, guests: 0, staff: 0 })] } });
    const row = await screen.findByTestId('transport-trip-501');
    expect(within(row).getByText('No route')).toBeTruthy();
    expect(within(row).getByText(twoLines('20 Nov · 08:00–08:45', '0 L · No department'))).toBeTruthy();
    expect(within(row).getByText('–')).toBeTruthy();
  });

  it('turns to the reserve warning, in words, when the fuel is under the reserve capacity', async () => {
    // 320 opening + 380 refuel (capped at 700) - 28 - 30 - 500 used = 142 L, under the reserve of 200 L.
    await home({ portal: { trips: [...createPortal().trips, rawTrip({ id: 510, date: '2026-11-21', route: 'Long transfer', fuel_liters: 500, fuel_cost: 750 })] } });
    expect(await screen.findByLabelText('142 litres of 700 in the tank, 20 percent. Below the reserve of 200 litres.')).toBeTruthy();
    expect(screen.getByTestId('transport-fuel-low')).toBeTruthy();
    expect(screen.getByText('Below the reserve')).toBeTruthy();
    expect(screen.getByText('142 L left. The reserve is 200 L. Refuel before the next run.')).toBeTruthy();
  });

  it('shows no gauge when the tank size is not set, and leads to the settings', async () => {
    const { app } = await home({ portal: { tank: 0, reserve: 0 } });
    expect(await screen.findByLabelText('The tank size is not set.')).toBeTruthy();
    expect(screen.queryByTestId('transport-fuel-gauge')).toBeNull();
    // The sentence is spoken on its own. The block around it is not one element, so the button under the sentence stays a stop of
    // its own that a screen reader reaches by swiping: it is the only way out of this state.
    expect(screen.getByLabelText('The tank size is not set.').props.accessible).toBe(true);
    expect(screen.getByTestId('transport-tank-unknown').props.accessible).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Set the tank size' })).toBeTruthy();
    await press('transport-set-tank');
    expect(app.router?.push).toHaveBeenCalledWith('/m/transport/settings');
  });

  it('draws the gauge as soon as the settings arrive, when they come after the month', async () => {
    const settings = holdAnswer();
    const answer = settingsAnswer(createPortal());
    await home({
      customize: (server) => {
        server.get('/transport/settings', async () => settings.wait().then(() => answer));
      },
    });
    expect(await screen.findByTestId('transport-trip-502')).toBeTruthy();
    // A skeleton is hidden from screen readers, so it is looked for among the hidden elements.
    expect(screen.getByTestId('transport-fuel-gauge-skeleton', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('transport-fuel-gauge')).toBeNull();
    settings.release(answer);
    expect(await screen.findByTestId('transport-fuel-gauge')).toBeTruthy();
    expect(screen.queryByTestId('transport-fuel-gauge-skeleton', HIDDEN)).toBeNull();
  });

  it('steps to the month before on offer, asks the server for it, and stops at the first month', async () => {
    const { server } = await home();
    await screen.findByText('November 2026');
    // The running month is the last one on offer.
    expect(screen.getByRole('button', { name: 'Next month' }).props.accessibilityState).toMatchObject({ disabled: true });

    await press('month-stepper-previous');
    expect(await screen.findByText('October 2026')).toBeTruthy();
    expect(server.requests('GET /transport/trips').map((request) => request.query.month)).toEqual([MONTH, PREVIOUS]);
    // October's trips and refuels, and none of November's.
    expect(await screen.findByText('Supply run')).toBeTruthy();
    expect(screen.getByText('400 L added')).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-502')).toBeNull();
    expect(screen.getByTestId('transport-trip-400')).toBeTruthy();
    expect(screen.getByLabelText('320 litres of 700 in the tank, 46 percent. Above the reserve line.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous month' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('opens on the month a link names', async () => {
    await home({ at: PREVIOUS });
    expect(await screen.findByText('October 2026')).toBeTruthy();
  });

  it('steps back to the running month when it has no row yet and the month before does not list it', async () => {
    // Early in a month, before its first trip, refuel or close, the server holds no row for it. October's answer then lists only
    // October (the months with a row plus the month asked for).
    const { server, portal } = await home({ customize: (_server, held) => void delete held.months[MONTH] });
    expect(await screen.findByText('November 2026')).toBeTruthy();
    await press('month-stepper-previous');
    await screen.findByTestId('transport-trip-400');
    const october = server.requests('GET /transport/trips').filter((request) => request.query.month === PREVIOUS);
    expect(october).toHaveLength(1);
    expect(monthAnswer(portal, PREVIOUS).available_months).toEqual([PREVIOUS]);

    // The running month is still on offer, so Next goes back to it and New trip is there again.
    expect(screen.getByRole('button', { name: 'Next month' }).props.accessibilityState?.disabled).not.toBe(true);
    await press('month-stepper-next');
    expect(await screen.findByText('November 2026')).toBeTruthy();
    expect(await screen.findByTestId('transport-trip-502')).toBeTruthy();
    expect(screen.getByTestId('transport-new-trip')).toBeTruthy();
  });
});

describe('the states of the screen', () => {
  it('draws a skeleton with the footprint of the month while it loads', async () => {
    const month = holdAnswer();
    const answer = monthAnswer(createPortal(), MONTH);
    await home({
      customize: (server) => {
        server.get('/transport/trips', async () => month.wait().then(() => answer));
      },
    });
    expect(screen.getByTestId('transport-home-skeleton')).toBeTruthy();
    expect(screen.getByTestId('transport-hero-skeleton')).toBeTruthy();
    expect(screen.getByText('November 2026')).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-502')).toBeNull();
    month.release(answer);
    expect(await screen.findByTestId('transport-trip-502')).toBeTruthy();
    expect(screen.queryByTestId('transport-home-skeleton')).toBeNull();
  });

  it('an empty month says so for both lists, with the button to press in each', async () => {
    await home({ portal: { trips: [], refuels: [] } });
    expect(await screen.findByText('No trips recorded')).toBeTruthy();
    expect(screen.getByText('No refuels recorded')).toBeTruthy();
    expect(screen.getByText('Tap New trip to log the first one.')).toBeTruthy();
    expect(screen.getByText('Tap Refuel when the tank is filled.')).toBeTruthy();
    expect(screen.getByLabelText('Trips: 0.')).toBeTruthy();
    expect(screen.getByLabelText('Opening fuel, 320 L')).toBeTruthy();
  });

  it('offers Try again when the month cannot be loaded, and loads it on the second try', async () => {
    const { server } = await home({
      customize: (fake) => fake.failNext(apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500), { match: 'GET /transport/trips' }),
    });
    expect(await screen.findByTestId('transport-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the boat log")).toBeTruthy();
    expect(screen.getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-502')).toBeNull();
    await pressNamed('Try again');
    expect(await screen.findByTestId('transport-trip-502')).toBeTruthy();
    // Two reads reached the server: the one that failed and the one that worked.
    expect(server.requests('GET /transport/trips')).toHaveLength(2);
  });

  it('with no connection and nothing saved, it says so and offers Try again, which changes nothing while offline', async () => {
    const { server } = await home({ offline: true });
    expect(await screen.findByTestId('transport-error')).toBeTruthy();
    expect(screen.getByTestId('transport-offline')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-502')).toBeNull();
    await pressNamed('Try again');
    expect(screen.getByTestId('transport-error')).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-502')).toBeNull();
    expect(server.requests('GET /transport/trips')).toHaveLength(0);
  });

  it('with no connection and nothing saved, a trip and a refuel can still be logged, and what is queued is listed as waiting', async () => {
    const { app, server } = await home({ offline: true });
    expect(await screen.findByTestId('transport-error')).toBeTruthy();
    // Nothing is known of the month, so neither list claims to be empty.
    expect(screen.queryByTestId('transport-trips-empty')).toBeNull();
    expect(screen.queryByTestId('transport-refuels-empty')).toBeNull();

    // The jetty, with no signal: New trip still leads to the form, and a refuel is saved from its sheet.
    await press('transport-new-trip');
    expect(app.router?.push).toHaveBeenCalledWith('/m/transport/trip/new?date=2026-11-22&month=2026-11');
    await press('transport-refuel');
    await screen.findByTestId('transport-refuel-sheet');
    await type('transport-refuel-requested', '300');
    await type('transport-refuel-actual', '58');
    await press('transport-refuel-save');
    await waitFor(() => expect(screen.queryByTestId('transport-refuel-sheet')).toBeNull());
    const refuel = await screen.findByTestId(/^transport-refuel-waiting-/);
    expect(within(refuel).getByText('Waiting to send')).toBeTruthy();

    // A trip the form queued is listed at once with "Waiting to send" too, and nothing reaches the server.
    const id = await app.outbox().enqueue(
      tripCreateEntry({ date: '2026-11-22', departure: '10:00', arrival: '10:40', route: 'Jetty run', fuel_liters: 15 }),
    );
    const row = await screen.findByTestId(`transport-trip-waiting-${id}`);
    expect(within(row).getByText('Jetty run')).toBeTruthy();
    expect(within(row).getByText('Waiting to send')).toBeTruthy();
    expect(screen.getAllByText('1 waiting')).toHaveLength(2);
    expect(screen.getByTestId('transport-error')).toBeTruthy();
    expect(server.requests('POST /transport/trips')).toHaveLength(0);
    expect(server.requests('POST /transport/refuels')).toHaveLength(0);
  });

  it('keeps the saved log on screen when the connection drops', async () => {
    const { app } = await home();
    await screen.findByTestId('transport-trip-502');
    await app.setOnline(false);
    expect(await screen.findByTestId('transport-offline')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-502')).toBeTruthy();
    expect(screen.getByLabelText('642 litres of 700 in the tank, 92 percent. Above the reserve line.')).toBeTruthy();
    expect(screen.getByText('2 this month')).toBeTruthy();
  });

  it('keeps the log on screen and says the refresh failed when a later read fails', async () => {
    const { app, server } = await home();
    await screen.findByTestId('transport-trip-502');
    server.failNext(apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500), { match: 'GET /transport/trips' });
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: transportKeys.month(MONTH) });
    });
    expect(await screen.findByTestId('transport-stale')).toBeTruthy();
    expect(screen.getByTestId('transport-trip-502')).toBeTruthy();
    await pressNamed('Try again');
    await waitFor(() => expect(screen.queryByTestId('transport-stale')).toBeNull());
    expect(screen.getByTestId('transport-trip-502')).toBeTruthy();
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    await home({ portal: { forbidden: true } });
    expect(await screen.findByTestId('transport-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('transport-trip-502')).toBeNull();
    expect(screen.queryByTestId('transport-new-trip')).toBeNull();
    expect(screen.queryByTestId('transport-error')).toBeNull();
  });

  it("shows the forbidden state without asking the server when the person does not hold transport.access", async () => {
    const { server } = await home({ caps: [] });
    expect(await screen.findByTestId('transport-forbidden')).toBeTruthy();
    expect(server.requests('GET /transport/trips')).toHaveLength(0);
    expect(server.requests('GET /transport/settings')).toHaveLength(0);
  });
});

describe('where the home leads', () => {
  it('opens the new trip form, the report and the settings', async () => {
    const { app } = await home();
    await screen.findByTestId('transport-trip-502');
    await press('transport-new-trip');
    // Today in the running month, and the month so the form knows whether it is locked.
    expect(app.router?.push).toHaveBeenCalledWith('/m/transport/trip/new?date=2026-11-22&month=2026-11');
    await pressNamed('Report and export');
    expect(app.router?.push).toHaveBeenCalledWith('/m/transport/report?month=2026-11');
    await pressNamed('Settings');
    expect(app.router?.push).toHaveBeenCalledWith('/m/transport/settings');
  });

  it('opens a trip for editing, telling the form which month holds it', async () => {
    const { app } = await home();
    await screen.findByTestId('transport-trip-501');
    await press('transport-trip-501');
    expect(app.router?.push).toHaveBeenCalledWith('/m/transport/trip/501?month=2026-11');
  });

  it('opens the refuel sheet', async () => {
    await home();
    await screen.findByTestId('transport-trip-502');
    expect(screen.queryByTestId('transport-refuel-sheet')).toBeNull();
    await press('transport-refuel');
    expect(await screen.findByTestId('transport-refuel-sheet')).toBeTruthy();
  });
});

const LOCKED_MONTHS = {
  [PREVIOUS]: { opening_fuel: 0, closing_fuel: 320, locked: false },
  [MONTH]: { opening_fuel: 320, closing_fuel: null, locked: true },
};

describe('a locked month', () => {
  it('is read only: a banner says so, and there is no New trip and no Refuel', async () => {
    await home({ portal: { months: LOCKED_MONTHS, refuels: [] } });
    expect(await screen.findByTestId('transport-locked')).toBeTruthy();
    expect(screen.getByText('Month locked')).toBeTruthy();
    expect(screen.getByText("This month is read only. Trips and refuels can't be added, changed or deleted.")).toBeTruthy();
    expect(screen.getByText('Locked')).toBeTruthy();
    expect(screen.queryByTestId('transport-new-trip')).toBeNull();
    expect(screen.queryByTestId('transport-refuel')).toBeNull();
    // The trips can still be opened and read.
    expect(screen.getByTestId('transport-trip-502')).toBeTruthy();
    // An empty list does not point at a button that is not on screen: it says why nothing can be added.
    expect(screen.getByText('No refuels recorded')).toBeTruthy();
    expect(screen.getByText('This month is locked, so none can be added.')).toBeTruthy();
    expect(screen.queryByText('Tap Refuel when the tank is filled.')).toBeNull();
  });

  it('unlocks it behind a confirm, online, and the banner goes', async () => {
    const { server, portal } = await home({ portal: { months: LOCKED_MONTHS } });
    await screen.findByTestId('transport-locked');
    // The banner's own Unlock button.
    await pressNamed('Unlock');
    expect(await screen.findByText('Unlock November 2026?')).toBeTruthy();
    expect(server.requests('POST /transport/months/2026-11/unlock')).toHaveLength(0);

    await pressNamed('Unlock');
    await waitFor(() => expect(server.applied('POST /transport/months/2026-11/unlock')).toHaveLength(1));
    expect(server.requests('POST /transport/months/2026-11/unlock')[0].idempotencyKey).toBeTruthy();
    expect(portal.months[MONTH].locked).toBe(false);
    expect(await screen.findByText('November 2026 is unlocked.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('transport-locked')).toBeNull());
    expect(screen.getByTestId('transport-new-trip')).toBeTruthy();
  });

  it('stays locked when the person cancels', async () => {
    const { server } = await home({ portal: { months: LOCKED_MONTHS } });
    await screen.findByTestId('transport-locked');
    await press('transport-unlock-month');
    await pressNamed('Cancel');
    await waitFor(() => expect(screen.queryByText('Unlock November 2026?')).toBeNull());
    expect(server.requests('POST /transport/months/2026-11/unlock')).toHaveLength(0);
    expect(screen.getByTestId('transport-locked')).toBeTruthy();
  });
});

describe('closing the month', () => {
  it('shows the fuel that will carry over, and closes only after the person agrees', async () => {
    const { server, portal } = await home();
    await screen.findByTestId('transport-trip-502');
    await press('transport-close-month');
    expect(await screen.findByText('Close November 2026?')).toBeTruthy();
    expect(screen.getByText('The month closes with 642 L. That fuel opens December 2026. Closing does not lock the month.')).toBeTruthy();
    expect(server.requests('POST /transport/months/2026-11/close')).toHaveLength(0);

    await pressNamed('Close month');
    await waitFor(() => expect(server.applied('POST /transport/months/2026-11/close')).toHaveLength(1));
    const [sent] = server.requests('POST /transport/months/2026-11/close');
    expect(sent.bearer).toBeTruthy();
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.lastClose).toEqual({ closing_fuel: 642, next_month: '2026-12' });
    // Closing does not lock the month.
    expect(portal.months[MONTH].locked).toBe(false);
    expect(await screen.findByText('November 2026 closed. 642 L carries over to December 2026.')).toBeTruthy();
  });

  it('does nothing when the person cancels', async () => {
    const { server, portal } = await home();
    await screen.findByTestId('transport-trip-502');
    await press('transport-close-month');
    await pressNamed('Cancel');
    await waitFor(() => expect(screen.queryByText('Close November 2026?')).toBeNull());
    expect(server.requests('POST /transport/months/2026-11/close')).toHaveLength(0);
    expect(portal.lastClose).toBeNull();
  });

  it('needs a connection: with none the row is off and says so, and nothing is asked or sent', async () => {
    const { server, app } = await home();
    await screen.findByTestId('transport-close-month');
    await app.setOnline(false);
    expect(await screen.findByTestId('transport-offline')).toBeTruthy();
    expect(screen.getByTestId('transport-close-month').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('transport-close-month'));
    expect(screen.queryByText('Close November 2026?')).toBeNull();
    expect(server.requests('POST /transport/months/2026-11/close')).toHaveLength(0);
  });

  it("says the server's own sentence when it refuses", async () => {
    const { server } = await home({ at: '2027-05' });
    expect(await screen.findByText('May 2027')).toBeTruthy();
    await press('transport-close-month');
    await pressNamed('Close month');
    expect(await screen.findByText('Month not found')).toBeTruthy();
    expect(server.applied('POST /transport/months/2027-05/close')).toHaveLength(1);
  });
});

describe('a refuel', () => {
  it('is deleted only after the person agrees, with one request that carries a key', async () => {
    const { server, portal } = await home();
    await screen.findByTestId('transport-refuel-77');
    // The row itself is plain content: only its Delete button starts anything.
    expect(screen.getByTestId('transport-refuel-77').props.accessibilityRole).toBeUndefined();
    await press('transport-refuel-delete-77');
    expect(await screen.findByText('Delete this refuel?')).toBeTruthy();
    expect(server.requests('DELETE /transport/refuels/77')).toHaveLength(0);

    await pressNamed('Delete');
    await waitFor(() => expect(server.applied('DELETE /transport/refuels/77')).toHaveLength(1));
    expect(server.requests('DELETE /transport/refuels/77')[0].idempotencyKey).toBeTruthy();
    expect(portal.refuels.map((refuel) => refuel.id)).toEqual([60]);
    expect(await screen.findByText('Refuel deleted')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('transport-refuel-77')).toBeNull());
    // The litres are off the tank again: 320 - 28 - 30.
    await waitFor(() =>
      expect(screen.getByLabelText('262 litres of 700 in the tank, 37 percent. Above the reserve line.')).toBeTruthy(),
    );
  });

  it('stays when the person cancels', async () => {
    const { server, portal } = await home();
    await screen.findByTestId('transport-refuel-77');
    await press('transport-refuel-delete-77');
    await pressNamed('Cancel');
    await waitFor(() => expect(screen.queryByText('Delete this refuel?')).toBeNull());
    expect(server.requests('DELETE /transport/refuels/77')).toHaveLength(0);
    expect(portal.refuels).toHaveLength(2);
    expect(screen.getByTestId('transport-refuel-77')).toBeTruthy();
  });

  it('is not deleted with no connection: the button is off and says why', async () => {
    const { server, app } = await home();
    await screen.findByTestId('transport-refuel-77');
    await app.setOnline(false);
    const button = await screen.findByTestId('transport-refuel-delete-77');
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(button.props.accessibilityHint).toBe('Needs a connection');
    await fireEvent.press(button);
    expect(screen.queryByText('Delete this refuel?')).toBeNull();
    expect(server.requests('DELETE /transport/refuels/77')).toHaveLength(0);
  });

  it('is read only in a locked month: there is not even a Delete button', async () => {
    const { server } = await home({ portal: { months: LOCKED_MONTHS } });
    await screen.findByTestId('transport-refuel-77');
    expect(await screen.findByTestId('transport-locked')).toBeTruthy();
    expect(screen.queryByTestId('transport-refuel-delete-77')).toBeNull();
    expect(screen.getByTestId('transport-refuel-77').props.onPress).toBeUndefined();
    expect(server.requests('DELETE /transport/refuels/77')).toHaveLength(0);
  });
});
