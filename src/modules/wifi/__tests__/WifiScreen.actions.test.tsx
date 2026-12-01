/**
 * What the person can do on the WiFi screen, through the harness and the stand-in portal: sign a device out, ask for another,
 * reset the code and create one. Each write needs a connection, is confirmed where the website confirms, goes to the portal once
 * with the person's own token and an Idempotency-Key, and is shown in the screen as the mockup shows it.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { resetNetMonitor } from '@/lib/net';
import { notFound, rateLimited, validationFailed } from '@/testing';

import { copyText } from '../copy';
import { openWifi } from '../testing/open';
import { PHONE, TABLET, type WifiPortal } from '../testing/portal';

jest.mock('../copy', () => ({ copyText: jest.fn() }));

const SIGN_OUT = 'POST /wifi/devices/:mac/sign-out';
const RESET = 'POST /wifi/reset';
const REQUEST = 'POST /wifi/device-requests';
const MASK = '•'.repeat(10);

beforeEach(() => {
  resetNetMonitor();
  (copyText as jest.MockedFunction<typeof copyText>).mockResolvedValue('copied');
});

const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

/** Pull to refresh, the way the RefreshControl of the screen reports it. */
async function pullToRefresh() {
  const scroll = screen.getByTestId('screen-scroll');
  await act(async () => {
    scroll.props.refreshControl.props.onRefresh();
  });
}

