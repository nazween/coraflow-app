import * as LocalAuthentication from 'expo-local-authentication';

import { ApiError, api } from '@/lib/api';
import { kv, stored } from '@/lib/storage';

import { parseMe } from '../../api';
import { resetSharedForTests, setSharedMode } from '../../shared';
import {
  acceptLogin,
  bootSession,
  configureAuth,
  getSession,
  getSessionToken,
  handleAppState,
  lockApp,
  refreshMe,
  resetAuthForTests,
  signOut,
  unlockApp,
  useSessionStore,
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
const authenticate = LocalAuthentication.authenticateAsync as jest.Mock;

const HOUR = 3_600_000;
const person = { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' };
const ok = (data: unknown = null) => ({ data, meta: {} });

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

function loginPayload(over: Partial<LoginPayload> = {}): LoginPayload {
  return { token: 'bearer-1', token_type: 'Bearer', forced: null, device_secret: 'secret-1', shared_device: false, user: person, ...over };
}

let clock = 1_800_000_000_000;
let meHandler: () => unknown;
const resetPushToken = jest.fn();

/** What a session leaves on a phone, written without signing in (the next launch finds it). */
async function leaveSession(over: { token?: string; meta?: unknown; installed?: boolean; deviceId?: boolean } = {}) {
  await stored.token.set(over.token ?? 'bearer-1');
  if (over.installed !== false) await kv.set('device.installed', true);
  if (over.deviceId !== false) await kv.set('deviceId', 'dev-1');
  if (over.meta !== undefined) await kv.set('auth.session', over.meta);
}

const settled = async () => {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

beforeEach(async () => {
  clock = 1_800_000_000_000;
  resetAuthForTests();
  resetSharedForTests();
  resetPushToken.mockReset();
  meHandler = () => ok(meAnswer());
  authenticate.mockReset();
  authenticate.mockResolvedValue({ success: true });
  mockApi.get.mockReset().mockImplementation(async (path: string) => {
    if (path === '/me') return meHandler();
    throw new Error(`no route for GET ${path}`);
  });
  mockApi.post.mockReset().mockRejectedValue(new Error('unexpected post'));
  mockApi.request.mockReset().mockResolvedValue(ok());
  configureAuth({ resetPushToken, now: () => clock });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('bootSession: who is signed in', () => {
  it('goes to signedOut when there is no token, and records this install', async () => {
    await bootSession();

    expect(getSession().status).toBe('signedOut');
    expect(await kv.get('device.installed')).toBe(true);
    expect(await getSessionToken()).toBeNull();
    expect(mockApi.get).not.toHaveBeenCalled();
  });

  it('opens a stored session from the cached me, and refreshes it in the background', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });
    // The cached copy is the parsed shape, as the app writes it.
    await kv.set('auth.me', parseMe(meAnswer({ capabilities: ['old.cap'] })));
    let answer: (value: unknown) => void = () => undefined;
    meHandler = () => new Promise((resolve) => (answer = resolve));

    await bootSession();

    expect(getSession()).toMatchObject({ status: 'signedIn', userId: 7 });
    expect(getSession().me?.capabilities).toEqual(['old.cap']); // usable offline at once
    expect(await getSessionToken()).toBe('bearer-1');

    answer(ok(meAnswer({ capabilities: ['new.cap'] })));
    await settled();
    expect(getSession().me?.capabilities).toEqual(['new.cap']);
  });

  it('opens offline from the cached me when the refresh fails', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });
    await kv.set('auth.me', parseMe(meAnswer()));
    meHandler = () => {
      throw new ApiError({ status: 0, code: 'network', message: 'offline' });
    };

    await bootSession();
    await settled();

    expect(getSession()).toMatchObject({ status: 'signedIn' });
    expect(getSession().me?.capabilities).toEqual(['home.access']);
  });

  it('opens with no me when none is cached, then fills it in', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });

    await bootSession();
    expect(getSession()).toMatchObject({ status: 'signedIn', me: null, userId: 7 });
    await settled();

    expect(getSession().me?.user.staff_id).toBe('TEST0001');
  });

  it('goes to the forced screen the cached me asks for', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });
    await kv.set('auth.me', parseMe(meAnswer({ forced: 'first_login' })));
    meHandler = () => ok(meAnswer({ forced: 'first_login' }));

    await bootSession();

    expect(getSession().status).toBe('forced:first_login');
  });

  it('ignores a cached me that belongs to another user id', async () => {
    await leaveSession({ meta: { userId: 99, shared: false } });
    await kv.set('auth.me', parseMe(meAnswer({ capabilities: ['someone.elses'] })));
    meHandler = () => new Promise(() => undefined);

    await bootSession();

    expect(getSession().me).toBeNull();
  });

  it('ignores a cached me that cannot be read', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });
    await kv.set('auth.me', { nonsense: true });
    meHandler = () => new Promise(() => undefined);

    await bootSession();

    expect(getSession()).toMatchObject({ status: 'signedIn', me: null });
  });

  it('never uses a cached me on a shared phone, and removes it', async () => {
    await stored.sharedMode.set(true);
    await leaveSession({ meta: { userId: 7, shared: false } });
    await kv.set('auth.me', parseMe(meAnswer()));
    meHandler = () => new Promise(() => undefined);

    await bootSession();
    await settled();

    expect(getSession()).toMatchObject({ status: 'signedIn', shared: true, me: null });
    expect(await kv.get('auth.me')).toBeNull();
  });

  it('knows a session is shared from what it left behind (the security account)', async () => {
    await leaveSession({ meta: { userId: 7, shared: true } });
    meHandler = () => new Promise(() => undefined);

    await bootSession();

    expect(getSession().shared).toBe(true);
  });

  it('is safe to call twice: the second call joins the first', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });

    await Promise.all([bootSession(), bootSession()]);
    await settled();

    expect(mockApi.get).toHaveBeenCalledTimes(1);
  });

  it('lands on the sign-in screen when the secure store cannot be read', async () => {
    jest.spyOn(stored.token, 'get').mockRejectedValue(new Error('keychain'));

    await bootSession();

    expect(getSession().status).toBe('signedOut');
  });

  it('a secure store that could not be read at launch is read again when the app comes to the foreground', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });
    jest.spyOn(stored.token, 'get').mockRejectedValueOnce(new Error('keychain locked'));

    await bootSession();
    expect(getSession().status).toBe('signedOut');
    expect(await getSessionToken()).toBeNull();

    await handleAppState('active');
    await settled();

    expect(getSession()).toMatchObject({ status: 'signedIn', userId: 7 });
    expect(await getSessionToken()).toBe('bearer-1');
  });

  it('a second bootSession() after an unreadable launch reads the store again', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });
    jest.spyOn(stored.token, 'get').mockRejectedValueOnce(new Error('keychain locked'));

    await bootSession();
    expect(getSession().status).toBe('signedOut');

    await bootSession();
    expect(getSession().status).toBe('signedIn');
  });

  it('a read error is not cached as "nobody"', async () => {
    await leaveSession();
    jest.spyOn(stored.token, 'get').mockRejectedValueOnce(new Error('keychain locked'));

    expect(await getSessionToken()).toBeNull();
    expect(await getSessionToken()).toBe('bearer-1');
  });

  it('does not open the stored session again when someone signed in meanwhile', async () => {
    await leaveSession({ token: 'bearer-old', meta: { userId: 7, shared: false } });
    jest.spyOn(stored.token, 'get').mockRejectedValueOnce(new Error('keychain locked'));
    await bootSession();
    await acceptLogin(loginPayload({ token: 'bearer-new' }), 'password');

    await handleAppState('active');

    expect(getSession()).toMatchObject({ status: 'signedIn', method: 'password' });
    expect(await getSessionToken()).toBe('bearer-new');
  });

  it('sends parked logouts at launch', async () => {
    await stored.pendingLogouts.add({ token: 'bearer-old', deviceId: 'dev-1', userId: 3, endedAt: clock - 1000 });

    await bootSession();
    await settled();

    expect(mockApi.request).toHaveBeenCalledWith('POST', '/auth/logout', expect.objectContaining({ token: 'bearer-old', silent: true }));
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });
});

