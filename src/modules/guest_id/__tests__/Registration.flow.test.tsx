/**
 * Registering a phone for Guest ID through the harness (acceptance 2 and 4): the consent text and the phone name, "Send code",
 * the six boxes for the e-mailed code, a wrong code, an expired code with "Start again", the lockout, and the two-device limit.
 * The device secret must go to the secure store under guestIdDevice.<STAFFID>, ride only on /guest-id/ requests, and never reach
 * the query cache or the console.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { secure } from '@/lib/storage';
import { createFakeServer, rateLimited, renderWithApp, validationFailed, type FakeServer } from '@/testing';

import { CODE_ERROR_HOLD_MS } from '../screens/RegisterScreen';
import { GateScreen } from '../screens/GateScreen';
import { CODE, SECRET, installGuestIdRoutes, type GuestPortal } from '../testing/portal';

const CAPS = ['guest_id.access', 'guest_id.menu'];
const SECRET_NAME = 'guestIdDevice.TEST0001';

let consoleCalls: unknown[][] = [];
const spies: jest.SpyInstance[] = [];

beforeEach(() => {
  resetNetMonitor();
  consoleCalls = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    spies.push(jest.spyOn(console, method).mockImplementation((...args: unknown[]) => void consoleCalls.push(args)));
  }
});

afterEach(() => {
  while (spies.length > 0) spies.pop()?.mockRestore();
});

async function start(overrides: Partial<GuestPortal> = {}, options: { secret?: boolean } = {}) {
  const server = createFakeServer();
  const portal = installGuestIdRoutes(server, overrides);
  if (options.secret) await secure.set(SECRET_NAME, SECRET);
  const app = await renderWithApp(<GateScreen />, { session: 'admin', caps: CAPS, server });
  return { app, server, portal };
}

/** Agrees to the terms and presses Send code. */
async function sendCode() {
  await waitFor(() => expect(screen.getByTestId('guest-id-device-name').props.value).toBe('Mock Phone'));
  await fireEvent.press(screen.getByTestId('guest-id-consent-check'));
  await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
}

const typeCode = async (digits: string) => fireEvent.changeText(await screen.findByTestId('guest-id-code'), digits);

