import { isDeviceKey } from '@/lib/storage';

import { REGISTRATION_KEY, STALE_TOKEN_KEY } from '../records';
import { registerForPush, unregisterForPush } from '../register';
import { resetPushStateForTests } from '../state';
import { getPushStatus } from '../status';
import { APNS_POLL_TRIES, DELETE_TOKEN_CAP_MS, getFcmToken, resetPushToken } from '../token';
import { createFakeDeps, fakeToken } from '../testing/fakeDeps';
import { PushError } from '../types';

const USER = 'TEST0001';
const NEXT_USER = 'TEST0002';

beforeEach(() => {
  jest.useFakeTimers();
  resetPushStateForTests();
});

afterEach(() => {
  resetPushStateForTests();
  jest.useRealTimers();
});

async function failure(promise: Promise<unknown>): Promise<PushError> {
  try {
    await promise;
  } catch (error) {
    return error as PushError;
  }
  throw new Error('expected the call to fail');
}

describe('getFcmToken', () => {
  it('on Android asks Firebase for the token and nothing else', async () => {
    const h = createFakeDeps({ platform: 'android' });

    await expect(getFcmToken(h.deps)).resolves.toBe(fakeToken('one'));

    expect(h.calls).toEqual(['messaging.getToken']);
  });

  it('on iOS registers for remote messages, waits for the APNs token, then asks for the token', async () => {
    const h = createFakeDeps({ platform: 'ios', apnsTokens: [null, null, 'apns-test-token'] });

    await expect(getFcmToken(h.deps)).resolves.toBe(fakeToken('one'));

    expect(h.calls).toEqual([
      'messaging.registerDeviceForRemoteMessages',
      'messaging.getAPNSToken',
      'messaging.getAPNSToken',
      'messaging.getAPNSToken',
      'messaging.getToken',
    ]);
  });

  it('on iOS fails without asking for a token when the APNs token never comes', async () => {
    const h = createFakeDeps({ platform: 'ios', apnsTokens: [null] });

    const error = await failure(getFcmToken(h.deps));

    expect(error).toBeInstanceOf(PushError);
    expect(error.code).toBe('apns_token_missing');
    expect(h.calls.filter((name) => name === 'messaging.getAPNSToken')).toHaveLength(APNS_POLL_TRIES);
    expect(h.calls).not.toContain('messaging.getToken');
  });

  it('on iOS survives getAPNSToken throwing once', async () => {
    const h = createFakeDeps({ platform: 'ios' });
    const real = h.deps.messaging.getAPNSToken;
    let first = true;
    h.deps.messaging.getAPNSToken = async () => {
      if (first) {
        first = false;
        throw new Error('not yet');
      }
      return real();
    };
    await expect(getFcmToken(h.deps)).resolves.toBe(fakeToken('one'));
  });

  it('reports a failing getToken as token_failed, without the native message', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.fail.getToken.push(new Error(`SERVICE_NOT_AVAILABLE ${fakeToken('leak')}`));

    const error = await failure(getFcmToken(h.deps));

    expect(error.code).toBe('token_failed');
    expect(error.message).not.toContain('leak');
  });

  it('reports an empty token as token_empty', async () => {
    const h = createFakeDeps({ platform: 'android', token: '' });
    const error = await failure(getFcmToken(h.deps));
    expect(error.code).toBe('token_empty');
  });

  it('gives up on a getToken that hangs', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.deps.messaging.getToken = () => new Promise<string>(() => undefined);

    const pending = failure(getFcmToken(h.deps));
    await jest.advanceTimersByTimeAsync(20_000);

    expect((await pending).code).toBe('timeout');
  });
});

describe('the stale token flag', () => {
  it('is device-scoped, so the sign-out wipe keeps it (and the registration record is user-scoped)', () => {
    expect(isDeviceKey(STALE_TOKEN_KEY)).toBe(true);
    expect(isDeviceKey(REGISTRATION_KEY)).toBe(false);
  });

  it('makes getFcmToken delete the token before it asks for one, and clears the flag', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.store.set(STALE_TOKEN_KEY, 'true');

    const token = await getFcmToken(h.deps);

    expect(h.calls).toEqual(['messaging.deleteToken', 'messaging.getToken']);
    expect(token).not.toBe(fakeToken('one'));
    expect(h.store.has(STALE_TOKEN_KEY)).toBe(false);
  });

  it('on iOS deletes before registerDeviceForRemoteMessages and getToken', async () => {
    const h = createFakeDeps({ platform: 'ios' });
    h.store.set(STALE_TOKEN_KEY, 'true');

    await getFcmToken(h.deps);

    expect(h.calls[0]).toBe('messaging.deleteToken');
    expect(h.calls.indexOf('messaging.deleteToken')).toBeLessThan(h.calls.indexOf('messaging.getToken'));
  });

  it('asks for no token when the delete fails again, and keeps the flag', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.store.set(STALE_TOKEN_KEY, 'true');
    h.fail.deleteToken.push(new Error('offline'));

    const error = await failure(getFcmToken(h.deps));

    expect(error.code).toBe('stale_token_delete_failed');
    expect(h.calls).not.toContain('messaging.getToken');
    expect(h.store.get(STALE_TOKEN_KEY)).toBe('true');
  });

  it('gives up on a delete that hangs after 5 s and keeps the flag', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.store.set(STALE_TOKEN_KEY, 'true');
    h.hang.deleteToken = true;

    const pending = failure(getFcmToken(h.deps));
    await jest.advanceTimersByTimeAsync(DELETE_TOKEN_CAP_MS);

    expect((await pending).code).toBe('stale_token_delete_failed');
    expect(h.calls).not.toContain('messaging.getToken');
    expect(h.store.has(STALE_TOKEN_KEY)).toBe(true);
  });
});

