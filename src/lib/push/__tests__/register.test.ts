import { ApiError } from '@/lib/api';

import { REGISTRATION_KEY, REREGISTER_AFTER_MS } from '../records';
import { registerForPush } from '../register';
import { PUSH_RETRY_DELAYS_MS } from '../retry';
import { resetPushStateForTests } from '../state';
import { getPushStatus, subscribePushStatus } from '../status';
import { createFakeDeps, fakeToken } from '../testing/fakeDeps';
import type { PushStatus } from '../types';

const USER = 'TEST0001';

const networkError = () => new ApiError({ status: 0, code: 'network', message: 'No connection.' });
const serverError = (status: number, code = 'server_error') => new ApiError({ status, code, message: 'Failed.' });

/** Lets queued promise callbacks run (fake timers do not advance). */
const flush = () => jest.advanceTimersByTimeAsync(0);

beforeEach(() => {
  jest.useFakeTimers();
  resetPushStateForTests();
});

afterEach(() => {
  resetPushStateForTests();
  jest.useRealTimers();
});

describe('registerForPush: the registration call', () => {
  it('registers an iOS phone: permission, registerDeviceForRemoteMessages, APNs token, FCM token, then the PUT', async () => {
    const h = createFakeDeps({ platform: 'ios', permission: 'granted' });

    const result = await registerForPush({ userId: USER }, h.deps);

    expect(result).toEqual({ status: 'registered', registered: true, skipped: false, retryInMs: null, errorCode: null });
    const order = h.calls.filter((name) =>
      [
        'notifications.getPermission',
        'messaging.registerDeviceForRemoteMessages',
        'messaging.getAPNSToken',
        'messaging.getToken',
        'devices.put',
      ].includes(name),
    );
    expect(order).toEqual([
      'notifications.getPermission',
      'messaging.registerDeviceForRemoteMessages',
      'messaging.getAPNSToken',
      'messaging.getToken',
      'devices.put',
    ]);
    expect(h.puts).toEqual([
      {
        deviceId: 'device-test-1',
        body: {
          push_token: fakeToken('one'),
          platform: 'ios',
          provider: 'fcm',
          app_version: '3.0.0',
          os_version: '17.4',
        },
      },
    ]);
  });

  it('registers an Android phone with the FCM token, without any APNs step, after creating the channel', async () => {
    const h = createFakeDeps({ platform: 'android', permission: 'granted', osVersion: '14' });

    const result = await registerForPush({ userId: USER }, h.deps);

    expect(result.status).toBe('registered');
    expect(h.calls).not.toContain('messaging.registerDeviceForRemoteMessages');
    expect(h.calls).not.toContain('messaging.getAPNSToken');
    expect(h.calls.indexOf('notifications.setAndroidChannel')).toBeLessThan(h.calls.indexOf('notifications.getPermission'));
    expect(h.puts[0].body).toMatchObject({ platform: 'android', provider: 'fcm', os_version: '14' });
  });

  it('sends os_version null when the phone does not report one', async () => {
    const h = createFakeDeps({ osVersion: null });
    await registerForPush({ userId: USER }, h.deps);
    expect(h.puts[0].body.os_version).toBeNull();
  });

  it('asks the permission prompt once for a person who has never been asked, then goes on', async () => {
    const h = createFakeDeps({ permission: 'undetermined', promptAnswer: 'granted' });

    const result = await registerForPush({ userId: USER }, h.deps);

    expect(h.calls.filter((name) => name === 'notifications.requestPermission')).toHaveLength(1);
    expect(result.status).toBe('registered');
  });

  it('does not show the prompt when askPermission is false, and stays unknown without a call to the server', async () => {
    const h = createFakeDeps({ permission: 'undetermined' });

    const result = await registerForPush({ userId: USER, askPermission: false }, h.deps);

    expect(h.calls).not.toContain('notifications.requestPermission');
    expect(h.calls).not.toContain('messaging.getToken');
    expect(result.status).toBe('unknown');
    expect(h.puts).toHaveLength(0);
  });

  it('rejects an empty person id without touching anything', async () => {
    const h = createFakeDeps();
    const result = await registerForPush({ userId: '  ' }, h.deps);
    expect(result).toMatchObject({ status: 'failed', registered: false, errorCode: 'no_user' });
    expect(h.calls).toHaveLength(0);
  });

  it('never keeps the token itself in storage', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    const stored = JSON.stringify([...h.store.entries()]);
    expect(stored).toContain(REGISTRATION_KEY);
    expect(stored).not.toContain(fakeToken('one'));
  });
});

