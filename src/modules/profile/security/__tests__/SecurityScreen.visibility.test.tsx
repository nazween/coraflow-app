/**
 * What the sign-in and security screen shows, from the person's capabilities (me.pin, me.passkey, me.social), the server's
 * `available` flags, the phone (shared mode, iPhone or Android, passkey support) and the state of the read: loading, failed,
 * offline and refused.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as Passkeys from 'react-native-passkeys';

import { resetNetMonitor } from '@/lib/net';
import { apiError } from '@/testing';

import { CAPS, openSecurity } from '../testing/open';

const SECURITY = 'GET /me/security';

beforeEach(() => {
  resetNetMonitor();
  (Passkeys.isSupported as jest.Mock).mockReturnValue(true);
});

const has = (testID: string) => screen.queryByTestId(testID) !== null;

describe('which sections show', () => {
  it('shows the PIN, the passkeys, Google and Apple to a person who may use them all and when the server offers them all', async () => {
    await openSecurity();

    expect(await screen.findByTestId('security-pin')).toBeTruthy();
    expect(await screen.findByTestId('security-passkeys')).toBeTruthy();
    expect(await screen.findByTestId('security-google')).toBeTruthy();
    expect(await screen.findByTestId('security-apple')).toBeTruthy();
    expect(screen.getByText('Sign-in and security')).toBeTruthy();
  });

  it.each([
    ['me.pin', { pin: true, passkeys: false, google: false, apple: false }],
    ['me.passkey', { pin: false, passkeys: true, google: false, apple: false }],
    ['me.social', { pin: false, passkeys: false, google: true, apple: true }],
  ])('shows only what %s grants', async (cap, shown) => {
    await openSecurity({ caps: ['me.access', cap] });

    await waitFor(() => expect(has(shown.pin ? 'security-pin' : shown.passkeys ? 'security-passkeys' : 'security-google')).toBe(true));
    // The apple row waits for the phone's own check; give it its moment before asserting an absence.
    await act(async () => {});
    expect(has('security-pin')).toBe(shown.pin);
    expect(has('security-passkeys')).toBe(shown.passkeys);
    expect(has('security-google')).toBe(shown.google);
    expect(has('security-apple')).toBe(shown.apple);
  });

  it('hides each section whose server flag is off', async () => {
    await openSecurity({
      portal: {
        pin: 'unavailable',
        passkeysAvailable: false,
        google: { available: false, connected: false, email: null, connect_in_app: true },
      },
    });

    // Apple is the only one left.
    expect(await screen.findByTestId('security-apple')).toBeTruthy();
    expect(has('security-pin')).toBe(false);
    expect(has('security-passkeys')).toBe(false);
    expect(has('security-google')).toBe(false);
  });

  it('hides Apple when the server does not offer it, and Google when its flag is off', async () => {
    await openSecurity({ portal: { apple: { available: false, connected: false, email: null } } });

    expect(await screen.findByTestId('security-google')).toBeTruthy();
    expect(has('security-apple')).toBe(false);
  });

  it('never shows Apple on Android, even when the server offers it', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    try {
      await openSecurity();

      expect(await screen.findByTestId('security-pin')).toBeTruthy();
      await act(async () => {});
      expect(has('security-apple')).toBe(false);
      expect(has('security-google')).toBe(true);
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('keeps the passkey list but says so when this phone cannot create a passkey', async () => {
    (Passkeys.isSupported as jest.Mock).mockReturnValue(false);
    await openSecurity({
      portal: { passkeys: [{ id: 3, label: 'Test iPhone', created_at: '2026-11-12T09:00:00+05:00', last_used_at: null }] },
    });

    expect(await screen.findByText('Test iPhone')).toBeTruthy();
    expect(await screen.findByTestId('security-passkey-unsupported')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add a passkey' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove passkey Test iPhone' })).toBeTruthy();
  });
});

describe('shared accounts and shared phones', () => {
  it('gives a shared account (no sign-in capability) one sentence instead of empty sections, and reads nothing', async () => {
    const { server } = await openSecurity({ session: 'sysadmin', caps: ['me.access'] });

    expect(await screen.findByTestId('security-nothing-account')).toBeTruthy();
    expect(screen.getByText('This account uses a password')).toBeTruthy();
    expect(has('security-pin')).toBe(false);
    expect(has('security-passkeys')).toBe(false);
    expect(server.requests(SECURITY)).toHaveLength(0);
  });

  it('hides the PIN, the passkeys and Apple on a shared phone and keeps the Google account', async () => {
    await openSecurity({ shared: true });

    expect(await screen.findByTestId('security-google')).toBeTruthy();
    await act(async () => {});
    expect(has('security-pin')).toBe(false);
    expect(has('security-passkeys')).toBe(false);
    expect(has('security-apple')).toBe(false);
  });

  it('explains a shared phone when nothing is left to manage', async () => {
    await openSecurity({
      shared: true,
      portal: { google: { available: false, connected: false, email: null, connect_in_app: false } },
    });

    expect(await screen.findByTestId('security-nothing-phone')).toBeTruthy();
    expect(screen.getByText('This phone is shared')).toBeTruthy();
  });

  it('explains it when the server has every method switched off', async () => {
    await openSecurity({
      portal: {
        pin: 'unavailable',
        passkeysAvailable: false,
        google: { available: false, connected: false, email: null, connect_in_app: false },
        apple: { available: false, connected: false, email: null },
      },
    });

    expect(await screen.findByTestId('security-nothing-switchedOff')).toBeTruthy();
  });
});

describe('the PIN section in words', () => {
  it.each([
    ['none', 'Sign in faster on this phone', 'Set a PIN', false],
    ['active', 'On this phone · set 23 Nov', 'Change PIN', true],
    ['locked', 'Locked after too many wrong tries. Set a new PIN to unlock it.', 'Set a new PIN', true],
    ['reset', 'Reset by an administrator. Set a new PIN.', 'Set a new PIN', true],
  ] as const)('%s', async (state, summary, action, removable) => {
    await openSecurity({ portal: { pin: state, pinSetAt: state === 'active' ? '2026-11-23T10:00:00+05:00' : null }, props: {} });

    expect(await screen.findByText(summary)).toBeTruthy();
    expect(screen.getByText(action)).toBeTruthy();
    expect(has('security-pin-remove')).toBe(removable);
  });
});

describe('Google and Apple rows', () => {
  it('offers Connect when the server lets the app do it', async () => {
    await openSecurity();

    const row = await screen.findByTestId('security-google');
    expect(within(row).getByText('Not connected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect Google' })).toBeTruthy();
  });

  it('says "Connect Google on the website" and offers no button when the app cannot connect it', async () => {
    await openSecurity({ portal: { google: { available: true, connected: false, email: null, connect_in_app: false } } });

    const row = await screen.findByTestId('security-google');
    expect(within(row).getByText('Connect Google on the website')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull();
  });

  it('offers Disconnect for a connected account, with its address, whatever the connect switch says', async () => {
    await openSecurity({
      portal: {
        google: { available: true, connected: true, email: 'test.person@example.test', connect_in_app: false },
        apple: { available: true, connected: true, email: null },
      },
    });

    const google = await screen.findByTestId('security-google');
    expect(within(google).getByText('Connected as test.person@example.test')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Disconnect Google' })).toBeTruthy();
    const apple = await screen.findByTestId('security-apple');
    expect(within(apple).getByText('Connected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Disconnect Apple' })).toBeTruthy();
  });
});

describe('the states of the read', () => {
  it('shows a skeleton with the footprint of the screen while the first read is out', async () => {
    let release: (() => void) | undefined;
    await openSecurity({
      customize: (server) => {
        server.get(
          '/me/security',
          () =>
            new Promise((resolve) => {
              release = () => resolve({ pin: { state: 'none', set_at: null }, passkeys: { available: false, items: [] }, google: { available: false }, apple: { available: false } });
            }),
        );
      },
    });

    expect(await screen.findByTestId('security-skeleton')).toBeTruthy();
    await act(async () => release?.());
    await waitFor(() => expect(has('security-skeleton')).toBe(false));
  });

  it('keeps the sections on screen when a later read fails', async () => {
    const { server } = await openSecurity();
    await screen.findByTestId('security-pin');

    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: SECURITY, times: 3 });
    await act(async () => {
      await screen.getByTestId('screen-scroll').props.refreshControl.props.onRefresh();
    });
    // The data already on screen stays; the error state is only for a first read that failed.
    expect(screen.getByTestId('security-pin')).toBeTruthy();
  });

  it('shows "Try again" for a first read that failed, and the sections once it works', async () => {
    const { server } = await openSecurity({
      customize: (fake) => fake.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: SECURITY, times: 1 }),
    });

    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByTestId('security-error')).toBeTruthy();
    await fireEvent.press(retry);

    expect(await screen.findByTestId('security-pin')).toBeTruthy();
    expect(server.requests(SECURITY).length).toBeGreaterThanOrEqual(2);
  });

  it('keeps what it has on screen when the phone goes offline, and says so', async () => {
    const { app } = await openSecurity();
    await screen.findByTestId('security-pin');

    await app.setOnline(false);

    expect(await screen.findByTestId('security-offline')).toBeTruthy();
    expect(screen.getByTestId('security-pin')).toBeTruthy();
  });

  it('says it needs a connection when there is nothing in memory and the phone is offline', async () => {
    const { app } = await openSecurity();
    await screen.findByTestId('security-pin');

    // Nothing in memory (as after a cold start without the network): the read has to start again, and cannot.
    await act(async () => {
      app.client.removeQueries({ queryKey: ['profile', 'security'] });
    });
    await app.setOnline(false);

    expect(await screen.findByTestId('security-offline-empty')).toBeTruthy();
    expect(screen.getByText("You're offline")).toBeTruthy();
  });

  it('shows the forbidden state to a person without me.access, and reads nothing', async () => {
    const { server } = await openSecurity({ caps: ['profile.access'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(server.requests(SECURITY)).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the read', async () => {
    await openSecurity({
      caps: CAPS,
      customize: (server) => server.get('/me/security', apiError('forbidden', "You don't have access to this.", 403)),
    });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
  });
});
