/**
 * The WiFi screen without a connection, and what it keeps on the phone (acceptance 8): the last code from the secure store
 * ("your code as saved at 09:12"), Copy that still works, every action answering "Needs a connection", the code written to the
 * secure store only on a personal phone, removed by the sign-out wipe, and never in the persisted query cache.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { signOut } from '@/lib/auth';
import { formatTime } from '@/lib/format';
import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { secure, wipeUserData } from '@/lib/storage';
import { apiError, staffIdOf } from '@/testing';

import { copyText } from '../copy';
import { openWifi } from '../testing/open';

jest.mock('../copy', () => ({ copyText: jest.fn() }));

const mockedCopy = copyText as jest.MockedFunction<typeof copyText>;
const MASK = '•'.repeat(10);
const NAME = `wifi.code.${staffIdOf('employee')}`;
const SAVED_AT = Date.parse('2026-11-23T09:12:00+05:00');

/** What the screen wrote the last time it had a connection, in the shape it writes. */
const saved = (code: string, parts: string[], savedAt = SAVED_AT) =>
  JSON.stringify({ v: 1, code, parts, rotatedAt: '2026-11-20T09:00:00+05:00', savedAt });

beforeEach(() => {
  resetNetMonitor();
  mockedCopy.mockResolvedValue('copied');
});

/** Pull to refresh, the way the RefreshControl of the screen reports it. */
async function pullToRefresh() {
  const scroll = screen.getByTestId('screen-scroll');
  await act(async () => {
    scroll.props.refreshControl.props.onRefresh();
  });
}

