/**
 * Every pass, for the sysadmin account (acceptance 9): a list on scope=all with a search and a filter sheet for the stage, the
 * leave type and the two days. Nothing here without exit_pass.view_all.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { todayYmd } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';

import { AllPassesScreen, SEARCH_DEBOUNCE_MS } from '../screens/AllPassesScreen';
import { pickDate } from '../testing/actions';
import { CAPS, openScreen } from '../testing/open';
import { COLLEAGUES, rawPass } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const ALL_CAPS = [...CAPS, 'exit_pass.view_all'];
const open = (options: Parameters<typeof openScreen>[1] = {}) =>
  openScreen(<AllPassesScreen />, { session: 'sysadmin', caps: ALL_CAPS, ...options });

const passes = () => [
  rawPass({ id: 101, person: COLLEAGUES[0], destination: 'Test Atoll', stage: 'hod_pending' }),
  rawPass({ id: 102, person: COLLEAGUES[1], destination: 'Test Reef', stage: 'approved', leave_type: 'Off Day', can: {} }),
  rawPass({ id: 103, person: COLLEAGUES[2], destination: 'Test Lagoon', stage: 'rejected', leave_type: 'R&R', can: {} }),
];

describe('the list', () => {
  it('is forbidden without exit_pass.view_all, and asks the server for nothing', async () => {
    const { server } = await openScreen(<AllPassesScreen />, { caps: CAPS });
    expect(await screen.findByTestId('exit-pass-all-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes')).toHaveLength(0);
  });

  it('lists every pass with the traveller as the headline, on scope=all', async () => {
    const { server } = await open({ portal: { passes: passes() } });
    const first = await screen.findByTestId('exit-pass-row-101');
    expect(within(first).getByText('Test Colleague One')).toBeTruthy();
    expect(within(first).getByText(/Test Atoll/)).toBeTruthy();
    expect(within(screen.getByTestId('exit-pass-row-102')).getByText('Test Colleague Two')).toBeTruthy();
    expect(within(screen.getByTestId('exit-pass-status-102')).getByText('Approved')).toBeTruthy();
    expect(server.requests('GET /exit-passes')[0].query).toMatchObject({ scope: 'all' });
  });

  it('opens a pass from its row', async () => {
    const { app } = await open({ portal: { passes: passes() } });
    await fireEvent.press(await screen.findByTestId('exit-pass-row-102'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/102');
  });

  it('says so when there are none, and when a search matches none', async () => {
    const { server } = await open();
    expect(await screen.findByText('No passes yet')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Search passes'), 'zzz');
    expect(await screen.findByText('No passes match')).toBeTruthy();
    expect(server.requests('GET /exit-passes').at(-1)?.query).toMatchObject({ q: 'zzz' });
  });

  it('pages on with the cursor the server gives', async () => {
    const many = Array.from({ length: 3 }, (_, index) => rawPass({ id: 300 + index, person: COLLEAGUES[index] }));
    const { server } = await open({ portal: { passes: many, pageSize: 2 } });
    await screen.findByTestId('exit-pass-row-300');
    expect(server.requests('GET /exit-passes')[0].query.cursor).toBeUndefined();
    expect(await screen.findByTestId('exit-pass-row-302')).toBeTruthy();
    expect(server.requests('GET /exit-passes')[1].query).toMatchObject({ cursor: '2' });
  });
});

describe('the search', () => {
  it('waits 300 ms after the last key, then asks the server for the text', async () => {
    const { server } = await open({ portal: { passes: passes() } });
    await screen.findByTestId('exit-pass-row-101');
    const before = server.requests('GET /exit-passes').length;

    await fireEvent.changeText(screen.getByLabelText('Search passes'), 'Test Re');
    await fireEvent.changeText(screen.getByLabelText('Search passes'), 'Test Reef');
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    expect(server.requests('GET /exit-passes')).toHaveLength(before);

    await waitFor(() => expect(server.requests('GET /exit-passes').at(-1)?.query).toMatchObject({ q: 'Test Reef' }));
    expect(server.requests('GET /exit-passes')).toHaveLength(before + 1);
    await waitFor(() => expect(screen.queryByTestId('exit-pass-row-101')).toBeNull());
    expect(screen.getByTestId('exit-pass-row-102')).toBeTruthy();
  });
});

describe('the filter sheet', () => {
  it('narrows the list by stage, leave type and the first day, and shows how many filters are on', async () => {
    const { server } = await open({ portal: { passes: passes() } });
    await screen.findByTestId('exit-pass-row-101');
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Approved' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Off Day' }));
    await pickDate('exit-pass-filter-from-box', todayYmd());
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));

    await waitFor(() =>
      expect(server.requests('GET /exit-passes').at(-1)?.query).toMatchObject({ scope: 'all', stage: 'approved', leave_type: 'Off Day', from: todayYmd() }),
    );
    expect(await screen.findByRole('button', { name: 'Filter (3)' })).toBeTruthy();
  });

  it('shows the passes that match and no others', async () => {
    await open({ portal: { passes: passes() } });
    await screen.findByTestId('exit-pass-row-101');
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Approved' }));
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));

    await waitFor(() => expect(screen.queryByTestId('exit-pass-row-101')).toBeNull());
    expect(screen.getByTestId('exit-pass-row-102')).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-row-103')).toBeNull();
  });

  it('starts again from every pass with "Clear all"', async () => {
    await open({ portal: { passes: passes() } });
    await screen.findByTestId('exit-pass-row-101');
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Rejected' }));
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));
    await waitFor(() => expect(screen.queryByTestId('exit-pass-row-101')).toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: 'Filter (1)' }));
    await fireEvent.press(await screen.findByTestId('exit-pass-filter-clear'));
    expect(await screen.findByTestId('exit-pass-row-101')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
  });

  it('moves To along when From is put after it, so the server never gets a From later than the To', async () => {
    const { server } = await open({ portal: { passes: passes() } });
    await screen.findByTestId('exit-pass-row-101');
    const month = todayYmd().slice(0, 7);
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await pickDate('exit-pass-filter-to-box', `${month}-01`);
    await pickDate('exit-pass-filter-from-box', `${month}-02`);
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));

    await waitFor(() => expect(server.requests('GET /exit-passes').at(-1)?.query).toMatchObject({ from: `${month}-02`, to: `${month}-02` }));
    expect(screen.queryByText("Couldn't load the passes")).toBeNull();
  });

  it('applies nothing when the sheet is closed without "Show passes"', async () => {
    const { server } = await open({ portal: { passes: passes() } });
    await screen.findByTestId('exit-pass-row-101');
    const before = server.requests('GET /exit-passes').length;
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Approved' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(server.requests('GET /exit-passes')).toHaveLength(before);
    expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
  });
});
