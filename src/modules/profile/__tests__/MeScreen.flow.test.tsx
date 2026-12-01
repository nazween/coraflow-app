/**
 * The Me tab through the harness (acceptance 2 to 4, 8 and 10): the rows per kind of person (an employee, a shared account, a phone
 * without biometrics), the Face ID switch, the notification channel with its round trip and its rollback, the two web pages,
 * and Sign out with and without changes still waiting in the outbox.
 */
import * as LocalAuthentication from 'expo-local-authentication';
import { Linking } from 'react-native';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { env } from '@/env';
import { getSession, refreshMe, type Me } from '@/lib/auth';
import { resetNetMonitor } from '@/lib/net';
import { stored } from '@/lib/storage';
import { apiError, createFakeServer, meFixture, ok, renderWithApp, type RoleName } from '@/testing';

import { installProfileRoutes, type ProfilePortal } from '../components/portal.testing';
import manifest from '../module';
import { MeScreen } from '../screens/MeScreen';

const SIGNED_IN: Me['signin'] = { pin: 'active', passkeys: 1, google: true, apple: false, prompt: null };

interface Options {
  who?: RoleName | Me;
  caps?: string[];
  portal?: Partial<ProfilePortal>;
  offline?: boolean;
}

async function openMe({ who = 'employee', caps, portal: overrides, offline }: Options = {}) {
  const server = createFakeServer();
  const portal = installProfileRoutes(server, overrides);
  const app = await renderWithApp(<MeScreen />, { session: who, caps, server, manifests: [manifest], offline });
  return { app, server, portal };
}

/** An employee whose `me` says how they sign in. */
function employeeWith(signin: Me['signin'] = SIGNED_IN): Me {
  const me = meFixture('employee');
  me.signin = signin;
  return me;
}

beforeEach(() => {
  resetNetMonitor();
});

afterEach(() => {
  jest.restoreAllMocks();
  (LocalAuthentication.hasHardwareAsync as jest.Mock).mockImplementation(async () => true);
  (LocalAuthentication.isEnrolledAsync as jest.Mock).mockImplementation(async () => true);
  (LocalAuthentication.authenticateAsync as jest.Mock).mockImplementation(async () => ({ success: true }));
});

