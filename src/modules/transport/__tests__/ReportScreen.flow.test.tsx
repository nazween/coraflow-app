/**
 * The report (`/m/transport/report`) against the stand-in portal (acceptance 7): the departments of the month as a chart with its
 * table, the totals, the price history and the summary by month; trips or cost; the export of the month shown; and the states of a
 * screen (loading, empty, error, offline, forbidden).
 */
import React from 'react';
import { act, configure, screen, waitFor, within } from '@testing-library/react-native';

import { downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { transportKeys } from '../keys';
import { resetTransportOutbox } from '../outbox';
import { ReportScreen } from '../screens/ReportScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { openScreen, type OpenOptions } from '../testing/open';
import { MONTH, PREVIOUS, XLSX_MIME, createPortal, rawTrip, reportAnswer } from '../testing/portal';
import { pressNamed, pick } from '../testing/ui';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));
const download = downloadAndShare as jest.Mock;

configure({ asyncUtilTimeout: 8000 });

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetTransportOutbox();
  resetToasts();
  download.mockReset();
  download.mockResolvedValue({ shared: true, fileName: 'Transport trips, November 2026.xlsx' });
});
afterEach(() => {
  jest.restoreAllMocks();
  unpinToday();
});

const report = (options: OpenOptions & { at?: string } = {}) => openScreen(<ReportScreen month={options.at} />, options);
/** For a skeleton: it is hidden from screen readers, so it is only found among the hidden elements. */
const HIDDEN = { includeHiddenElements: true } as const;
const spoken = (testID: string) => screen.getByTestId(testID).props.accessibilityLabel as string;
const SERVER_ERROR = apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500);

/**
 * A log with trips of three departments in the running month (FO twice, ENG once, and one with no department at all) and the trip of
 * the month before: 4 trips, 108 L, $162.00, 16 guests and 5 staff in the month shown.
 */
const THREE_DEPARTMENTS = [
  ...createPortal().trips,
  rawTrip({ id: 503, date: '2026-11-05', route: 'Supply drop', departure: '06:30', arrival: '07:20', fuel_liters: 40, fuel_cost: 60, guests: 0, staff: 2, department: 'ENG' }),
  rawTrip({ id: 504, date: '2026-11-10', route: 'Picnic island', departure: '10:00', arrival: '10:30', fuel_liters: 10, fuel_cost: 15, guests: 2, staff: 0, department: '' }),
];

/** Holds a read back until the test lets it go, so a screen can be looked at while it is still loading. */
function holdAnswer() {
  let release: (data: unknown) => void = () => undefined;
  const gate = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  return { wait: () => gate, release: (data: unknown) => release(data) };
}

