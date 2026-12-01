/**
 * Review focus 4 of the master plan, through the whole app: two people use one shared gate phone, one after the other.
 * Everything is real (the route files, the End shift button and its confirmation sheet, the auth core, the API client, the
 * outbox, the wipe hooks, push cleanup, the sign-in screen); only the network (the fake server), the phone's connection and
 * the native modules are fake.
 *
 *   End shift leaves no token, cache, outbox entry or device secret
 *   the same when the phone is OFFLINE at End shift: the ended session waits in the parked logouts, the server receives its
 *   POST /auth/logout with the FIRST person's bearer once the network returns, a 401 answer to that replay does not sign the
 *   second person out, and no request of the first person is ever sent with the second person's token
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as messaging from '@react-native-firebase/messaging';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { api } from '@/lib/api';
import { getSession, getSessionToken } from '@/lib/auth';
import { fakeManifest } from '@/lib/modules/testing';
import { PERSIST_KEY } from '@/lib/query';
import { kv, stored } from '@/lib/storage';
import {
  busy,
  createFakeServer,
  created,
  renderApp,
  signInWithScreen,
  staffIdOf,
  type FakeServer,
  type RoutedHarness,
} from '@/testing';

const FIRST = 'security';
const SECOND = 'sysadmin';
const CHECK = 'POST /gate-passes/:id/check';
const gatePass = () => fakeManifest('gate_pass', { outbox: { check: {} } });

function gateServer(): FakeServer {
  const server = createFakeServer();
  server.post('/gate-passes/:id/check', created({ checked: true }), { idempotency: 'required' });
  return server;
}

/** The first person on a shared phone, on the Home tab, with the End shift button in reach and their push row registered. */
async function startShift(server: FakeServer): Promise<{ app: RoutedHarness; tokenA: string }> {
  const app = await renderApp({ server, session: FIRST, shared: true, manifests: [gatePass()] });
  expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
  expect(getSession().shared).toBe(true);
  const tokenA = app.token as string;
  expect(tokenA).toMatch(/^fake-token-/);
  // Push registered this phone for the first person (plan 8): it is what End shift must delete.
  await waitFor(() => expect(server.devices.size).toBe(1));
  return { app, tokenA };
}

/** What the first person leaves behind on the phone: a cached list (memory and disk), a saved draft, a device secret, a write that waits. */
async function leaveTraces(app: RoutedHarness, options: { writeNow?: boolean } = {}): Promise<void> {
  app.client.setQueryData(['gate_pass', 'list'], { data: [{ id: 1, plate: 'TEST-1' }], meta: {} });
  await AsyncStorage.setItem(PERSIST_KEY, JSON.stringify({ clientState: { queries: [] } }));
  await stored.deviceSecret.set(staffIdOf(FIRST), 'secret-of-the-first-person');
  await kv.set('draft.gate', { note: 'written by the first person' });
  await app.outbox().enqueue({
    module: 'gate_pass',
    kind: 'check',
    method: 'POST',
    path: '/gate-passes/1/check',
    body: { note: 'first person' },
    // Either due now (it would go out the moment the network is up), or held for an hour of Undo time.
    ...(options.writeNow ? {} : { notBefore: Date.now() + 3_600_000 }),
  });
  expect(await app.outbox().pendingCount()).toBe(1);
}