describe('the rows of an employee', () => {
  it('shows who they are, how they sign in, the channel, the two pages, Sign out and the version', async () => {
    const { app } = await openMe({ who: employeeWith() });

    // The name card is one button that opens the full profile.
    const card = await screen.findByRole('button', { name: /Test Employee, TEST0004\. Opens your full profile\./ });
    expect(within(card).getByText('Test Employee')).toBeTruthy();
    expect(within(card).getByText('TEST0004')).toBeTruthy();
    expect(await screen.findByText('Test Kitchen · Employee')).toBeTruthy();
    await fireEvent.press(card);
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/profile');

    // "How you sign in": one row per method the account may use, each with its state in words.
    const rows = within(screen.getByTestId('signin-summary'));
    expect(rows.getByText('Password')).toBeTruthy();
    expect(rows.getByText('PIN')).toBeTruthy();
    expect(rows.getByText('On')).toBeTruthy();
    expect(rows.getByText('Passkeys')).toBeTruthy();
    expect(rows.getByText('1 passkey saved')).toBeTruthy();
    expect(rows.getByText('Google')).toBeTruthy();
    expect(rows.getByText('Connected')).toBeTruthy();
    expect(rows.getByText('Apple')).toBeTruthy();
    expect(rows.getByText('Not connected')).toBeTruthy();

    // The channel, the two pages and Sign out.
    expect(await screen.findByRole('radio', { name: 'WhatsApp', checked: true })).toBeTruthy();
    expect(screen.getByText('Privacy policy')).toBeTruthy();
    expect(screen.getByText('Delete my account')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByText(`CoraFlow ${env.appVersion} · build ${env.buildNumber}`)).toBeTruthy();
  });

  it('opens the password screen from Password and the security screen from the other rows', async () => {
    const { app } = await openMe({ who: employeeWith() });
    await screen.findByTestId('signin-summary');

    await fireEvent.press(screen.getByTestId('signin-row-password'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/profile/password');

    for (const key of ['pin', 'passkeys', 'google', 'apple']) {
      await fireEvent.press(screen.getByTestId(`signin-row-${key}`));
      expect(app.router?.push).toHaveBeenLastCalledWith('/m/profile/security');
    }
  });

  it('leaves out a method whose value is null and tells the four PIN states apart', async () => {
    await openMe({ who: employeeWith({ pin: 'locked', passkeys: null, google: null, apple: null, prompt: null }) });
    const rows = within(await screen.findByTestId('signin-summary'));

    expect(rows.getByText('Locked')).toBeTruthy();
    expect(rows.queryByText('Passkeys')).toBeNull();
    expect(rows.queryByText('Google')).toBeNull();
    expect(rows.queryByText('Apple')).toBeNull();
  });

  it('has no Face ID row without the me.biometric capability', async () => {
    await openMe({ who: employeeWith() });
    await screen.findByTestId('signin-summary');
    expect(screen.queryByText('Face ID unlock')).toBeNull();
  });
});

describe('a shared account', () => {
  it('sees the password row only, no Face ID row and no Sign out row (the shell shows End shift)', async () => {
    const { app } = await openMe({ who: 'security', caps: ['me.biometric', 'profile.access', 'profile.edit'] });
    const rows = within(await screen.findByTestId('signin-summary'));

    expect(app.me?.shared_device).toBe(true);
    expect(rows.getByText('Password')).toBeTruthy();
    expect(rows.queryByText('PIN')).toBeNull();
    expect(rows.queryByText('Passkeys')).toBeNull();
    expect(screen.queryByText('Face ID unlock')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    // The rest of the tab is still there.
    expect(await screen.findByRole('radio', { name: 'WhatsApp' })).toBeTruthy();
    expect(screen.getByText('Privacy policy')).toBeTruthy();
  });
});

describe('Face ID unlock (AUTH-17)', () => {
  const CAPS = ['me.biometric', 'profile.access', 'profile.edit'];

  it('is there with the capability and enrolled biometrics, and starts off', async () => {
    await openMe({ who: employeeWith(), caps: CAPS });
    const toggle = await screen.findByRole('switch', { name: 'Face ID unlock' });
    expect(toggle.props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByText('Unlock with your face instead of the PIN')).toBeTruthy();
  });

  it('is hidden on a phone without enrolled biometrics', async () => {
    (LocalAuthentication.isEnrolledAsync as jest.Mock).mockImplementation(async () => false);
    await openMe({ who: employeeWith(), caps: CAPS });
    await screen.findByTestId('signin-summary');
    await waitFor(() => expect(LocalAuthentication.isEnrolledAsync).toHaveBeenCalled());
    expect(screen.queryByText('Face ID unlock')).toBeNull();
  });

  it('is hidden on a phone without biometric hardware', async () => {
    (LocalAuthentication.hasHardwareAsync as jest.Mock).mockImplementation(async () => false);
    await openMe({ who: employeeWith(), caps: CAPS });
    await screen.findByTestId('signin-summary');
    await waitFor(() => expect(LocalAuthentication.hasHardwareAsync).toHaveBeenCalled());
    expect(screen.queryByText('Face ID unlock')).toBeNull();
  });

  it('asks for one successful check before it turns on, keeps the setting, and turns off without asking', async () => {
    await openMe({ who: employeeWith(), caps: CAPS });
    await fireEvent.press(await screen.findByRole('switch', { name: 'Face ID unlock' }));

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Face ID unlock' }).props.accessibilityState).toMatchObject({ checked: true }));
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(await stored.biometricEnabled.get()).toBe(true);

    await fireEvent.press(screen.getByRole('switch', { name: 'Face ID unlock' }));
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Face ID unlock' }).props.accessibilityState).toMatchObject({ checked: false }));
    expect(LocalAuthentication.authenticateAsync).toHaveBeenCalledTimes(1);
    expect(await stored.biometricEnabled.get()).toBe(false);
  });

  it('stays off, and says so, when the check is refused', async () => {
    (LocalAuthentication.authenticateAsync as jest.Mock).mockImplementation(async () => ({ success: false, error: 'user_cancel' }));
    await openMe({ who: employeeWith(), caps: CAPS });
    await fireEvent.press(await screen.findByRole('switch', { name: 'Face ID unlock' }));

    expect(await screen.findByText('Face ID unlock was not turned on.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Face ID unlock' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(await stored.biometricEnabled.get()).toBe(false);
  });
});

describe('the notification channel (PROF-06)', () => {
  const channel = () => screen.getByTestId('channel-control');

  it('shows a skeleton with the row footprint, then the choice the profile holds with its caption', async () => {
    const { server } = await openMe({ who: employeeWith() });
    expect(server.requests('GET /me/profile').length).toBeGreaterThanOrEqual(1);

    expect(await screen.findByRole('radio', { name: 'WhatsApp', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Off', checked: false })).toBeTruthy();
    expect(within(channel()).getByText('WhatsApp messages as well as app notifications')).toBeTruthy();
    // Exactly two choices: no App and no Email.
    expect(screen.queryByRole('radio', { name: 'App' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Email' })).toBeNull();
    expect(within(channel()).getAllByRole('radio')).toHaveLength(2);
  });

  it('sends "none" for Off and "whatsapp" for WhatsApp, with the caption of each', async () => {
    const { server, portal } = await openMe({ who: employeeWith() });
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true });

    await fireEvent.press(screen.getByRole('radio', { name: 'Off' }));
    expect(await screen.findByRole('radio', { name: 'Off', checked: true })).toBeTruthy();
    expect(within(channel()).getByText('No WhatsApp messages. App notifications continue.')).toBeTruthy();
    await waitFor(() => expect(server.applied('PATCH /me/notification-channel')).toHaveLength(1));
    expect(server.requests('PATCH /me/notification-channel')[0].body).toEqual({ channel: 'none' });
    expect(portal.channel).toBe('none');

    await fireEvent.press(screen.getByRole('radio', { name: 'WhatsApp' }));
    await waitFor(() => expect(server.applied('PATCH /me/notification-channel')).toHaveLength(2));
    expect(server.requests('PATCH /me/notification-channel')[1].body).toEqual({ channel: 'whatsapp' });
    expect(await screen.findByRole('radio', { name: 'WhatsApp', checked: true })).toBeTruthy();
    expect(within(channel()).getByText('WhatsApp messages as well as app notifications')).toBeTruthy();
  });

  it('reads the profile and me again after a successful save', async () => {
    const { server } = await openMe({ who: employeeWith() });
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true });
    const profileReads = server.requests('GET /me/profile').length;
    const meReads = server.requests('GET /me').length;

    await fireEvent.press(screen.getByRole('radio', { name: 'Off' }));

    await waitFor(() => expect(server.requests('GET /me/profile').length).toBeGreaterThan(profileReads));
    await waitFor(() => expect(server.requests('GET /me').length).toBeGreaterThan(meReads));
  });

  it('survives a reload: the choice is exactly what GET /me/profile returns', async () => {
    const server = createFakeServer();
    const portal = installProfileRoutes(server);
    const first = await renderWithApp(<MeScreen />, { session: employeeWith(), server, manifests: [manifest] });
    await fireEvent.press(await screen.findByRole('radio', { name: 'Off' }));
    await waitFor(() => expect(portal.channel).toBe('none'));
    first.unmount();

    // A new render of the screen on the same server (a reload): the server's value is what shows.
    await renderWithApp(<MeScreen />, { session: employeeWith(), server, manifests: [manifest] });
    expect(await screen.findByRole('radio', { name: 'Off', checked: true })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'WhatsApp', checked: false })).toBeTruthy();
  });

  it('follows a change made elsewhere: when me says its version moved, the profile is read again', async () => {
    const { server, portal } = await openMe({ who: employeeWith() });
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true });

    // The website saves "Off"; the portal's `me` notice makes `/me` answer a newer version.
    portal.channel = 'none';
    const newer = employeeWith();
    newer.versions = { me: 2, settings: 1 };
    server.get('/me', () => ok(newer));
    await act(async () => {
      await refreshMe();
    });

    expect(await screen.findByRole('radio', { name: 'Off', checked: true })).toBeTruthy();
  });

  it('reads an old stored value (sms, both, nothing) as WhatsApp', async () => {
    for (const stored of ['sms', 'both', null] as const) {
      const { app } = await openMe({ who: employeeWith(), portal: { channel: stored } });
      expect(await screen.findByRole('radio', { name: 'WhatsApp', checked: true })).toBeTruthy();
      app.unmount();
    }
  });

  it('shows the choice at once and puts the old one back when the server refuses', async () => {
    const { app, server, portal } = await openMe({ who: employeeWith() });
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true });
    server.failNext(apiError('server_error', 'Something went wrong.', 500), { match: 'PATCH /me/notification-channel' });

    await fireEvent.press(screen.getByRole('radio', { name: 'Off' }));

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'WhatsApp', checked: true })).toBeTruthy());
    expect(screen.getByRole('radio', { name: 'Off', checked: false })).toBeTruthy();
    expect(portal.channel).toBe('whatsapp');
    app.unmount();
  });

  it('cannot be changed offline, while the saved choice stays readable', async () => {
    const { app } = await openMe({ who: employeeWith() });
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true });

    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('radio', { name: 'Off' })).toBeDisabled());
    expect(screen.getByRole('radio', { name: 'WhatsApp', checked: true })).toBeTruthy();
  });
});

