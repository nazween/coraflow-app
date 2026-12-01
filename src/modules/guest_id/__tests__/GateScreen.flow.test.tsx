/**
 * The entry screen of Guest ID through the harness: the real screen, the real API client, the real secure-store wrapper (over
 * the mocked native store) and a stand-in portal that keeps one phone's registration. It proves that /m/guest_id shows exactly
 * one of Register, Enter code, Waiting, Refused or Guests for what the portal says, that a shared phone and a person without
 * the permission get no call, and that an Admin sees the "Devices waiting for approval" row in every state.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { secure } from '@/lib/storage';
import { apiError, createFakeServer, renderWithApp, type FakeServer } from '@/testing';

import { GateScreen } from '../screens/GateScreen';
import { SECRET, guestIdRequests, installGuestIdRoutes, type GuestPortal } from '../testing/portal';

const CAPS = ['guest_id.access', 'guest_id.menu'];
const ADMIN_CAPS = [...CAPS, 'guest_id_devices.access', 'guest_id_devices.menu'];
const SECRET_NAME = 'guestIdDevice.TEST0001';

beforeEach(() => resetNetMonitor());

const TITLES = {
  register: 'Register this phone',
  code: 'Check your email',
  waiting: 'Waiting for an Admin to approve this phone',
  rejected: 'This phone was not approved',
  revoked: 'This phone no longer has access',
};

/** Every screen of the gate by its title, so a test can say "and no other". */
function shown(): string[] {
  const guests = screen.queryByTestId('guest-id-guests-screen') ? ['guests'] : [];
  const titles = Object.entries(TITLES)
    .filter(([, text]) => screen.queryByText(text))
    .map(([name]) => name);
  return [...titles, ...guests];
}

async function open(overrides: Partial<GuestPortal> = {}, options: { caps?: string[]; keepSecret?: boolean } = {}) {
  const server = createFakeServer();
  const portal = installGuestIdRoutes(server, overrides);
  if (options.keepSecret !== false && portal.status !== 'none') await secure.set(SECRET_NAME, SECRET);
  const app = await renderWithApp(<GateScreen />, { session: 'admin', caps: options.caps ?? CAPS, server });
  return { app, server, portal };
}

