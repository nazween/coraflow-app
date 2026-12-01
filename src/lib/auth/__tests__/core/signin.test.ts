import { ApiError, api } from '@/lib/api';
import { kv, secure, stored } from '@/lib/storage';

import { resetSharedForTests, setSharedMode } from '../../shared';
import {
  acceptLogin,
  chooseNewPin,
  completeFirstLoginPassword,
  currentDeviceSecret,
  getPinProfile,
  getSession,
  getSessionToken,
  refreshMe,
  resetAuthForTests,
  session,
  signInWithPassword,
  signInWithPin,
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

// ---------------------------------------------------------------------------------------------------------
// A tiny fake server: one handler per "METHOD /path"
// ---------------------------------------------------------------------------------------------------------

type Handler = (body: unknown, options: Record<string, unknown>) => unknown;
const routes = new Map<string, Handler>();
const route = (key: string, handler: Handler) => routes.set(key, handler);

async function serve(method: string, path: string, body: unknown, options: Record<string, unknown> = {}) {
  const handler = routes.get(`${method} ${path}`);
  if (!handler) throw new Error(`no route for ${method} ${path}`);
  return handler(body, options);
}

const person = { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' };

function loginPayload(over: Partial<LoginPayload> = {}): LoginPayload {
  return { token: 'bearer-1', token_type: 'Bearer', forced: null, device_secret: 'secret-1', shared_device: false, user: person, ...over };
}

function meAnswer(over: Record<string, unknown> = {}) {
  return {
    user: { ...person, email: null, executive_office: false },
    forced: null,
    shared_device: false,
    signin: { pin: 'active', passkeys: null, google: null, apple: null, prompt: null },
    capabilities: ['home.access', 'exit_pass.create'],
    quick_actions: [],
    versions: { me: 1, settings: 1 },
    ...over,
  };
}

const ok = (data: unknown, meta: object = {}) => ({ data, meta });
const apiError = (init: ConstructorParameters<typeof ApiError>[0]) => new ApiError(init);

const calls = (method: 'get' | 'post' | 'request', path: string) =>
  (mockApi[method].mock.calls as unknown[][]).filter((call) => (method === 'request' ? call[1] === path : call[0] === path));

beforeEach(async () => {
  routes.clear();
  resetAuthForTests();
  resetSharedForTests();
  mockApi.get.mockReset().mockImplementation((path: string, options?: Record<string, unknown>) => serve('GET', path, undefined, options));
  mockApi.post.mockReset().mockImplementation((path: string, body: unknown, options?: Record<string, unknown>) => serve('POST', path, body, options));
  mockApi.request
    .mockReset()
    .mockImplementation((method: string, path: string, options: Record<string, unknown> = {}) => serve(method, path, options.body, options));
  route('GET /me', () => ok(meAnswer()));
  route('POST /auth/login', () => ok(loginPayload()));
  await kv.set('deviceId', 'dev-1');
});

afterEach(() => {
  jest.useRealTimers();
});

describe('signInWithPassword', () => {
  it('posts the staff id, password and device, keeps the token and the device secret, and signs in', async () => {
    const result = await signInWithPassword({ staffId: ' TEST0001 ', password: 'pw' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/login', {
      user_id: 'TEST0001',
      password: 'pw',
      device: { id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0', shared: false },
    });
    expect(result).toMatchObject({ forced: null, sharedDevice: false, method: 'password', user: { staff_id: 'TEST0001' } });
    expect(await stored.token.get()).toBe('bearer-1');
    expect(await getSessionToken()).toBe('bearer-1');
    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-1');
    expect(await stored.lastStaffId.get()).toBe('TEST0001');
    expect(await stored.lastUserName.get()).toBe('Test Person');
    expect(getSession()).toMatchObject({ status: 'signedIn', method: 'password', userId: 7 });
    expect(getSession().me?.capabilities).toEqual(['exit_pass.create', 'home.access']);
  });

  it('sends the device secret this phone already holds, so the server replaces its trust row', async () => {
    await stored.deviceSecret.set('TEST0001', 'held-secret');

    await signInWithPassword({ staffId: 'test0001', password: 'pw' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/login', expect.objectContaining({ device_secret: 'held-secret' }));
    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-1'); // the rotated one replaces it
  });

  it('keeps the held secret when the answer carries none', async () => {
    await stored.deviceSecret.set('TEST0001', 'held-secret');
    route('POST /auth/login', () => ok(loginPayload({ device_secret: null })));

    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    expect(await stored.deviceSecret.get('TEST0001')).toBe('held-secret');
  });

  it('sends no device_secret when the phone holds none', async () => {
    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    const body = mockApi.post.mock.calls[0][1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('device_secret');
  });

  it('tells the server the phone is shared when the person switched it to shared mode', async () => {
    await setSharedMode(true);

    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/login', expect.objectContaining({ device: expect.objectContaining({ shared: true }) }));
    expect(getSession().shared).toBe(true);
  });

  it('moves to forced:first_login and forced:new_pin as the server says', async () => {
    route('POST /auth/login', () => ok(loginPayload({ forced: 'first_login' })));
    route('GET /me', () => ok(meAnswer({ forced: 'first_login' })));
    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });
    expect(getSession().status).toBe('forced:first_login');

    resetAuthForTests();
    await secure.delete('token');
    route('POST /auth/login', () => ok(loginPayload({ forced: 'new_pin' })));
    route('GET /me', () => ok(meAnswer({ forced: 'new_pin' })));
    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });
    expect(getSession().status).toBe('forced:new_pin');
  });

  it('a failed sign-in changes nothing and passes the error on', async () => {
    const wrong = apiError({ status: 422, code: 'validation_failed', message: 'The provided credentials are incorrect.', fields: { user_id: ['The provided credentials are incorrect.'] } });
    route('POST /auth/login', () => {
      throw wrong;
    });

    await expect(signInWithPassword({ staffId: 'TEST0001', password: 'bad' })).rejects.toBe(wrong);

    expect(getSession().status).toBe('booting');
    expect(await stored.token.get()).toBeNull();
    expect(await stored.lastStaffId.get()).toBeNull();
  });

  it('passes a lock-out (429 with retryAfter) on as it is', async () => {
    const locked = apiError({ status: 429, code: 'rate_limited', message: 'Try again later.', retryAfter: 120 });
    route('POST /auth/login', () => {
      throw locked;
    });

    await expect(signInWithPassword({ staffId: 'TEST0001', password: 'bad' })).rejects.toMatchObject({ status: 429, retryAfter: 120 });
  });

  it('sends parked logouts first, each with its own bearer, before the sign-in call', async () => {
    await stored.pendingLogouts.add({ token: 'old-bearer', deviceId: 'dev-1', userId: 3, endedAt: Date.now() - 1000 });
    const order: string[] = [];
    route('POST /auth/logout', (_body, options) => {
      order.push(`logout:${String(options.token)}`);
      return ok(null);
    });
    route('POST /auth/login', () => {
      order.push('login');
      return ok(loginPayload());
    });

    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    expect(order).toEqual(['logout:old-bearer', 'login']);
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('still signs in when sending a parked logout fails', async () => {
    await stored.pendingLogouts.add({ token: 'old-bearer', deviceId: 'dev-1', userId: 3, endedAt: Date.now() - 1000 });
    route('POST /auth/logout', () => {
      throw apiError({ status: 0, code: 'network', message: 'offline' });
    });

    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    expect(getSession().status).toBe('signedIn');
    expect(await stored.pendingLogouts.get()).toHaveLength(1);
  });
});

describe('me after a sign-in', () => {
  it('is kept in the key-value store on a personal phone, so the app can open offline', async () => {
    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    expect(await kv.get('auth.me')).toMatchObject({ capabilities: ['exit_pass.create', 'home.access'] });
    expect(await kv.get('auth.session')).toEqual({ userId: 7, shared: false });
  });

  it('keeps no e-mail address in the copy on disk', async () => {
    route('GET /me', () => ok(meAnswer({ user: { ...person, email: 'someone@example.test', executive_office: false } })));

    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    expect(getSession().me?.user.email).toBe('someone@example.test');
    expect(JSON.stringify(await kv.get('auth.me'))).not.toContain('example.test');
  });

  it('is not written to disk on a shared phone (a shared token, or a phone switched to shared)', async () => {
    route('POST /auth/login', () => ok(loginPayload({ shared_device: true, device_secret: null })));
    route('GET /me', () => ok(meAnswer({ shared_device: true })));
    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });
    expect(await kv.get('auth.me')).toBeNull();
    expect(await kv.get('auth.session')).toEqual({ userId: 7, shared: true });
    expect(getSession().shared).toBe(true);

    resetAuthForTests();
    resetSharedForTests();
    await stored.token.clear();
    route('POST /auth/login', () => ok(loginPayload()));
    route('GET /me', () => ok(meAnswer()));
    await setSharedMode(true);
    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });
    expect(await kv.get('auth.me')).toBeNull();
  });

  it('a slow /me does not hold the sign-in: the person is in without capabilities, and they arrive later', async () => {
    jest.useFakeTimers();
    let answer: (value: unknown) => void = () => undefined;
    route('GET /me', () => new Promise((resolve) => (answer = resolve)));

    const signing = signInWithPassword({ staffId: 'TEST0001', password: 'pw' });
    await jest.advanceTimersByTimeAsync(3_100);
    await signing;

    expect(getSession().status).toBe('signedIn');
    expect(getSession().me).toBeNull();

    route('GET /me', () => ok(meAnswer()));
    answer(ok(meAnswer())); // the first request finally answers, but a newer refresh was already started
    await jest.advanceTimersByTimeAsync(10);
    await refreshMe();

    expect(getSession().me?.capabilities).toContain('home.access');
  });

  it('a failing /me still signs the person in', async () => {
    route('GET /me', () => {
      throw apiError({ status: 0, code: 'network', message: 'offline' });
    });

    const result = await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });

    expect(result.forced).toBeNull();
    expect(getSession()).toMatchObject({ status: 'signedIn', me: null });
  });
});

