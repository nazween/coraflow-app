/**
 * Staff WiFi codes (acceptance 4, 7 and 8): the search over every person's code, with its 300 ms wait, the rows it shows, and the
 * rule that the results are never persisted and leave memory when the screen closes. The server's list holds a plain code in every
 * row; none of it may reach the screen, the cache or the disk.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, ok } from '@/testing';

import { SEARCH_DEBOUNCE_MS } from '../constants';
import { CodesSearchScreen } from '../CodesSearchScreen';
import { wifiAdminKeys } from '../keys';
import { knownPerson } from '../people';
import { deferred } from '../testing/deferred';
import { APPROVER_CAPS, STAFF_CAPS, openWith } from '../testing/open';
import { SECRET_CODE } from '../testing/portal';
import { treeText } from '../testing/tree';

jest.mock('../../copy', () => ({ copyText: jest.fn() }));

const CODES = 'GET /wifi/admin/codes';
const SEARCH_HINT = 'Search by name, staff ID or department';

beforeEach(() => {
  resetNetMonitor();
});

const open = (options: Parameters<typeof openWith>[1] = {}) => openWith(<CodesSearchScreen />, options);

describe('the list', () => {
  it('opens with the most recent changes: name, staff ID, department, devices online and a MAC-lock pill on every row', async () => {
    const { server } = await open();

    expect(await screen.findByTestId('wifi-codes-list')).toBeTruthy();
    expect(screen.getByText('Staff WiFi codes')).toBeTruthy();
    expect(screen.getByText('Recently changed')).toBeTruthy();
    expect(server.requests(CODES)).toHaveLength(1);
    expect(server.requests(CODES)[0].query.q).toBeUndefined();

    const ali = screen.getByTestId('wifi-code-row-201');
    expect(within(ali).getByText('Ali Testson')).toBeTruthy();
    expect(within(ali).getByText(/TEST0101 · Housekeeping/)).toBeTruthy();
    expect(within(ali).getByText(/1 device online/)).toBeTruthy();
    expect(within(screen.getByTestId('wifi-code-lock-201')).getByText('MAC lock off')).toBeTruthy();

    const shaz = screen.getByTestId('wifi-code-row-202');
    expect(within(shaz).getByText(/No devices online/)).toBeTruthy();
    expect(within(screen.getByTestId('wifi-code-lock-202')).getByText('MAC lock on')).toBeTruthy();
    expect(ali.props.accessibilityLabel).toBe('Ali Testson, TEST0101 · Housekeeping, 1 device online, MAC lock off');
  });

  it('never shows a code, and keeps none in its cache entry', async () => {
    const { app } = await open();
    await screen.findByTestId('wifi-codes-list');

    expect(screen.queryByText(SECRET_CODE)).toBeNull();
    expect(treeText()).not.toContain(SECRET_CODE);
    expect(treeText()).not.toContain('lagoonbreeze88');
    const cached = app.client.getQueryCache().findAll({ queryKey: wifiAdminKeys.all() });
    expect(cached.length).toBeGreaterThan(0);
    expect(JSON.stringify(cached.map((query) => query.state.data))).not.toContain(SECRET_CODE);
    expect(JSON.stringify(cached.map((query) => query.state.data))).not.toContain('lagoonbreeze88');
  });

  it('opens the code screen of a person from their row: the route says only the staff ID, the name is remembered in memory', async () => {
    const { app } = await open();
    await screen.findByTestId('wifi-codes-list');

    await fireEvent.press(screen.getByTestId('wifi-code-row-201'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/wifi/admin/user/TEST0101');
    expect(knownPerson('TEST0101')).toEqual({ name: 'Ali Testson', department: 'Housekeeping' });
  });

  it('says "No one matches" for a search with no result, and "No codes yet" for an empty list', async () => {
    await open({ admin: { codes: [] } });
    expect(await screen.findByText('No codes yet')).toBeTruthy();
    expect(screen.getByText('Codes show up here once people open WiFi access.')).toBeTruthy();
  });

  it('shows a skeleton with the footprint of the rows while it loads', async () => {
    const held = deferred();
    await open({
      customize: (fake, admin) =>
        fake.get('/wifi/admin/codes', async () => {
          await held.promise;
          return ok(admin.codes);
        }),
    });

    expect(await screen.findByTestId('wifi-codes-loading')).toBeTruthy();
    expect(screen.queryByTestId('wifi-codes-list')).toBeNull();

    held.release();
    expect(await screen.findByTestId('wifi-codes-list')).toBeTruthy();
  });

  it('says it could not load, and reads again on "Try again"', async () => {
    let broken = true;
    const { server } = await open({
      customize: (fake, admin) => {
        fake.get('/wifi/admin/codes', () => (broken ? apiError('server_error', 'Something broke.', 500) : ok(admin.codes)));
      },
    });

    expect(await screen.findByTestId('wifi-codes-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load WiFi codes")).toBeTruthy();
    broken = false;

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('wifi-codes-list')).toBeTruthy();
    expect(server.requests(CODES).length).toBeGreaterThanOrEqual(2);
  });
});

describe('the search', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('waits 300 ms after the last key, then asks once with what was typed', async () => {
    const { server } = await open();
    await screen.findByTestId('wifi-codes-list');
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    const field = screen.getByPlaceholderText(SEARCH_HINT);

    // From here the clock only moves when the test moves it.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const advance = async (ms: number) => {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(ms);
      });
    };

    await fireEvent.changeText(field, 'a');
    await advance(100);
    await fireEvent.changeText(field, 'al');
    await advance(100);
    await fireEvent.changeText(field, 'ali');
    await advance(SEARCH_DEBOUNCE_MS - 50);
    // Not yet: the last key was 250 ms ago, and the earlier ones asked for nothing.
    expect(server.requests(CODES)).toHaveLength(1);

    await advance(100);

    await waitFor(() => expect(server.requests(CODES)).toHaveLength(2));
    expect(server.requests(CODES)[1].query.q).toBe('ali');
    expect(await screen.findByText('Results')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('wifi-code-row-202')).toBeNull());
    expect(screen.getByTestId('wifi-code-row-201')).toBeTruthy();
  });

  it('finds a person by staff ID or by department, and says "No one matches" when nobody does', async () => {
    const { server } = await open();
    await screen.findByTestId('wifi-codes-list');
    const field = screen.getByPlaceholderText(SEARCH_HINT);

    await fireEvent.changeText(field, 'test0102');
    await waitFor(() => expect(screen.queryByTestId('wifi-code-row-201')).toBeNull());
    expect(screen.getByTestId('wifi-code-row-202')).toBeTruthy();

    await fireEvent.changeText(field, 'maintenance');
    expect(await screen.findByTestId('wifi-code-row-203')).toBeTruthy();

    await fireEvent.changeText(field, 'nobody here');
    expect(await screen.findByText('No one matches')).toBeTruthy();
    expect(screen.getByText('Try a name, a staff ID or a department.')).toBeTruthy();
    expect(server.requests(CODES).map((entry) => entry.query.q)).toEqual([undefined, 'test0102', 'maintenance', 'nobody here']);
  });

  it('goes back to the recent changes when the search is cleared', async () => {
    const { server } = await open();
    await screen.findByTestId('wifi-codes-list');
    const field = screen.getByPlaceholderText(SEARCH_HINT);
    await fireEvent.changeText(field, 'ali');
    await waitFor(() => expect(server.requests(CODES)).toHaveLength(2));

    await fireEvent.changeText(field, '   ');

    expect(await screen.findByText('Recently changed')).toBeTruthy();
    expect(await screen.findByTestId('wifi-code-row-202')).toBeTruthy();
  });
});

describe('what stays in memory', () => {
  it('keeps nothing on the disk: every query of the screen says persist: false, and no stored value holds a code', async () => {
    const { app } = await open();
    await screen.findByTestId('wifi-codes-list');

    const queries = app.client.getQueryCache().findAll({ queryKey: wifiAdminKeys.all() });
    expect(queries.length).toBeGreaterThan(0);
    for (const query of queries) expect(query.meta).toMatchObject({ persist: false });

    const names = await AsyncStorage.getAllKeys();
    const stored = await AsyncStorage.multiGet(names);
    expect(JSON.stringify(stored)).not.toContain(SECRET_CODE);
    expect(JSON.stringify(stored)).not.toContain('Ali Testson');
  });

  it('drops the results from memory when the screen closes', async () => {
    const { app } = await open();
    await screen.findByTestId('wifi-codes-list');
    expect(app.client.getQueryCache().findAll({ queryKey: wifiAdminKeys.codesRoot() }).length).toBeGreaterThan(0);

    app.unmount();

    await waitFor(() => expect(app.client.getQueryCache().findAll({ queryKey: wifiAdminKeys.codesRoot() })).toHaveLength(0));
  });
});

describe('without a connection', () => {
  it('says so, keeps the rows that are on screen, and does not ask for more', async () => {
    const { app, server } = await open();
    await screen.findByTestId('wifi-codes-list');
    await app.setOnline(false);

    expect(await screen.findByTestId('wifi-codes-offline')).toBeTruthy();
    expect(screen.getByText('Offline · searching needs a connection')).toBeTruthy();
    expect(screen.getByTestId('wifi-code-row-201')).toBeTruthy();
    expect(server.requests(CODES)).toHaveLength(1);
  });
});

describe('no access', () => {
  it('shows the no-access state to a person without wifi.admin, and asks the server for nothing', async () => {
    const { server } = await open({ caps: STAFF_CAPS });

    expect(await screen.findByTestId('wifi-codes-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('wifi-codes-search')).toBeNull();
    expect(server.requests(CODES)).toHaveLength(0);
  });

  it('shows the no-access state when the server answers 403', async () => {
    await open({ caps: APPROVER_CAPS, admin: { forbidden: true } });

    expect(await screen.findByTestId('wifi-codes-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('wifi-codes-list')).toBeNull();
  });
});
