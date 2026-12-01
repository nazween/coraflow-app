/**
 * The WiFi screen through the harness: every state of ADDITIONS.md 5.4 that does not need a write (loading, error, forbidden,
 * the code hidden and shown, Copy, the meta line, the devices and their pips, no devices, no code yet, request pending, at the
 * maximum, no resets left, reset failed), and the two optional props the approver task uses.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { Text } from 'react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, ok } from '@/testing';

import { copyText } from '../copy';
import { openWifi } from '../testing/open';
import { answerOf } from '../testing/portal';

jest.mock('../copy', () => ({ copyText: jest.fn() }));

const mockedCopy = copyText as jest.MockedFunction<typeof copyText>;
const MASK = '•'.repeat(10);

beforeEach(() => {
  resetNetMonitor();
  mockedCopy.mockResolvedValue('copied');
});

describe('loading, error and forbidden', () => {
  it('shows a skeleton with the footprint of the screen while it loads, then the content', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await openWifi({
      customize: (server, portal) => {
        server.get('/wifi', async () => {
          await held;
          return ok(answerOf(portal));
        });
      },
    });

    expect(await screen.findByTestId('wifi-loading')).toBeTruthy();
    expect(screen.getByTestId('wifi-code-skeleton')).toBeTruthy();
    expect(screen.getByTestId('wifi-devices-skeleton')).toBeTruthy();
    expect(screen.getAllByRole('progressbar', { name: 'Loading' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('Copy code')).toBeNull();

    release();
    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-loading')).toBeNull();
  });

  it('shows "Couldn\'t load WiFi access" with Try again, and loads the screen when it is pressed', async () => {
    await openWifi({
      customize: (server) => {
        server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /wifi' });
      },
    });

    expect(await screen.findByTestId('wifi-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load WiFi access")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('wifi-error')).toBeNull();
  });

  it('shows the forbidden state, and asks for nothing, without wifi.access', async () => {
    const { server } = await openWifi({ caps: ['wifi.menu'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('wifi-code-card')).toBeNull();
    expect(server.requests('GET /wifi')).toHaveLength(0);
  });

  it.each([403, 404])('shows the forbidden state when the server answers %i (the pilot list does not include this person)', async (status) => {
    await openWifi({ portal: { readFails: status } });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('wifi-error')).toBeNull();
  });

  it('asks for the person\'s own state with their own token, once', async () => {
    const { app, server } = await openWifi();
    await screen.findByTestId('wifi-code-card');

    const [sent] = server.requests('GET /wifi');
    expect(sent.bearer).toBe(app.token);
    expect(server.requests('GET /wifi')).toHaveLength(1);
  });
});

describe('the code card', () => {
  it('has the title, the network line and a Back button', async () => {
    await openWifi();
    await screen.findByTestId('wifi-code-card');

    expect(screen.getByText('WiFi access')).toBeTruthy();
    expect(screen.getByText('Network “Freedom” · your own code')).toBeTruthy();
    expect(screen.getByText('YOUR CODE')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  });

  it('starts hidden as ten dots, so the length is not given away, and the code is nowhere in the tree', async () => {
    await openWifi();
    await screen.findByTestId('wifi-code-card');

    expect(screen.getByText(MASK)).toBeTruthy();
    expect(screen.getByLabelText('Code hidden')).toBeTruthy();
    for (const part of ['coral', 'moon', '47', 'coralmoon47']) {
      expect(screen.queryByText(part)).toBeNull();
    }
    expect(screen.queryByText(/coral|moon/)).toBeNull();
    expect(screen.queryByLabelText(/coral|moon/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Show code' })).toBeTruthy();
    expect(screen.getByText('Show')).toBeTruthy();
  });

  it('shows the code in its parts, read as words and single digits, and hides it again, with a selection haptic each time', async () => {
    await openWifi();
    await screen.findByTestId('wifi-code-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));

    expect(await screen.findByText('coral')).toBeTruthy();
    expect(screen.getByText('moon')).toBeTruthy();
    expect(screen.getByText('47')).toBeTruthy();
    expect(screen.queryByText(MASK)).toBeNull();
    expect(screen.getByLabelText('Your WiFi code: coral moon 4 7, typed as one word')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Hide code' })).toBeTruthy();
    expect(screen.getByText('Hide')).toBeTruthy();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Hide code' }));

    expect(await screen.findByText(MASK)).toBeTruthy();
    expect(screen.queryByText('coral')).toBeNull();
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(2);
  });

  it('draws a code that does not split as one piece', async () => {
    await openWifi({ portal: { code: 'typedbyhand9', codeParts: ['typedbyhand9'] } });
    await screen.findByTestId('wifi-code-card');

    await fireEvent.press(screen.getByRole('button', { name: 'Show code' }));

    expect(await screen.findByText('typedbyhand9')).toBeTruthy();
    expect(screen.getByLabelText('Your WiFi code: typedbyhand9, typed as one word')).toBeTruthy();
  });

  it('copies the unbroken code while it is hidden, turns the label to "Copied" with a success haptic, and back after 1.3 s', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'], advanceTimers: true });
    try {
      await openWifi();
      await screen.findByTestId('wifi-code-card');
      expect(screen.getByText(MASK)).toBeTruthy();

      await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));

      expect(mockedCopy).toHaveBeenCalledTimes(1);
      expect(mockedCopy).toHaveBeenCalledWith('coralmoon47');
      expect(await screen.findByText('Copied')).toBeTruthy();
      expect(screen.queryByText('Copy code')).toBeNull();
      expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
      expect(await screen.findByText('Code copied')).toBeTruthy();
      // Copying did not reveal the code.
      expect(screen.getByText(MASK)).toBeTruthy();

      await act(async () => {
        await jest.advanceTimersByTimeAsync(1400);
      });

      expect(await screen.findByText('Copy code')).toBeTruthy();
      expect(screen.queryByText('Copied')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not claim a copy when the phone only opened the share sheet, and says so when it failed', async () => {
    await openWifi();
    await screen.findByTestId('wifi-code-card');

    mockedCopy.mockResolvedValueOnce('shared');
    await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() => expect(mockedCopy).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Copied')).toBeNull();
    expect(Haptics.notificationAsync).not.toHaveBeenCalledWith('success');

    mockedCopy.mockResolvedValueOnce('failed');
    await fireEvent.press(screen.getByRole('button', { name: 'Copy code' }));
    expect(await screen.findByText("Couldn't copy the code.")).toBeTruthy();
  });

  it('says how long ago the code changed and how many resets are left', async () => {
    await openWifi();

    expect(await screen.findByText('Changed 3 days ago · 3 resets left today')).toBeTruthy();
  });

  it('says "0 resets left today" and disables the reset row with "No resets left today" when none are left', async () => {
    await openWifi({ portal: { resetsLeft: 0, retryAfter: 5 * 3600 + 20 * 60 } });

    expect(await screen.findByText('Changed 3 days ago · 0 resets left today')).toBeTruthy();
    expect(screen.getByText('No resets left today · try again in 5 h 20 min')).toBeTruthy();
    expect(screen.getByTestId('wifi-reset-row').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByTestId('wifi-reset-row'));
    expect(screen.queryByText('Reset your WiFi code?')).toBeNull();
  });

  it('says "try again tomorrow" when the server does not give the wait', async () => {
    await openWifi({ portal: { resetsLeft: 0, retryAfter: 0 } });

    expect(await screen.findByText('No resets left today · try again tomorrow')).toBeTruthy();
  });
});

describe('the devices', () => {
  it('counts them against the slots, with one labelled image of discrete pips and a row for each device', async () => {
    await openWifi();

    expect(await screen.findByText('2 of 2 in use')).toBeTruthy();
    expect(screen.getByText('Your code works on 2 devices')).toBeTruthy();
    const pips = screen.getByRole('image', { name: '2 of 2 device slots in use' });
    expect(within(pips).getAllByTestId('wifi-pip-on')).toHaveLength(2);
    expect(within(pips).queryAllByTestId('wifi-pip-off')).toHaveLength(0);

    const phone = screen.getByTestId('wifi-device-AA:BB:CC:00:11:22');
    expect(within(phone).getByText('Test Phone')).toBeTruthy();
    expect(within(phone).getByText(/^Since \d{2}:\d{2} · …00:11:22$/)).toBeTruthy();
    const tablet = screen.getByTestId('wifi-device-AA:BB:CC:9C:21:7F');
    expect(within(tablet).getByText('Test Tablet')).toBeTruthy();
    expect(within(tablet).getByText(/^Since .+ · …9C:21:7F$/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out Test Phone' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out Test Tablet' })).toBeTruthy();
  });

  it('never claims which device is this phone: the app cannot know', async () => {
    await openWifi();
    await screen.findByText('2 of 2 in use');

    expect(screen.queryByText(/This phone/i)).toBeNull();
  });

  it('leaves free slots as empty pips', async () => {
    await openWifi({ portal: { deviceLimit: 3, devices: [{ mac: 'AA:BB:CC:00:11:22', name: 'Test Phone', since: new Date().toISOString(), signingOut: false }] } });

    expect(await screen.findByText('1 of 3 in use')).toBeTruthy();
    const pips = screen.getByRole('image', { name: '1 of 3 device slots in use' });
    expect(within(pips).getAllByTestId('wifi-pip-on')).toHaveLength(1);
    expect(within(pips).getAllByTestId('wifi-pip-off')).toHaveLength(2);
  });

  it('names a device the gateway gave no name "Device"', async () => {
    await openWifi({ portal: { devices: [{ mac: 'AA:BB:CC:00:11:22', name: null, since: new Date().toISOString(), signingOut: false }] } });

    const row = await screen.findByTestId('wifi-device-AA:BB:CC:00:11:22');
    expect(within(row).getByText('Device')).toBeTruthy();
  });

  it('says "No devices online" with 0 of the slots in use and empty pips', async () => {
    await openWifi({ portal: { devices: [] } });

    expect(await screen.findByText('0 of 2 in use')).toBeTruthy();
    expect(screen.getByTestId('wifi-no-devices')).toBeTruthy();
    expect(screen.getByText('No devices online')).toBeTruthy();
    expect(screen.getByText('Join Freedom with your code. The device shows up here within a minute.')).toBeTruthy();
    expect(within(screen.getByRole('image', { name: '0 of 2 device slots in use' })).getAllByTestId('wifi-pip-off')).toHaveLength(2);
  });

  it('gives a device that arrived without an address no Sign out button, because the server cannot sign it out', async () => {
    await openWifi({
      customize: (server, portal) => {
        server.get('/wifi', () =>
          ok({ ...answerOf(portal), devices: [{ mac: null, mac_tail: null, name: 'Mystery', since: null, signing_out: false }] }),
        );
      },
    });

    expect(await screen.findByText('Mystery')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign out Mystery' })).toBeNull();
  });
});

describe('no code yet', () => {
  it('says so, gives the staff ID as the login for now, and offers "Create my code"', async () => {
    const { app } = await openWifi({ portal: { status: 'none', code: null, devices: [], rotatedAt: null } });

    expect(await screen.findByText('No personal code yet')).toBeTruthy();
    expect(screen.getByText(`Your WiFi login is still your staff ID, ${app.me?.user.staff_id}.`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create my code' })).toBeTruthy();
    // Without a code there is nothing to copy and nothing to sign out.
    expect(screen.queryByText('Copy code')).toBeNull();
    expect(screen.queryByTestId('wifi-devices-card')).toBeNull();
    expect(screen.queryByTestId('wifi-actions-card')).toBeNull();
  });
});

describe('the request row', () => {
  it('offers a request, naming the most devices a code can have', async () => {
    await openWifi();

    const row = await screen.findByTestId('wifi-request-row');
    expect(within(row).getByText('Request another device')).toBeTruthy();
    expect(within(row).getByText('IT reviews it · you can have up to 5')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Request another device/ })).toBeTruthy();
  });

  it('reads "Request sent" with a Pending pill, and is not a button, while a request waits', async () => {
    await openWifi({ portal: { pending: { id: 9, requested_limit: 3, created_at: new Date().toISOString() } } });

    const row = await screen.findByTestId('wifi-request-row');
    expect(within(row).getByText('Request sent')).toBeTruthy();
    expect(within(row).getByText(/^Waiting for IT · sent today \d{2}:\d{2}$/)).toBeTruthy();
    expect(within(row).getByText('Pending')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Request another device/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Request sent/ })).toBeNull();
  });

  it('reads "You have the most devices allowed" and is not a button at the maximum', async () => {
    await openWifi({ portal: { deviceLimit: 5, devices: [] } });

    const row = await screen.findByTestId('wifi-request-row');
    expect(within(row).getByText('You have the most devices allowed')).toBeTruthy();
    expect(within(row).getByText('5 of 5')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /most devices/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Request another device/ })).toBeNull();
  });
});

describe('a reset that is being applied, and one that failed', () => {
  it('dims the old code, shows "Updating your WiFi code…", greys Copy and the two rows', async () => {
    await openWifi({ portal: { status: 'pending_sync' } });

    expect(await screen.findByText('Updating your WiFi code…')).toBeTruthy();
    expect(screen.getByText('Usually under a minute. Your old code works until then.')).toBeTruthy();
    expect(screen.getByTestId('wifi-code').props.style).toMatchObject({ opacity: 0.35 });
    expect(screen.getByRole('button', { name: 'Copy code' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wifi-request-row').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wifi-reset-row').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Reset in progress')).toBeTruthy();
    // The meta line gives way to the note.
    expect(screen.queryByText(/resets left today/)).toBeNull();
    // Showing and hiding the old code still works.
    expect(screen.getByRole('button', { name: 'Show code' }).props.accessibilityState).not.toMatchObject({ disabled: true });
  });

  it('shows the danger banner "The last reset didn\'t go through" with "Try again" when the last reset failed', async () => {
    await openWifi({ portal: { status: 'failed' } });

    const banner = await screen.findByTestId('wifi-failed');
    expect(within(banner).getByText("The last reset didn't go through")).toBeTruthy();
    expect(within(banner).getByText('Your old code still works. Try again or contact IT.')).toBeTruthy();
    expect(within(banner).getByRole('button', { name: 'Try again' })).toBeTruthy();
    // The old code is not dimmed: it works.
    expect(screen.getByTestId('wifi-code').props.style).toMatchObject({ opacity: 1 });
  });
});

describe('the two optional props of the approver task', () => {
  it('draws a header control under the title and nothing else of its own', async () => {
    await openWifi({ props: { headerControl: <Text testID="header-control">My WiFi / Requests</Text> } });

    expect(await screen.findByTestId('header-control')).toBeTruthy();
    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
  });

  it('shows the other pane\'s content instead of the staff view, and keeps the header control', async () => {
    await openWifi({
      props: {
        headerControl: <Text testID="header-control">My WiFi / Requests</Text>,
        pane: 'requests',
        paneContent: <Text testID="pane-content">Requests pane</Text>,
      },
    });

    expect(await screen.findByTestId('pane-content')).toBeTruthy();
    expect(screen.getByTestId('header-control')).toBeTruthy();
    expect(screen.queryByTestId('wifi-code-card')).toBeNull();
    expect(screen.queryByTestId('wifi-devices-card')).toBeNull();
  });

  it('is the staff view, and nothing more, when the props are absent', async () => {
    await openWifi();

    expect(await screen.findByTestId('wifi-code-card')).toBeTruthy();
    expect(screen.queryByTestId('header-control')).toBeNull();
    expect(screen.queryByTestId('pane-content')).toBeNull();
  });
});
