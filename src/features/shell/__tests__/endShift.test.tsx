/**
 * Review focus 4 of the master plan, through the shell: two people use one shared gate phone one after the other.
 * "End shift" (the real button, the real auth core, the real API client, the real outbox; only fetch is fake) leaves
 * nothing of the first person: no token, no device secret, no query cache (memory and disk), no outbox entry, no waiting
 * link. Offline, the ended session waits in the parked logouts and is logged out with its own token when the network returns.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { api, apiEvents, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch, errorBody, type FakeReply, type RecordedRequest } from '@/lib/api/testing/fakeFetch';
import {
  attachAuthListeners,
  configureAuth,
  getSession,
  getSessionToken,
  setSharedMode,
  signInWithPassword,
} from '@/lib/auth';
import { resetAuthForTests } from '@/lib/auth/session';
import { resetSharedForTests } from '@/lib/auth/shared';
import { clearPendingLink, hasPendingLink, setPendingLink } from '@/lib/links';
import { createMemoryDb, setOutbox, type Outbox } from '@/lib/outbox';
import { PERSIST_KEY } from '@/lib/query';
import { kv, stored } from '@/lib/storage';
import { confirm } from '@/ui/overlays/confirm';

import { EndShiftButton } from '../EndShiftButton';
import { setNetMonitorForTests } from '../network';
import { createShellOutbox, registerShellWipeHooks } from '../wiring';

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));
jest.mock('@/ui/overlays/confirm', () => ({ confirm: jest.fn() }));

const BASE = 'https://portal.test/api/v1';

const gateA = { id: 11, staff_id: 'TEST0011', name: 'Gate Person A', role: 'Security', department: 'Security', position: 'Guard', avatar_url: '' };
const gateB = { id: 12, staff_id: 'TEST0012', name: 'Gate Person B', role: 'Security', department: 'Security', position: 'Guard', avatar_url: '' };

const meFor = (user: typeof gateA) => ({
  user: { ...user, email: null, executive_office: false },
  forced: null,
  shared_device: true,
  signin: { pin: 'unavailable', passkeys: null, google: null, apple: null, prompt: null },
  capabilities: ['gate_pass.access'],
  quick_actions: [],
  versions: { me: 1, settings: 1 },
});

interface Server {
  tokens: Map<string, typeof gateA>;
  log: string[];
  logoutBearers: string[];
  /** Tokens whose logout answers 401 (they expired while the phone was offline). */
  expired: Set<string>;
}

function makeServer() {
  const server: Server = { tokens: new Map(), log: [], logoutBearers: [], expired: new Set() };
  const logins: Record<string, { user: typeof gateA; token: string }> = {
    TEST0011: { user: gateA, token: 'token-A' },
    TEST0012: { user: gateB, token: 'token-B' },
  };
  const fake = createFakeFetch((request: RecordedRequest): FakeReply => {
    const path = request.url.slice(BASE.length);
    const bearer = request.headers.authorization?.replace('Bearer ', '') ?? 'none';
    server.log.push(`${request.method} ${path} ${bearer}`);

    if (request.method === 'POST' && path === '/auth/login') {
      const body = JSON.parse(String(request.body)) as { user_id: string };
      const found = logins[body.user_id];
      server.tokens.set(found.token, found.user);
      return {
        json: { data: { token: found.token, token_type: 'Bearer', forced: null, device_secret: null, shared_device: true, user: found.user } },
      };
    }
    if (request.method === 'POST' && path === '/auth/logout') {
      server.logoutBearers.push(bearer);
      if (server.expired.has(bearer) || !server.tokens.has(bearer)) return { status: 401, json: errorBody('unauthenticated', 'Please sign in again.') };
      server.tokens.delete(bearer);
      return { status: 204 };
    }
    const owner = server.tokens.get(bearer);
    if (!owner) return { status: 401, json: errorBody('unauthenticated', 'Please sign in again.') };
    if (request.method === 'GET' && path === '/me') return { json: { data: meFor(owner) } };
    if (request.method === 'DELETE' && path.startsWith('/devices/')) return { status: 204 };
    return { status: 404, json: errorBody('not_found', 'No such route.') };
  });
  return { fake, server };
}

let online = true;
let onlineListeners: ((online: boolean) => void)[] = [];
let outbox: Outbox;
let client: QueryClient;
let stopWipeHooks: () => void;
let detach: () => void;

const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
  });

async function setUp() {
  const { fake, server } = makeServer();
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
  await setSharedMode(true);
  detach = attachAuthListeners();
  outbox = createShellOutbox({ db: createMemoryDb() });
  setOutbox(outbox);
  await outbox.start();
  stopWipeHooks = registerShellWipeHooks({ client, getOutbox: () => outbox });
  return { fake, server };
}

/** The first person's leftovers: a cached list, a waiting write, a device secret, a saved blob, a waiting link. */
async function leaveTracesOf(staffId: string) {
  client.setQueryData(['gate_pass', 'list'], { data: [{ id: 1 }], meta: {} });
  await AsyncStorage.setItem(PERSIST_KEY, JSON.stringify({ clientState: { queries: [] } }));
  await stored.deviceSecret.set(staffId, 'secret-of-first-person');
  await kv.set('draft.gate', { note: 'first person' });
  // Still waiting for its Undo window: one hour from now.
  await outbox.enqueue({
    module: 'gate_pass',
    kind: 'check',
    method: 'POST',
    path: '/gate-passes/1/check',
    body: { note: 'x' },
    notBefore: Date.now() + 3_600_000,
  });
  setPendingLink('/m/gate_pass/1');
}