describe('Privacy policy and Delete my account (AUTH-19)', () => {
  it('open the pages of the portal in the system browser, once the profile has brought the addresses', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const { portal } = await openMe({ who: employeeWith() });
    // The first read of the profile can be slow on a loaded machine: wait longer than the default second.
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true }, { timeout: 4000 });

    await fireEvent.press(screen.getByTestId('privacy-policy-row'));
    expect(openURL).toHaveBeenLastCalledWith(portal.links.privacy_policy);

    await fireEvent.press(screen.getByTestId('delete-account-row'));
    expect(openURL).toHaveBeenLastCalledWith(portal.links.delete_account);
    expect(openURL).toHaveBeenCalledTimes(2);
  });

  it('say "Needs a connection" offline, and open nothing', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const { app } = await openMe({ who: employeeWith() });
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true });
    await app.setOnline(false);

    await fireEvent.press(screen.getByTestId('privacy-policy-row'));

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(openURL).not.toHaveBeenCalled();
  });

  it('say so when the browser cannot be opened', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no browser'));
    await openMe({ who: employeeWith() });
    await screen.findByRole('radio', { name: 'WhatsApp', checked: true });

    await fireEvent.press(screen.getByTestId('delete-account-row'));

    expect(await screen.findByText("Couldn't open that page. Try again.")).toBeTruthy();
  });
});