describe('registerForPush: permission denied is a normal state', () => {
  it('is exposed as pushStatus "denied", with no token call, no PUT, no prompt and no retry', async () => {
    const h = createFakeDeps({ permission: 'denied' });

    const result = await registerForPush({ userId: USER }, h.deps);

    expect(result).toMatchObject({ status: 'denied', registered: false, retryInMs: null });
    expect(getPushStatus()).toBe('denied');
    expect(h.calls).not.toContain('notifications.requestPermission');
    expect(h.calls).not.toContain('messaging.getToken');
    expect(h.puts).toHaveLength(0);
    expect(jest.getTimerCount()).toBe(0);

    await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(h.puts).toHaveLength(0);
    expect(h.calls.filter((name) => name === 'notifications.getPermission')).toHaveLength(1);
  });

  it('is exposed when the person answers the prompt with no', async () => {
    const h = createFakeDeps({ permission: 'undetermined', promptAnswer: 'denied' });
    const result = await registerForPush({ userId: USER }, h.deps);
    expect(result.status).toBe('denied');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('notices the permission being switched on later, at the next call', async () => {
    const h = createFakeDeps({ permission: 'denied' });
    await registerForPush({ userId: USER }, h.deps);

    h.state.permission = 'granted';
    const result = await registerForPush({ userId: USER }, h.deps);

    expect(result.status).toBe('registered');
    expect(getPushStatus()).toBe('registered');
  });

  it('reports the status changes to subscribers', async () => {
    const h = createFakeDeps();
    const seen: PushStatus[] = [];
    const off = subscribePushStatus(() => seen.push(getPushStatus()));

    await registerForPush({ userId: USER }, h.deps);
    off();

    expect(seen).toEqual(['registering', 'registered']);
  });
});

describe('registerForPush: skipping an unchanged registration', () => {
  it('skips the PUT when token, app version and person match the last successful registration', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);

    const second = await registerForPush({ userId: USER }, h.deps);

    expect(second).toMatchObject({ status: 'registered', registered: true, skipped: true });
    expect(h.puts).toHaveLength(1);
  });

  it('skips across a restart (the record is in storage, not in memory)', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    resetPushStateForTests();

    const second = await registerForPush({ userId: USER }, h.deps);

    expect(second.skipped).toBe(true);
    expect(h.puts).toHaveLength(1);
  });

  it('registers again when the app version changed', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.state.appVersion = '3.0.1';

    const second = await registerForPush({ userId: USER }, h.deps);

    expect(second.skipped).toBe(false);
    expect(h.puts).toHaveLength(2);
    expect(h.puts[1].body.app_version).toBe('3.0.1');
  });

  it('registers again when the token changed', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.state.token = fakeToken('two');

    await registerForPush({ userId: USER }, h.deps);

    expect(h.puts.map((put) => put.body.push_token)).toEqual([fakeToken('one'), fakeToken('two')]);
  });

  it('registers again for a different person on the same phone', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);

    await registerForPush({ userId: 'TEST0002' }, h.deps);

    expect(h.puts).toHaveLength(2);
  });

  it('treats a number and its text as the same person', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: 42 }, h.deps);
    const second = await registerForPush({ userId: '42' }, h.deps);
    expect(second.skipped).toBe(true);
  });

  it('sends the registration again after a week, in case the server switched the row off', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);

    h.state.clock += REREGISTER_AFTER_MS - 1;
    expect((await registerForPush({ userId: USER }, h.deps)).skipped).toBe(true);

    h.state.clock += 1;
    expect((await registerForPush({ userId: USER }, h.deps)).skipped).toBe(false);
    expect(h.puts).toHaveLength(2);
  });

  it('does not trust a record that lies in the future (the clock moved back)', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.state.clock -= 1000;
    expect((await registerForPush({ userId: USER }, h.deps)).skipped).toBe(false);
  });

  it('ignores a damaged record', async () => {
    const h = createFakeDeps();
    h.store.set(REGISTRATION_KEY, JSON.stringify({ fp: 5 }));
    const result = await registerForPush({ userId: USER }, h.deps);
    expect(result.skipped).toBe(false);
    expect(h.puts).toHaveLength(1);
  });

  it('runs two identical calls that overlap as one registration', async () => {
    const h = createFakeDeps();
    const [a, b] = await Promise.all([registerForPush({ userId: USER }, h.deps), registerForPush({ userId: USER }, h.deps)]);
    expect(a).toEqual(b);
    expect(h.puts).toHaveLength(1);
  });

  it('still registers when the record cannot be written', async () => {
    const h = createFakeDeps();
    h.fail.storageSet = true;
    const result = await registerForPush({ userId: USER }, h.deps);
    expect(result.status).toBe('registered');
    expect(h.puts).toHaveLength(1);
  });
});