describe('signInWithPin', () => {
  beforeEach(async () => {
    await stored.deviceSecret.set('TEST0001', 'held-secret');
    await stored.lastStaffId.set('TEST0001');
    route('POST /auth/pin', () => ok(loginPayload({ device_secret: null })));
  });

  it('posts the PIN with this phone secret and the device, and signs in', async () => {
    const result = await signInWithPin({ staffId: 'TEST0001', pin: '482916' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/pin', {
      user_id: 'TEST0001',
      pin: '482916',
      device_secret: 'held-secret',
      device: expect.objectContaining({ id: 'dev-1', shared: false }),
    });
    expect(result.method).toBe('pin');
    expect(getSession()).toMatchObject({ status: 'signedIn', method: 'pin' });
    expect(await stored.deviceSecret.get('TEST0001')).toBe('held-secret');
  });

  it('is refused on the phone, without a request, when it holds no secret', async () => {
    await stored.deviceSecret.clear('TEST0001');

    await expect(signInWithPin({ staffId: 'TEST0001', pin: '482916' })).rejects.toMatchObject({ status: 422, reason: 'pin_unavailable' });
    expect(calls('post', '/auth/pin')).toHaveLength(0);
  });

  it('is refused, without a request, on a shared phone', async () => {
    await setSharedMode(true);

    await expect(signInWithPin({ staffId: 'TEST0001', pin: '482916' })).rejects.toMatchObject({ reason: 'pin_unavailable' });
    expect(calls('post', '/auth/pin')).toHaveLength(0);
  });

  it('passes a wrong PIN on with the tries that are left', async () => {
    const wrong = apiError({ status: 422, code: 'validation_failed', message: 'Wrong PIN.', fields: { pin: ['Wrong PIN.'] }, extra: { tries_left: 3 } });
    route('POST /auth/pin', () => {
      throw wrong;
    });

    await expect(signInWithPin({ staffId: 'TEST0001', pin: '000000' })).rejects.toMatchObject({ extra: { tries_left: 3 } });
    expect(getSession().status).toBe('booting');
  });

  it('passes a locked PIN on', async () => {
    route('POST /auth/pin', () => {
      throw apiError({ status: 409, code: 'conflict', message: 'Your PIN is locked.', reason: 'pin_locked' });
    });

    await expect(signInWithPin({ staffId: 'TEST0001', pin: '482916' })).rejects.toMatchObject({ reason: 'pin_locked' });
  });
});