describe('going offline with the screen open', () => {
  it('keeps the code and the list on screen, says when the code was saved, and Copy and Show still work', async () => {
    const { app } = await openWifi();
    await screen.findByText('2 of 2 in use');

    await app.setOnline(false);

    const savedAt = app.client.getQueryState(['wifi', 'detail'])?.dataUpdatedAt ?? 0;
    expect(await screen.findByText(`Offline · your code as saved at ${formatTime(savedAt)}`)).toBeTruthy();
    expect(screen.getByText('Tap to try again')).toBeTruthy();
    expect(screen.getByText('2 of 2 in use')).toBeTruthy();
    expect(screen.getByTestId('wifi-device-AA:BB:CC:9C:21:7F')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() => expect(mockedCopy).toHaveBeenCalledWith('coralmoon47'));
    expect(await screen.findByText('Copied')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));
    expect(await screen.findByText('coral')).toBeTruthy();
  });

  it('greys every action and answers "Needs a connection" when one is pressed, without asking or sending anything', async () => {
    const { app, server } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await app.setOnline(false);
    await screen.findByTestId('wifi-offline');
    const reads = server.requests('GET /wifi').length;

    const signOutButton = screen.getByRole('button', { name: 'Sign out Test Phone' });
    expect(signOutButton.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wifi-request-row').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wifi-reset-row').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(signOutButton);
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.queryByText('Sign out Test Phone?')).toBeNull();

    await fireEvent.press(screen.getByTestId('wifi-reset-row'));
    expect(screen.queryByText('Reset your WiFi code?')).toBeNull();
    expect(screen.getByText('Needs a connection')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('wifi-request-row'));
    expect(screen.queryByTestId('wifi-reason')).toBeNull();

    expect(server.requests('POST /wifi/reset')).toHaveLength(0);
    expect(server.requests('POST /wifi/devices/:mac/sign-out')).toHaveLength(0);
    expect(server.requests('POST /wifi/device-requests')).toHaveLength(0);
    expect(server.requests('GET /wifi')).toHaveLength(reads);
  });

  it('answers "Needs a connection" to Create my code and to Try again too', async () => {
    const none = await openWifi({ portal: { status: 'none', code: null, devices: [], rotatedAt: null } });
    await screen.findByText('No personal code yet');
    await none.app.setOnline(false);

    expect(screen.getByRole('button', { name: 'Create my code' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Create my code' }));

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(none.server.requests('POST /wifi/reset')).toHaveLength(0);
  });

  it('answers "Needs a connection" to Try again on a failed reset', async () => {
    const { app, server } = await openWifi({ portal: { status: 'failed' } });
    const banner = await screen.findByTestId('wifi-failed');
    await app.setOnline(false);

    await fireEvent.press(within(banner).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests('POST /wifi/reset')).toHaveLength(0);
  });

  it('stops the pull-to-refresh spinner at once instead of waiting for the connection', async () => {
    const { app } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await app.setOnline(false);
    await screen.findByTestId('wifi-offline');

    await pullToRefresh();

    await waitFor(() => expect(screen.getByTestId('screen-scroll').props.refreshControl.props.refreshing).toBe(false));
  });

  it('works again as soon as the connection is back', async () => {
    const { app } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await app.setOnline(false);
    await screen.findByTestId('wifi-offline');

    await app.setOnline(true);

    await waitFor(() => expect(screen.queryByTestId('wifi-offline')).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out Test Phone' }));
    expect(await screen.findByText('Sign out Test Phone?')).toBeTruthy();
  });
});

describe('opening without a connection', () => {
  it('shows the code kept on this phone, hidden, with its time, and nothing that needs the server', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    const { server } = await openWifi({ offline: true });

    expect(await screen.findByText(`Offline · your code as saved at ${formatTime(SAVED_AT)}`)).toBeTruthy();
    expect(screen.getByText('Tap to try again')).toBeTruthy();
    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.getByText(MASK)).toBeTruthy();
    expect(screen.queryByText('reef')).toBeNull();
    expect(screen.getByText('Devices and requests need a connection. They show here when you are back online.')).toBeTruthy();
    expect(screen.queryByTestId('wifi-devices-card')).toBeNull();
    expect(screen.queryByTestId('wifi-actions-card')).toBeNull();
    expect(screen.queryByTestId('wifi-error')).toBeNull();
    expect(server.requests('GET /wifi')).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));
    expect(await screen.findByText('reef')).toBeTruthy();
    expect(screen.getByText('shell')).toBeTruthy();
    expect(screen.getByText('61')).toBeTruthy();
  });

  it('stops the pull-to-refresh spinner at once on a cold start offline with a saved code', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({ offline: true });
    await screen.findByTestId('wifi-code-card');

    await pullToRefresh();

    await waitFor(() => expect(screen.getByTestId('screen-scroll').props.refreshControl.props.refreshing).toBe(false));
  });

  it('shows the loading look, not the error, while the phone\'s copy is still being read', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const realGet = secure.get.bind(secure);
    const spy = jest.spyOn(secure, 'get').mockImplementation(async (name: string) => {
      if (name === NAME) await held;
      return realGet(name);
    });
    try {
      await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
      await openWifi({ offline: true });

      expect(screen.getByTestId('wifi-loading')).toBeTruthy();
      expect(screen.queryByTestId('wifi-error')).toBeNull();

      await act(async () => {
        release();
      });

      expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
      expect(screen.queryByTestId('wifi-error')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('copies the saved code, hidden or not', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({ offline: true });
    await screen.findByTestId('wifi-code-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));

    await waitFor(() => expect(mockedCopy).toHaveBeenCalledWith('reefshell61'));
    expect(await screen.findByText('Copied')).toBeTruthy();
    expect(screen.getByText(MASK)).toBeTruthy();
  });

  it('says what changed and when, from the copy on the phone', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({ offline: true });

    expect(await screen.findByText(/^Changed (\d+ (day|days|hour|hours) ago|on .+)$/)).toBeTruthy();
  });

  it('loads the live state by itself when the connection returns', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    const { app } = await openWifi({ offline: true });
    await screen.findByTestId('wifi-code-card');

    await app.setOnline(true);

    expect(await screen.findByText('2 of 2 in use')).toBeTruthy();
    expect(screen.queryByTestId('wifi-offline')).toBeNull();
    expect(screen.queryByText(/Devices and requests need a connection/)).toBeNull();
    // The code is the server's now.
    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));
    expect(await screen.findByText('coral')).toBeTruthy();
  });

  it('says it could not load, and offers Try again, when there is nothing kept on the phone', async () => {
    await openWifi({ offline: true });

    expect(await screen.findByTestId('wifi-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load WiFi access")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByTestId('wifi-code-card')).toBeNull();
  });

  it('does not show the code of somebody else who used the phone before', async () => {
    await secure.set('wifi.code.TEST0099', saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({ offline: true });

    expect(await screen.findByTestId('wifi-error')).toBeTruthy();
    expect(screen.queryByTestId('wifi-code-card')).toBeNull();
  });

  it('shows the saved code with "Couldn\'t refresh" when the connection is there but the server is not, and Tap to try again reads it', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({
      customize: (server) => {
        server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /wifi' });
      },
    });

    expect(await screen.findByText(`Couldn’t refresh · your code as saved at ${formatTime(SAVED_AT)}`)).toBeTruthy();
    expect(screen.getByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-error')).toBeNull();

    await fireEvent.press(screen.getByTestId('wifi-stale'));

    expect(await screen.findByText('2 of 2 in use')).toBeTruthy();
    expect(screen.queryByTestId('wifi-stale')).toBeNull();
  });
});

describe('what is kept on the phone', () => {
  it('writes the code to the secure store on a personal phone, once the server has sent it', async () => {
    await openWifi();
    await screen.findByText('2 of 2 in use');

    await waitFor(async () => expect(await secure.get(NAME)).not.toBeNull());
    const kept = JSON.parse((await secure.get(NAME)) as string);
    expect(kept).toMatchObject({ v: 1, code: 'coralmoon47', parts: ['coral', 'moon', '47'] });
    expect(kept.savedAt).toBeGreaterThan(0);
  });

  it('writes nothing on a shared phone (the gate phone), and removes what an earlier session left', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({ shared: true });
    await screen.findByText('2 of 2 in use');

    await waitFor(async () => expect(await secure.get(NAME)).toBeNull());
    expect(await secure.get('wifi.codes')).toBeNull();
  });

  it('shows no saved code on a shared phone even without a connection', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({ shared: true, offline: true });

    expect(await screen.findByTestId('wifi-error')).toBeTruthy();
    expect(screen.queryByTestId('wifi-code-card')).toBeNull();
  });

  it('removes the copy when the server says the person has no code', async () => {
    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await openWifi({ portal: { status: 'none', code: null, devices: [], rotatedAt: null } });
    await screen.findByText('No personal code yet');

    await waitFor(async () => expect(await secure.get(NAME)).toBeNull());
  });

  it('is removed by the sign-out wipe, and by End shift', async () => {
    await openWifi();
    await screen.findByText('2 of 2 in use');
    await waitFor(async () => expect(await secure.get(NAME)).not.toBeNull());

    await wipeUserData({ keepDeviceSecrets: true });
    expect(await secure.get(NAME)).toBeNull();
    expect(await secure.get('wifi.codes')).toBeNull();

    await secure.set(NAME, saved('reefshell61', ['reef', 'shell', '61']));
    await secure.set('wifi.codes', JSON.stringify([NAME]));
    await wipeUserData({ keepDeviceSecrets: false });
    expect(await secure.get(NAME)).toBeNull();
  });

  it('is removed by a real sign-out', async () => {
    await openWifi();
    await screen.findByText('2 of 2 in use');
    await waitFor(async () => expect(await secure.get(NAME)).not.toBeNull());

    await act(async () => {
      await signOut({ force: true });
    });

    await waitFor(async () => expect(await secure.get(NAME)).toBeNull());
  });

  it('never enters the persisted query cache, and never AsyncStorage', async () => {
    const { app } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await waitFor(async () => expect(await secure.get(NAME)).not.toBeNull());

    const query = app.client.getQueryCache().find({ queryKey: ['wifi', 'detail'] });
    expect(query?.meta).toEqual({ persist: false });
    const persistence = createPersister({ getUserId: () => 1, isSharedDevice: () => false, noPersistModules: [] });
    expect(persistence.isPersistable(['wifi', 'detail'], query?.meta)).toBe(false);
    // And with the module's own `persist: false`, whatever the query says.
    const byModule = createPersister({ getUserId: () => 1, isSharedDevice: () => false, noPersistModules: ['wifi'] });
    expect(byModule.isPersistable(['wifi', 'detail'])).toBe(false);

    const keys = await AsyncStorage.getAllKeys();
    expect(JSON.stringify(await AsyncStorage.multiGet(keys))).not.toContain('coralmoon47');
  });
});