describe('the report of a month', () => {
  it('shows the totals, the departments as a chart with their table, the price history and the months, all with the server\'s figures', async () => {
    const { server } = await report({ portal: { trips: THREE_DEPARTMENTS } });
    expect(await screen.findByTestId('transport-report-departments-chart')).toBeTruthy();
    expect(server.requests('GET /transport/report')[0].query).toEqual({ month: MONTH });
    expect(within(screen.getByTestId('transport-report-nav')).getByText('Report')).toBeTruthy();

    // The totals. The report names the trips and the cost; the litres, the guests and the staff are the departments' own.
    for (const label of ['Trips: 4.', 'Fuel used: 108 L.', 'Cost: $162.00.', 'Guests: 16.', 'Staff: 5.', 'Price per litre: $1.50.']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }

    // Trips by department: the biggest first, and the names as the server keeps them ("Unassigned" for no department).
    expect(spoken('transport-report-departments-chart')).toBe('Trips by department. Bar chart, 3 values. FO 2, ENG 1, Unassigned 1.');
    expect(within(screen.getByTestId('transport-report-departments-chart')).getByText('FO')).toBeTruthy();
    expect(screen.getByTestId('transport-report-departments-table')).toBeTruthy();
    const frontOffice = screen.getByTestId('transport-report-department-FO');
    expect(within(frontOffice).getByText('FO')).toBeTruthy();
    expect(within(frontOffice).getByText('2')).toBeTruthy();
    expect(within(frontOffice).getByText('58 L · $87.00 · 14 guests · 3 staff')).toBeTruthy();
    expect(within(screen.getByTestId('transport-report-department-Unassigned')).getByText('Unassigned')).toBeTruthy();
    const total = screen.getByTestId('transport-report-departments-total');
    expect(within(total).getByText('Total')).toBeTruthy();
    expect(within(total).getByText('4')).toBeTruthy();
    expect(within(total).getByText('108 L · $162.00 · 16 guests · 5 staff')).toBeTruthy();

    // The price per litre, from the oldest change to the newest.
    expect(spoken('transport-report-history-chart')).toBe('Price per litre. Line chart, 2 values. 1 Jun 2026 $1.20, 1 Oct 2026 $1.50.');
    const newest = screen.getByTestId('transport-report-price-2026-10-01');
    expect(within(newest).getByText('1 Oct 2026')).toBeTruthy();
    expect(within(newest).getByText('$1.50')).toBeTruthy();

    // The months, oldest first on the chart and newest first in the table.
    expect(spoken('transport-report-months-chart')).toBe('Trips by month. Bar chart, 2 values. Oct 2026 1, Nov 2026 4.');
    const november = screen.getByTestId('transport-report-month-2026-11');
    expect(within(november).getByText('November 2026')).toBeTruthy();
    expect(within(november).getByText('4')).toBeTruthy();
    expect(within(november).getByText('108 L · $162.00')).toBeTruthy();
    expect(within(screen.getByTestId('transport-report-month-2026-10')).getByText('October 2026')).toBeTruthy();
  });

  it('switches to cost: both charts, both tables and the order of the departments follow', async () => {
    await report({ portal: { trips: THREE_DEPARTMENTS } });
    await screen.findByTestId('transport-report-departments-chart');
    expect(spoken('transport-report-departments-chart')).toBe('Trips by department. Bar chart, 3 values. FO 2, ENG 1, Unassigned 1.');

    await pick('Cost');

    expect(spoken('transport-report-departments-chart')).toBe('Cost by department. Bar chart, 3 values. FO $87.00, ENG $60.00, Unassigned $15.00.');
    const frontOffice = screen.getByTestId('transport-report-department-FO');
    expect(within(frontOffice).getByText('$87.00')).toBeTruthy();
    expect(within(frontOffice).getByText('2 trips · 58 L · 14 guests · 3 staff')).toBeTruthy();
    expect(within(screen.getByTestId('transport-report-departments-total')).getByText('$162.00')).toBeTruthy();
    expect(spoken('transport-report-months-chart')).toBe('Cost by month. Bar chart, 2 values. Oct 2026 $120.00, Nov 2026 $162.00.');
    expect(within(screen.getByTestId('transport-report-month-2026-11')).getByText('$162.00')).toBeTruthy();
    expect(within(screen.getByTestId('transport-report-month-2026-11')).getByText('4 trips · 108 L')).toBeTruthy();

    // And back again, with nothing read from the server: both measures were in the one answer.
    await pick('Trips');
    expect(spoken('transport-report-departments-chart')).toBe('Trips by department. Bar chart, 3 values. FO 2, ENG 1, Unassigned 1.');
    expect(screen.getByTestId('transport-report-month-2026-11')).toBeTruthy();
  });

  it('orders the departments by the measure: the one that ran most first for trips, the one that spent most first for cost', async () => {
    // ENG ran once for a lot of fuel; Unassigned ran four times for almost none.
    const trips = [
      rawTrip({ id: 601, date: '2026-11-01', route: 'Parts run', fuel_liters: 90, fuel_cost: 135, guests: 0, staff: 1, department: 'ENG' }),
      ...[602, 603, 604, 605].map((id, index) => rawTrip({ id, date: `2026-11-0${index + 2}`, route: 'Short hop', fuel_liters: 2, fuel_cost: 3, guests: 1, staff: 0, department: '' })),
    ];
    await report({ portal: { trips } });
    await screen.findByTestId('transport-report-departments-chart');
    expect(spoken('transport-report-departments-chart')).toBe('Trips by department. Bar chart, 2 values. Unassigned 4, ENG 1.');
    await pick('Cost');
    expect(spoken('transport-report-departments-chart')).toBe('Cost by department. Bar chart, 2 values. ENG $135.00, Unassigned $12.00.');
  });

  it('opens on the month a link names, steps to the month after it, and reads each one from the server', async () => {
    const { server } = await report({ at: PREVIOUS });
    expect(await screen.findByTestId('transport-report-departments-chart')).toBeTruthy();
    // Once on the stepper and once in the table of the months.
    expect(screen.getAllByText('October 2026')).toHaveLength(2);
    expect(server.requests('GET /transport/report').map((request) => request.query.month)).toEqual([PREVIOUS]);
    // A month with one trip and one department.
    expect(spoken('transport-report-departments-chart')).toBe('Trips by department. Bar chart, 1 value. ENG 1.');
    expect(screen.getByRole('button', { name: 'Previous month' }).props.accessibilityState).toMatchObject({ disabled: true });

    await pressNamed('Next month');
    await waitFor(() => expect(server.requests('GET /transport/report').map((request) => request.query.month)).toEqual([PREVIOUS, MONTH]));
    await waitFor(() => expect(spoken('transport-report-departments-chart')).toBe('Trips by department. Bar chart, 1 value. FO 2.'));
    expect(screen.getAllByText('November 2026')).toHaveLength(2);
    // The running month is the last one.
    expect(screen.getByRole('button', { name: 'Next month' }).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('export', () => {
  it('downloads the workbook of the month shown, with the person\'s own sign-in', async () => {
    await report();
    await screen.findByTestId('transport-report-departments-chart');
    await pressNamed('Export to Excel');
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({
        url: '/transport/export?month=2026-11',
        fileName: 'Transport trips, November 2026.xlsx',
        mime: XLSX_MIME,
      }),
    );
    expect(typeof download.mock.calls[0][0].getToken).toBe('function');
  });

  it('follows the month shown', async () => {
    await report({ at: PREVIOUS });
    await screen.findByTestId('transport-report-departments-chart');
    await pressNamed('Export to Excel');
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({ url: '/transport/export?month=2026-10', fileName: 'Transport trips, October 2026.xlsx' });
  });

  it('is not started with no connection', async () => {
    const { app } = await report();
    await screen.findByTestId('transport-report-departments-chart');
    await app.setOnline(false);
    expect(await screen.findByTestId('transport-report-offline')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export to Excel' }).props.accessibilityState).toMatchObject({ disabled: true });
    await pressNamed('Export to Excel');
    expect(download).not.toHaveBeenCalled();
  });
});

describe('the states of the screen', () => {
  it('draws a skeleton with the footprint of the report while it loads', async () => {
    const answer = holdAnswer();
    const data = reportAnswer(createPortal(), MONTH);
    await report({
      customize: (server) => {
        server.get('/transport/report', async () => answer.wait().then(() => data));
      },
    });
    expect(screen.getByTestId('transport-report-skeleton', HIDDEN)).toBeTruthy();
    expect(screen.getByText('November 2026')).toBeTruthy();
    expect(screen.queryByTestId('transport-report-departments-chart')).toBeNull();
    answer.release(data);
    expect(await screen.findByTestId('transport-report-departments-chart')).toBeTruthy();
    expect(screen.queryByTestId('transport-report-skeleton', HIDDEN)).toBeNull();
  });

  it('a month with no trips: its chart and its table say so, and the months before are still there', async () => {
    await report({ portal: { trips: createPortal().trips.filter((trip) => !trip.date.startsWith(MONTH)) } });
    expect(await screen.findAllByText('No trips this month')).toHaveLength(2);
    expect(screen.queryByTestId('transport-report-departments-total')).toBeNull();
    expect(screen.queryByTestId('transport-report-empty')).toBeNull();
    expect(screen.getByLabelText('Trips: 0.')).toBeTruthy();
    expect(screen.getByTestId('transport-report-month-2026-10')).toBeTruthy();
    expect(spoken('transport-report-months-chart')).toBe('Trips by month. Bar chart, 2 values. Oct 2026 1, Nov 2026 0.');
  });

  it('nothing at all says so, and the export still works', async () => {
    await report({ portal: { trips: [], refuels: [], months: { [MONTH]: { opening_fuel: 0, closing_fuel: null, locked: false } } } });
    expect(await screen.findByTestId('transport-report-empty')).toBeTruthy();
    expect(screen.getByText('Nothing to report yet')).toBeTruthy();
    expect(screen.queryByTestId('transport-report-departments-chart')).toBeNull();
    await pressNamed('Export to Excel');
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });

  it('offers Try again when the report cannot be loaded, and loads it on the second try', async () => {
    const { server } = await report({ customize: (fake) => fake.failNext(SERVER_ERROR, { match: 'GET /transport/report' }) });
    expect(await screen.findByTestId('transport-report-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the report")).toBeTruthy();
    expect(screen.getByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByTestId('transport-report-departments-chart')).toBeNull();
    await pressNamed('Try again');
    expect(await screen.findByTestId('transport-report-departments-chart')).toBeTruthy();
    expect(server.requests('GET /transport/report')).toHaveLength(2);
  });

  it('with no connection and nothing saved, it says so and offers Try again, which changes nothing while offline', async () => {
    const { server } = await report({ offline: true });
    expect(await screen.findByTestId('transport-report-error')).toBeTruthy();
    expect(screen.getByTestId('transport-report-offline')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    await pressNamed('Try again');
    expect(screen.getByTestId('transport-report-error')).toBeTruthy();
    expect(server.requests('GET /transport/report')).toHaveLength(0);
  });

  it('keeps the report on screen and says the refresh failed when a later read fails', async () => {
    const { app, server } = await report();
    await screen.findByTestId('transport-report-departments-chart');
    server.failNext(SERVER_ERROR, { match: 'GET /transport/report' });
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: transportKeys.report(MONTH) });
    });
    expect(await screen.findByTestId('transport-report-stale')).toBeTruthy();
    expect(screen.getByTestId('transport-report-departments-chart')).toBeTruthy();
    await pressNamed('Try again');
    await waitFor(() => expect(screen.queryByTestId('transport-report-stale')).toBeNull());
    expect(screen.getByTestId('transport-report-departments-chart')).toBeTruthy();
  });

  it('shows the forbidden state when the server refuses the person, with no way to export', async () => {
    await report({ portal: { forbidden: true } });
    expect(await screen.findByTestId('transport-report-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('transport-export')).toBeNull();
    expect(screen.queryByTestId('transport-report-error')).toBeNull();
  });

  it("shows the forbidden state without asking the server when the person does not hold transport.access", async () => {
    const { server } = await report({ caps: [] });
    expect(await screen.findByTestId('transport-report-forbidden')).toBeTruthy();
    expect(server.requests('GET /transport/report')).toHaveLength(0);
    expect(screen.queryByTestId('transport-export')).toBeNull();
  });

  it('falls back to the running month when the link names a month that is not one', async () => {
    const { server } = await report({ at: 'yesterday' });
    await screen.findByTestId('transport-report-departments-chart');
    expect(server.requests('GET /transport/report').map((request) => request.query.month)).toEqual([MONTH]);
  });

  it('goes back to the log', async () => {
    const { app } = await report();
    await screen.findByTestId('transport-report-departments-chart');
    await pressNamed('Back');
    expect(app.router?.back).toHaveBeenCalledTimes(1);
  });
});