describe('acceptLogin', () => {
  it('is what the other sign-in methods call: token, secret, last person, state and method', async () => {
    const result = await session.acceptLogin(loginPayload({ device_secret: 'secret-9' }), 'google');

    expect(result.method).toBe('google');
    expect(await stored.token.get()).toBe('bearer-1');
    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-9');
    expect(await stored.lastUserName.get()).toBe('Test Person');
    expect(getSession()).toMatchObject({ status: 'signedIn', method: 'google' });
  });

  it('refuses an answer without a token', async () => {
    await expect(acceptLogin({ ...loginPayload(), token: '' }, 'apple')).rejects.toMatchObject({ code: 'server_error' });
    expect(getSession().status).toBe('booting');
  });

  it('parks and wipes a session that is still open before the next person starts', async () => {
    await acceptLogin(loginPayload({ token: 'bearer-A' }), 'password');
    await kv.set('draft.note', { text: 'private' });
    route('GET /me', () => ok(meAnswer({ user: { ...person, id: 8, staff_id: 'TEST0002', name: 'Other Person', email: null, executive_office: false } })));

    await acceptLogin(loginPayload({ token: 'bearer-B', user: { ...person, id: 8, staff_id: 'TEST0002', name: 'Other Person' } }), 'pin');

    expect(await stored.token.get()).toBe('bearer-B');
    expect(await kv.get('draft.note')).toBeNull();
    expect(await stored.pendingLogouts.get()).toEqual([expect.objectContaining({ token: 'bearer-A', userId: 7 })]);
    expect(getSession()).toMatchObject({ status: 'signedIn', userId: 8 });
  });

  it('logs the new token out again when it cannot be kept', async () => {
    jest.spyOn(stored.token, 'set').mockRejectedValueOnce(new Error('keychain refused'));
    route('POST /auth/logout', () => ok(null));

    await expect(acceptLogin(loginPayload(), 'password')).rejects.toThrow('keychain refused');

    expect(calls('request', '/auth/logout')).toHaveLength(1);
    expect(getSession().status).toBe('booting');
    jest.restoreAllMocks();
  });

  it('still signs in when the device secret cannot be kept', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(stored.deviceSecret, 'set').mockRejectedValueOnce(new Error('full'));

    await acceptLogin(loginPayload(), 'password');

    expect(getSession().status).toBe('signedIn');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('device secret'));
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-1');
    jest.restoreAllMocks();
  });
});

