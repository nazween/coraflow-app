/**
 * The day log through the harness (FSMS-10, acceptance 8): every line of an outlet on a day, newest first, with the flag in words, who
 * entered it and when; a line opens its record; the outlet and the day can be changed; and the states of plan 9.6.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer } from '@/testing';

import { stepDay } from '../board/dates';
import { DayLogScreen } from '../board/screens/DayLogScreen';
import { READ_CAPS, openScreen } from '../board/testing/open';
import { TODAY, rawLogRow } from '../board/testing/fixtures';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

const ROWS = [
  rawLogRow({ id: 14, record_id: 503, title: 'Lunch · Cooking', subtitle: 'Cooking and reheating', ref: 'FSMS_REC_11', summary: 'Test chicken · 71°', flag: 'deviation', corrective_action: 'Reheated to 74°C', entered_at: '13:02', check_time: '12:55', by: 'Test Cook', is_late: true }),
  rawLogRow({ id: 12, record_id: 502, title: 'Test Freezer 1', summary: '-18° · -19°', entered_at: '10:15', check_time: '10:10', by: 'Test Cook Two', edited: true }),
  rawLogRow({ id: 11, record_id: 501, title: 'Test Chiller 1', summary: '4.5° · 3.5°', entered_at: '06:07', check_time: '06:05' }),
];

describe('the lines of the day', () => {
  it('lists every line with what it is, its reading with the flag in words, who entered it, and when', async () => {
    await openScreen(<DayLogScreen />, { portal: { dayLog: ROWS } });
    expect(await screen.findByTestId('fsms-log-rows')).toBeTruthy();

    const cooking = within(screen.getByTestId('fsms-log-14'));
    expect(cooking.getByText('Lunch · Cooking')).toBeTruthy();
    expect(cooking.getByText('13:02')).toBeTruthy();
    expect(cooking.getByText('Cooking and reheating · FSMS_REC_11')).toBeTruthy();
    expect(cooking.getByText('Deviation')).toBeTruthy();
    expect(cooking.getByText('Entered late')).toBeTruthy();
    expect(cooking.getByText('Test chicken · 71°')).toBeTruthy();
    expect(cooking.getByText('Reheated to 74°C')).toBeTruthy();
    expect(cooking.getByText('Test Cook · done at 12:55')).toBeTruthy();

    const freezer = within(screen.getByTestId('fsms-log-12'));
    expect(freezer.getByText('In limit')).toBeTruthy();
    expect(freezer.getByText('Test Cook Two · done at 10:10 · changed')).toBeTruthy();
  });

  it('keeps the order the server gave: newest first', async () => {
    await openScreen(<DayLogScreen />, { portal: { dayLog: ROWS } });
    await screen.findByTestId('fsms-log-rows');
    const ids = screen.getAllByTestId(/^fsms-log-\d+$/).map((node) => node.props.testID);
    expect(ids).toEqual(['fsms-log-14', 'fsms-log-12', 'fsms-log-11']);
  });

  it('opens the record of a line', async () => {
    const { app } = await openScreen(<DayLogScreen />, { portal: { dayLog: ROWS } });
    await fireEvent.press(await screen.findByTestId('fsms-log-12'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/fsms/record/502');
  });

  it('says so when nothing was recorded on the day', async () => {
    await openScreen(<DayLogScreen />, { portal: { dayLog: [] } });
    expect(await screen.findByTestId('fsms-log-empty')).toBeTruthy();
    expect(screen.getByText('Nothing recorded on this day')).toBeTruthy();
  });
});

describe('the outlet and the day', () => {
  it('reads the outlet and the day the route names, and ignores an outlet the person does not work in', async () => {
    const yesterday = stepDay(TODAY, -1);
    const named = await openScreen(<DayLogScreen outlet={3} date={yesterday} />, { portal: { dayLog: ROWS } });
    await screen.findByTestId('fsms-log-rows');
    expect(named.portal.queries.day_log[0]).toMatchObject({ outlet_id: '3', date: yesterday });
    expect(within(screen.getByTestId('fsms-log-day-middle')).getByText('Yesterday')).toBeTruthy();
    await named.app.unmount();

    const unknown = await openScreen(<DayLogScreen outlet={99} />, { portal: { dayLog: ROWS } });
    await screen.findByTestId('fsms-log-rows');
    expect(unknown.portal.queries.day_log[0]).toMatchObject({ outlet_id: '2', date: TODAY });
  });

  it('steps back a day, and stops at today', async () => {
    const { portal } = await openScreen(<DayLogScreen />, { portal: { dayLog: ROWS } });
    await screen.findByTestId('fsms-log-rows');
    expect(screen.getByRole('button', { name: 'Next day', disabled: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
    await waitFor(() => expect(portal.queries.day_log.at(-1)).toMatchObject({ date: stepDay(TODAY, -1) }));
    expect(screen.getByRole('button', { name: 'Next day', disabled: false })).toBeTruthy();
  });

  it('changes the outlet', async () => {
    const { portal } = await openScreen(<DayLogScreen />, { portal: { dayLog: ROWS } });
    await screen.findByTestId('fsms-log-rows');
    await fireEvent.press(screen.getByRole('radio', { name: 'Test Bakery' }));
    await waitFor(() => expect(portal.queries.day_log.at(-1)).toMatchObject({ outlet_id: '3' }));
  });
});

describe('the states of the screen', () => {
  it('says so when the person may not open food safety', async () => {
    await openScreen(<DayLogScreen />, { caps: [] });
    expect(await screen.findByTestId('fsms-log-forbidden')).toBeTruthy();
  });

  it('is open to a person who may only read', async () => {
    await openScreen(<DayLogScreen />, { caps: READ_CAPS, portal: { dayLog: ROWS } });
    expect(await screen.findByTestId('fsms-log-rows')).toBeTruthy();
  });

  it('shows the error of food safety that did not load (nothing cached), and tries it again', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/bootstrap', times: 3 });
    const { portal } = await openScreen(<DayLogScreen />, { server, portal: { dayLog: ROWS } });
    expect(await screen.findByTestId('fsms-log-bootstrap-error')).toBeTruthy();
    expect(screen.queryByTestId('fsms-log-skeleton')).toBeNull();
    // No outlet is known yet, so the day log was never asked for without one.
    expect(portal.queries.day_log ?? []).toHaveLength(0);
    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('fsms-log-rows')).toBeTruthy();
  });

  it('says so when food safety refuses the person (access taken away)', async () => {
    const server = createFakeServer();
    server.failNext(apiError('forbidden', 'You may not open food safety', 403), { match: 'GET /fsms/bootstrap', times: 3 });
    await openScreen(<DayLogScreen />, { server, portal: { dayLog: ROWS } });
    expect(await screen.findByTestId('fsms-log-forbidden')).toBeTruthy();
  });

  it('shows the error of a log that did not load, and tries again', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/day_log', times: 3 });
    await openScreen(<DayLogScreen />, { server, portal: { dayLog: ROWS } });
    expect(await screen.findByTestId('fsms-log-error')).toBeTruthy();
    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('fsms-log-rows')).toBeTruthy();
  });

  it('says the person may not see an outlet they do not work in', async () => {
    const server = createFakeServer();
    server.failNext(apiError('forbidden', 'You do not work in this outlet', 403), { match: 'GET /fsms/read/day_log', times: 3 });
    await openScreen(<DayLogScreen />, { server, portal: { dayLog: ROWS } });
    expect(await screen.findByTestId('fsms-log-forbidden')).toBeTruthy();
  });

  it('keeps the saved log on screen when the phone goes offline', async () => {
    const { app } = await openScreen(<DayLogScreen />, { portal: { dayLog: ROWS } });
    await screen.findByTestId('fsms-log-rows');
    await app.setOnline(false);
    expect(await screen.findByTestId('fsms-log-offline-banner')).toBeTruthy();
    expect(screen.getByTestId('fsms-log-12')).toBeTruthy();
  });
});