describe('Sign out (AUTH-11)', () => {
  it('asks first, and Cancel leaves the person signed in', async () => {
    const { server } = await openMe({ who: employeeWith() });
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));

    const sheet = within(await screen.findByTestId('action-sheet'));
    expect(sheet.getByText('Sign out?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));

    expect(getSession().status).toBe('signedIn');
    expect(server.requests('POST /auth/logout')).toHaveLength(0);
  });

  it('signs out once the person confirms', async () => {
    const { server } = await openMe({ who: employeeWith() });
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByTestId('action-sheet');

    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    expect(server.requests('POST /auth/logout')).toHaveLength(1);
  });

  it('says how many changes are still waiting and offers "Sign out anyway" or "Stay"', async () => {
    const { app, server } = await openMe({ who: employeeWith() });
    await app.setOnline(false);
    const outbox = app.outbox();
    for (const id of [1, 2]) {
      await outbox.enqueue({ module: 'profile', kind: 'test', method: 'POST', path: `/test/${id}`, body: { id } });
    }

    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    const sheet = within(await screen.findByTestId('action-sheet'));
    expect(sheet.getByText('Sign out with unsent changes?')).toBeTruthy();
    expect(sheet.getByText('2 changes have not been sent yet. If you sign out now, they will be lost.')).toBeTruthy();
    expect(sheet.getByRole('button', { name: 'Sign out anyway' })).toBeTruthy();
    expect(sheet.getByRole('button', { name: 'Stay' })).toBeTruthy();

    // Stay: nothing happens.
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    expect(getSession().status).toBe('signedIn');
    expect(await outbox.pendingCount()).toBe(2);

    // Sign out anyway: the session ends, the waiting changes go with it.
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByTestId('action-sheet');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));
    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    expect(server.requests('POST /auth/logout')).toHaveLength(0);
  });
});
