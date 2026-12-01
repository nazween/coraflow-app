/**
 * The month report through the harness (acceptance 1, 4 and 5): the totals and each record of the month as the website lists
 * them, the month stepper, the three other parts of the report, a record opening its month sheet, the CSV export (the URL and the
 * file name), and the states of plan 9.6: error, offline, empty and forbidden.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { monthLabel, shiftMonth } from '@/features/opskit';
import { downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer } from '@/testing';

import { ReportsScreen } from '../screens/ReportsScreen';
import { resetSharedRetryKeys } from '../retryKey';
import { THIS_MONTH, rawReport } from '../testing/fixtures';
import { COOK_CAPS, openAdmin } from '../testing/open';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetSharedRetryKeys();
  download.mockReset();
  download.mockResolvedValue({ shared: true, fileName: `fsms_temp_log_Test-Kitchen_${THIS_MONTH}.csv` });
});

const TILE = 'fsms-report-tile-temp_log:u7';

describe('asking for the report again', () => {
  it('keeps the rows of the report on screen when asking again fails, with a banner that says so', async () => {
    const { app, server } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);

    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/report' });
    await act(async () => {
      await app.client.refetchQueries({ queryKey: ['fsms', 'report'] });
    });

    expect(await screen.findByTestId('fsms-report-load-stale')).toBeTruthy();
    expect(screen.getByTestId(TILE)).toBeTruthy();
    expect(screen.queryByTestId('fsms-report-load-error')).toBeNull();
  });

  it('is the forbidden state when asking again is refused', async () => {
    const { app, server } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);

    server.failNext(apiError('forbidden', 'You do not work in this outlet', 403), { match: 'GET /fsms/read/report' });
    await act(async () => {
      await app.client.refetchQueries({ queryKey: ['fsms', 'report'] });
    });

    expect(await screen.findByTestId('fsms-report-load-forbidden')).toBeTruthy();
    expect(screen.getByText('You do not work in this outlet')).toBeTruthy();
    expect(screen.queryByTestId(TILE)).toBeNull();
  });
});

describe('the month report of an outlet', () => {
  it('lists the totals and each record with its completion, missed checks, deviations and late lines', async () => {
    const { admin } = await openAdmin(<ReportsScreen />);
    const tile = await screen.findByTestId(TILE);

    expect(within(tile).getByText('Test Chiller 1')).toBeTruthy();
    expect(within(tile).getByText('90%')).toBeTruthy();
    expect(within(tile).getByText('18 of 20 checks')).toBeTruthy();
    expect(within(tile).getByText('2 missed')).toBeTruthy();
    expect(within(tile).getByText('1 deviation')).toBeTruthy();
    expect(within(tile).getByText('1 line entered late')).toBeTruthy();

    // A record kept as needed has no completion: it says so.
    const asNeeded = screen.getByTestId('fsms-report-tile-thawing');
    expect(within(asNeeded).getByText('n/a')).toBeTruthy();
    expect(within(asNeeded).getByText('As needed')).toBeTruthy();

    expect(screen.getByText('6 of 10 records verified · 3 lines entered late')).toBeTruthy();
    expect(admin.queries.report[0]).toMatchObject({ outlet_id: '2', month: THIS_MONTH });
  });

  it('opens the month sheet of a record when its row is pressed', async () => {
    const { app } = await openAdmin(<ReportsScreen />);
    await fireEvent.press(await screen.findByTestId(TILE));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/fsms/sheet?outlet=2&tile=${encodeURIComponent('temp_log:u7')}&month=${THIS_MONTH}`);
  });

  it('asks for the month the stepper is on, and never for one after this month', async () => {
    const { admin } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);
    expect(screen.getByTestId('fsms-report-month-next')).toBeDisabled();

    await fireEvent.press(screen.getByTestId('fsms-report-month-previous'));
    await waitFor(() => expect(admin.queries.report.at(-1)).toMatchObject({ month: shiftMonth(THIS_MONTH, -1) }));

    // Coming back to a month already on the phone shows its report again without asking the server a third time.
    await fireEvent.press(screen.getByTestId('fsms-report-month-next'));
    expect(screen.getByTestId(TILE)).toBeTruthy();
    expect(screen.getByText(monthLabel(THIS_MONTH))).toBeTruthy();
    expect(admin.queries.report).toHaveLength(2);
  });

  it('asks for the other outlet when the outlet is changed', async () => {
    const { admin } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);
    await fireEvent.press(screen.getByText('Test Bakery'));
    await waitFor(() => expect(admin.queries.report.at(-1)).toMatchObject({ outlet_id: '3' }));
  });

  it('lists the missed checks, the deviations and who entered the lines under their tabs', async () => {
    await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);

    await fireEvent.press(screen.getByRole('radio', { name: 'Missed' }));
    expect(screen.getByText('Test Chiller 1: 3rd check')).toBeTruthy();
    expect(screen.getByText('Missed, still open today')).toBeTruthy();
    expect(screen.getByText('Not recorded')).toBeTruthy();
    expect(screen.getByText(/Due 14:00/)).toBeTruthy();
    expect(screen.getByText(/Due that day|Due 22:00/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'Deviations' }));
    expect(screen.getByText('Deviation')).toBeTruthy();
    expect(screen.getByText('4° · 12°')).toBeTruthy();
    expect(screen.getByText('Moved the food to another chiller.')).toBeTruthy();
    expect(screen.getByText('Entered by Test Cook')).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'People' }));
    expect(screen.getByText('40 lines')).toBeTruthy();
    // The late figure with its percentage, as the website's "By person" tab writes it.
    expect(screen.getByText('3 (7.5%) entered late · 1 deviation')).toBeTruthy();
    expect(screen.getByText('5 lines')).toBeTruthy();
    expect(screen.getByText('0 (0%) entered late · 0 deviations')).toBeTruthy();
  });

  it("draws each person's share, their lines against whoever recorded the most, as the website's bar does", async () => {
    await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);

    await fireEvent.press(screen.getByRole('radio', { name: 'People' }));
    const cook = screen.getByTestId('fsms-report-person-9004-share');
    const steward = screen.getByTestId('fsms-report-person-9005-share');
    expect(cook.props.accessibilityRole).toBe('progressbar');
    // 40 lines is the most, so that bar is full; 5 of 40 is an eighth.
    expect(cook.props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 100, text: '40 lines' });
    expect(steward.props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 13, text: '5 lines' });
  });

  it('says so when nothing is set up for the outlet, and offers no export', async () => {
    await openAdmin(<ReportsScreen />, {
      admin: { report: rawReport(THIS_MONTH, { per: [], missed: [], deviations: [], people: [], totals: { completion: null } }) },
    });
    expect(await screen.findByText('Nothing is set up for this outlet')).toBeTruthy();
    expect(screen.queryByTestId('fsms-report-export')).toBeNull();
  });
});

describe('the CSV export', () => {
  it('downloads the CSV of a record form from /fsms/export with the outlet, the month and the form, named as the server names it, and opens the share sheet', async () => {
    await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);

    await fireEvent.press(within(screen.getByTestId('fsms-report-export')).getByRole('button', { name: 'Export as CSV' }));
    // The sheet lists each record form once, with how many of the outlet's records use it.
    const line = await screen.findByTestId('fsms-report-export-row-temp_log');
    expect(within(line).getByText('Chiller / freezer temperature')).toBeTruthy();
    expect(within(line).getByText('FSMS_REC_08.B · 2 records')).toBeTruthy();
    const row = screen.getByTestId('fsms-report-export-temp_log');
    await fireEvent.press(within(row).getByRole('button', { name: 'Share CSV' }));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({
      url: `/fsms/export?outlet_id=2&month=${THIS_MONTH}&form=temp_log`,
      fileName: `fsms_temp_log_Test-Kitchen_${THIS_MONTH}.csv`,
      mime: 'text/csv',
    });
    expect(typeof download.mock.calls[0][0].getToken).toBe('function');
  });

  it('gives each record form its own file', async () => {
    await openAdmin(<ReportsScreen />, { admin: { report: { ...rawReport(), per: [rawReport().per[2]] } } });
    await screen.findByTestId('fsms-report-tile-thawing');

    await fireEvent.press(within(screen.getByTestId('fsms-report-export')).getByRole('button', { name: 'Export as CSV' }));
    await fireEvent.press(within(await screen.findByTestId('fsms-report-export-thawing')).getByRole('button', { name: 'Share CSV' }));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({
      url: `/fsms/export?outlet_id=2&month=${THIS_MONTH}&form=thawing`,
      fileName: `fsms_thawing_Test-Kitchen_${THIS_MONTH}.csv`,
    });
  });

  it('follows the outlet and the month on screen', async () => {
    await openAdmin(<ReportsScreen outlet={3} month={shiftMonth(THIS_MONTH, -2)} />);
    await screen.findByTestId(TILE);

    await fireEvent.press(within(screen.getByTestId('fsms-report-export')).getByRole('button', { name: 'Export as CSV' }));
    await fireEvent.press(within(await screen.findByTestId('fsms-report-export-temp_log')).getByRole('button', { name: 'Share CSV' }));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({
      url: `/fsms/export?outlet_id=3&month=${shiftMonth(THIS_MONTH, -2)}&form=temp_log`,
      fileName: `fsms_temp_log_Test-Bakery_${shiftMonth(THIS_MONTH, -2)}.csv`,
    });
  });

  it('is dimmed while the phone is offline', async () => {
    const { app } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);
    await fireEvent.press(within(screen.getByTestId('fsms-report-export')).getByRole('button', { name: 'Export as CSV' }));
    await screen.findByTestId('fsms-report-export-temp_log');

    await app.setOnline(false);

    expect(within(screen.getByTestId('fsms-report-export-temp_log')).getByRole('button', { name: 'Share CSV' })).toBeDisabled();
    expect(download).not.toHaveBeenCalled();
  });
});

describe('the states of the screen', () => {
  it('offers Try again when the report cannot be loaded', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/report', times: 3 });
    await openAdmin(<ReportsScreen />, { server });

    expect(await screen.findByTestId('fsms-report-load-error')).toBeTruthy();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId(TILE)).toBeTruthy();
  });

  it('offers Try again when the outlets cannot be loaded, instead of loading rows for good', async () => {
    // A deep link opens the report before the board ever loaded the outlets.
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/bootstrap', times: 3 });
    await openAdmin(<ReportsScreen />, { server });

    expect(await screen.findByTestId('fsms-report-load-error')).toBeTruthy();
    expect(screen.queryByTestId('fsms-report-load-skeleton')).toBeNull();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    // The outlets came with the bootstrap, and the report of the first one followed.
    expect(await screen.findByTestId(TILE)).toBeTruthy();
  });

  it('keeps the report on screen when the phone goes offline, under the offline banner', async () => {
    const { app } = await openAdmin(<ReportsScreen />);
    await screen.findByTestId(TILE);

    await app.setOnline(false);

    expect(screen.getByTestId(TILE)).toBeTruthy();
    expect(screen.getByTestId('fsms-report-offline-banner')).toBeTruthy();
  });

  it('says so when the phone is offline and no report is on it yet', async () => {
    // The read fails once and waits to be tried again: that wait is what the offline phone pauses.
    const server = createFakeServer();
    server.failNext(apiError('unavailable', 'The system is busy. Please try again in a moment.', 503), { match: 'GET /fsms/read/report' });
    const { app } = await openAdmin(<ReportsScreen />, { server });
    await app.setOnline(false);

    expect(await screen.findByTestId('fsms-report-load-offline')).toBeTruthy();
    expect(screen.getByTestId('fsms-report-offline-banner')).toBeTruthy();
  });

  it('is the forbidden state for a person who may use food safety but cannot verify', async () => {
    await openAdmin(<ReportsScreen />, { caps: COOK_CAPS });

    expect(await screen.findByTestId('fsms-report-forbidden')).toBeTruthy();
    expect(screen.getByText('Reports are for FSMS admins and verifiers')).toBeTruthy();
    expect(screen.queryByTestId('fsms-report-month')).toBeNull();
  });

  it('is the forbidden state for a person who cannot open food safety at all, before anything is asked', async () => {
    const { admin } = await openAdmin(<ReportsScreen />, { caps: [] });

    expect(await screen.findByTestId('fsms-report-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(admin.reads.report ?? 0).toBe(0);
  });

  it('is the forbidden state when the server refuses the report', async () => {
    await openAdmin(<ReportsScreen />, { admin: { refuseReport: { status: 403, message: 'Reports are for FSMS admins and verifiers' } } });

    expect(await screen.findByTestId('fsms-report-load-forbidden')).toBeTruthy();
    expect(screen.getByText('Reports are for FSMS admins and verifiers')).toBeTruthy();
  });

  it("is the forbidden state under the server's own sentence when it refuses the outlet", async () => {
    // The report has two refusals. This one is not about verifying: the fixed sentence would say the wrong rule.
    await openAdmin(<ReportsScreen />, { admin: { refuseReport: { status: 403, message: 'You do not work in this outlet' } } });

    expect(await screen.findByTestId('fsms-report-load-forbidden')).toBeTruthy();
    expect(screen.getByText('You do not work in this outlet')).toBeTruthy();
    expect(screen.queryByText('Reports are for FSMS admins and verifiers')).toBeNull();
  });

  it('opens on the outlet and the month the route names', async () => {
    const { admin } = await openAdmin(<ReportsScreen outlet={3} month={shiftMonth(THIS_MONTH, -2)} />);
    await screen.findByTestId(TILE);

    expect(admin.queries.report[0]).toMatchObject({ outlet_id: '3', month: shiftMonth(THIS_MONTH, -2) });
  });
});
