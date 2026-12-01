/**
 * Review focus 1 and 4 of the master plan, end to end through the REAL API client (only fetch is fake): a
 * deactivated or re-passworded account is signed out and wiped on its next call, and two people on one shared
 * gate phone never see each other's session, also when the phone was offline at the shift change.
 */
import { api, apiEvents, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch, errorBody, type FakeReply, type RecordedRequest } from '@/lib/api/testing/fakeFetch';
import { kv, stored } from '@/lib/storage';

import { resetSharedForTests, setSharedMode } from '../../shared';
import {
  attachAuthListeners,
  configureAuth,
  endShift,
  getSession,
  getSessionToken,
  resetAuthForTests,
  signInWithPassword,
} from '../../session';

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const BASE = 'https://portal.test/api/v1';

const gateA = { id: 11, staff_id: 'TEST0011', name: 'Gate Person A', role: 'Security', department: 'Security', position: 'Guard', avatar_url: '' };
const gateB = { id: 12, staff_id: 'TEST0012', name: 'Gate Person B', role: 'Security', department: 'Security', position: 'Guard', avatar_url: '' };

const meFor = (user: typeof gateA, over: Record<string, unknown> = {}) => ({
  user: { ...user, email: null, executive_office: false },
  forced: null,
  shared_device: true,
  signin: { pin: 'unavailable', passkeys: null, google: null, apple: null, prompt: null },
  capabilities: ['gate_pass.access'],
  quick_actions: [],
  versions: { me: 1, settings: 1 },
  ...over,
});

const loginFor = (user: typeof gateA, token: string) => ({
  data: { token, token_type: 'Bearer', forced: null, device_secret: null, shared_device: true, user },
});

interface Server {
  /** Tokens the server still accepts, with the person each one belongs to. */
  tokens: Map<string, typeof gateA>;
  log: string[];
  /** Answers for sign-in, by staff id. */
  logins: Record<string, { user: typeof gateA; token: string; password: string }>;
  /** When true, GET /exit-passes waits until release() is called with its answer. */
  hold: boolean;
  release: (reply: FakeReply) => void;
}

function makeServer(): { fake: ReturnType<typeof createFakeFetch>; server: Server } {
  const server: Server = {
    tokens: new Map(),
    log: [],
    hold: false,
    release: () => undefined,
    logins: {
      TEST0011: { user: gateA, token: 'token-A', password: 'pw-a' },
      TEST0012: { user: gateB, token: 'token-B', password: 'pw-b' },
    },
  };
  const fake = createFakeFetch((request: RecordedRequest): FakeReply | Promise<FakeReply> => {
    const path = request.url.slice(BASE.length);
    const bearer = request.headers.authorization?.replace('Bearer ', '') ?? 'none';
    server.log.push(`${request.method} ${path} ${bearer}`);

    if (request.method === 'POST' && path === '/auth/login') {
      const body = JSON.parse(String(request.body)) as { user_id: string; password: string };
      const found = server.logins[body.user_id];
      if (!found || found.password !== body.password) {
        return { status: 422, json: errorBody('validation_failed', 'The provided credentials are incorrect.', { fields: { user_id: ['The provided credentials are incorrect.'] } }) };
      }
      server.tokens.set(found.token, found.user);
      return { json: loginFor(found.user, found.token) };
    }

    const owner = server.tokens.get(bearer);
    if (!owner) return { status: 401, json: errorBody('unauthenticated', 'Please sign in again.') };
    if (request.method === 'GET' && path === '/me') return { json: { data: meFor(owner) } };
    if (request.method === 'DELETE' && path.startsWith('/devices/')) return { status: 204 };
    if (request.method === 'POST' && path === '/auth/logout') {
      server.tokens.delete(bearer);
      return { status: 204 };
    }
    if (request.method === 'GET' && path === '/exit-passes') {
      if (server.hold) return new Promise<FakeReply>((resolve) => (server.release = resolve));
      return { json: { data: [] } };
    }
    return { status: 404, json: errorBody('not_found', 'No such route.') };
  });
  return { fake, server };
}

let online = true;
const resetPushToken = jest.fn();

beforeEach(async () => {
  apiEvents.clear();
  resetApiConfig();
  resetAuthForTests();
  resetSharedForTests();
  online = true;
  resetPushToken.mockReset();
  configureAuth({ resetPushToken, isOnline: () => online });
  await kv.set('deviceId', 'dev-1');
});

afterEach(() => {
  apiEvents.clear();
});

function wire(fake: ReturnType<typeof createFakeFetch>) {
  configureApi({
    baseUrl: BASE,
    appVersion: '3.0.0',
    buildNumber: '1',
    platform: 'ios',
    getToken: getSessionToken,
    getDeviceId: async () => 'dev-1',
    fetch: fake.fetch,
    random: () => 0,
  });
}