describe('registerForPush: token refresh', () => {
  it('registers the new token when Firebase refreshes it', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    expect(h.listeners.tokenRefresh).toHaveLength(1);

    h.refreshToken(fakeToken('two'));
    await flush();

    expect(h.puts).toHaveLength(2);
    expect(h.puts[1].body.push_token).toBe(fakeToken('two'));
    expect(getPushStatus()).toBe('registered');
  });

  it('listens once, however many times registerForPush runs', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    await registerForPush({ userId: USER }, h.deps);
    await registerForPush({ userId: USER }, h.deps);
    expect(h.calls.filter((name) => name === 'messaging.onTokenRefresh')).toHaveLength(1);
  });

  it('does not listen when the permission is denied', async () => {
    const h = createFakeDeps({ permission: 'denied' });
    await registerForPush({ userId: USER }, h.deps);
    expect(h.calls).not.toContain('messaging.onTokenRefresh');
  });

  it('retries a refresh whose PUT failed, with the same backoff', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.fail.putDevice.push(networkError());

    h.refreshToken(fakeToken('two'));
    await flush();
    expect(h.puts).toHaveLength(2);
    expect(getPushStatus()).toBe('failed');

    await jest.advanceTimersByTimeAsync(PUSH_RETRY_DELAYS_MS[0]);
    expect(h.puts).toHaveLength(3);
    expect(getPushStatus()).toBe('registered');
  });

  it('survives a messaging module that cannot subscribe', async () => {
    const h = createFakeDeps();
    h.deps.messaging.onTokenRefresh = () => {
      throw new Error('no app');
    };
    const result = await registerForPush({ userId: USER }, h.deps);
    expect(result.status).toBe('registered');
  });
});