describe('sign a device out', () => {
  it('asks first with the texts of the mockup, then signs the device out once, and the row reads "Signing out…"', async () => {
    const { app, server } = await openWifi();
    await screen.findByText('2 of 2 in use');

    await press('Sign out Test Tablet');

    expect(await screen.findByText('Sign out Test Tablet?')).toBeTruthy();
    expect(screen.getByText('It can reconnect with your code. To stop it for good, reset your code.')).toBeTruthy();
    // Nothing is sent before the person says yes.
    expect(server.requests(SIGN_OUT)).toHaveLength(0);

    await press('Sign out device');

    await waitFor(() => expect(server.applied(SIGN_OUT)).toHaveLength(1));
    const [sent] = server.requests(SIGN_OUT);
    expect(sent.path).toBe('/wifi/devices/AA:BB:CC:9C:21:7F/sign-out');
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');

    const row = screen.getByTestId('wifi-device-AA:BB:CC:9C:21:7F');
    expect(await within(row).findByText('Signing out…')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Signing out Test Tablet' })).toBeTruthy();
    // The other device is untouched.
    expect(screen.getByRole('button', { name: 'Sign out Test Phone' })).toBeTruthy();
  });

  it('sends nothing when the person cancels', async () => {
    const { server } = await openWifi();
    await screen.findByText('2 of 2 in use');

    await press('Sign out Test Phone');
    await screen.findByText('Sign out Test Phone?');
    await press('Cancel');

    await waitFor(() => expect(screen.queryByText('Sign out Test Phone?')).toBeNull());
    expect(server.requests(SIGN_OUT)).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Sign out Test Phone' })).toBeTruthy();
  });

  it('drops the row at the next refresh, empties a pip, frees a slot and says so', async () => {
    const { server, portal } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await press('Sign out Test Tablet');
    await press('Sign out device');
    await waitFor(() => expect(server.applied(SIGN_OUT)).toHaveLength(1));
    await within(screen.getByTestId('wifi-device-AA:BB:CC:9C:21:7F')).findByText('Signing out…');

    // The gateway has done it; the next refresh no longer lists the device.
    portal.finishSignOut(TABLET.mac);
    await press(/Just now|min ago|Updating/);

    expect(await screen.findByText('1 of 2 in use')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('wifi-device-AA:BB:CC:9C:21:7F')).toBeNull(), { timeout: 4000 });
    expect(screen.getByRole('image', { name: '1 of 2 device slots in use' })).toBeTruthy();
    expect(within(screen.getByRole('image', { name: '1 of 2 device slots in use' })).getAllByTestId('wifi-pip-off')).toHaveLength(1);
    expect(await screen.findByText('Signed out · 1 slot free')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
    expect(screen.getByTestId('wifi-device-AA:BB:CC:00:11:22')).toBeTruthy();
  });

  it('ignores a second press while the first is out', async () => {
    const { server } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await press('Sign out Test Phone');
    await press('Sign out device');
    await within(screen.getByTestId('wifi-device-AA:BB:CC:00:11:22')).findByText('Signing out…');

    await waitFor(() => expect(screen.queryByText('Sign out Test Phone?')).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'Signing out Test Phone' }));

    expect(screen.queryByText('Sign out Test Phone?')).toBeNull();
    expect(server.requests(SIGN_OUT)).toHaveLength(1);
  });

  it('shows the wait the server asks for when too many sign-outs were made, and the row is a button again', async () => {
    const { server } = await openWifi({
      customize: (fake) => {
        fake.failNext(rateLimited(900, 'Too many sign-outs.'), { match: SIGN_OUT });
      },
    });
    await screen.findByText('2 of 2 in use');

    await press('Sign out Test Phone');
    await press('Sign out device');

    expect(await screen.findByText('Too many sign-outs for now. Try again in 15 min.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
    expect(await screen.findByRole('button', { name: 'Sign out Test Phone' })).toBeTruthy();
    expect(server.applied(SIGN_OUT)).toHaveLength(0);
  });

  it('says so, and reads the list again, when the device is not signed in any more', async () => {
    const { server } = await openWifi({
      customize: (fake) => {
        fake.failNext(notFound(), { match: SIGN_OUT });
      },
    });
    await screen.findByText('2 of 2 in use');
    const reads = server.requests('GET /wifi').length;

    await press('Sign out Test Phone');
    await press('Sign out device');

    expect(await screen.findByText('That device is not signed in any more.')).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /wifi').length).toBeGreaterThan(reads));
    expect(await screen.findByRole('button', { name: 'Sign out Test Phone' })).toBeTruthy();
  });
});

describe('request another device', () => {
  const openSheet = async () => {
    await press(/Request another device/);
    return screen.findByTestId('wifi-reason');
  };

  it('opens a sheet with a labelled field, a hint and a Send button that waits for 5 characters', async () => {
    await openWifi();
    await screen.findByText('2 of 2 in use');

    const field = await openSheet();

    expect(screen.getByText('IT reviews every request. You have 2 of up to 5.')).toBeTruthy();
    // The label is visible (it is not only a placeholder) and names the input for a screen reader.
    expect(screen.getByLabelText('Why do you need it?')).toBe(field);
    expect(screen.getByText(/why do you need it/i, { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('At least 5 characters.')).toBeTruthy();
    expect(screen.getByPlaceholderText('For example: I use a phone and a tablet for work')).toBeTruthy();
    expect(field.props.maxLength).toBe(500);
    const send = () => screen.getByRole('button', { name: 'Send request' });
    expect(send().props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(field, 'abcd');
    expect(send().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(field, '  abcd  ');
    expect(send().props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.changeText(field, 'abcde');
    await waitFor(() => expect(send().props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it('answers a press on the grey Send button: with too little written it names the rule, with a haptic', async () => {
    const { server } = await openWifi();
    await screen.findByText('2 of 2 in use');
    const field = await openSheet();
    await fireEvent.changeText(field, 'abc');

    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    expect(await screen.findByText('Write at least 5 characters.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
    expect(server.requests(REQUEST)).toHaveLength(0);

    // Typing clears the message.
    await fireEvent.changeText(field, 'abcde');
    await waitFor(() => expect(screen.queryByText('Write at least 5 characters.')).toBeNull());
  });

  it('answers "Needs a connection" to the Send button when the connection drops with the sheet open', async () => {
    const { app, server } = await openWifi();
    await screen.findByText('2 of 2 in use');
    const field = await openSheet();
    await fireEvent.changeText(field, 'a tablet for work');
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Send request' }));

    // The toast is drawn above the open sheet; a screen reader hears it through the announcement, so the tree marks it hidden.
    expect(await screen.findByText('Needs a connection', { includeHiddenElements: true })).toBeTruthy();
    expect(server.requests(REQUEST)).toHaveLength(0);
  });

  it('sends the trimmed reason once, closes the sheet, and the row reads "Request sent" with a Pending pill', async () => {
    const { app, server, portal } = await openWifi();
    await screen.findByText('2 of 2 in use');
    const field = await openSheet();

    await fireEvent.changeText(field, '  I use a tablet for the room checklist  ');
    await press('Send request');

    await waitFor(() => expect(server.applied(REQUEST)).toHaveLength(1));
    const [sent] = server.requests(REQUEST);
    expect(sent.body).toEqual({ reason: 'I use a tablet for the room checklist' });
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.pending).not.toBeNull();

    await waitFor(() => expect(screen.queryByTestId('wifi-reason')).toBeNull());
    const row = await screen.findByTestId('wifi-request-row');
    expect(within(row).getByText('Request sent')).toBeTruthy();
    expect(within(row).getByText('Pending')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Request another device/ })).toBeNull();
    expect(await screen.findByText('Request sent to IT')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('puts the server\'s sentence under the field and keeps the sheet open when the reason is refused', async () => {
    const { server } = await openWifi({
      customize: (fake) => {
        fake.failNext(validationFailed({ reason: ['Please say a little more.'] }), { match: REQUEST });
      },
    });
    await screen.findByText('2 of 2 in use');
    const field = await openSheet();

    await fireEvent.changeText(field, 'a tablet');
    await press('Send request');

    expect(await screen.findByText('Please say a little more.')).toBeTruthy();
    expect(screen.getByTestId('wifi-reason')).toBeTruthy();
    expect(server.applied(REQUEST)).toHaveLength(0);
  });

  it('closes the sheet, says why and reads the state again when the server refuses for a reason of its own', async () => {
    const { server } = await openWifi({
      customize: (fake) => {
        fake.failNext(validationFailed({}, 'You already have a request waiting.'), { match: REQUEST });
      },
    });
    await screen.findByText('2 of 2 in use');
    const field = await openSheet();
    const reads = server.requests('GET /wifi').length;

    await fireEvent.changeText(field, 'a second tablet');
    await press('Send request');

    expect(await screen.findByText('You already have a request waiting.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('wifi-reason')).toBeNull());
    await waitFor(() => expect(server.requests('GET /wifi').length).toBeGreaterThan(reads));
  });
});

describe('reset my code', () => {
  it('asks first, naming the resets left, and sends nothing if the person cancels', async () => {
    const { server } = await openWifi();
    await screen.findByText('2 of 2 in use');

    await press(/Reset my code/);

    expect(await screen.findByText('Reset your WiFi code?')).toBeTruthy();
    expect(screen.getByText('Every device using the old code is signed out. You have 3 resets left today.')).toBeTruthy();

    await press('Cancel');

    expect(server.requests(RESET)).toHaveLength(0);
    expect(screen.queryByText('Updating your WiFi code…')).toBeNull();
  });

  it('sends the reset once with the person\'s own token, then shows "Updating your WiFi code…": old code dimmed, actions disabled', async () => {
    const { app, server } = await openWifi();
    await screen.findByText('2 of 2 in use');

    await press(/Reset my code/);
    await press('Reset code');

    await waitFor(() => expect(server.applied(RESET)).toHaveLength(1));
    const [sent] = server.requests(RESET);
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');

    expect(await screen.findByText('Updating your WiFi code…')).toBeTruthy();
    expect(screen.getByTestId('wifi-code').props.style).toMatchObject({ opacity: 0.35 });
    expect(screen.getByRole('button', { name: 'Copy code' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wifi-reset-row').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('wifi-request-row').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Reset in progress')).toBeTruthy();
  });

  it('shows the new code, not hidden, with its parts rising, when the on-site machine has applied the reset', async () => {
    const { server, portal } = await openWifi();
    await screen.findByText('2 of 2 in use');
    expect(screen.getByText(MASK)).toBeTruthy();

    await press(/Reset my code/);
    await press('Reset code');
    await screen.findByText('Updating your WiFi code…');

    portal.applyReset();
    const reads = server.requests('GET /wifi').length;
    await pullToRefresh();

    await waitFor(() => expect(server.requests('GET /wifi').length).toBeGreaterThan(reads));
    // The person just asked for it, so the code is shown without pressing Show.
    expect(await screen.findByText('lagoon')).toBeTruthy();
    expect(screen.getByText('breeze')).toBeTruthy();
    expect(screen.getByText('88')).toBeTruthy();
    expect(screen.queryByText(MASK)).toBeNull();
    expect(screen.queryByText('Updating your WiFi code…')).toBeNull();
    expect(screen.getByText('Changed just now · 2 resets left today')).toBeTruthy();
    expect(screen.getByText('Your new WiFi code is ready')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenLastCalledWith('success');
    // Every device was signed out by the reset.
    expect(await screen.findByText('0 of 2 in use')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy code' }).props.accessibilityState).not.toMatchObject({ disabled: true });
  });

  it('keeps Show and Hide a plain cross-fade after the new code has landed', async () => {
    const { portal } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await press(/Reset my code/);
    await press('Reset code');
    await screen.findByText('Updating your WiFi code…');
    portal.applyReset();
    await pullToRefresh();
    await screen.findByText('lagoon');

    await press('Hide code');
    expect(await screen.findByText(MASK)).toBeTruthy();
    expect(screen.queryByText('lagoon')).toBeNull();
    await press('Show code');
    expect(await screen.findByText('lagoon')).toBeTruthy();
  });

  it('says how long the person must wait when the server refuses a reset with a 429, and reads the state again', async () => {
    const { server } = await openWifi({
      customize: (fake) => {
        fake.failNext(rateLimited(3600), { match: RESET });
      },
    });
    await screen.findByText('2 of 2 in use');
    const reads = server.requests('GET /wifi').length;

    await press(/Reset my code/);
    await press('Reset code');

    expect(await screen.findByText('No resets left right now. Try again in 1 h.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
    await waitFor(() => expect(server.requests('GET /wifi').length).toBeGreaterThan(reads));
    expect(screen.queryByText('Updating your WiFi code…')).toBeNull();
  });

  it('says so and reads the state again when a reset is already in progress', async () => {
    const { server } = await openWifi({
      customize: (fake) => {
        fake.failNext(validationFailed({}, 'A reset is already in progress.'), { match: RESET });
      },
    });
    await screen.findByText('2 of 2 in use');
    const reads = server.requests('GET /wifi').length;

    await press(/Reset my code/);
    await press('Reset code');

    expect(await screen.findByText('A reset is already in progress.')).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /wifi').length).toBeGreaterThan(reads));
  });
});

describe('create my code', () => {
  const none: Partial<WifiPortal> = { status: 'none', code: null, devices: [], rotatedAt: null };

  it('calls the same reset, without a question, and waits in "updating" with no old code to mention', async () => {
    const { server } = await openWifi({ portal: { ...none } });
    await screen.findByText('No personal code yet');

    await press('Create my code');

    await waitFor(() => expect(server.applied(RESET)).toHaveLength(1));
    expect(screen.queryByText('Reset your WiFi code?')).toBeNull();
    expect(await screen.findByText('Updating your WiFi code…')).toBeTruthy();
    expect(screen.getByText('Usually under a minute.')).toBeTruthy();
    expect(screen.queryByText('Usually under a minute. Your old code works until then.')).toBeNull();
    expect(screen.queryByText('Create my code')).toBeNull();
  });

  it('shows the code, the devices and the actions when it is ready', async () => {
    const { portal } = await openWifi({ portal: { ...none } });
    await screen.findByText('No personal code yet');
    await press('Create my code');
    await screen.findByText('Updating your WiFi code…');

    portal.applyReset();
    await pullToRefresh();

    expect(await screen.findByText('lagoon')).toBeTruthy();
    expect(screen.queryByText('No personal code yet')).toBeNull();
    expect(screen.getByText('Your WiFi code is ready')).toBeTruthy();
    expect(await screen.findByTestId('wifi-devices-card')).toBeTruthy();
    expect(screen.getByTestId('wifi-actions-card')).toBeTruthy();
  });

  it('sends one request even when the button is pressed twice', async () => {
    const { server } = await openWifi({ portal: { ...none } });
    await screen.findByText('No personal code yet');

    const button = screen.getByRole('button', { name: 'Create my code' });
    await fireEvent.press(button);
    await fireEvent.press(button);

    await waitFor(() => expect(server.applied(RESET)).toHaveLength(1));
    expect(server.requests(RESET)).toHaveLength(1);
  });

  it('shows the wait the server asks for when the day\'s resets are used', async () => {
    await openWifi({
      portal: { ...none, resetsLeft: 0, retryAfter: 2 * 3600 },
      customize: (fake) => {
        fake.failNext(rateLimited(7200), { match: RESET });
      },
    });
    await screen.findByText('No personal code yet');

    await press('Create my code');

    expect(await screen.findByText('No resets left right now. Try again in 2 h.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create my code' })).toBeTruthy();
  });
});

describe('a failed reset', () => {
  it('shows the danger banner, and "Try again" asks first (it signs every device out), then sends the reset once', async () => {
    const { server, portal } = await openWifi({ portal: { status: 'failed' } });
    const banner = await screen.findByTestId('wifi-failed');

    await fireEvent.press(within(banner).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Reset your WiFi code?')).toBeTruthy();
    expect(server.requests(RESET)).toHaveLength(0);

    await press('Reset code');

    await waitFor(() => expect(server.applied(RESET)).toHaveLength(1));
    expect(server.requests(RESET)).toHaveLength(1);
    expect(portal.status).toBe('pending_sync');
    expect(await screen.findByText('Updating your WiFi code…')).toBeTruthy();
    expect(screen.queryByTestId('wifi-failed')).toBeNull();
  });

  it('sends nothing from "Try again" when the person cancels the question', async () => {
    const { server } = await openWifi({ portal: { status: 'failed' } });
    const banner = await screen.findByTestId('wifi-failed');

    await fireEvent.press(within(banner).getByRole('button', { name: 'Try again' }));
    await screen.findByText('Reset your WiFi code?');
    await press('Cancel');

    await waitFor(() => expect(screen.queryByText('Reset your WiFi code?')).toBeNull());
    expect(server.requests(RESET)).toHaveLength(0);
  });

  it('tries again at once for a person with no code yet: nothing is signed out', async () => {
    const { server } = await openWifi({ portal: { status: 'failed', code: null, devices: [], rotatedAt: null } });
    const banner = await screen.findByTestId('wifi-failed');

    await fireEvent.press(within(banner).getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(server.applied(RESET)).toHaveLength(1));
    expect(screen.queryByText('Reset your WiFi code?')).toBeNull();
  });
});

describe('a change that keeps the code', () => {
  it('keeps the code hidden and claims no new code when pending_sync ends with the same code (an approved request)', async () => {
    // The portal sets pending_sync when an approver raises the device limit; the code itself does not change.
    const { server, portal } = await openWifi({ portal: { status: 'pending_sync' } });
    await screen.findByText('Updating your WiFi code…');
    expect(screen.getByText(MASK)).toBeTruthy();

    portal.status = 'active';
    portal.deviceLimit = 3;
    const reads = server.requests('GET /wifi').length;
    await pullToRefresh();

    await waitFor(() => expect(server.requests('GET /wifi').length).toBeGreaterThan(reads));
    expect(await screen.findByText('2 of 3 in use')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Updating your WiFi code…')).toBeNull());
    expect(screen.getByText(MASK)).toBeTruthy();
    expect(screen.queryByText('coral')).toBeNull();
    expect(screen.queryByText('Your new WiFi code is ready')).toBeNull();
    expect(screen.queryByText('Your WiFi code is ready')).toBeNull();
    expect(await screen.findByText('Your WiFi is up to date')).toBeTruthy();
  });

  it('still shows the new code when the code did change while the screen opened mid-reset', async () => {
    const { portal } = await openWifi({ portal: { status: 'pending_sync' } });
    await screen.findByText('Updating your WiFi code…');

    portal.applyReset();
    await pullToRefresh();

    expect(await screen.findByText('lagoon')).toBeTruthy();
    expect(screen.queryByText(MASK)).toBeNull();
    expect(screen.getByText('Your new WiFi code is ready')).toBeTruthy();
  });
});

describe('what the screen keeps', () => {
  it('leaves the old code and the devices alone while the server is asked', async () => {
    const { server } = await openWifi();
    await screen.findByText('2 of 2 in use');
    await press(/Reset my code/);
    await press('Reset code');
    await waitFor(() => expect(server.applied(RESET)).toHaveLength(1));

    // The devices are still listed until the machine applies the reset.
    expect(screen.getByTestId(`wifi-device-${PHONE.mac}`)).toBeTruthy();
    expect(screen.getByTestId(`wifi-device-${TABLET.mac}`)).toBeTruthy();
  });
});