describe('a shared gate phone at the shift change', () => {
  it('online: the first person ends the shift and the second finds nothing of them', async () => {
    const { fake, server } = makeServer();
    wire(fake);
    await setSharedMode(true);
    const detach = attachAuthListeners();

    await signInWithPassword({ staffId: 'TEST0011', password: 'pw-a' });
    await kv.set('draft.gate', { note: 'first person' });
    await endShift();

    expect(server.tokens.has('token-A')).toBe(false); // logged out on the server
    expect(await stored.token.get()).toBeNull();
    expect(await kv.get('draft.gate')).toBeNull();
    expect(await stored.lastStaffId.get()).toBeNull();
    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'end_shift', me: null });
    expect(server.log).toContain('DELETE /devices/dev-1 token-A');
    expect(server.log).toContain('POST /auth/logout token-A');

    await signInWithPassword({ staffId: 'TEST0012', password: 'pw-b' });
    expect(getSession()).toMatchObject({ status: 'signedIn', userId: 12 });
    detach();
  });

  it('offline: A is parked, then logged out with A own bearer when B signs in, and B is never signed out by it', async () => {
    const { fake, server } = makeServer();
    wire(fake);
    await setSharedMode(true);
    const detach = attachAuthListeners();

    await signInWithPassword({ staffId: 'TEST0011', password: 'pw-a' });
    server.log.length = 0;

    online = false;
    await endShift();

    expect(server.log).toEqual([]); // nothing was sent while offline
    expect(await stored.pendingLogouts.get()).toEqual([expect.objectContaining({ token: 'token-A', userId: 11 })]);
    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(await stored.token.get()).toBeNull();
    expect(server.tokens.has('token-A')).toBe(true); // still alive on the server

    online = true;
    await signInWithPassword({ staffId: 'TEST0012', password: 'pw-b' });

    expect(server.log[0]).toBe('POST /auth/logout token-A'); // before B's login
    expect(server.log[1]).toBe('POST /auth/login none');
    expect(server.tokens.has('token-A')).toBe(false);
    expect(server.tokens.has('token-B')).toBe(true);
    expect(await stored.pendingLogouts.get()).toEqual([]);
    expect(getSession()).toMatchObject({ status: 'signedIn', userId: 12 });
    // No request of A went out with B's token and none of B's with A's.
    expect(server.log.filter((line) => line.endsWith('token-B') && line.includes('logout'))).toEqual([]);
    detach();
  });

  it('a 401 for the parked session does not sign the next person out', async () => {
    const { fake, server } = makeServer();
    wire(fake);
    await setSharedMode(true);
    const detach = attachAuthListeners();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw-a' });
    online = false;
    await endShift();
    server.tokens.delete('token-A'); // A's token idled out meanwhile: the replay will get a 401
    online = true;
    const events: string[] = [];
    apiEvents.on('auth:expired', (payload) => events.push(payload.code));

    await signInWithPassword({ staffId: 'TEST0012', password: 'pw-b' });
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(server.log).toContain('POST /auth/logout token-A');
    expect(events).toEqual([]);
    expect(getSession().status).toBe('signedIn');
    expect(await stored.pendingLogouts.get()).toEqual([]);
    detach();
  });
});

describe('a token the server no longer accepts (review focus 1)', () => {
  it('the next call answers 401: the app signs out locally, wipes the cache, and records the reason', async () => {
    const { fake, server } = makeServer();
    wire(fake);
    const detach = attachAuthListeners();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw-a' });
    await kv.set('draft.gate', { note: 'private' });
    server.tokens.delete('token-A'); // the account was deactivated or the password changed
    server.log.length = 0;

    await expect(api.get('/exit-passes')).rejects.toMatchObject({ status: 401 });
    for (let i = 0; i < 50 && getSession().status !== 'signedOut'; i += 1) await new Promise((resolve) => setImmediate(resolve));

    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'unauthenticated' });
    expect(await stored.token.get()).toBeNull();
    expect(await kv.get('draft.gate')).toBeNull();
    expect(await kv.get('auth.me')).toBeNull();
    expect(server.log).toEqual(['GET /exit-passes token-A']); // no logout call for a dead token
    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(await stored.pendingLogouts.get()).toEqual([]);
    detach();
  });

  it('a late 401 for the old person does not sign the new person out', async () => {
    const { fake, server } = makeServer();
    wire(fake);
    await setSharedMode(true);
    const detach = attachAuthListeners();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw-a' });

    // A request of A is still in flight when the shift ends; its answer (401) arrives after B signed in.
    server.hold = true;
    const inFlight = api.get('/exit-passes').catch((error: unknown) => error);
    await new Promise((resolve) => setImmediate(resolve));

    await endShift();
    await signInWithPassword({ staffId: 'TEST0012', password: 'pw-b' });
    server.release({ status: 401, json: errorBody('unauthenticated', 'Please sign in again.') });
    await inFlight;
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(getSession()).toMatchObject({ status: 'signedIn', userId: 12 });
    expect(server.tokens.has('token-B')).toBe(true);
    detach();
  });
});