describe('the PIN screen helpers', () => {
  it('currentDeviceSecret reads the secret of a staff id, case-insensitively', async () => {
    await stored.deviceSecret.set('TEST0001', 's-1');

    expect(await currentDeviceSecret('test0001')).toBe('s-1');
    expect(await currentDeviceSecret('TEST0002')).toBeNull();
  });

  it('currentDeviceSecret with no argument reads the secret of the last person', async () => {
    await stored.deviceSecret.set('TEST0001', 's-1');
    expect(await currentDeviceSecret()).toBeNull();

    await stored.lastStaffId.set('TEST0001');
    expect(await currentDeviceSecret()).toBe('s-1');
  });

  it('currentDeviceSecret gives null for an id the store refuses', async () => {
    expect(await currentDeviceSecret('not valid!')).toBeNull();
  });

  it('getPinProfile shows the last person only when this phone holds their PIN secret and is not shared', async () => {
    expect(await getPinProfile()).toBeNull();

    await stored.lastStaffId.set('TEST0001');
    await stored.lastUserName.set('Test Person');
    expect(await getPinProfile()).toBeNull();

    await stored.deviceSecret.set('TEST0001', 's-1');
    expect(await getPinProfile()).toEqual({ staffId: 'TEST0001', name: 'Test Person' });

    await setSharedMode(true);
    expect(await getPinProfile()).toBeNull();
  });
});

