import { ApiError, api, apiEvents } from '@/lib/api';
import type { ApiEventPayload } from '@/lib/api';
import { kv, registerWipeHook, stored } from '@/lib/storage';

import { resetSharedForTests, setSharedMode } from '../../shared';
import {
  PENDING_LOGOUT_MAX_AGE_MS,
  acceptLogin,
  attachAuthListeners,
  configureAuth,
  endShift,
  getSession,
  getSessionToken,
  refreshMe,
  replayPendingLogouts,
  resetAuthForTests,
  signOut,
} from '../../session';
import type { LoginPayload } from '../../types';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { get: jest.fn(), post: jest.fn(), request: jest.fn() },
}));

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const mockApi = api as unknown as { get: jest.Mock; post: jest.Mock; request: jest.Mock };

type Handler = (options: Record<string, unknown>) => unknown;
const routes = new Map<string, Handler>();
const route = (key: string, handler: Handler) => routes.set(key, handler);

const person = { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' };
const ok = (data: unknown = null) => ({ data, meta: {} });
const apiError = (init: ConstructorParameters<typeof ApiError>[0]) => new ApiError(init);
const networkError = () => apiError({ status: 0, code: 'network', message: 'offline' });
/** What the API client makes of an HTML page (a proxy, a WAF challenge, a captive portal). */
const notJson = (status: number) => apiError({ status, code: 'server_error', reason: 'not_json', message: 'x' });

function loginPayload(over: Partial<LoginPayload> = {}): LoginPayload {
  return { token: 'bearer-1', token_type: 'Bearer', forced: null, device_secret: 'secret-1', shared_device: false, user: person, ...over };
}

function meAnswer(over: Record<string, unknown> = {}) {
  return {
    user: { ...person, email: null, executive_office: false },
    forced: null,
    shared_device: false,
    signin: { pin: 'active', passkeys: null, google: null, apple: null, prompt: null },
    capabilities: ['home.access'],
    quick_actions: [],
    versions: { me: 1, settings: 1 },
    ...over,
  };
}

/** Every request the fake server saw through api.request, as "METHOD /path bearer". */
const sent = () =>
  (mockApi.request.mock.calls as [string, string, Record<string, unknown>][]).map(([method, path, options]) => `${method} ${path} ${String(options.token)}`);

const resetPushToken = jest.fn();
let online = true;
let onlineListeners: ((online: boolean) => void)[] = [];
let pendingOutbox = 0;

function expiredEvent(code: string): ApiEventPayload {
  const error = new ApiError({ status: 401, code, message: 'Please sign in again.' });
  return { code, status: 401, message: error.message, reason: null, error };
}

async function signedIn(over: Partial<LoginPayload> = {}) {
  await acceptLogin(loginPayload(over), 'password');
}

beforeEach(async () => {
  routes.clear();
  apiEvents.clear();
  resetAuthForTests();
  resetSharedForTests();
  online = true;
  onlineListeners = [];
  pendingOutbox = 0;
  resetPushToken.mockReset();

  mockApi.get.mockReset().mockImplementation(async (path: string) => {
    const handler = routes.get(`GET ${path}`);
    if (!handler) throw new Error(`no route for GET ${path}`);
    return handler({});
  });
  mockApi.post.mockReset().mockRejectedValue(new Error('unexpected post'));
  mockApi.request.mockReset().mockImplementation(async (method: string, path: string, options: Record<string, unknown> = {}) => {
    const handler = routes.get(`${method} ${path}`);
    if (!handler) throw new Error(`no route for ${method} ${path}`);
    return handler(options);
  });
  route('GET /me', () => ok(meAnswer()));
  route('DELETE /devices/dev-1', () => ok());
  route('POST /auth/logout', () => ok());

  configureAuth({
    resetPushToken,
    isOnline: () => online,
    subscribeOnline: (listener) => {
      onlineListeners.push(listener);
      return () => {
        onlineListeners = onlineListeners.filter((item) => item !== listener);
      };
    },
    pendingOutboxCount: () => pendingOutbox,
  });
  await kv.set('deviceId', 'dev-1');
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('signOut, online', () => {
  it('deletes this phone push row, then logs the token out (5 s each), then wipes, and resets the push token', async () => {
    await signedIn();
    await kv.set('draft.note', { text: 'private' });

    expect(await signOut()).toBe('signed_out');

    expect(sent()).toEqual(['DELETE /devices/dev-1 bearer-1', 'POST /auth/logout bearer-1']);
    for (const call of mockApi.request.mock.calls as [string, string, Record<string, unknown>][]) {
      expect(call[2]).toMatchObject({ silent: true, timeoutMs: 5000 });
    }
    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(await stored.token.get()).toBeNull();
    expect(await getSessionToken()).toBeNull();
    expect(await kv.get('auth.me')).toBeNull();
    expect(await kv.get('draft.note')).toBeNull();
    expect(await stored.pendingLogouts.get()).toEqual([]);
    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'user', me: null, user: null, ending: false });
  });

  it('keeps the PIN secret and the last person on a personal phone, so the PIN screen still works', async () => {
    await signedIn();

    await signOut();

    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-1');
    expect(await stored.lastStaffId.get()).toBe('TEST0001');
    expect(await stored.lastUserName.get()).toBe('Test Person');
  });

  it('wipes the secret and the last person too on a shared phone', async () => {
    await setSharedMode(true);
    await signedIn();
    await stored.deviceSecret.set('TEST0001', 'secret-1');

    await signOut();

    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
    expect(await stored.lastStaffId.get()).toBeNull();
    expect(getSession().shared).toBe(true); // the phone stays shared
  });

  it('a logout that failed is parked BEFORE the wipe, with the ended session own bearer', async () => {
    await signedIn();
    route('POST /auth/logout', () => {
      throw apiError({ status: 503, code: 'busy', message: 'busy' });
    });
    let parkedAtWipe: unknown[] = [];
    const off = registerWipeHook('test-spy', async () => {
      parkedAtWipe = await stored.pendingLogouts.get();
    });

    await signOut();
    off();

    expect(parkedAtWipe).toEqual([expect.objectContaining({ token: 'bearer-1', deviceId: 'dev-1', userId: 7, endedAt: expect.any(Number) })]);
    expect(await stored.pendingLogouts.get()).toHaveLength(1);
    expect(await stored.token.get()).toBeNull();
    expect(getSession().status).toBe('signedOut');
  });

  it.each([
    ['a network error', () => networkError()],
    ['a 5xx', () => apiError({ status: 500, code: 'server_error', message: 'x' })],
    ['a 429', () => apiError({ status: 429, code: 'rate_limited', message: 'x', retryAfter: 5 })],
    ['a timeout', () => apiError({ status: 0, code: 'timeout', message: 'x' })],
  ])('parks the session after %s', async (_name, failure) => {
    await signedIn();
    route('POST /auth/logout', () => {
      throw failure();
    });

    await signOut();

    expect(await stored.pendingLogouts.get()).toEqual([expect.objectContaining({ token: 'bearer-1' })]);
  });

  it('does not park a session whose logout got a 401 (the token is already dead)', async () => {
    await signedIn();
    route('POST /auth/logout', () => {
      throw apiError({ status: 401, code: 'unauthenticated', message: 'x' });
    });

    await signOut();

    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it.each([401, 403, 200])('parks the session when the logout answer is not from the portal (HTML, status %i)', async (status) => {
    await signedIn();
    route('POST /auth/logout', () => {
      throw notJson(status);
    });

    await signOut();

    expect(await stored.pendingLogouts.get()).toEqual([expect.objectContaining({ token: 'bearer-1' })]);
  });

  it('does not park a session when only the push row call failed', async () => {
    await signedIn();
    route('DELETE /devices/dev-1', () => {
      throw networkError();
    });

    await signOut();

    expect(await stored.pendingLogouts.get()).toEqual([]);
    expect(sent()).toContain('POST /auth/logout bearer-1');
  });

  it('gives up on a call that never answers after the 5 s cap and parks the session', async () => {
    jest.useFakeTimers();
    await signedIn();
    route('DELETE /devices/dev-1', () => new Promise(() => undefined));
    route('POST /auth/logout', () => new Promise(() => undefined));

    const out = signOut();
    await jest.advanceTimersByTimeAsync(5_500);
    await jest.advanceTimersByTimeAsync(5_500);
    await out;

    expect(getSession().status).toBe('signedOut');
    expect(await stored.pendingLogouts.get()).toEqual([expect.objectContaining({ token: 'bearer-1' })]);
  });

  it('signs out even when resetting the push token fails or hangs', async () => {
    jest.useFakeTimers();
    await signedIn();
    resetPushToken.mockReturnValue(new Promise(() => undefined));

    const out = signOut();
    await jest.advanceTimersByTimeAsync(6_000);
    await out;

    expect(getSession().status).toBe('signedOut');
  });

  it('also runs the shell push cleanup with the ended session own bearer, online, offline and after a 401', async () => {
    const unregisterPush = jest.fn();
    configureAuth({ unregisterPush });
    await signedIn();
    await signOut();
    expect(unregisterPush).toHaveBeenCalledWith({ token: 'bearer-1' });

    online = false;
    await signedIn({ token: 'bearer-2' });
    await signOut();
    expect(unregisterPush).toHaveBeenLastCalledWith({ token: 'bearer-2' });
    expect(unregisterPush).toHaveBeenCalledTimes(2);
  });

  it('a push cleanup that throws does not keep the person signed in', async () => {
    configureAuth({
      unregisterPush: () => {
        throw new Error('notifications');
      },
    });
    await signedIn();

    await signOut();

    expect(getSession().status).toBe('signedOut');
    expect(resetPushToken).toHaveBeenCalledTimes(1);
  });

  it('resets the push token even when the call throws at once', async () => {
    await signedIn();
    resetPushToken.mockImplementation(() => {
      throw new Error('firebase');
    });

    await signOut();

    expect(getSession().status).toBe('signedOut');
    expect(resetPushToken).toHaveBeenCalled();
  });
});

describe('signOut, offline', () => {
  it('makes no request, parks the session, resets the push token and wipes', async () => {
    await signedIn();
    online = false;

    await signOut();

    expect(mockApi.request).not.toHaveBeenCalled();
    expect(await stored.pendingLogouts.get()).toEqual([expect.objectContaining({ token: 'bearer-1', deviceId: 'dev-1', userId: 7 })]);
    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(await stored.token.get()).toBeNull();
    expect(getSession().status).toBe('signedOut');
  });
});

describe('signOut and the outbox', () => {
  it('asks first when writes are still waiting, and changes nothing', async () => {
    await signedIn();
    pendingOutbox = 2;

    expect(await signOut()).toBe('needs_confirmation');

    expect(getSession().status).toBe('signedIn');
    expect(await stored.token.get()).toBe('bearer-1');
    expect(mockApi.request).not.toHaveBeenCalled();
    expect(resetPushToken).not.toHaveBeenCalled();
  });

  it('goes ahead with force', async () => {
    await signedIn();
    pendingOutbox = 2;

    expect(await signOut({ force: true })).toBe('signed_out');
    expect(getSession().status).toBe('signedOut');
  });

  it('counts a failing outbox as nothing waiting', async () => {
    await signedIn();
    configureAuth({
      pendingOutboxCount: () => {
        throw new Error('db closed');
      },
    });

    expect(await signOut()).toBe('signed_out');
  });

  it('does nothing when nobody is signed in', async () => {
    expect(await signOut()).toBe('signed_out');
    expect(mockApi.request).not.toHaveBeenCalled();
  });
});

describe('a wipe that fails', () => {
  it('leaves the person signed in and rejects, and works on the next try', async () => {
    await signedIn();
    jest.spyOn(stored.token, 'clear').mockRejectedValueOnce(new Error('keychain'));

    await expect(signOut()).rejects.toThrow();

    expect(getSession()).toMatchObject({ status: 'signedIn', ending: false });
    expect(await getSessionToken()).toBe('bearer-1');

    await signOut();
    expect(getSession().status).toBe('signedOut');
    expect(await stored.token.get()).toBeNull();
  });
});

describe('endShift', () => {
  it('online: logs out on the server, wipes cache and secrets and calls the wipe hooks without keeping secrets', async () => {
    await setSharedMode(true);
    await signedIn({ shared_device: true, device_secret: null });
    await stored.deviceSecret.set('TEST0001', 'secret-1');
    await stored.lastStaffId.set('TEST0001');
    const hook = jest.fn();
    const off = registerWipeHook('test-cache', hook);

    await endShift();
    off();

    expect(sent()).toEqual(['DELETE /devices/dev-1 bearer-1', 'POST /auth/logout bearer-1']);
    expect(hook).toHaveBeenCalledWith({ keepDeviceSecrets: false });
    expect(await stored.token.get()).toBeNull();
    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
    expect(await stored.lastStaffId.get()).toBeNull();
    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'end_shift' });
  });

  it('offline: still wipes everything including the device secrets, and parks the session', async () => {
    await setSharedMode(true);
    await signedIn({ shared_device: true, device_secret: null });
    await stored.deviceSecret.set('TEST0001', 'secret-1');
    online = false;

    await endShift();

    expect(mockApi.request).not.toHaveBeenCalled();
    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
    expect(await stored.lastStaffId.get()).toBeNull();
    expect(await stored.token.get()).toBeNull();
    expect(await stored.pendingLogouts.get()).toEqual([expect.objectContaining({ token: 'bearer-1' })]);
    expect(resetPushToken).toHaveBeenCalledTimes(1);
  });

  it('wipes the secrets even on a phone that is not in shared mode, and never asks about the outbox', async () => {
    await signedIn();
    pendingOutbox = 3;

    expect(await endShift()).toBe('signed_out');
    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
  });

  it('two calls at the same time end the session once', async () => {
    await signedIn();

    await Promise.all([endShift(), signOut({ force: true })]);

    expect(sent()).toEqual(['DELETE /devices/dev-1 bearer-1', 'POST /auth/logout bearer-1']);
  });
});

describe('a /me answer that lands while the session is being ended', () => {
  /** Starts a refresh whose answer the test releases; returns the release function. */
  function pendingMe(answer: Record<string, unknown>) {
    let release: () => void = () => undefined;
    route('GET /me', () => new Promise((resolve) => (release = () => resolve(ok(meAnswer(answer))))));
    void refreshMe();
    return () => release();
  }

  async function ticks(count = 10) {
    for (let i = 0; i < count; i += 1) await new Promise((resolve) => setImmediate(resolve));
  }

  it('signOut on a personal phone: nothing of the session is written back after the wipe', async () => {
    await signedIn();
    const release = pendingMe({ capabilities: ['home.access', 'exit_pass.approve'] });
    const off = registerWipeHook('test-late-me', async () => {
      release();
      await ticks();
    });

    await signOut();
    await ticks();
    off();

    expect(await kv.get('auth.me')).toBeNull();
    expect(await kv.get('auth.session')).toBeNull();
    expect(getSession()).toMatchObject({ status: 'signedOut', me: null });
  });

  it('endShift on a shared phone: no session and no name of the previous person come back', async () => {
    await setSharedMode(true);
    await signedIn({ shared_device: true, device_secret: null });
    const release = pendingMe({ shared_device: true, user: { ...person, name: 'Test Person Renamed', email: null, executive_office: false } });
    const off = registerWipeHook('test-late-me', async () => {
      release();
      await ticks();
    });

    await endShift();
    await ticks();
    off();

    expect(await stored.lastUserName.get()).toBeNull();
    expect(await kv.get('auth.session')).toBeNull();
    expect(await kv.get('auth.activeAt')).toBeNull();
    expect(getSession()).toMatchObject({ status: 'signedOut', me: null });
  });

  it('the 403 refresh timer does not start a /me during an end', async () => {
    jest.useFakeTimers();
    const detach = attachAuthListeners();
    await signedIn();
    mockApi.get.mockClear();
    const error = new ApiError({ status: 403, code: 'forbidden', message: 'x' });
    apiEvents.emit('auth:forbidden', { code: 'forbidden', status: 403, message: 'x', reason: null, error });

    // A slow wipe step (files, the query cache) that outlasts the 1 s debounce.
    const off = registerWipeHook('test-slow-wipe', () => new Promise((resolve) => setTimeout(resolve, 1_500)));

    const out = signOut();
    await jest.advanceTimersByTimeAsync(2_000);
    await out;
    off();

    expect(mockApi.get).not.toHaveBeenCalled();
    detach();
  });
});

describe('a 401 (auth:expired)', () => {
  let detach: () => void;
  beforeEach(() => {
    detach = attachAuthListeners();
  });
  afterEach(() => detach());

  async function waitForSignedOut() {
    for (let i = 0; i < 50 && getSession().status !== 'signedOut'; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  it('signs out locally: no logout call, push token reset, user data wiped, reason recorded', async () => {
    await signedIn();
    await kv.set('draft.note', { text: 'private' });

    apiEvents.emit('auth:expired', expiredEvent('password_changed'));
    await waitForSignedOut();

    expect(mockApi.request).not.toHaveBeenCalled();
    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(await stored.token.get()).toBeNull();
    expect(await kv.get('draft.note')).toBeNull();
    expect(await stored.pendingLogouts.get()).toEqual([]);
    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-1'); // a personal phone keeps its PIN secret
    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'password_changed', me: null });
  });

  it.each(['unauthenticated', 'account_inactive', 'password_changed', 'token_idle'])('records the reason %s', async (code) => {
    await signedIn();

    apiEvents.emit('auth:expired', expiredEvent(code));
    await waitForSignedOut();

    expect(getSession().signOutReason).toBe(code);
  });

  it('wipes the device secrets too on a shared phone', async () => {
    await setSharedMode(true);
    await signedIn({ shared_device: true, device_secret: null });
    await stored.deviceSecret.set('TEST0001', 'secret-1');

    apiEvents.emit('auth:expired', expiredEvent('token_idle'));
    await waitForSignedOut();

    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
    expect(getSession().signOutReason).toBe('token_idle');
  });

  it('is ignored when nobody is signed in', async () => {
    apiEvents.emit('auth:expired', expiredEvent('unauthenticated'));
    await new Promise((resolve) => setImmediate(resolve));

    expect(resetPushToken).not.toHaveBeenCalled();
    expect(getSession().signOutReason).toBeNull();
  });

  it('is ignored while the session is already being ended on purpose', async () => {
    await signedIn();
    let finishLogout: () => void = () => undefined;
    route('POST /auth/logout', () => new Promise((resolve) => (finishLogout = () => resolve(ok()))));

    const out = signOut();
    for (let i = 0; i < 20 && sent().length < 2; i += 1) await new Promise((resolve) => setImmediate(resolve));
    apiEvents.emit('auth:expired', expiredEvent('unauthenticated'));
    finishLogout();
    await out;

    expect(getSession().signOutReason).toBe('user');
    expect(resetPushToken).toHaveBeenCalledTimes(1);
  });

  it('an unknown code still signs out', async () => {
    await signedIn();

    apiEvents.emit('auth:expired', expiredEvent('something_new'));
    await waitForSignedOut();

    expect(getSession().signOutReason).toBe('unauthenticated');
  });

  it('a wipe that fails leaves the person signed in so the next 401 tries again', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await signedIn();
    jest.spyOn(stored.token, 'clear').mockRejectedValueOnce(new Error('keychain'));

    apiEvents.emit('auth:expired', expiredEvent('token_idle'));
    for (let i = 0; i < 30; i += 1) await new Promise((resolve) => setImmediate(resolve));
    expect(getSession().status).toBe('signedIn');
    expect(warn).toHaveBeenCalled();

    apiEvents.emit('auth:expired', expiredEvent('token_idle'));
    await waitForSignedOut();
    expect(getSession().status).toBe('signedOut');
  });

  it('anything else that clears the user data also ends the in-memory session', async () => {
    await signedIn();
    const { wipeUserData } = jest.requireActual('@/lib/storage') as typeof import('@/lib/storage');

    await wipeUserData({ keepDeviceSecrets: true });

    expect(getSession().status).toBe('signedOut');
    expect(await getSessionToken()).toBeNull();
  });
});

