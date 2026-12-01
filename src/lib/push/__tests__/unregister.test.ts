import { ApiError } from '@/lib/api';

import { REGISTRATION_KEY } from '../records';
import { UNREGISTER_CAP_MS, registerForPush, unregisterForPush } from '../register';
import { resetPushStateForTests } from '../state';
import { getPushStatus } from '../status';
import { createFakeDeps, fakeToken } from '../testing/fakeDeps';

const USER = 'TEST0001';
const NEXT_USER = 'TEST0002';

const networkError = () => new ApiError({ status: 0, code: 'network', message: 'No connection.' });

beforeEach(() => {
  jest.useFakeTimers();
  resetPushStateForTests();
});

afterEach(() => {
  resetPushStateForTests();
  jest.useRealTimers();
});

describe('unregisterForPush', () => {
  it('calls DELETE for this device once, with a 5 s cap', async () => {
    const h = createFakeDeps({ deviceId: 'device-abc' });
    await registerForPush({ userId: USER }, h.deps);

    const result = await unregisterForPush({}, h.deps);

    expect(result).toEqual({ ok: true, errorCode: null });
    expect(h.deletes).toEqual([{ deviceId: 'device-abc', bearer: undefined, timeoutMs: UNREGISTER_CAP_MS }]);
    expect(UNREGISTER_CAP_MS).toBe(5_000);
  });

  it('sends the bearer of the session that is ending when the shell gives one', async () => {
    const h = createFakeDeps();
    await unregisterForPush({ bearer: 'ended-session-bearer' }, h.deps);
    expect(h.deletes[0].bearer).toBe('ended-session-bearer');
  });

  it('treats a null bearer as "use the current token"', async () => {
    const h = createFakeDeps();
    await unregisterForPush({ bearer: null }, h.deps);
    expect(h.deletes[0].bearer).toBeUndefined();
  });

  it('forgets the registration, puts the status back to unknown and clears the badge and the tray', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    expect(h.store.has(REGISTRATION_KEY)).toBe(true);
    expect(getPushStatus()).toBe('registered');

    await unregisterForPush({}, h.deps);

    expect(h.store.has(REGISTRATION_KEY)).toBe(false);
    expect(getPushStatus()).toBe('unknown');
    expect(h.state.badge).toBe(0);
    expect(h.calls).toContain('notifications.dismissAllNotifications');
  });

  it('stops listening for token refreshes', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);

    await unregisterForPush({}, h.deps);
    expect(h.removed.tokenRefresh).toBe(1);

    // Even a late callback from the old subscription registers nothing.
    h.refreshToken(fakeToken('late'));
    await jest.advanceTimersByTimeAsync(0);
    expect(h.puts).toHaveLength(1);
  });

  it('cancels a registration retry that was waiting', async () => {
    const h = createFakeDeps();
    h.fail.putDevice.push(networkError());
    await registerForPush({ userId: USER }, h.deps);
    expect(jest.getTimerCount()).toBe(1);

    await unregisterForPush({}, h.deps);

    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(h.puts).toHaveLength(1);
  });
});

describe('unregisterForPush never queues a retry', () => {
  it('a failed DELETE is sent once and never again', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.fail.deleteDevice.push(networkError());

    const result = await unregisterForPush({}, h.deps);

    expect(result).toEqual({ ok: false, errorCode: 'network' });
    expect(h.deletes).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(h.deletes).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('keeps nothing in storage that a later run could replay', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.fail.deleteDevice.push(networkError());

    await unregisterForPush({}, h.deps);

    expect([...h.store.keys()]).toEqual([]);
  });

  it('the next person registers with a PUT only: no DELETE rides along with the new token', async () => {
    const h = createFakeDeps();
    await registerForPush({ userId: USER }, h.deps);
    h.fail.deleteDevice.push(networkError());
    await unregisterForPush({}, h.deps);
    h.state.token = fakeToken('next-person');

    await registerForPush({ userId: NEXT_USER }, h.deps);

    expect(h.deletes).toHaveLength(1);
    expect(h.puts).toHaveLength(2);
    expect(h.puts[1].body.push_token).toBe(fakeToken('next-person'));
  });

  it('a 401 for the ended session is reported in the result and not retried', async () => {
    const h = createFakeDeps();
    h.fail.deleteDevice.push(new ApiError({ status: 401, code: 'unauthenticated', message: 'Sign in.' }));

    const result = await unregisterForPush({}, h.deps);

    expect(result).toEqual({ ok: false, errorCode: 'unauthenticated' });
    await jest.advanceTimersByTimeAsync(60 * 1000);
    expect(h.deletes).toHaveLength(1);
  });

  it('gives up on a DELETE that hangs after 5 s', async () => {
    const h = createFakeDeps();
    h.hang.deleteDevice = true;

    const pending = unregisterForPush({}, h.deps);
    await jest.advanceTimersByTimeAsync(UNREGISTER_CAP_MS - 1);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    await jest.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ ok: false, errorCode: 'timeout' });
    expect(h.deletes).toHaveLength(1);
  });

  it('still finishes the local clean-up when the badge call fails', async () => {
    const h = createFakeDeps();
    h.deps.notifications.setBadgeCount = async () => {
      throw new Error('no badge');
    };
    const result = await unregisterForPush({}, h.deps);
    expect(result.ok).toBe(true);
    expect(h.calls).toContain('notifications.dismissAllNotifications');
  });
});

describe('sign-out while a registration is on the wire', () => {
  it('sends the DELETE after the PUT, and the late registration is not remembered', async () => {
    const h = createFakeDeps();
    let release: () => void = () => undefined;
    h.gate.putDevice = new Promise<void>((resolve) => {
      release = resolve;
    });

    const registration = registerForPush({ userId: USER }, h.deps);
    await jest.advanceTimersByTimeAsync(0);
    expect(h.puts).toHaveLength(1);

    const signOut = unregisterForPush({}, h.deps);
    await jest.advanceTimersByTimeAsync(0);
    expect(h.deletes).toHaveLength(0);

    release();
    await expect(signOut).resolves.toEqual({ ok: true, errorCode: null });
    expect(h.calls.indexOf('devices.delete')).toBeGreaterThan(h.calls.indexOf('devices.put'));
    await expect(registration).resolves.toMatchObject({ registered: false, errorCode: 'aborted' });
    expect(h.store.has(REGISTRATION_KEY)).toBe(false);
    expect(getPushStatus()).toBe('unknown');
  });

  it('does not wait longer than 3 s for a registration that is stuck', async () => {
    const h = createFakeDeps();
    h.hang.putDevice = true;
    void registerForPush({ userId: USER }, h.deps);
    await jest.advanceTimersByTimeAsync(0);

    const signOut = unregisterForPush({}, h.deps);
    await jest.advanceTimersByTimeAsync(2_999);
    expect(h.deletes).toHaveLength(0);
    await jest.advanceTimersByTimeAsync(1);
    await expect(signOut).resolves.toEqual({ ok: true, errorCode: null });
    expect(h.deletes).toHaveLength(1);
  });

  it('a registration that was only queued never starts after the sign-out', async () => {
    const h = createFakeDeps();
    const first = registerForPush({ userId: USER }, h.deps);
    const second = registerForPush({ userId: NEXT_USER }, h.deps);

    await unregisterForPush({}, h.deps);
    await Promise.all([first, second]);

    expect(h.store.has(REGISTRATION_KEY)).toBe(false);
    expect(getPushStatus()).toBe('unknown');
  });
});