describe('the forced flows', () => {
  async function signInForced(forced: 'first_login' | 'new_pin') {
    route('POST /auth/login', () => ok(loginPayload({ forced, device_secret: null })));
    route('GET /me', () => ok(meAnswer({ forced })));
    await signInWithPassword({ staffId: 'TEST0001', password: 'old-pw' });
  }

  it('completeFirstLoginPassword posts the three fields and moves on to the PIN step', async () => {
    await signInForced('first_login');
    route('POST /auth/first-login/password', () => ok({ forced: 'new_pin' }));
    route('GET /me', () => ok(meAnswer({ forced: 'new_pin' })));

    const forced = await completeFirstLoginPassword({ currentPassword: 'old-pw', password: 'new-pw-1', passwordConfirmation: 'new-pw-1' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/first-login/password', {
      current_password: 'old-pw',
      password: 'new-pw-1',
      password_confirmation: 'new-pw-1',
    });
    expect(forced).toBe('new_pin');
    expect(getSession().status).toBe('forced:new_pin');
  });

  it('completeFirstLoginPassword lands on signedIn when nothing else is pending', async () => {
    await signInForced('first_login');
    route('POST /auth/first-login/password', () => ok({ forced: null }));
    route('GET /me', () => ok(meAnswer()));

    expect(await completeFirstLoginPassword({ currentPassword: 'old-pw', password: 'new-pw-1', passwordConfirmation: 'new-pw-1' })).toBeNull();
    expect(getSession().status).toBe('signedIn');
  });

  it('a wrong current password stays on the forced screen with the field error', async () => {
    await signInForced('first_login');
    route('POST /auth/first-login/password', () => {
      throw apiError({ status: 422, code: 'validation_failed', message: 'x', fields: { current_password: ['Current password is incorrect.'] } });
    });

    await expect(completeFirstLoginPassword({ currentPassword: 'bad', password: 'new-pw-1', passwordConfirmation: 'new-pw-1' })).rejects.toMatchObject({
      fields: { current_password: ['Current password is incorrect.'] },
    });
    expect(getSession().status).toBe('forced:first_login');
  });

  it('an answer that says "not required" (an earlier try went through) re-reads /me and follows it', async () => {
    await signInForced('first_login');
    route('POST /auth/first-login/password', () => {
      throw apiError({ status: 409, code: 'conflict', message: 'x', reason: 'first_login_not_required' });
    });
    route('GET /me', () => ok(meAnswer()));

    expect(await completeFirstLoginPassword({ currentPassword: 'a', password: 'b', passwordConfirmation: 'b' })).toBeNull();
    expect(getSession().status).toBe('signedIn');
  });

  it('chooseNewPin sends this phone secret, keeps the new secret under the staff id and signs in fully', async () => {
    await stored.deviceSecret.set('TEST0001', 'held-secret');
    await signInForced('new_pin');
    route('POST /auth/pin/new', () => ok({ forced: null, device_secret: 'secret-2' }));
    route('GET /me', () => ok(meAnswer()));

    const forced = await chooseNewPin({ pin: '482916', pinConfirmation: '482916' });

    expect(mockApi.post).toHaveBeenCalledWith('/auth/pin/new', { pin: '482916', pin_confirmation: '482916', device_secret: 'held-secret' });
    expect(forced).toBeNull();
    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-2');
    expect(getSession().status).toBe('signedIn');
  });

  it('chooseNewPin sends the password when the server asked for it (recent_auth_required)', async () => {
    await signInForced('new_pin');
    route('POST /auth/pin/new', () => {
      throw apiError({ status: 403, code: 'forbidden', message: 'Type your password again.', reason: 'recent_auth_required' });
    });

    await expect(chooseNewPin({ pin: '482916', pinConfirmation: '482916' })).rejects.toMatchObject({ reason: 'recent_auth_required' });
    expect(getSession().status).toBe('forced:new_pin');

    route('POST /auth/pin/new', () => ok({ forced: null, device_secret: 'secret-2' }));
    await chooseNewPin({ pin: '482916', pinConfirmation: '482916', currentPassword: 'pw' });

    expect(mockApi.post).toHaveBeenLastCalledWith('/auth/pin/new', expect.objectContaining({ current_password: 'pw' }));
  });

  it('chooseNewPin passes a PIN that breaks the rules on, with the field message', async () => {
    await signInForced('new_pin');
    route('POST /auth/pin/new', () => {
      throw apiError({ status: 422, code: 'validation_failed', message: 'x', fields: { pin: ['Pick a PIN that is harder to guess.'] } });
    });

    await expect(chooseNewPin({ pin: '111111', pinConfirmation: '111111' })).rejects.toMatchObject({ fields: { pin: ['Pick a PIN that is harder to guess.'] } });
  });

  it('a replayed pin/new answer (no data, refetch) counts as success without a secret: me is re-read', async () => {
    await stored.deviceSecret.set('TEST0001', 'held-secret');
    await signInForced('new_pin');
    route('POST /auth/pin/new', () => ok(null, { replayed: true, refetch: true }));
    route('GET /me', () => ok(meAnswer()));

    const forced = await chooseNewPin({ pin: '482916', pinConfirmation: '482916' });

    expect(forced).toBeNull();
    expect(getSession().status).toBe('signedIn');
    expect(await stored.deviceSecret.get('TEST0001')).toBe('held-secret'); // no new secret; the next password sign-in brings one
  });

  it('"pin not required" re-reads /me instead of failing', async () => {
    await signInForced('new_pin');
    route('POST /auth/pin/new', () => {
      throw apiError({ status: 409, code: 'conflict', message: 'x', reason: 'pin_not_required' });
    });
    route('GET /me', () => ok(meAnswer()));

    expect(await chooseNewPin({ pin: '482916', pinConfirmation: '482916' })).toBeNull();
    expect(getSession().status).toBe('signedIn');
  });
});