describe('bootSession: a session left in the Keychain by an earlier install', () => {
  it('a token with no trace of this install is parked and wiped, and the PIN secret stays', async () => {
    await stored.token.set('bearer-leftover');
    await stored.deviceSecret.set('TEST0001', 'secret-1');
    await stored.lastStaffId.set('TEST0001');

    await bootSession();

    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'reinstall' });
    expect(await stored.token.get()).toBeNull();
    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-1');
    expect(await kv.get('device.installed')).toBe(true);
    expect(mockApi.request).toHaveBeenCalledWith('POST', '/auth/logout', expect.objectContaining({ token: 'bearer-leftover' }));
  });

  it('the marker alone decides: a device id that an early request created does not save a leftover token', async () => {
    await leaveSession({ installed: false, meta: { userId: 7, shared: false } });

    await bootSession();

    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'reinstall' });
    expect(await stored.token.get()).toBeNull();
    expect(await kv.get('device.installed')).toBe(true);
  });

  it('on a phone in shared mode the leftover is wiped with the device secrets', async () => {
    await stored.sharedMode.set(true);
    await stored.token.set('bearer-leftover');
    await stored.deviceSecret.set('TEST0001', 'secret-1');

    await bootSession();

    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'reinstall' });
    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
  });

  it('keeps the token when the wipe fails, so nobody is signed out by a half step', async () => {
    jest.spyOn(stored.token, 'clear').mockRejectedValue(new Error('keychain'));
    await stored.token.set('bearer-leftover');

    await bootSession();

    expect(getSession().status).toBe('signedIn');
  });
});

