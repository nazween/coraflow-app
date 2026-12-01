import * as Messaging from '@react-native-firebase/messaging';
import * as Notifications from 'expo-notifications';

import { apiEvents, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch, errorBody } from '@/lib/api/testing/fakeFetch';

import { installPushHandlers, resetPushHandlersForTests } from '../handlers';
import { getNativeDeps } from '../native';
import { registerForPush, unregisterForPush } from '../register';
import { resetPushStateForTests } from '../state';
import type { RawNotification } from '../types';

/**
 * The real ports against the shared native mocks of jest.setup.ts (expo-notifications, React Native Firebase)
 * and the API client with a fake fetch.
 */

const SESSION_TOKEN = 'session-token-test';
const notifications = Notifications as unknown as Record<string, jest.Mock>;
const messaging = Messaging as unknown as Record<string, jest.Mock>;

let fake: ReturnType<typeof createFakeFetch>;

beforeEach(() => {
  resetPushStateForTests();
  resetPushHandlersForTests();
  resetApiConfig();
  fake = createFakeFetch();
  configureApi({
    baseUrl: 'https://portal.example.test/api/v1',
    appVersion: '3.0.0',
    buildNumber: '1',
    platform: 'ios',
    getToken: () => SESSION_TOKEN,
    getDeviceId: () => 'device-header-test',
    fetch: fake.fetch,
  });
  messaging.getAPNSToken.mockResolvedValue('apns-test-token');
  messaging.getToken.mockResolvedValue(`fcm-test-token-native-${'y'.repeat(30)}`);
});

afterEach(() => {
  resetApiConfig();
});