describe('refreshMe', () => {
  beforeEach(async () => {
    await signInWithPassword({ staffId: 'TEST0001', password: 'pw' });
    mockApi.get.mockClear();
  });

  it('replaces me and the capabilities, and the cached copy', async () => {
    route('GET /me', () => ok(meAnswer({ capabilities: ['exit_pass.approve'] })));

    const me = await refreshMe();

    expect(me?.capabilities).toEqual(['exit_pass.approve']);
    expect(getSession().me?.capabilities).toEqual(['exit_pass.approve']);
    await new Promise((resolve) => setImmediate(resolve));
    expect(await kv.get('auth.me')).toMatchObject({ capabilities: ['exit_pass.approve'] });
  });

  it('moves to a forced screen when me says one is pending', async () => {
    route('GET /me', () => ok(meAnswer({ forced: 'new_pin' })));

    await refreshMe();

    expect(getSession().status).toBe('forced:new_pin');
  });

  it('calls made at the same time share one request', async () => {
    let answer: (value: unknown) => void = () => undefined;
    route('GET /me', () => new Promise((resolve) => (answer = resolve)));

    const first = refreshMe();
    const second = refreshMe();
    await Promise.resolve();
    answer(ok(meAnswer()));

    expect(await first).toBe(await second);
    expect(calls('get', '/me')).toHaveLength(1);
  });

  it('keeps the old me and resolves null when the call fails', async () => {
    const before = getSession().me;
    route('GET /me', () => {
      throw apiError({ status: 0, code: 'network', message: 'offline' });
    });

    expect(await refreshMe()).toBeNull();
    expect(getSession().me).toBe(before);
  });

  it('takes the shared flag from me', async () => {
    route('GET /me', () => ok(meAnswer({ shared_device: true })));

    await refreshMe();

    expect(getSession().shared).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));
    expect(await kv.get('auth.me')).toBeNull();
  });

  it('does nothing when nobody is signed in', async () => {
    resetAuthForTests();
    await stored.token.clear();

    expect(await refreshMe()).toBeNull();
    expect(calls('get', '/me')).toHaveLength(0);
  });

  it('drops an answer that arrives after the session ended', async () => {
    let answer: (value: unknown) => void = () => undefined;
    route('GET /me', () => new Promise((resolve) => (answer = resolve)));
    route('POST /auth/logout', () => ok(null));
    route('DELETE /devices/dev-1', () => ok(null));

    const pending = refreshMe();
    await Promise.resolve();
    await session.signOut({ force: true });
    answer(ok(meAnswer({ capabilities: ['exit_pass.approve'] })));

    expect(await pending).toBeNull();
    expect(getSession().status).toBe('signedOut');
    expect(getSession().me).toBeNull();
    expect(await kv.get('auth.me')).toBeNull();
  });
});
