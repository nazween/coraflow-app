import { PUSH_TOKEN_DEBOUNCE_MS, registerForPush, unregisterForPush } from '../register';
import { resetPushStateForTests } from '../state';
import { getPushStatus } from '../status';
import { createFakeDeps, fakeToken } from '../testing/fakeDeps';
import { resetPushToken } from '../token';

/**
 * Android token refresh. plugins/with-android-push-owner.js removes React Native Firebase's messaging service, so
 * its onTokenRefresh never fires on Android; expo-notifications' push token listener (the same FCM registration
 * token there) re-runs the registration instead. iOS is unchanged.
 */

const USER = 'TEST0001';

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

describe('Android: expo push token listener', () => {
  it('subscribes once after a registration, however many times registerForPush runs', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await registerForPush({ userId: USER }, h.deps);
    await registerForPush({ userId: USER }, h.deps);
    await registerForPush({ userId: USER }, h.deps);
    expect(h.calls.filter((name) => name === 'notifications.addPushTokenListener')).toHaveLength(1);
    expect(h.listeners.pushToken).toHaveLength(1);
  });

  it('registers the new FCM token after the debounce when the token changes', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await registerForPush({ userId: USER }, h.deps);
    expect(h.puts).toHaveLength(1);

    h.changePushToken(fakeToken('two'));
    await jest.advanceTimersByTimeAsync(PUSH_TOKEN_DEBOUNCE_MS - 1);
    expect(h.puts).toHaveLength(1);
    await jest.advanceTimersByTimeAsync(1);

    expect(h.puts).toHaveLength(2);
    expect(h.puts[1].body).toMatchObject({ push_token: fakeToken('two'), platform: 'android', provider: 'fcm' });
    expect(getPushStatus()).toBe('registered');
  });

  it('ignores the replay of the token it has just registered (no second registration at startup)', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await registerForPush({ userId: USER }, h.deps);
    const tokenCalls = h.calls.filter((name) => name === 'messaging.getToken').length;

    // expo replays the last known token as soon as the listener is added.
    for (const listener of h.listeners.pushToken) listener(fakeToken('one'));
    await jest.advanceTimersByTimeAsync(PUSH_TOKEN_DEBOUNCE_MS * 2);

    expect(h.puts).toHaveLength(1);
    expect(h.calls.filter((name) => name === 'messaging.getToken')).toHaveLength(tokenCalls);
  });

  it('turns a burst of changes into one registration of the newest token', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await registerForPush({ userId: USER }, h.deps);

    h.changePushToken(fakeToken('two'));
    await jest.advanceTimersByTimeAsync(PUSH_TOKEN_DEBOUNCE_MS / 2);
    h.changePushToken(fakeToken('three'));
    await jest.advanceTimersByTimeAsync(PUSH_TOKEN_DEBOUNCE_MS);

    expect(h.puts).toHaveLength(2);
    expect(h.puts[1].body.push_token).toBe(fakeToken('three'));
  });

  it('stops listening at sign-out, and a change still waiting for the debounce registers nothing', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await registerForPush({ userId: USER }, h.deps);

    h.changePushToken(fakeToken('two'));
    await unregisterForPush({}, h.deps);
    await jest.advanceTimersByTimeAsync(PUSH_TOKEN_DEBOUNCE_MS * 2);

    expect(h.removed.pushToken).toBe(1);
    expect(h.puts).toHaveLength(1);
  });

  it('stops listening when the token is reset at the end of a shift', async () => {
    const h = createFakeDeps({ platform: 'android' });
    await registerForPush({ userId: USER }, h.deps);
    await resetPushToken(h.deps);
    expect(h.removed.pushToken).toBe(1);

    h.changePushToken(fakeToken('two'));
    await jest.advanceTimersByTimeAsync(PUSH_TOKEN_DEBOUNCE_MS * 2);
    expect(h.puts).toHaveLength(1);
  });

  it('survives an expo-notifications module that cannot subscribe', async () => {
    const h = createFakeDeps({ platform: 'android' });
    h.deps.notifications.addPushTokenListener = () => {
      throw new Error('no module');
    };
    const result = await registerForPush({ userId: USER }, h.deps);
    expect(result.status).toBe('registered');
    await flush();
  });

  it('does not listen when the permission is denied', async () => {
    const h = createFakeDeps({ platform: 'android', permission: 'denied' });
    await registerForPush({ userId: USER }, h.deps);
    expect(h.calls).not.toContain('notifications.addPushTokenListener');
  });
});

describe('iOS: unchanged', () => {
  it('never subscribes to the expo push token listener and keeps onTokenRefresh', async () => {
    const h = createFakeDeps({ platform: 'ios' });
    await registerForPush({ userId: USER }, h.deps);
    expect(h.calls).not.toContain('notifications.addPushTokenListener');
    expect(h.calls).toContain('messaging.onTokenRefresh');
  });
});