describe('notification ports', () => {
  it('maps the expo permission answers', async () => {
    const ports = getNativeDeps().notifications;
    const answer = (status: string, extra: Record<string, unknown> = {}) => ({ status, granted: status === 'granted', canAskAgain: true, ...extra });

    notifications.getPermissionsAsync.mockResolvedValueOnce(answer('granted'));
    await expect(ports.getPermission()).resolves.toBe('granted');
    notifications.getPermissionsAsync.mockResolvedValueOnce(answer('denied'));
    await expect(ports.getPermission()).resolves.toBe('denied');
    notifications.getPermissionsAsync.mockResolvedValueOnce(answer('undetermined'));
    await expect(ports.getPermission()).resolves.toBe('undetermined');
    notifications.getPermissionsAsync.mockResolvedValueOnce(answer('denied', { ios: { status: Notifications.IosAuthorizationStatus.PROVISIONAL } }));
    await expect(ports.getPermission()).resolves.toBe('granted');
    notifications.getPermissionsAsync.mockResolvedValueOnce(answer('denied', { ios: { status: Notifications.IosAuthorizationStatus.EPHEMERAL } }));
    await expect(ports.getPermission()).resolves.toBe('granted');
  });

  it('asks for alert, badge and sound on iOS', async () => {
    notifications.requestPermissionsAsync.mockResolvedValueOnce({ status: 'denied', granted: false, canAskAgain: false });

    await expect(getNativeDeps().notifications.requestPermission()).resolves.toBe('denied');

    expect(notifications.requestPermissionsAsync).toHaveBeenCalledWith({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
  });

  it('hands the handler to expo-notifications and clears it with null', async () => {
    const ports = getNativeDeps().notifications;
    const behavior = { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true };
    ports.setNotificationHandler({ handleNotification: async () => behavior });

    const handler = notifications.setNotificationHandler.mock.calls[0][0] as { handleNotification(n: unknown): Promise<unknown> };
    await expect(handler.handleNotification({})).resolves.toEqual(behavior);

    ports.setNotificationHandler(null);
    expect(notifications.setNotificationHandler).toHaveBeenLastCalledWith(null);
  });

  it('forwards taps and arrivals from the expo listeners', () => {
    const ports = getNativeDeps().notifications;
    const received = jest.fn();
    const response = jest.fn();

    ports.addNotificationReceivedListener(received);
    ports.addNotificationResponseReceivedListener(response);
    const onReceived = notifications.addNotificationReceivedListener.mock.calls[0][0] as (n: unknown) => void;
    const onResponse = notifications.addNotificationResponseReceivedListener.mock.calls[0][0] as (r: unknown) => void;
    onReceived({ request: { identifier: 'a' } });
    onResponse({ actionIdentifier: 'x', notification: {} });

    expect(received).toHaveBeenCalledWith({ request: { identifier: 'a' } });
    expect(response).toHaveBeenCalledWith({ actionIdentifier: 'x', notification: {} });
  });

  it('creates the channel with high importance, the sound resource name and the badge', async () => {
    await getNativeDeps().notifications.setAndroidChannel({
      id: 'push-notifications-channel',
      name: 'Notifications',
      importance: 'high',
      sound: 'notification_sound',
      vibrationPattern: [0, 250],
      lightColor: '#F3955F',
      showBadge: true,
    });

    expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      'push-notifications-channel',
      expect.objectContaining({
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'notification_sound',
        showBadge: true,
      }),
    );
  });

  it('creates the quiet channel with default importance and no sound at all', async () => {
    await getNativeDeps().notifications.setAndroidChannel({
      id: 'push-quiet',
      name: 'Silent notifications',
      importance: 'default',
      sound: null,
      vibrationPattern: [0, 250],
      lightColor: '#F3955F',
      showBadge: true,
    });

    expect(notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      'push-quiet',
      expect.objectContaining({
        name: 'Silent notifications',
        importance: Notifications.AndroidImportance.DEFAULT,
        sound: null,
        vibrationPattern: [0, 250],
      }),
    );
  });

  it('sets the badge, reads and clears the last response, and dismisses the tray', async () => {
    const ports = getNativeDeps().notifications;
    await ports.setBadgeCount(5);
    expect(notifications.setBadgeCountAsync).toHaveBeenCalledWith(5);

    notifications.getLastNotificationResponseAsync.mockResolvedValueOnce(undefined);
    await expect(ports.getLastNotificationResponse()).resolves.toBeNull();
    ports.clearLastNotificationResponse();
    expect(notifications.clearLastNotificationResponse).toHaveBeenCalled();

    await ports.dismissAllNotifications();
    expect(notifications.dismissAllNotificationsAsync).toHaveBeenCalled();
  });
});

describe('push token port', () => {
  it("hands the listener the token string of expo's device push token and nothing else", () => {
    const remove = jest.fn();
    let expoListener: ((token: { type: string; data: unknown }) => void) | undefined;
    notifications.addPushTokenListener.mockImplementationOnce((listener: typeof expoListener) => {
      expoListener = listener;
      return { remove };
    });
    const seen: string[] = [];

    const subscription = getNativeDeps().notifications.addPushTokenListener((token) => seen.push(token));
    expoListener?.({ type: 'android', data: 'fcm-test-token-from-expo' });
    expoListener?.({ type: 'android', data: '' });
    expoListener?.({ type: 'android', data: { not: 'a string' } });
    subscription.remove();

    expect(seen).toEqual(['fcm-test-token-from-expo']);
    expect(remove).toHaveBeenCalled();
  });
});

describe('messaging port', () => {
  it('passes the messaging instance to the token calls of React Native Firebase', async () => {
    const ports = getNativeDeps().messaging;

    await ports.getToken();
    await ports.deleteToken();
    await ports.registerDeviceForRemoteMessages();
    await ports.getAPNSToken();
    ports.isDeviceRegisteredForRemoteMessages();
    ports.onTokenRefresh(() => undefined);

    for (const name of ['getToken', 'deleteToken', 'registerDeviceForRemoteMessages', 'getAPNSToken', 'isDeviceRegisteredForRemoteMessages', 'onTokenRefresh']) {
      expect(messaging[name]).toHaveBeenCalledWith(expect.objectContaining({ app: expect.anything() }), ...(name === 'onTokenRefresh' ? [expect.any(Function)] : []));
    }
  });
});

describe('devices port', () => {
  it('PUTs the registration to /devices/{deviceId}', async () => {
    fake.enqueue({ json: { data: { registered: true } } });

    await getNativeDeps().devices.putDevice('device-abc', {
      push_token: 'fcm-test-token-body',
      platform: 'ios',
      provider: 'fcm',
      app_version: '3.0.0',
      os_version: '17.4',
    });

    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].method).toBe('PUT');
    expect(fake.calls[0].url).toBe('https://portal.example.test/api/v1/devices/device-abc');
    expect(fake.calls[0].headers.authorization).toBe(`Bearer ${SESSION_TOKEN}`);
    expect(JSON.parse(String(fake.calls[0].body))).toEqual({
      push_token: 'fcm-test-token-body',
      platform: 'ios',
      provider: 'fcm',
      app_version: '3.0.0',
      os_version: '17.4',
    });
  });

  it('escapes the device id in the path', async () => {
    fake.enqueue({ json: { data: { registered: true } } });
    await getNativeDeps().devices.putDevice('a/b c', {
      push_token: 'x'.repeat(30),
      platform: 'ios',
      provider: 'fcm',
      app_version: '3.0.0',
      os_version: null,
    });
    expect(fake.calls[0].url).toBe('https://portal.example.test/api/v1/devices/a%2Fb%20c');
  });

  it('DELETEs /devices/{deviceId} with the current token, or with the bearer it is given', async () => {
    fake.enqueue({ status: 204 }, { status: 204 });

    await getNativeDeps().devices.deleteDevice('device-abc', { timeoutMs: 5_000 });
    await getNativeDeps().devices.deleteDevice('device-abc', { bearer: 'ended-session-bearer', timeoutMs: 5_000 });

    expect(fake.calls.map((call) => call.method)).toEqual(['DELETE', 'DELETE']);
    expect(fake.calls[0].url).toBe('https://portal.example.test/api/v1/devices/device-abc');
    expect(fake.calls[0].headers.authorization).toBe(`Bearer ${SESSION_TOKEN}`);
    expect(fake.calls[1].headers.authorization).toBe('Bearer ended-session-bearer');
  });

  it('a 401 on the DELETE never signs the current person out', async () => {
    const expired = jest.fn();
    const off = apiEvents.on('auth:expired', expired);
    fake.enqueue({ status: 401, json: errorBody('unauthenticated', 'Please sign in again.') });

    await expect(getNativeDeps().devices.deleteDevice('device-abc', { timeoutMs: 5_000 })).rejects.toMatchObject({ status: 401 });

    expect(expired).not.toHaveBeenCalled();
    off();
  });
});