describe('auth:forced and auth:forbidden', () => {
  let detach: () => void;
  beforeEach(() => {
    detach = attachAuthListeners();
  });
  afterEach(() => detach());

  const event = (code: string, status: number, reason: string | null = null): ApiEventPayload => {
    const error = new ApiError({ status, code, message: 'x', reason });
    return { code, status, message: 'x', reason, error };
  };

  it('moves to the forced screen', async () => {
    await signedIn();

    apiEvents.emit('auth:forced', event('first_login', 409));
    expect(getSession().status).toBe('forced:first_login');

    apiEvents.emit('auth:forced', event('new_pin', 409));
    expect(getSession().status).toBe('forced:new_pin');
  });

  it('ignores a forced event for a code it does not know, and one when nobody is signed in', async () => {
    apiEvents.emit('auth:forced', event('first_login', 409));
    expect(getSession().status).toBe('booting');

    await signedIn();
    apiEvents.emit('auth:forced', event('other', 409));
    expect(getSession().status).toBe('signedIn');
  });

  it('refreshes me once for a burst of 403 answers (debounced)', async () => {
    jest.useFakeTimers();
    await signedIn();
    mockApi.get.mockClear();
    route('GET /me', () => ok(meAnswer({ capabilities: ['home.access', 'exit_pass.approve'] })));

    apiEvents.emit('auth:forbidden', event('forbidden', 403));
    apiEvents.emit('auth:forbidden', event('forbidden', 403));
    apiEvents.emit('auth:forbidden', event('forbidden', 403));
    expect(mockApi.get).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1_100);

    expect(mockApi.get).toHaveBeenCalledTimes(1);
    expect(getSession().me?.capabilities).toContain('exit_pass.approve');
  });

  it('does not refresh me for a 403 that only asks for a recent sign-in', async () => {
    jest.useFakeTimers();
    await signedIn();
    mockApi.get.mockClear();

    apiEvents.emit('auth:forbidden', event('forbidden', 403, 'recent_auth_required'));
    await jest.advanceTimersByTimeAsync(2_000);

    expect(mockApi.get).not.toHaveBeenCalled();
  });

  it('ignores 403 answers when nobody is signed in', async () => {
    jest.useFakeTimers();

    apiEvents.emit('auth:forbidden', event('forbidden', 403));
    await jest.advanceTimersByTimeAsync(2_000);

    expect(mockApi.get).not.toHaveBeenCalled();
  });
});