describe('the lock', () => {
  it('a cold start on a personal phone with the lock on starts locked, and unlocks with a successful prompt', async () => {
    await stored.biometricEnabled.set(true);
    await leaveSession({ meta: { userId: 7, shared: false } });

    await bootSession();
    expect(getSession().status).toBe('locked');

    const result = await unlockApp();
    expect(result.status).toBe('success');
    expect(getSession().status).toBe('signedIn');
  });

  it('a failed prompt keeps the lock, and the third failure offers the PIN or password path', async () => {
    await stored.biometricEnabled.set(true);
    await leaveSession({ meta: { userId: 7, shared: false } });
    await bootSession();
    authenticate.mockResolvedValue({ success: false, error: 'authentication_failed' });

    const first = await unlockApp();
    const second = await unlockApp();
    const third = await unlockApp();

    expect([first, second, third].map((r) => r.offerFallback)).toEqual([false, false, true]);
    expect(getSession().status).toBe('locked');
  });

  it('the way out of the lock is a normal sign-out, which keeps the PIN secret', async () => {
    await stored.biometricEnabled.set(true);
    await stored.deviceSecret.set('TEST0001', 'secret-1');
    await leaveSession({ meta: { userId: 7, shared: false } });
    await bootSession();
    expect(getSession().status).toBe('locked');

    await signOut({ force: true, reason: 'lock' });

    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'lock' });
    expect(await stored.deviceSecret.get('TEST0001')).toBe('secret-1');
  });

  it('does not lock on a cold start when the lock is off', async () => {
    await leaveSession({ meta: { userId: 7, shared: false } });

    await bootSession();

    expect(getSession().status).toBe('signedIn');
  });

  it('never locks a shared account, even with the lock on', async () => {
    await stored.biometricEnabled.set(true);
    await leaveSession({ meta: { userId: 7, shared: true } });

    await bootSession();

    expect(getSession().status).toBe('signedIn');
  });

  it('never locks a phone switched to shared mode', async () => {
    await stored.biometricEnabled.set(true);
    await stored.sharedMode.set(true);
    await leaveSession({ meta: { userId: 7, shared: false } });

    await bootSession();
    lockApp();

    expect(getSession().status).toBe('signedIn');
  });

  describe('after the app was in the background', () => {
    beforeEach(async () => {
      await stored.biometricEnabled.set(true);
      await acceptLogin(loginPayload(), 'password');
    });

    it('does not lock after 59 seconds away', async () => {
      await handleAppState('background');
      clock += 59_000;
      await handleAppState('active');

      expect(getSession().status).toBe('signedIn');
    });

    it('locks after 60 seconds away', async () => {
      await handleAppState('background');
      clock += 60_000;
      await handleAppState('active');

      expect(getSession().status).toBe('locked');
    });

    it('does not lock when the app only passed through "inactive" (the app switcher, a system sheet)', async () => {
      await handleAppState('inactive');
      clock += 10 * 60_000;
      await handleAppState('active');

      expect(getSession().status).toBe('signedIn');
    });

    it('does not lock when the lock is off', async () => {
      await stored.biometricEnabled.set(false);
      await handleAppState('background');
      clock += HOUR;
      await handleAppState('active');

      expect(getSession().status).toBe('signedIn');
    });

    it('locks a forced screen too, and unlocking lands back on it', async () => {
      meHandler = () => ok(meAnswer({ forced: 'new_pin' }));
      await refreshMe();
      expect(getSession().status).toBe('forced:new_pin');

      await handleAppState('background');
      clock += 120_000;
      await handleAppState('active');
      expect(getSession().status).toBe('locked');

      await unlockApp();
      expect(getSession().status).toBe('forced:new_pin');
    });

    it('does nothing when nobody is signed in', async () => {
      await signOut({ force: true });
      await handleAppState('background');
      clock += HOUR;
      await handleAppState('active');

      expect(getSession().status).toBe('signedOut');
    });

    it('sends parked logouts when the app comes back', async () => {
      await handleAppState('background');
      await stored.pendingLogouts.add({ token: 'bearer-old', deviceId: 'dev-1', userId: 3, endedAt: clock - 1000 });
      mockApi.request.mockClear();
      clock += 5_000;

      await handleAppState('active');
      await settled();

      expect(mockApi.request).toHaveBeenCalledWith('POST', '/auth/logout', expect.objectContaining({ token: 'bearer-old' }));
    });
  });
});