describe('registerForPush: retries with backoff', () => {
  it('retries after 5 s, 30 s, 2 min and then every 10 min until it works', async () => {
    const h = createFakeDeps();
    for (let i = 0; i < 5; i += 1) h.fail.putDevice.push(networkError());

    const first = await registerForPush({ userId: USER }, h.deps);
    expect(first).toMatchObject({ status: 'failed', retryInMs: 5_000, errorCode: 'network' });
    expect(h.puts).toHaveLength(1);

    await jest.advanceTimersByTimeAsync(4_999);
    expect(h.puts).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(h.puts).toHaveLength(2);

    await jest.advanceTimersByTimeAsync(29_999);
    expect(h.puts).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(h.puts).toHaveLength(3);

    await jest.advanceTimersByTimeAsync(119_999);
    expect(h.puts).toHaveLength(3);
    await jest.advanceTimersByTimeAsync(1);
    expect(h.puts).toHaveLength(4);

    await jest.advanceTimersByTimeAsync(599_999);
    expect(h.puts).toHaveLength(4);
    await jest.advanceTimersByTimeAsync(1);
    expect(h.puts).toHaveLength(5);

    // Still 10 minutes: the list stops growing. The sixth try succeeds.
    await jest.advanceTimersByTimeAsync(600_000);
    expect(h.puts).toHaveLength(6);
    expect(getPushStatus()).toBe('registered');

    // Success ends the retries.
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(h.puts).toHaveLength(6);
  });

  it('uses the documented delays', () => {
    expect(PUSH_RETRY_DELAYS_MS).toEqual([5_000, 30_000, 120_000, 600_000]);
  });

  it('retries a token failure as well', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.fail.getToken.push(new Error('SERVICE_NOT_AVAILABLE'));

    const first = await registerForPush({ userId: USER }, h.deps);
    expect(first).toMatchObject({ status: 'failed', retryInMs: 5_000, errorCode: 'token_failed' });
    expect(h.puts).toHaveLength(0);

    await jest.advanceTimersByTimeAsync(5_000);
    expect(h.puts).toHaveLength(1);
    expect(getPushStatus()).toBe('registered');
  });

  it('retries a 503, a 500 and a 429', async () => {
    for (const status of [503, 500, 429]) {
      resetPushStateForTests();
      const h = createFakeDeps();
      h.fail.putDevice.push(serverError(status));
      const result = await registerForPush({ userId: USER }, h.deps);
      expect(result.retryInMs).toBe(5_000);
    }
  });

  it('does not retry an answer that repeats: 401, 403, 404, 409, 422 and 426', async () => {
    for (const status of [401, 403, 404, 409, 422, 426]) {
      resetPushStateForTests();
      const h = createFakeDeps();
      h.fail.putDevice.push(serverError(status, 'unauthenticated'));
      const result = await registerForPush({ userId: USER }, h.deps);
      expect(result).toMatchObject({ status: 'failed', retryInMs: null });
      expect(jest.getTimerCount()).toBe(0);
    }
  });

  it('a fresh registerForPush call replaces a waiting retry and runs now', async () => {
    const h = createFakeDeps();
    h.fail.putDevice.push(networkError());
    await registerForPush({ userId: USER }, h.deps);
    expect(jest.getTimerCount()).toBe(1);

    const result = await registerForPush({ userId: USER }, h.deps);

    expect(result.status).toBe('registered');
    expect(h.puts).toHaveLength(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('a retry does not show the permission prompt', async () => {
    const h = createFakeDeps({ permission: 'undetermined', promptAnswer: 'granted' });
    h.fail.putDevice.push(networkError());
    await registerForPush({ userId: USER }, h.deps);
    expect(h.calls.filter((name) => name === 'notifications.requestPermission')).toHaveLength(1);

    h.state.permission = 'undetermined';
    await jest.advanceTimersByTimeAsync(5_000);

    expect(h.calls.filter((name) => name === 'notifications.requestPermission')).toHaveLength(1);
  });

  it('stops retrying once the permission turns out to be denied', async () => {
    const h = createFakeDeps();
    h.fail.putDevice.push(networkError());
    await registerForPush({ userId: USER }, h.deps);

    h.state.permission = 'denied';
    await jest.advanceTimersByTimeAsync(5_000);

    expect(getPushStatus()).toBe('denied');
    expect(jest.getTimerCount()).toBe(0);
    expect(h.puts).toHaveLength(1);
  });
});