describe('resetPushToken', () => {
  it('deletes the FCM token and forgets the last registration', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    expect(h.store.has(REGISTRATION_KEY)).toBe(true);

    const result = await resetPushToken(h.deps);

    expect(result).toEqual({ ok: true, stale: false });
    expect(h.calls).toContain('messaging.deleteToken');
    expect(h.store.has(REGISTRATION_KEY)).toBe(false);
    expect(h.store.has(STALE_TOKEN_KEY)).toBe(false);
  });

  it('sets the stale flag when the delete fails (offline), still forgetting the registration', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.fail.deleteToken.push(new Error('offline'));

    const result = await resetPushToken(h.deps);

    expect(result).toEqual({ ok: false, stale: true });
    expect(h.store.get(STALE_TOKEN_KEY)).toBe('true');
    expect(h.store.has(REGISTRATION_KEY)).toBe(false);
  });

  it('sets the stale flag when the delete hangs, after the 5 s cap', async () => {
    const h = createFakeDeps();
    h.hang.deleteToken = true;

    const pending = resetPushToken(h.deps);
    await jest.advanceTimersByTimeAsync(DELETE_TOKEN_CAP_MS - 1);
    expect(h.store.has(STALE_TOKEN_KEY)).toBe(false);
    await jest.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toEqual({ ok: false, stale: true });
    expect(h.store.get(STALE_TOKEN_KEY)).toBe('true');
  });

  it('keeps the flag in memory when the store cannot be written', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.fail.storageSet = true;
    h.fail.deleteToken.push(new Error('offline'));

    await resetPushToken(h.deps);
    h.fail.storageSet = false;
    h.calls.length = 0;
    await getFcmToken(h.deps);

    expect(h.calls[0]).toBe('messaging.deleteToken');
  });

  it('stops the retries, the refresh listener and a registration that is running', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);

    await resetPushToken(h.deps);

    expect(h.removed.tokenRefresh).toBe(1);
    expect(getPushStatus()).toBe('unknown');
    h.refreshToken(fakeToken('after-reset'));
    await jest.advanceTimersByTimeAsync(0);
    expect(h.puts).toHaveLength(1);
  });

  it('never throws', async () => {
    const h = createFakeDeps();
    h.deps.messaging.deleteToken = () => {
      throw new Error('synchronous failure');
    };
    await expect(resetPushToken(h.deps)).resolves.toEqual({ ok: false, stale: true });
  });
});

describe('a shared phone: the next person never registers the previous person token', () => {
  it('after a failed reset, the next sign-in deletes first and registers the new token', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await registerForPush({ userId: USER }, h.deps);
    const previousToken = h.state.token;

    // End shift while offline: the DELETE and the token delete both fail.
    h.fail.deleteToken.push(new Error('offline'));
    await unregisterForPush({}, h.deps);
    await resetPushToken(h.deps);
    expect(h.store.get(STALE_TOKEN_KEY)).toBe('true');

    // The next person signs in. Firebase would still hand out the old token if it was not deleted first.
    h.calls.length = 0;
    const result = await registerForPush({ userId: NEXT_USER }, h.deps);

    expect(result.status).toBe('registered');
    expect(h.calls.indexOf('messaging.deleteToken')).toBeGreaterThanOrEqual(0);
    expect(h.calls.indexOf('messaging.deleteToken')).toBeLessThan(h.calls.indexOf('messaging.getToken'));
    expect(h.puts).toHaveLength(2);
    expect(h.puts[1].body.push_token).not.toBe(previousToken);
    expect(h.store.has(STALE_TOKEN_KEY)).toBe(false);
  });

  it('while the delete keeps failing, the next sign-in registers nothing and retries', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.store.set(STALE_TOKEN_KEY, 'true');
    h.fail.deleteToken.push(new Error('offline'), new Error('offline'));

    const first = await registerForPush({ userId: NEXT_USER }, h.deps);

    expect(first).toMatchObject({ status: 'failed', errorCode: 'stale_token_delete_failed', retryInMs: 5_000 });
    expect(h.puts).toHaveLength(0);

    await jest.advanceTimersByTimeAsync(5_000);
    expect(h.puts).toHaveLength(0);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(h.puts).toHaveLength(1);
    expect(h.store.has(STALE_TOKEN_KEY)).toBe(false);
  });
});