describe('shared phone: sign out after the idle limit', () => {
  async function sharedSession() {
    await setSharedMode(true);
    await acceptLogin(loginPayload({ shared_device: true, device_secret: null }), 'password');
    await stored.deviceSecret.set('TEST0001', 'secret-1');
    mockApi.request.mockClear();
  }

  it('signs out when the app comes back after 12 hours, and wipes the device secrets', async () => {
    await sharedSession();

    await handleAppState('background');
    clock += 12 * HOUR;
    await handleAppState('active');

    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'idle' });
    expect(await stored.token.get()).toBeNull();
    expect(await stored.deviceSecret.get('TEST0001')).toBeNull();
    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(mockApi.request).toHaveBeenCalledWith('POST', '/auth/logout', expect.objectContaining({ token: 'bearer-1' }));
  });

  it('stays signed in after 11 hours', async () => {
    await sharedSession();

    await handleAppState('background');
    clock += 11 * HOUR;
    await handleAppState('active');

    expect(getSession().status).toBe('signedIn');
  });

  it('uses the limit from settings when the shell passes one', async () => {
    await sharedSession();
    configureAuth({ sharedIdleHours: 2 });

    await handleAppState('background');
    clock += 2 * HOUR;
    await handleAppState('active');

    expect(getSession().signOutReason).toBe('idle');
  });

  it('does not lock a shared phone after a short stay either', async () => {
    await stored.biometricEnabled.set(true);
    await sharedSession();

    await handleAppState('background');
    clock += 5 * 60_000;
    await handleAppState('active');

    expect(getSession().status).toBe('signedIn');
  });

  it('signs out at launch when the phone was left alone for longer than the limit with the app closed', async () => {
    await stored.sharedMode.set(true);
    await leaveSession({ meta: { userId: 7, shared: true } });
    await kv.set('auth.activeAt', clock - 13 * HOUR);
    const seen: string[] = [];
    const unsubscribe = useSessionStore.subscribe((state) => seen.push(state.status));

    await bootSession();
    // The end is over when the boot resolves: the shell never routes on the previous person's session.
    expect(getSession()).toMatchObject({ status: 'signedOut', signOutReason: 'idle', ending: false });
    unsubscribe();

    expect(seen).not.toContain('signedIn');
    expect(await stored.token.get()).toBeNull();
    expect(mockApi.request).toHaveBeenCalledWith('POST', '/auth/logout', expect.objectContaining({ token: 'bearer-1' }));
    expect(await stored.pendingLogouts.get()).toEqual([]);
  });

  it('a launch idle sign-out that cannot wipe opens the session after all', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await stored.sharedMode.set(true);
    await leaveSession({ meta: { userId: 7, shared: true } });
    await kv.set('auth.activeAt', clock - 13 * HOUR);
    jest.spyOn(stored.token, 'clear').mockRejectedValueOnce(new Error('keychain'));

    await bootSession();

    expect(getSession().status).toBe('signedIn');
  });

  it('writes the time it was last in use when it goes to the background', async () => {
    await sharedSession();

    await handleAppState('background');

    expect(await kv.get('auth.activeAt')).toBe(clock);
  });

  it('keeps a session at launch when it was used recently', async () => {
    await stored.sharedMode.set(true);
    await leaveSession({ meta: { userId: 7, shared: true } });
    await kv.set('auth.activeAt', clock - 2 * HOUR);

    await bootSession();
    await settled();

    expect(getSession().status).toBe('signedIn');
  });
});
