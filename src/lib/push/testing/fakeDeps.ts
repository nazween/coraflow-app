import type {
  ChannelSpec,
  PermissionState,
  PresentationBehavior,
  PushDeps,
  PushPlatform,
  RawNotification,
  RawResponse,
  Subscription,
} from '../types';

/**
 * Plain fakes for every port of the push layer, so a test runs without a phone. Each fake records its calls in
 * `calls` (in order, with names only) and can be told to fail or hang.
 */

export const TAP_ACTION = 'test.default.action';

/** A made-up FCM token (the real ones are about 150 characters). */
export function fakeToken(label: string): string {
  return `fcm-test-token-${label}-${'x'.repeat(30)}`;
}

/** A promise that never settles, for a call that hangs. */
export function hang<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

export interface FakeOptions {
  platform?: PushPlatform;
  permission?: PermissionState;
  /** What a permission prompt answers. */
  promptAnswer?: PermissionState;
  token?: string;
  appVersion?: string;
  osVersion?: string | null;
  deviceId?: string;
  /** APNs tokens handed out by successive getAPNSToken calls (the last one repeats). */
  apnsTokens?: (string | null)[];
  now?: number;
}

export interface FakeHarness {
  deps: PushDeps;
  calls: string[];
  /** The stored key-value pairs, as JSON text. */
  store: Map<string, string>;
  state: {
    permission: PermissionState;
    token: string;
    appVersion: string;
    clock: number;
    badge: number | null;
    channels: ChannelSpec[];
    handler: { handleNotification(n: RawNotification): Promise<PresentationBehavior> } | null;
    lastResponse: RawResponse | null;
  };
  /** The listener functions handed to the fakes. */
  listeners: {
    tokenRefresh: ((token: string) => void)[];
    /** expo-notifications' push token listeners (the Android refresh signal). */
    pushToken: ((token: string) => void)[];
    received: ((n: RawNotification) => void)[];
    response: ((r: RawResponse) => void)[];
  };
  /** Counters of what was removed. */
  removed: { tokenRefresh: number; pushToken: number; received: number; response: number };
  /** Behaviour switches for a test. */
  fail: {
    putDevice: unknown[];
    deleteDevice: unknown[];
    getToken: unknown[];
    deleteToken: unknown[];
    storageSet: boolean;
  };
  hang: { deleteDevice: boolean; deleteToken: boolean; putDevice: boolean };
  /** When set, putDevice waits for this promise before it answers (a request that is still on the wire). */
  gate: { putDevice: Promise<void> | null };
  /** Bodies and ids that reached the fake server, in order. */
  puts: { deviceId: string; body: Record<string, unknown> }[];
  deletes: { deviceId: string; bearer: string | null | undefined; timeoutMs: number }[];
  /** Fire the token-refresh listeners with a new token. */
  refreshToken(token: string): void;
  /** Change the FCM token and fire only expo-notifications' push token listeners (what Android sees). */
  changePushToken(token: string): void;
  /** Simulate a tap (the listener path). */
  tap(response: RawResponse): void;
  /** Simulate a notification arriving while the app is open. */
  arrive(notification: RawNotification): void;
}

export function makeNotification(id: string, data: Record<string, unknown> = {}): RawNotification {
  return { request: { identifier: id, content: { data }, trigger: null }, date: 1_000 };
}

export function makeResponse(id: string, data: Record<string, unknown> = {}, action: string = TAP_ACTION): RawResponse {
  return { actionIdentifier: action, notification: makeNotification(id, data) };
}

function nextFailure(queue: unknown[]): unknown | undefined {
  return queue.length > 0 ? queue.shift() : undefined;
}