describe('Register', () => {
  it('sends the code only after the terms are accepted, and the secret goes to the secure store', async () => {
    const { app, server, portal } = await start({ status: 'none' });
    await screen.findByText('Register this phone');
    await waitFor(() => expect(screen.getByTestId('guest-id-device-name').props.value).toBe('Mock Phone'));

    // Not agreed yet: the button is grey, says why, and a press sends nothing.
    expect(screen.getByRole('button', { name: 'Send code' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('guest-id-send-code-reason')).toHaveTextContent('Agree to the terms to send the code.');
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));
    expect(server.requests('POST /guest-id/devices')).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('guest-id-consent-check'));
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(portal.registered).toBe(1);
    const [sent] = server.requests('POST /guest-id/devices');
    expect(sent.body).toEqual({ device_name: 'Mock Phone' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    // The phone had no secret yet, so the registration carries no device header.
    expect(sent.headers['x-guestid-device']).toBeUndefined();
    // The answer's secret is in the secure store under the staff ID, and only there.
    expect(await secure.get(SECRET_NAME)).toBe(SECRET);
  });

  it('sends the name the person typed, trimmed', async () => {
    const { server } = await start({ status: 'none' });
    await screen.findByText('Register this phone');
    await waitFor(() => expect(screen.getByTestId('guest-id-device-name').props.value).toBe('Mock Phone'));
    await fireEvent.changeText(screen.getByTestId('guest-id-device-name'), '  Test Front Desk Phone  ');
    await fireEvent.press(screen.getByTestId('guest-id-consent-check'));
    await fireEvent.press(screen.getByRole('button', { name: 'Send code' }));

    await screen.findByText('Check your email');
    expect(server.requests('POST /guest-id/devices')[0].body).toEqual({ device_name: 'Test Front Desk Phone' });
  });

  it('keeps Send code off for an empty name', async () => {
    const { server } = await start({ status: 'none' });
    await screen.findByText('Register this phone');
    await waitFor(() => expect(screen.getByTestId('guest-id-device-name').props.value).toBe('Mock Phone'));
    await fireEvent.press(screen.getByTestId('guest-id-consent-check'));
    await fireEvent.changeText(screen.getByTestId('guest-id-device-name'), '   ');

    expect(screen.getByRole('button', { name: 'Send code' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('guest-id-send-code-reason')).toHaveTextContent('Enter a name for this phone.');
    expect(server.requests('POST /guest-id/devices')).toHaveLength(0);
  });

  it("shows the portal's own message under the name when it refuses the name", async () => {
    const { server } = await start({ status: 'none' });
    server.failNext(validationFailed({ device_name: ['That phone name is already in use.'] }), { match: 'POST /guest-id/devices' });
    await screen.findByText('Register this phone');
    await sendCode();

    expect(await screen.findByText('That phone name is already in use.')).toBeTruthy();
    expect(screen.queryByText('Check your email')).toBeNull();
    expect(await secure.get(SECRET_NAME)).toBeNull();
  });

  it('explains the two-device limit (409 device_limit)', async () => {
    await start({ status: 'none', deviceLimit: true });
    await screen.findByText('Register this phone');
    await sendCode();

    const notice = await screen.findByTestId('guest-id-register-notice');
    expect(notice).toHaveTextContent(/two phones/);
    expect(notice).toHaveTextContent(/Ask an Admin to reject or revoke one/);
    expect(await secure.get(SECRET_NAME)).toBeNull();
  });

  it("removes the new registration when the phone cannot keep its secret, so it does not use up a place", async () => {
    const { server, portal } = await start({ status: 'none' });
    await screen.findByText('Register this phone');
    const set = jest.spyOn(secure, 'set').mockRejectedValueOnce(new Error('keychain refused'));
    try {
      await sendCode();
      expect(await screen.findByTestId('guest-id-register-notice')).toHaveTextContent("This phone couldn't save its Guest ID registration. Try again.");
      await waitFor(() => expect(server.requests('DELETE /guest-id/devices/me')).toHaveLength(1));
      const removal = server.requests('DELETE /guest-id/devices/me')[0];
      expect(Object.keys(removal.headers).some((name) => name.toLowerCase() === 'x-guestid-device')).toBe(true);
      expect(portal.registered).toBe(1);
      expect(screen.queryByText('Check your email')).toBeNull();
    } finally {
      set.mockRestore();
    }
  });

  it('tells how long to wait after too many registrations (429)', async () => {
    await start({ status: 'none', registrationLimited: 1800 });
    await screen.findByText('Register this phone');
    await sendCode();

    expect(await screen.findByTestId('guest-id-register-notice')).toHaveTextContent('Too many tries. Wait 30 minutes.');
  });
});

describe('the e-mailed code', () => {
  it('moves to Waiting when the code is right, and the code request carries the device header', async () => {
    const { server } = await start({ status: 'none' });
    await screen.findByText('Register this phone');
    await sendCode();
    await typeCode(CODE);

    expect(await screen.findByText('Waiting for an Admin to approve this phone')).toBeTruthy();
    const [verify] = server.requests('POST /guest-id/devices/verify');
    expect(verify.body).toEqual({ code: CODE });
    expect(verify.headers['x-guestid-device']).toBe(SECRET);
    expect(verify.idempotencyKey).toBeTruthy();
  });

  it('shows the field error for a wrong code, empties the boxes, and takes the right code next', async () => {
    const { server } = await start({ status: 'pending', emailVerified: false }, { secret: true });
    await typeCode('000000');

    expect(await screen.findByText('That code is not right.')).toBeTruthy();
    // The boxes empty after a moment, ready for the next try.
    await waitFor(() => expect(screen.getByTestId('guest-id-code').props.value).toBe(''), { timeout: CODE_ERROR_HOLD_MS + 2000 });

    await typeCode(CODE);
    expect(await screen.findByText('Waiting for an Admin to approve this phone')).toBeTruthy();
    expect(server.requests('POST /guest-id/devices/verify')).toHaveLength(2);
  });

  it('offers Start again for an expired code: removes the registration, forgets the secret and registers again', async () => {
    const { server, portal } = await start({ status: 'pending', emailVerified: false, codeExpired: true }, { secret: true });
    await typeCode(CODE);

    expect(await screen.findByText('That code has expired.')).toBeTruthy();
    // The code can no longer be typed.
    expect(screen.getByTestId('guest-id-code').props.editable).toBe(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Start again' }));

    expect(await screen.findByText('Register this phone')).toBeTruthy();
    const [removal] = server.requests('DELETE /guest-id/devices/me');
    expect(removal.headers['x-guestid-device']).toBe(SECRET);
    expect(removal.idempotencyKey).toBeTruthy();
    expect(portal.status).toBe('none');
    expect(await secure.get(SECRET_NAME)).toBeNull();

    // And again: a new registration, a new code.
    await sendCode();
    expect(await screen.findByText('Check your email')).toBeTruthy();
    expect(portal.registered).toBe(1);
    expect(await secure.get(SECRET_NAME)).toBe(SECRET);
  });

  it('can start again before the code expires, from the link under the boxes', async () => {
    const { server } = await start({ status: 'pending', emailVerified: false }, { secret: true });
    await screen.findByText('Check your email');

    await fireEvent.press(screen.getByTestId('guest-id-start-again-link'));

    expect(await screen.findByText('Register this phone')).toBeTruthy();
    expect(server.requests('DELETE /guest-id/devices/me')).toHaveLength(1);
  });

  it('says "Too many tries. Wait 10 minutes." after five wrong codes (429) and stops taking digits', async () => {
    const { portal } = await start({ status: 'pending', emailVerified: false, wrongCodes: 5 }, { secret: true });
    await typeCode('111111');

    expect(await screen.findByText('Too many tries. Wait 10 minutes.')).toBeTruthy();
    expect(screen.getByTestId('guest-id-code').props.editable).toBe(false);
    expect(portal.wrongCodes).toBe(5);
  });

  it("opens the boxes again when the server's wait is over", async () => {
    const { server } = await start({ status: 'pending', emailVerified: false }, { secret: true });
    server.post('/guest-id/devices/verify', rateLimited(1, 'Too many tries.'));
    await typeCode('111111');

    expect(await screen.findByText('Too many tries. Wait 10 minutes.')).toBeTruthy();
    expect(screen.getByTestId('guest-id-code').props.editable).toBe(false);

    await waitFor(() => expect(screen.getByTestId('guest-id-code').props.editable).not.toBe(false), { timeout: 4000 });
    expect(screen.queryByText('Too many tries. Wait 10 minutes.')).toBeNull();
  });

  it('counts five wrong codes and then locks, as the portal does', async () => {
    await start({ status: 'pending', emailVerified: false }, { secret: true });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await typeCode(`00000${attempt}`);
      await screen.findByText('That code is not right.');
      await waitFor(() => expect(screen.getByTestId('guest-id-code').props.value).toBe(''), { timeout: CODE_ERROR_HOLD_MS + 2000 });
    }
    await typeCode('999999');
    expect(await screen.findByText('Too many tries. Wait 10 minutes.')).toBeTruthy();
  });
});

describe('the device secret', () => {
  /** Every request of the whole registration, from the first look to Waiting. */
  async function registerFully(): Promise<{ server: FakeServer; cache: string }> {
    const { app, server } = await start({ status: 'none' });
    await screen.findByText('Register this phone');
    await sendCode();
    await typeCode(CODE);
    await screen.findByText('Waiting for an Admin to approve this phone');
    const cache = JSON.stringify(
      app.client
        .getQueryCache()
        .getAll()
        .map((query) => ({ key: query.queryKey, data: query.state.data, meta: query.meta })),
    );
    return { server, cache };
  }

  it('is sent as X-GuestId-Device only on requests whose path starts with /guest-id/', async () => {
    const { server } = await registerFully();

    const withHeader = server.requests().filter((entry) => entry.headers['x-guestid-device'] !== undefined);
    expect(withHeader.length).toBeGreaterThanOrEqual(2);
    for (const entry of server.requests()) {
      if (entry.headers['x-guestid-device'] !== undefined) {
        expect(entry.path.startsWith('/guest-id/')).toBe(true);
        expect(entry.headers['x-guestid-device']).toBe(SECRET);
        expect(entry.url).not.toContain(SECRET);
        expect(JSON.stringify(entry.query)).not.toContain(SECRET);
      }
    }
    // Registration (no secret yet) and every request outside /guest-id/ carry none.
    expect(server.requests('POST /guest-id/devices')[0].headers['x-guestid-device']).toBeUndefined();
    expect(server.requests().filter((entry) => !entry.path.startsWith('/guest-id/')).every((entry) => entry.headers['x-guestid-device'] === undefined)).toBe(true);
  });

  it('is never in the query cache and never logged', async () => {
    const { cache } = await registerFully();

    expect(cache).not.toContain(SECRET);
    for (const call of consoleCalls) expect(JSON.stringify(call)).not.toContain(SECRET);
  });
});