async function expectNothingLeftOf(staffId: string) {
  expect(await stored.token.get()).toBeNull();
  expect(await getSessionToken()).toBeNull();
  expect(await stored.deviceSecret.get(staffId)).toBeNull();
  expect(await stored.lastStaffId.get()).toBeNull();
  expect(await stored.lastUserName.get()).toBeNull();
  expect(await kv.get('draft.gate')).toBeNull();
  expect(client.getQueryData(['gate_pass', 'list'])).toBeUndefined();
  expect(client.getQueryCache().getAll()).toHaveLength(0);
  expect(await AsyncStorage.getItem(PERSIST_KEY)).toBeNull();
  expect(await outbox.list({ allUsers: true, states: ['pending', 'sending', 'done', 'dead'] })).toHaveLength(0);
  expect(hasPendingLink()).toBe(false);
  expect(getSession().status).toBe('signedOut');
  expect(getSession().me).toBeNull();
}

beforeEach(() => {
  apiEvents.clear();
  resetApiConfig();
  resetAuthForTests();
  resetSharedForTests();
  clearPendingLink();
  online = true;
  onlineListeners = [];
  setNetMonitorForTests({
    isOnline: () => online,
    subscribe: (listener) => {
      onlineListeners.push(listener);
      return () => {
        onlineListeners = onlineListeners.filter((l) => l !== listener);
      };
    },
  });
  configureAuth({
    resetPushToken: jest.fn(),
    isOnline: () => online,
    subscribeOnline: (listener) => {
      onlineListeners.push(listener);
      return () => {
        onlineListeners = onlineListeners.filter((l) => l !== listener);
      };
    },
  });
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  (confirm as jest.Mock).mockReset();
  (confirm as jest.Mock).mockResolvedValue(true);
});

afterEach(() => {
  stopWipeHooks?.();
  outbox?.stop();
  setOutbox(null);
  detach?.();
  setNetMonitorForTests(null);
});

describe('End shift on a shared phone', () => {
  it('online: confirms, logs the session out with its own token and leaves nothing of the first person', async () => {
    const { server } = await setUp();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw' });
    await leaveTracesOf('TEST0011');
    expect(getSession().status).toBe('signedIn');
    expect(await outbox.list({ allUsers: true })).toHaveLength(1);

    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    await flush();

    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'End your shift?', destructive: true }));
    expect(server.logoutBearers).toEqual(['token-A']);
    expect(server.tokens.has('token-A')).toBe(false);
    await expectNothingLeftOf('TEST0011');
    expect(getSession().signOutReason).toBe('end_shift');
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('online: the next person finds a clean phone and signs in with their own token only', async () => {
    const { server } = await setUp();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw' });
    await leaveTracesOf('TEST0011');
    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    await flush();

    await signInWithPassword({ staffId: 'TEST0012', password: 'pw' });
    expect(getSession().user?.staff_id).toBe('TEST0012');
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    expect(await outbox.list({ allUsers: true })).toHaveLength(0);
    // Nothing of the first person was ever sent with the second person's token.
    expect(server.log.filter((line) => line.endsWith('token-B') && /logout/.test(line))).toHaveLength(0);
  });

  it('does nothing when the person says no', async () => {
    (confirm as jest.Mock).mockResolvedValue(false);
    await setUp();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw' });
    await leaveTracesOf('TEST0011');
    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    expect(getSession().status).toBe('signedIn');
    expect(client.getQueryData(['gate_pass', 'list'])).toBeDefined();
    expect(await outbox.list({ allUsers: true })).toHaveLength(1);
  });

  it('offline: everything local is gone at once, and the ended session is logged out with its own token when the network returns', async () => {
    const { server } = await setUp();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw' });
    await leaveTracesOf('TEST0011');
    online = false;
    server.log.length = 0;

    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    await flush();

    await expectNothingLeftOf('TEST0011');
    // No logout could be sent. The session waits, with its own token, for the connection.
    expect(server.log.filter((line) => /logout/.test(line))).toHaveLength(0);
    const parked = await stored.pendingLogouts.get();
    expect(parked).toHaveLength(1);
    expect(parked[0].token).toBe('token-A');

    // The second person signs in on the same phone, still offline-for-logouts: nothing of A is sent with B's token.
    online = true;
    await signInWithPassword({ staffId: 'TEST0012', password: 'pw' });
    await flush();
    await flush();

    expect(server.logoutBearers).toEqual(['token-A']);
    expect(server.log.filter((line) => /logout/.test(line) && line.endsWith('token-B'))).toHaveLength(0);
    expect(await stored.pendingLogouts.get()).toEqual([]);
    expect(getSession().status).toBe('signedIn');
    expect(getSession().user?.staff_id).toBe('TEST0012');
  });

  it('offline: a logout replay that the server answers with 401 does not sign the second person out', async () => {
    const { server } = await setUp();
    await signInWithPassword({ staffId: 'TEST0011', password: 'pw' });
    online = false;
    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    await flush();
    expect(await stored.pendingLogouts.get()).toHaveLength(1);

    // The first token expired meanwhile; the network is back, and a second person signs in.
    server.expired.add('token-A');
    online = true;
    await signInWithPassword({ staffId: 'TEST0012', password: 'pw' });
    await act(async () => {
      onlineListeners.forEach((listener) => listener(true));
    });
    await flush();
    await flush();

    expect(server.logoutBearers).toContain('token-A');
    expect(getSession().status).toBe('signedIn');
    expect(getSession().user?.staff_id).toBe('TEST0012');
    expect(await getSessionToken()).toBe('token-B');
    expect(await stored.pendingLogouts.get()).toEqual([]);
    // The client still works for the second person.
    await expect(api.get('/me')).resolves.toBeDefined();
  });
});