export function createFakeDeps(options: FakeOptions = {}): FakeHarness {
  const platform = options.platform ?? 'ios';
  const calls: string[] = [];
  const store = new Map<string, string>();
  const apnsTokens = options.apnsTokens ?? ['apns-test-token'];
  let apnsIndex = 0;
  let remoteRegistered = false;

  const harness = {
    calls,
    store,
    state: {
      permission: options.permission ?? 'granted',
      token: options.token ?? fakeToken('one'),
      appVersion: options.appVersion ?? '3.0.0',
      clock: options.now ?? 1_700_000_000_000,
      badge: null as number | null,
      channels: [] as ChannelSpec[],
      handler: null as FakeHarness['state']['handler'],
      lastResponse: null as RawResponse | null,
    },
    listeners: { tokenRefresh: [], pushToken: [], received: [], response: [] } as FakeHarness['listeners'],
    removed: { tokenRefresh: 0, pushToken: 0, received: 0, response: 0 },
    fail: { putDevice: [], deleteDevice: [], getToken: [], deleteToken: [], storageSet: false } as FakeHarness['fail'],
    hang: { deleteDevice: false, deleteToken: false, putDevice: false },
    gate: { putDevice: null as Promise<void> | null },
    puts: [] as FakeHarness['puts'],
    deletes: [] as FakeHarness['deletes'],
  };

  const subscription = (kind: 'received' | 'response' | 'pushToken'): Subscription => ({
    remove: () => {
      harness.removed[kind] += 1;
    },
  });

  const deps: PushDeps = {
    platform,
    notifications: {
      defaultActionIdentifier: TAP_ACTION,
      async getPermission() {
        calls.push('notifications.getPermission');
        return harness.state.permission;
      },
      async requestPermission() {
        calls.push('notifications.requestPermission');
        harness.state.permission = options.promptAnswer ?? 'granted';
        return harness.state.permission;
      },
      setNotificationHandler(handler) {
        calls.push(handler ? 'notifications.setNotificationHandler' : 'notifications.clearNotificationHandler');
        harness.state.handler = handler;
      },
      addNotificationReceivedListener(listener) {
        calls.push('notifications.addNotificationReceivedListener');
        harness.listeners.received.push(listener);
        return subscription('received');
      },
      addNotificationResponseReceivedListener(listener) {
        calls.push('notifications.addNotificationResponseReceivedListener');
        harness.listeners.response.push(listener);
        return subscription('response');
      },
      async getLastNotificationResponse() {
        calls.push('notifications.getLastNotificationResponse');
        return harness.state.lastResponse;
      },
      clearLastNotificationResponse() {
        calls.push('notifications.clearLastNotificationResponse');
        harness.state.lastResponse = null;
      },
      async setBadgeCount(count) {
        calls.push('notifications.setBadgeCount');
        harness.state.badge = count;
        return true;
      },
      async dismissAllNotifications() {
        calls.push('notifications.dismissAllNotifications');
      },
      async setAndroidChannel(channel) {
        calls.push('notifications.setAndroidChannel');
        harness.state.channels.push(channel);
      },
      addPushTokenListener(listener) {
        calls.push('notifications.addPushTokenListener');
        harness.listeners.pushToken.push(listener);
        return subscription('pushToken');
      },
    },
    messaging: {
      async registerDeviceForRemoteMessages() {
        calls.push('messaging.registerDeviceForRemoteMessages');
        remoteRegistered = true;
      },
      isDeviceRegisteredForRemoteMessages() {
        return remoteRegistered;
      },
      async getAPNSToken() {
        calls.push('messaging.getAPNSToken');
        const token = apnsTokens[Math.min(apnsIndex, apnsTokens.length - 1)];
        apnsIndex += 1;
        return token;
      },
      async getToken() {
        calls.push('messaging.getToken');
        const failure = nextFailure(harness.fail.getToken);
        if (failure !== undefined) throw failure;
        return harness.state.token;
      },
      async deleteToken() {
        calls.push('messaging.deleteToken');
        if (harness.hang.deleteToken) return hang<void>();
        const failure = nextFailure(harness.fail.deleteToken);
        if (failure !== undefined) throw failure;
        harness.state.token = fakeToken(`after-delete-${calls.length}`);
      },
      onTokenRefresh(listener) {
        calls.push('messaging.onTokenRefresh');
        harness.listeners.tokenRefresh.push(listener);
        return () => {
          harness.removed.tokenRefresh += 1;
        };
      },
    },
    devices: {
      async putDevice(deviceId, body) {
        calls.push('devices.put');
        harness.puts.push({ deviceId, body: { ...body } });
        if (harness.hang.putDevice) return hang<void>();
        if (harness.gate.putDevice) await harness.gate.putDevice;
        const failure = nextFailure(harness.fail.putDevice);
        if (failure !== undefined) throw failure;
      },
      async deleteDevice(deviceId, opts) {
        calls.push('devices.delete');
        harness.deletes.push({ deviceId, bearer: opts.bearer, timeoutMs: opts.timeoutMs });
        if (harness.hang.deleteDevice) return hang<void>();
        const failure = nextFailure(harness.fail.deleteDevice);
        if (failure !== undefined) throw failure;
      },
    },
    device: {
      async getDeviceId() {
        return options.deviceId ?? 'device-test-1';
      },
      async getDeviceInfo() {
        return {
          id: options.deviceId ?? 'device-test-1',
          platform,
          app_version: harness.state.appVersion,
          os_version: options.osVersion === undefined ? '17.4' : options.osVersion,
        };
      },
    },
    storage: {
      async get<T>(name: string): Promise<T | null> {
        const text = store.get(name);
        return text === undefined ? null : (JSON.parse(text) as T);
      },
      async set(name: string, value: unknown) {
        if (harness.fail.storageSet) throw new Error('storage write failed');
        store.set(name, JSON.stringify(value));
      },
      async remove(name: string) {
        store.delete(name);
      },
    },
    now: () => harness.state.clock,
    sleep: async () => undefined,
  };

  return {
    ...harness,
    deps,
    refreshToken(token: string) {
      harness.state.token = token;
      for (const listener of harness.listeners.tokenRefresh) listener(token);
    },
    changePushToken(token: string) {
      harness.state.token = token;
      for (const listener of harness.listeners.pushToken) listener(token);
    },
    tap(response: RawResponse) {
      for (const listener of harness.listeners.response) listener(response);
    },
    arrive(notification: RawNotification) {
      for (const listener of harness.listeners.received) listener(notification);
    },
  };
}