describe('replayPendingLogouts', () => {
  const entry = (token: string, over: Record<string, unknown> = {}) => ({ token, deviceId: 'dev-1', userId: 3, endedAt: Date.now() - 60_000, ...over });

  it('sends POST /auth/logout with each ended session own bearer, silent, and drops the entry on success', async () => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    await stored.pendingLogouts.add(entry('bearer-B'));

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-A', 'POST /auth/logout bearer-B']);
    for (const call of mockApi.request.mock.calls as [string, string, Record<string, unknown>][]) {
      expect(call[2]).toMatchObject({ silent: true });
    }
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('never uses the current person token', async () => {
    await signedIn({ token: 'bearer-current' });
    await stored.pendingLogouts.add(entry('bearer-A'));

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-A']);
    expect(sent().join()).not.toContain('bearer-current');
    expect(getSession().status).toBe('signedIn');
  });

  it('drops an entry the server answers 401 for (it is gone already)', async () => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    route('POST /auth/logout', () => {
      throw apiError({ status: 401, code: 'unauthenticated', message: 'x' });
    });

    await replayPendingLogouts();

    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('keeps an entry after a network error and stops, so the rest are tried next time', async () => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    await stored.pendingLogouts.add(entry('bearer-B'));
    route('POST /auth/logout', () => {
      throw networkError();
    });

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-A']);
    expect((await stored.pendingLogouts.get()).map((item) => item.token)).toEqual(['bearer-A', 'bearer-B']);
  });

  it.each([
    ['a timeout', apiError({ status: 0, code: 'timeout', message: 'x' })],
    ['a 503', apiError({ status: 503, code: 'busy', message: 'x' })],
    ['a 429', apiError({ status: 429, code: 'rate_limited', message: 'x' })],
  ])('keeps an entry after %s', async (_name, failure) => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    route('POST /auth/logout', () => {
      throw failure;
    });

    await replayPendingLogouts();

    expect(await stored.pendingLogouts.get()).toHaveLength(1);
  });

  it.each([
    ['a JSON 404 (v1 routes switched off in a rollback)', 404, 'not_found'],
    ['a JSON 403', 403, 'forbidden'],
  ])('keeps the entries after %s and stops', async (_name, status, code) => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    await stored.pendingLogouts.add(entry('bearer-B'));
    route('POST /auth/logout', () => {
      throw apiError({ status, code, message: 'x' });
    });

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-A']);
    expect((await stored.pendingLogouts.get()).map((item) => item.token)).toEqual(['bearer-A', 'bearer-B']);
  });

  it('keeps an entry the portal refuses on its own (422) and goes on with the next', async () => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    await stored.pendingLogouts.add(entry('bearer-B'));
    route('POST /auth/logout', (options) => {
      if (options.token === 'bearer-A') throw apiError({ status: 422, code: 'validation_failed', message: 'x' });
      return ok();
    });

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-A', 'POST /auth/logout bearer-B']);
    expect((await stored.pendingLogouts.get()).map((item) => item.token)).toEqual(['bearer-A']);
  });

  it.each([200, 401, 403])('keeps the entries after an answer that is not from the portal (HTML, status %i) and stops', async (status) => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    await stored.pendingLogouts.add(entry('bearer-B'));
    route('POST /auth/logout', () => {
      throw notJson(status);
    });

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-A']);
    expect((await stored.pendingLogouts.get()).map((item) => item.token)).toEqual(['bearer-A', 'bearer-B']);
  });

  it('a new connection subscription that reports "online" again does not replay a second time', async () => {
    const detach = attachAuthListeners();
    onlineListeners.forEach((listener) => listener(true));
    await replayPendingLogouts();
    await stored.pendingLogouts.add(entry('bearer-A'));

    // The shell passes a new subscribe function (an inline config): NetInfo calls the new listener at once.
    configureAuth({
      subscribeOnline: (listener) => {
        listener(true);
        return () => undefined;
      },
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(mockApi.request).not.toHaveBeenCalled();
    detach();
  });

  it('drops entries older than 60 days without sending them, and keeps one just inside the limit', async () => {
    const now = Date.now();
    await stored.pendingLogouts.add(entry('bearer-old', { endedAt: now - PENDING_LOGOUT_MAX_AGE_MS - 1000 }));
    await stored.pendingLogouts.add(entry('bearer-new', { endedAt: now - PENDING_LOGOUT_MAX_AGE_MS + 60_000 }));
    route('POST /auth/logout', () => {
      throw networkError();
    });

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-new']);
    expect((await stored.pendingLogouts.get()).map((item) => item.token)).toEqual(['bearer-new']);
  });

  it('reads an ISO date, and drops an entry whose date cannot be read', async () => {
    await stored.pendingLogouts.add(entry('bearer-iso', { endedAt: new Date(Date.now() - 1000).toISOString() }));
    await stored.pendingLogouts.add(entry('bearer-junk', { endedAt: 'not a date' }));

    await replayPendingLogouts();

    expect(sent()).toEqual(['POST /auth/logout bearer-iso']);
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('does nothing while the phone is offline', async () => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    online = false;

    await replayPendingLogouts();

    expect(mockApi.request).not.toHaveBeenCalled();
    expect(await stored.pendingLogouts.get()).toHaveLength(1);
  });

  it('runs once for calls made at the same time', async () => {
    await stored.pendingLogouts.add(entry('bearer-A'));

    await Promise.all([replayPendingLogouts(), replayPendingLogouts()]);

    expect(sent()).toEqual(['POST /auth/logout bearer-A']);
  });

  it('runs when the connection comes back', async () => {
    const detach = attachAuthListeners();
    await stored.pendingLogouts.add(entry('bearer-A'));
    online = true;

    onlineListeners.forEach((listener) => listener(false));
    expect(mockApi.request).not.toHaveBeenCalled();
    onlineListeners.forEach((listener) => listener(true));
    for (let i = 0; i < 20 && (await stored.pendingLogouts.get()).length > 0; i += 1) await new Promise((resolve) => setImmediate(resolve));

    expect(sent()).toEqual(['POST /auth/logout bearer-A']);
    detach();
  });

  it('never rejects', async () => {
    await stored.pendingLogouts.add(entry('bearer-A'));
    route('POST /auth/logout', () => {
      throw new Error('anything');
    });

    await expect(replayPendingLogouts()).resolves.toBeUndefined();
    expect(await stored.pendingLogouts.get()).toHaveLength(1);
  });
});
