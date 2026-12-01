/**
 * The month sheet through the harness (FSMS-12, acceptance 8): the paper sheet of one tile as a table that scrolls sideways with its
 * first column (the day) fixed; one column per check, or one column of lines for a form with no checks; every cell says its status in
 * words with an icon; the month stepper; and the states of plan 9.6.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { formatLong } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, renderWithApp } from '@/testing';

import { DAY_COLUMN, SheetScreen, SheetTable, rowLabel } from '../board/screens/SheetScreen';
import { READ_CAPS, openScreen } from '../board/testing/open';
import { TODAY, rawEntry, rawRecord, rawSheet } from '../board/testing/fixtures';
import { parseSheet } from '../schemas';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

const MONTH = TODAY.slice(0, 7);
const open = (options: Parameters<typeof openScreen>[1] = {}, props: Partial<React.ComponentProps<typeof SheetScreen>> = {}) =>
  openScreen(<SheetScreen outlet={2} tile="temp_log:u7" month={MONTH} {...props} />, { portal: { sheet: rawSheet(MONTH) }, ...options });

describe('the table', () => {
  it('has a column for each check, headed by its label and time, and a row for each day', async () => {
    await open();
    expect(await screen.findByTestId('fsms-sheet-table')).toBeTruthy();
    for (const heading of ['1st check · 06:00', '2nd check · 14:00', '3rd check · 22:00']) expect(screen.getByText(heading)).toBeTruthy();
    expect(screen.getAllByTestId(/^fsms-sheet-row-/)).toHaveLength(30);
    expect(screen.getByText('Test Chiller 1 · Test Kitchen')).toBeTruthy();
  });

  it('says each cell in words with an icon: the reading and its flag, or the state of a check that has none', async () => {
    await open();
    const first = within(await screen.findByTestId(`fsms-sheet-row-${MONTH}-01`));
    expect(first.getByText('In limit')).toBeTruthy();
    expect(first.getByText('4.5° · 3.5°')).toBeTruthy();
    expect(first.getByText('06:05 · Test Cook')).toBeTruthy();
    expect(first.getByText('Deviation')).toBeTruthy();
    expect(first.getByText('9.5° · 9.0°')).toBeTruthy();
    expect(first.getByText('Missed')).toBeTruthy();
    for (const pill of first.getAllByTestId('pill')) expect(within(pill).getByTestId(/^icon-/, { includeHiddenElements: true })).toBeTruthy();

    const second = within(screen.getByTestId(`fsms-sheet-row-${MONTH}-02`));
    // A day that has not come shows "Later"; a day with no checks yet shows a dash.
    expect(second.getAllByText('Later').length).toBeGreaterThan(0);
    expect(within(screen.getByTestId(`fsms-sheet-row-${MONTH}-03`)).queryByText('Later')).toBeNull();
  });

  it('scrolls sideways while the day column stays where it is', async () => {
    await open();
    const scroll = await screen.findByTestId('fsms-sheet-scroll');
    expect(scroll.props.horizontal).toBe(true);
    // The days are not inside the scroller: they are a column of their own beside it, so they stay put.
    const days = screen.getByTestId('fsms-sheet-days');
    expect(within(days).getByTestId(`fsms-sheet-day-${MONTH}-01`)).toBeTruthy();
    expect(within(scroll).queryByTestId(`fsms-sheet-day-${MONTH}-01`)).toBeNull();
    expect(within(scroll).getByTestId(`fsms-sheet-row-${MONTH}-01`)).toBeTruthy();
    expect(within(days).getByText('Day')).toBeTruthy();
    expect(within(days).getByText('1')).toBeTruthy();
  });

  it('lets the day column grow with its content from its least width, so a status caption under a day is never broken', async () => {
    await open();
    const days = await screen.findByTestId('fsms-sheet-days');
    // Not a fixed width: the column is as wide as its widest day and caption ("Submitted", "Sent back") at any text size.
    expect(days.props.style).toMatchObject({ minWidth: DAY_COLUMN });
    expect(days.props.style.width).toBeUndefined();
    expect(within(days).getByText('Verified')).toBeTruthy();
  });

  it('opens the record of a day that has one', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId(`fsms-sheet-day-${MONTH}-01`));
    expect(app.router?.push).toHaveBeenCalledWith('/m/fsms/record/501');
    expect(within(screen.getByTestId(`fsms-sheet-day-${MONTH}-01`)).getByText('Verified')).toBeTruthy();
  });

  it('has one column of lines for a form with no scheduled checks', async () => {
    const sheet = rawSheet(MONTH, { slot_labels: [], slot_times: [] });
    sheet.rows[0] = { ...sheet.rows[0], slots: [], entries: [rawEntry({ id: 21, summary: 'Test fish', check_time: '09:00' }), rawEntry({ id: 22, summary: 'Test chicken', check_time: '11:30', flag: 'warning' })] };
    await open({ portal: { sheet } });
    const row = within(await screen.findByTestId(`fsms-sheet-row-${MONTH}-01`));
    expect(screen.getByText('Lines')).toBeTruthy();
    expect(row.getByText('Test fish')).toBeTruthy();
    expect(row.getByText('Test chicken')).toBeTruthy();
    expect(row.getByText('Outside target')).toBeTruthy();
  });

  it('shows the corrective action of a line, and who verified the day in a last column, as the paper sheet does', async () => {
    const sheet = rawSheet(MONTH);
    sheet.rows[0] = {
      ...sheet.rows[0],
      entries: [rawEntry({ id: 11 }), rawEntry({ id: 12, flag: 'deviation', summary: '9.5° · 9.0°', check_time: '14:10', corrective_action: 'Moved the stock to Test Chiller 2' })],
      record: rawRecord({ id: 501, status: 'verified', verified_by: 'Test Supervisor', verified_at: `${MONTH}-01 15:00:00` }),
    };
    await open({ portal: { sheet } });
    const first = within(await screen.findByTestId(`fsms-sheet-row-${MONTH}-01`));
    expect(first.getByText('Corrective action: Moved the stock to Test Chiller 2')).toBeTruthy();
    expect(screen.getByText('Verified by')).toBeTruthy();
    expect(within(screen.getByTestId(`fsms-sheet-verified-${MONTH}-01`)).getByText('Test Supervisor')).toBeTruthy();
    expect(screen.getByTestId(`fsms-sheet-verified-${MONTH}-01`).props.accessibilityLabel).toBe(`${formatLong(`${MONTH}-01`)}, Verified by Test Supervisor`);
    expect(within(screen.getByTestId(`fsms-sheet-verified-${MONTH}-03`)).getByText('–')).toBeTruthy();
    expect(screen.getByTestId(`fsms-sheet-cell-${MONTH}-01-1`).props.accessibilityLabel).toBe(
      `${formatLong(`${MONTH}-01`)}, 2nd check: Deviation, 9.5° · 9.0°, 14:10, Test Cook, corrective action: Moved the stock to Test Chiller 2`,
    );
  });

  it('gives each cell a label that starts with its day and its check, and says the day of a day button in words', async () => {
    await open();
    const day = formatLong(`${MONTH}-01`);
    expect((await screen.findByTestId(`fsms-sheet-cell-${MONTH}-01-0`)).props.accessibilityLabel).toBe(`${day}, 1st check: In limit, 4.5° · 3.5°, 06:05, Test Cook`);
    expect(screen.getByTestId(`fsms-sheet-cell-${MONTH}-01-2`).props.accessibilityLabel).toBe(`${day}, 3rd check: Missed`);
    expect(screen.getByTestId(`fsms-sheet-cell-${MONTH}-02-0`).props.accessibilityLabel).toBe(`${formatLong(`${MONTH}-02`)}, 1st check: later`);
    expect(screen.getByTestId(`fsms-sheet-day-${MONTH}-01`).props.accessibilityLabel).toBe(`Open the record of ${day}. Verified`);
    expect(screen.getByRole('button', { name: `Open the record of ${day}. Verified` })).toBeTruthy();
  });

  it('labels a row by its period: the day, or the date of the week or month', () => {
    expect(rowLabel('2026-11-09', true)).toBe('9');
    expect(rowLabel('2026-11-16', false)).toBe('16 Nov');
    expect(rowLabel('nonsense', true)).toBe('nonsense');
  });

  it('draws a weekly sheet with the date of each week', async () => {
    const parsed = parseSheet({ sheet: { ...rawSheet(MONTH), rows: [{ date: '2026-11-02', day: 2, slots: [], entries: [], record: null, future: false }, { date: '2026-11-09', day: 9, slots: [], entries: [], record: null, future: false }], slot_labels: [], slot_times: [] } });
    await renderWithApp(<SheetTable sheet={parsed as NonNullable<typeof parsed>} onOpenRecord={() => {}} />, { session: 'employee' });
    expect(within(screen.getByTestId('fsms-sheet-days')).getByText('Period')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-sheet-days')).getByText('2 Nov')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-sheet-days')).getByText('9 Nov')).toBeTruthy();
  });
});

describe('the month', () => {
  it('reads the tile and the month of the route, and steps back through the months', async () => {
    const { portal } = await open();
    await screen.findByTestId('fsms-sheet-table');
    expect(portal.queries.sheet[0]).toMatchObject({ outlet_id: '2', tile: 'temp_log:u7', month: MONTH });

    await fireEvent.press(screen.getByRole('button', { name: /^Previous/ }));
    await waitFor(() => expect(portal.queries.sheet.at(-1)?.month).not.toBe(MONTH));
    expect(portal.queries.sheet.at(-1)).toMatchObject({ outlet_id: '2', tile: 'temp_log:u7' });
  });

  it('stops at this month: there is no sheet of a month that has not come', async () => {
    await open();
    await screen.findByTestId('fsms-sheet-table');
    expect(screen.getByRole('button', { name: /^Next/, disabled: true })).toBeTruthy();
  });

  it('opens on this month when the route names none', async () => {
    const { portal } = await open({}, { month: null });
    await screen.findByTestId('fsms-sheet-table');
    expect(portal.queries.sheet[0]).toMatchObject({ month: MONTH });
  });
});

describe('the states of the screen', () => {
  it('says to open a sheet from the board when the route names no tile', async () => {
    await open({}, { tile: null });
    expect(await screen.findByTestId('fsms-sheet-missing')).toBeTruthy();
  });

  it('says so when the person may not open food safety', async () => {
    await open({ caps: [] });
    expect(await screen.findByTestId('fsms-sheet-forbidden')).toBeTruthy();
  });

  it('is open to a person who may only read', async () => {
    await open({ caps: READ_CAPS });
    expect(await screen.findByTestId('fsms-sheet-table')).toBeTruthy();
  });

  it('says so when the website does not know the record (a tile removed in Settings)', async () => {
    const server = createFakeServer();
    server.failNext(apiError('not_found', 'Unknown record', 404), { match: 'GET /fsms/read/sheet', times: 3 });
    await open({ server });
    expect(await screen.findByTestId('fsms-sheet-unknown')).toBeTruthy();
  });

  it('shows the error of a sheet that did not load, and tries again', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/sheet', times: 3 });
    await open({ server });
    expect(await screen.findByTestId('fsms-sheet-error')).toBeTruthy();
    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('fsms-sheet-table')).toBeTruthy();
  });

  it('shows the error of food safety that did not load (nothing cached), and tries it again', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/bootstrap', times: 3 });
    const { portal } = await open({ server });
    expect(await screen.findByTestId('fsms-sheet-bootstrap-error')).toBeTruthy();
    expect(screen.queryByTestId('fsms-sheet-skeleton')).toBeNull();
    expect(portal.queries.sheet ?? []).toHaveLength(0);
    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('fsms-sheet-table')).toBeTruthy();
  });

  it('says so when food safety refuses the person (access taken away)', async () => {
    const server = createFakeServer();
    server.failNext(apiError('forbidden', 'You may not open food safety', 403), { match: 'GET /fsms/bootstrap', times: 3 });
    await open({ server });
    expect(await screen.findByTestId('fsms-sheet-forbidden')).toBeTruthy();
  });

  it('says there is nothing on a sheet with no days', async () => {
    await open({ portal: { sheet: rawSheet(MONTH, { rows: [] }) } });
    expect(await screen.findByTestId('fsms-sheet-empty')).toBeTruthy();
  });
});