/** Presses the real End shift button and says yes in the real confirmation sheet. */
async function endShift(): Promise<void> {
  await fireEvent.press(await screen.findByTestId('end-shift'));
  expect(await screen.findByText('End your shift?')).toBeTruthy();
  expect(screen.getByText(/1 change has not been sent yet and will be lost/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId('action-sheet-action-0'));
  expect(await screen.findByTestId('signin-screen')).toBeTruthy();
}

async function signInThroughTheScreen(role: typeof FIRST | typeof SECOND): Promise<void> {
  await signInWithScreen(role);
  expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
}

/** Nothing of the first person is left on the phone: no token, no secret, no saved screen, no cache, no waiting write. */
async function expectNothingLeftOfTheFirstPerson(app: RoutedHarness): Promise<void> {
  expect(await stored.token.get()).toBeNull();
  expect(await getSessionToken()).toBeNull();
  expect(await stored.deviceSecret.get(staffIdOf(FIRST))).toBeNull();
  expect(await stored.lastStaffId.get()).toBeNull();
  expect(await stored.lastUserName.get()).toBeNull();
  expect(await kv.get('draft.gate')).toBeNull();
  expect(await AsyncStorage.getItem(PERSIST_KEY)).toBeNull();
  expect(app.client.getQueryData(['gate_pass', 'list'])).toBeUndefined();
  expect(app.client.getQueryCache().getAll().filter((query) => query.state.data !== undefined)).toEqual([]);
  expect(await app.outbox().list({ allUsers: true, states: ['pending', 'sending', 'done', 'dead'] })).toEqual([]);
  expect(getSession()).toMatchObject({ status: 'signedOut', me: null, user: null });
  expect(app.pathname()).toBe('/sign-in');
}

/** Whatever the server was sent, nothing of the first person ever carried the second person's token. */
function expectNoRequestOfTheFirstPersonWithTheSecondToken(server: FakeServer, tokenA: string, tokenB: string): void {
  expect(tokenB).not.toBe(tokenA);
  const withSecond = server.requests((request) => request.bearer === tokenB);
  expect(withSecond.length).toBeGreaterThan(0);
  // The second person's token only ever did the second person's own business: /me, their push row, reads.
  expect(withSecond.every((request) => request.staffId === staffIdOf(SECOND))).toBe(true);
  expect(withSecond.filter((request) => request.method === 'POST' && request.path === '/auth/logout')).toEqual([]);
  expect(withSecond.filter((request) => request.path.startsWith('/gate-passes'))).toEqual([]);
  // Every logout the server received was the first person's own, with the first person's own token.
  expect(server.requests('POST /auth/logout').every((request) => request.bearer === tokenA)).toBe(true);
  // The first person's write was never sent by anybody.
  expect(server.requests(CHECK)).toEqual([]);
  // The second person is still signed in on the server.
  expect(server.tokens.has(tokenB)).toBe(true);
}

describe('End shift, online', () => {
  it('logs the session out with its own token and leaves nothing of the first person', async () => {
    const server = gateServer();
    const { app, tokenA } = await startShift(server);
    await leaveTraces(app);

    await endShift();

    await expectNothingLeftOfTheFirstPerson(app);
    // The server heard it: this phone's push row went first, then the token, all with the first person's bearer.
    const device = server.requests('DELETE /devices/:id');
    expect(device.length).toBeGreaterThan(0);
    expect(device.every((request) => request.bearer === tokenA)).toBe(true);
    const logout = server.requests('POST /auth/logout');
    expect(logout).toHaveLength(1);
    expect(logout[0]).toMatchObject({ bearer: tokenA, status: 204 });
    expect(server.tokens.has(tokenA)).toBe(false);
    expect(server.devices.size).toBe(0);
    // The FCM token of the phone is deleted too, so the next person never registers the first person's token.
    expect(messaging.deleteToken).toHaveBeenCalled();
    expect(await stored.pendingLogouts.get()).toEqual([]);
    expect(getSession().signOutReason).toBe('end_shift');
    // The write that was still waiting for its Undo window never reached the server.
    expect(server.requests(CHECK)).toEqual([]);
  });

  it('the next person finds a clean phone and works with their own token only', async () => {
    const server = gateServer();
    const { app, tokenA } = await startShift(server);
    await leaveTraces(app);
    await endShift();

    await signInThroughTheScreen(SECOND);

    const tokenB = (await getSessionToken()) as string;
    expect(getSession().user?.staff_id).toBe(staffIdOf(SECOND));
    // Nothing of the first person is in the second person's cache or outbox.
    expect(app.client.getQueryData(['gate_pass', 'list'])).toBeUndefined();
    expect(await app.outbox().list({ allUsers: true })).toEqual([]);
    expect(await stored.deviceSecret.get(staffIdOf(FIRST))).toBeNull();
    await waitFor(() => expect(server.devices.size).toBe(1));
    expect([...server.devices.values()][0].bearer).toBe(tokenB);
    expectNoRequestOfTheFirstPersonWithTheSecondToken(server, tokenA, tokenB);
  });

  it('does nothing when the person says no', async () => {
    const server = gateServer();
    const { app, tokenA } = await startShift(server);
    await leaveTraces(app);

    await fireEvent.press(await screen.findByTestId('end-shift'));
    await fireEvent.press(await screen.findByTestId('action-sheet-cancel'));

    await waitFor(() => expect(screen.queryByTestId('action-sheet')).toBeNull());
    expect(getSession().status).toBe('signedIn');
    expect(await getSessionToken()).toBe(tokenA);
    expect(app.client.getQueryData(['gate_pass', 'list'])).toBeDefined();
    expect(await app.outbox().pendingCount()).toBe(1);
    expect(server.requests('POST /auth/logout')).toEqual([]);
  });
});

describe('End shift, with the phone OFFLINE', () => {
  it('wipes everything at once, parks the ended session, and logs it out with the first token when the network returns', async () => {
    const server = gateServer();
    const { app, tokenA } = await startShift(server);
    await app.setOnline(false);
    // A write the first person made while offline, due at once: it would be sent the moment the network is back.
    await leaveTraces(app, { writeNow: true });
    const before = server.log.length;

    await endShift();

    // Everything local is gone at once, and not one request left the phone.
    await expectNothingLeftOfTheFirstPerson(app);
    expect(server.log).toHaveLength(before);
    // (The push cleanup may try to delete this phone's push row and fail at once; no logout and no write is ever attempted.)
    expect(server.unreachable.filter((attempt) => !attempt.startsWith('DELETE /devices/'))).toEqual([]);
    // The ended session waits, with its own token, for the network. The server still holds it.
    const parked = await stored.pendingLogouts.get();
    expect(parked).toHaveLength(1);
    expect(parked[0].token).toBe(tokenA);
    expect(server.tokens.has(tokenA)).toBe(true);
    expect(server.devices.size).toBe(1);
    // The FCM token was reset in every case.
    expect(messaging.deleteToken).toHaveBeenCalled();

    // The network returns: the first person's session is logged out with the first person's bearer.
    await app.setOnline(true);
    await waitFor(() => expect(server.requests('POST /auth/logout')).toHaveLength(1));
    expect(server.requests('POST /auth/logout')[0]).toMatchObject({ bearer: tokenA, staffId: staffIdOf(FIRST), status: 204 });
    await waitFor(async () => expect(await stored.pendingLogouts.get()).toEqual([]));
    // The token is gone, and its push row went with it.
    expect(server.tokens.has(tokenA)).toBe(false);
    expect(server.devices.size).toBe(0);
    // The phone is still signed out, and the write the first person made is still not sent.
    expect(getSession().status).toBe('signedOut');
    expect(server.requests(CHECK)).toEqual([]);

    // The second person signs in: nothing of the first person follows.
    await signInThroughTheScreen(SECOND);
    const tokenB = (await getSessionToken()) as string;
    expect(await app.outbox().list({ allUsers: true })).toEqual([]);
    expectNoRequestOfTheFirstPersonWithTheSecondToken(server, tokenA, tokenB);
  });

  it('a 401 answer to that replay does not sign the second person out', async () => {
    const server = gateServer();
    const { app, tokenA } = await startShift(server);
    await app.setOnline(false);
    await leaveTraces(app, { writeNow: true });
    await endShift();
    expect(await stored.pendingLogouts.get()).toHaveLength(1);

    // When the network first returns, the portal is busy: every replay of the parked logout is answered 503, which keeps
    // the entry for later. (The replay also runs before every sign-in, so without this it would be gone before the second
    // person is signed in, and a 401 to it could not sign anybody out.)
    server.failNext(busy(), { match: 'POST /auth/logout', times: 5 });
    await app.setOnline(true);
    await signInThroughTheScreen(SECOND);
    const tokenB = (await getSessionToken()) as string;
    const login = server
      .requests('POST /auth/login')
      .filter((request) => request.status === 200 && (request.body as { user_id?: string }).user_id === staffIdOf(SECOND));
    expect(login).toHaveLength(1);
    expect(getSession()).toMatchObject({ status: 'signedIn' });
    // The ended session still waits, with the first person's token.
    const parked = await stored.pendingLogouts.get();
    expect(parked).toHaveLength(1);
    expect(parked[0].token).toBe(tokenA);

    // Meanwhile the first token expired on the server: the next replay of its logout is answered 401, while the second
    // person is signed in on the phone.
    server.revoke('token_idle', FIRST);
    await app.setOnline(false);
    await app.setOnline(true);

    await waitFor(() =>
      expect(server.requests('POST /auth/logout').filter((request) => request.status === 401)).toHaveLength(1),
    );
    const refused = server.requests('POST /auth/logout').filter((request) => request.status === 401)[0];
    expect(refused).toMatchObject({ bearer: tokenA });
    // The 401 really came after the second person signed in.
    expect(refused.index).toBeGreaterThan(login[0].index);
    await waitFor(async () => expect(await stored.pendingLogouts.get()).toEqual([]));
    await app.flush();

    // The second person is still signed in, with their own token, and the client still works for them.
    expect(getSession()).toMatchObject({ status: 'signedIn' });
    expect(getSession().user?.staff_id).toBe(staffIdOf(SECOND));
    expect(await getSessionToken()).toBe(tokenB);
    expect(app.pathname()).toBe('/home');
    expect((await api.get<{ user: { staff_id: string } }>('/me')).data.user.staff_id).toBe(staffIdOf(SECOND));
    expectNoRequestOfTheFirstPersonWithTheSecondToken(server, tokenA, tokenB);
  });

  it('a replay that fails for lack of network is kept and tried again, never with the second token', async () => {
    const server = gateServer();
    const { app, tokenA } = await startShift(server);
    await app.setOnline(false);
    await leaveTraces(app, { writeNow: true });
    await endShift();

    // The phone says it is online, but the portal cannot be reached: the first try fails and the entry stays parked.
    app.net.set(true);
    await app.flush();
    await waitFor(() => expect(server.unreachable).toContain('POST /auth/logout'));
    expect(await stored.pendingLogouts.get()).toHaveLength(1);

    // The portal comes back but is busy at first (503 keeps the entry), and the person on the phone changes meanwhile.
    server.failNext(busy(), { match: 'POST /auth/logout', times: 5 });
    server.setOnline(true);
    await signInThroughTheScreen(SECOND);
    const tokenB = (await getSessionToken()) as string;
    const login = server
      .requests('POST /auth/login')
      .filter((request) => request.status === 200 && (request.body as { user_id?: string }).user_id === staffIdOf(SECOND));
    expect(login).toHaveLength(1);
    expect(await stored.pendingLogouts.get()).toHaveLength(1);
    expect(server.requests('POST /auth/logout').filter((request) => request.status === 204)).toEqual([]);

    // The portal is no longer busy: the next try, after the second person signed in, still goes out with the first token.
    server.clearFailures();
    await app.setOnline(false);
    await app.setOnline(true);
    await waitFor(() =>
      expect(server.requests('POST /auth/logout').filter((request) => request.status === 204)).toHaveLength(1),
    );
    const done = server.requests('POST /auth/logout').filter((request) => request.status === 204)[0];
    expect(done).toMatchObject({ bearer: tokenA, staffId: staffIdOf(FIRST) });
    expect(done.index).toBeGreaterThan(login[0].index);
    await waitFor(async () => expect(await stored.pendingLogouts.get()).toEqual([]));
    expect(server.tokens.has(tokenA)).toBe(false);
    expect(getSession().status).toBe('signedIn');
    expect(getSession().user?.staff_id).toBe(staffIdOf(SECOND));
    expect(await getSessionToken()).toBe(tokenB);
    expectNoRequestOfTheFirstPersonWithTheSecondToken(server, tokenA, tokenB);
  });
});