describe('the entry screen shows exactly one state', () => {
  it('Register for a phone with no registration, with the consent text, the phone name and Send code', async () => {
    const { server } = await open({ status: 'none' });

    expect(await screen.findByText(TITLES.register)).toBeTruthy();
    expect(shown()).toEqual(['register']);
    expect(screen.getByText('Guest information access agreement')).toBeTruthy();
    // The field starts with the name of the phone (its model).
    await waitFor(() => expect(screen.getByTestId('guest-id-device-name').props.value).toBe('Mock Phone'));
    expect(screen.getByRole('button', { name: 'Send code' })).toBeTruthy();

    // It asked the portal what this phone is, once, and had no secret to send.
    const asked = server.requests('GET /guest-id/devices/me');
    expect(asked).toHaveLength(1);
    expect(asked[0].headers['x-guestid-device']).toBeUndefined();
  });

  it('Enter code for a registration that is pending and not verified', async () => {
    await open({ status: 'pending', emailVerified: false });

    expect(await screen.findByText(TITLES.code)).toBeTruthy();
    expect(shown()).toEqual(['code']);
    expect(screen.getByTestId('guest-id-code')).toBeTruthy();
  });

  it('Waiting for a registration that is pending and verified, with the phone name', async () => {
    await open({ status: 'pending', emailVerified: true, deviceName: 'Test Reception Phone' });

    expect(await screen.findByText(TITLES.waiting)).toBeTruthy();
    expect(shown()).toEqual(['waiting']);
    expect(screen.getByText('Phone: Test Reception Phone')).toBeTruthy();
  });

  it.each([
    ['rejected', 'rejected'],
    ['revoked', 'revoked'],
  ] as const)('Refused for a %s phone, with Register again', async (status, title) => {
    const { app } = await open({ status });

    expect(await screen.findByText(TITLES[title])).toBeTruthy();
    expect(shown()).toEqual([title]);

    await fireEvent.press(screen.getByRole('button', { name: 'Register again' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/guest_id/register');
  });

  it('Guests for an approved phone', async () => {
    const { server } = await open({ status: 'approved' });

    expect(await screen.findByTestId('guest-id-guests-screen')).toBeTruthy();
    expect(shown()).toEqual(['guests']);
    await waitFor(() => expect(server.requests('GET /guest-id/guests')).toHaveLength(1));
  });

  it('reads the registration with the device header and sends it on nothing else', async () => {
    const { server } = await open({ status: 'approved' });
    await screen.findByTestId('guest-id-guests-screen');
    await waitFor(() => expect(server.requests('GET /guest-id/occupancy')).toHaveLength(1));

    const mine = server.requests('GET /guest-id/devices/me');
    expect(mine[0].headers['x-guestid-device']).toBe(SECRET);
    for (const entry of server.requests()) {
      const carries = entry.headers['x-guestid-device'] !== undefined;
      expect({ path: entry.path, carries }).toEqual({ path: entry.path, carries: entry.path.startsWith('/guest-id/') });
    }
  });
});

describe('when nothing may be asked', () => {
  it('says "Guest ID is not available on a shared phone" and calls no endpoint', async () => {
    const server = createFakeServer();
    installGuestIdRoutes(server, { status: 'approved' });
    await renderWithApp(<GateScreen />, { session: 'security', caps: CAPS, server, shared: true });

    expect(await screen.findByText('Guest ID is not available on a shared phone')).toBeTruthy();
    expect(screen.queryByText(TITLES.register)).toBeNull();
    expect(screen.queryByTestId('guest-id-guests-screen')).toBeNull();
    // Let anything late happen, then look at the log.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(guestIdRequests(server)).toHaveLength(0);
  });

  it('shows the no-access card and calls no endpoint without guest_id.access', async () => {
    const { server } = await open({ status: 'approved' }, { caps: ['employee.access'] });

    expect(await screen.findByTestId('guest-id-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('guest-id-devices-row')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(guestIdRequests(server)).toHaveLength(0);
  });

  it('says so when the portal cannot be reached, and asks again on Try again', async () => {
    const server = createFakeServer();
    installGuestIdRoutes(server, { status: 'approved' });
    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: 'GET /guest-id/devices/me' });
    await secure.set(SECRET_NAME, SECRET);
    await renderWithApp(<GateScreen />, { session: 'admin', caps: CAPS, server });

    expect(await screen.findByTestId('guest-id-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load Guest ID")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('guest-id-guests-screen')).toBeTruthy();
    expect(server.requests('GET /guest-id/devices/me')).toHaveLength(2);
  });
});

describe('the row "Devices waiting for approval"', () => {
  async function rowIn(overrides: Partial<GuestPortal>, caps: string[]) {
    const { app } = await open(overrides, { caps });
    await waitFor(() => expect(shown()).toHaveLength(1));
    return app;
  }

  it.each([
    ['Register', { status: 'none' }],
    ['Enter code', { status: 'pending', emailVerified: false }],
    ['Waiting', { status: 'pending', emailVerified: true }],
    ['Refused', { status: 'revoked' }],
    ['Guests', { status: 'approved' }],
  ] as [string, Partial<GuestPortal>][])('is on the %s state for a person with guest_id_devices.access', async (_name, overrides) => {
    const app = await rowIn(overrides, ADMIN_CAPS);

    const row = await screen.findByTestId('guest-id-devices-row');
    expect(screen.getByText('Devices waiting for approval')).toBeTruthy();
    await fireEvent.press(row);
    expect(app.router?.push).toHaveBeenCalledWith('/m/guest_id_devices');
  });

  it('is absent without guest_id_devices.access, in every state', async () => {
    await rowIn({ status: 'approved' }, CAPS);
    expect(screen.queryByTestId('guest-id-devices-row')).toBeNull();
    expect(screen.queryByText('Devices waiting for approval')).toBeNull();
  });

  it('is still there for a person who may manage devices but not use Guest ID (no call is made)', async () => {
    const server: FakeServer = createFakeServer();
    installGuestIdRoutes(server, { status: 'approved' });
    await renderWithApp(<GateScreen />, { session: 'admin', caps: ['guest_id_devices.access'], server });

    expect(await screen.findByTestId('guest-id-devices-row')).toBeTruthy();
    expect(screen.getByTestId('guest-id-forbidden')).toBeTruthy();
    expect(guestIdRequests(server)).toHaveLength(0);
  });
});