describe('with the real ports', () => {
  it('registers through the mocked native modules and the API client', async () => {
    fake.enqueue({ json: { data: { registered: true } } });

    const result = await registerForPush({ userId: 'TEST0001' });

    expect(result).toMatchObject({ status: 'registered', registered: true });
    const put = fake.calls.find((call) => call.method === 'PUT');
    expect(put?.url).toMatch(/\/api\/v1\/devices\/[A-Za-z0-9_-]{1,64}$/);
    expect(JSON.parse(String(put?.body))).toMatchObject({ platform: 'ios', provider: 'fcm', push_token: expect.stringContaining('fcm-test-token-native') });
    expect(messaging.registerDeviceForRemoteMessages.mock.invocationCallOrder[0]).toBeLessThan(messaging.getToken.mock.invocationCallOrder[0]);
  });

  it('signs out: one DELETE, the badge cleared, nothing sent twice', async () => {
    fake.enqueue({ json: { data: { registered: true } } }, { status: 204 });
    await registerForPush({ userId: 'TEST0001' });

    const result = await unregisterForPush();

    expect(result.ok).toBe(true);
    expect(fake.calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);
    expect(notifications.setBadgeCountAsync).toHaveBeenLastCalledWith(0);
  });

  it('installs the handlers on expo-notifications alone, and never touches the Firebase message functions', async () => {
    const opened: unknown[] = [];
    const handle = installPushHandlers({ onOpen: (data) => void opened.push(data) });
    await handle.ready;

    expect(notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(notifications.addNotificationReceivedListener).toHaveBeenCalledTimes(1);
    expect(notifications.addNotificationResponseReceivedListener).toHaveBeenCalledTimes(1);
    expect(notifications.getLastNotificationResponseAsync).toHaveBeenCalledTimes(1);

    const onResponse = notifications.addNotificationResponseReceivedListener.mock.calls[0][0] as (r: unknown) => void;
    const notification: RawNotification = { request: { identifier: 'n1', content: { data: { route: '/m/tasks/5' } } } };
    onResponse({ actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER, notification });
    onResponse({ actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER, notification });
    await Promise.resolve();
    await Promise.resolve();

    expect(opened).toEqual([{ route: '/m/tasks/5' }]);
    for (const name of ['onMessage', 'onNotificationOpenedApp', 'getInitialNotification', 'setBackgroundMessageHandler']) {
      expect(messaging[name]).not.toHaveBeenCalled();
    }
    handle.remove();
  });
});
