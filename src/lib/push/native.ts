import {
  deleteToken,
  getAPNSToken,
  getMessaging,
  getToken,
  isDeviceRegisteredForRemoteMessages,
  onTokenRefresh,
  registerDeviceForRemoteMessages,
} from '@react-native-firebase/messaging';
import * as Notifications from 'expo-notifications';

import { env } from '@/env';
import { api } from '@/lib/api';
import { getDeviceId, getDeviceInfo } from '@/lib/device';
import { kv } from '@/lib/storage';

import type { PermissionState, PushDeps, RawNotification, RawResponse } from './types';

/**
 * The real ports: the only file of this folder that imports expo-notifications, React Native Firebase, the API
 * client, the device helpers and the key-value store. Everything else takes a PushDeps, so tests pass fakes.
 *
 * expo-notifications is the ONLY library that presents notifications and reports taps. React Native Firebase is
 * used for the token alone (getToken, onTokenRefresh, deleteToken, registerDeviceForRemoteMessages, getAPNSToken):
 * no onMessage, onNotificationOpenedApp or getInitialNotification is imported anywhere. On Android the token-change
 * signal comes from expo-notifications' addPushTokenListener instead (see register.ts).
 */

function permissionOf(status: Notifications.NotificationPermissionsStatus): PermissionState {
  if (status.granted) return 'granted';
  // iOS provisional and ephemeral authorisations still deliver (quietly): treat them as allowed.
  const ios = status.ios?.status;
  if (ios === Notifications.IosAuthorizationStatus.PROVISIONAL || ios === Notifications.IosAuthorizationStatus.EPHEMERAL) {
    return 'granted';
  }
  return String(status.status) === 'denied' ? 'denied' : 'undetermined';
}

function buildNativeDeps(): PushDeps {
  return {
    platform: env.platform,
    notifications: {
      defaultActionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
      async getPermission() {
        return permissionOf(await Notifications.getPermissionsAsync());
      },
      async requestPermission() {
        return permissionOf(
          await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } }),
        );
      },
      setNotificationHandler(handler) {
        Notifications.setNotificationHandler(
          handler ? { handleNotification: (notification) => handler.handleNotification(notification as unknown as RawNotification) } : null,
        );
      },
      addNotificationReceivedListener(listener) {
        return Notifications.addNotificationReceivedListener((notification) => listener(notification as unknown as RawNotification));
      },
      addNotificationResponseReceivedListener(listener) {
        return Notifications.addNotificationResponseReceivedListener((response) => listener(response as unknown as RawResponse));
      },
      async getLastNotificationResponse() {
        return ((await Notifications.getLastNotificationResponseAsync()) as unknown as RawResponse | null) ?? null;
      },
      clearLastNotificationResponse() {
        Notifications.clearLastNotificationResponse();
      },
      setBadgeCount(count) {
        return Notifications.setBadgeCountAsync(count);
      },
      dismissAllNotifications() {
        return Notifications.dismissAllNotificationsAsync();
      },
      async setAndroidChannel(channel) {
        await Notifications.setNotificationChannelAsync(channel.id, {
          name: channel.name,
          importance: channel.importance === 'high' ? Notifications.AndroidImportance.HIGH : Notifications.AndroidImportance.DEFAULT,
          // null is "no sound at all" (the quiet channel); a name is the raw resource.
          sound: channel.sound,
          vibrationPattern: channel.vibrationPattern,
          lightColor: channel.lightColor,
          showBadge: channel.showBadge,
        });
      },
      addPushTokenListener(listener) {
        // On Android `data` is the FCM registration token string (type 'android'); anything else is ignored.
        return Notifications.addPushTokenListener((token) => {
          if (typeof token.data === 'string' && token.data !== '') listener(token.data);
        });
      },
    },
    messaging: {
      registerDeviceForRemoteMessages: () => registerDeviceForRemoteMessages(getMessaging()),
      isDeviceRegisteredForRemoteMessages: () => isDeviceRegisteredForRemoteMessages(getMessaging()),
      getAPNSToken: () => getAPNSToken(getMessaging()),
      getToken: () => getToken(getMessaging()),
      deleteToken: () => deleteToken(getMessaging()),
      onTokenRefresh: (listener) => onTokenRefresh(getMessaging(), listener),
    },
    devices: {
      async putDevice(deviceId, body) {
        await api.put(`/devices/${encodeURIComponent(deviceId)}`, body);
      },
      async deleteDevice(deviceId, options) {
        // Silent: a 401 for the session that is ending must never sign anybody out. A bearer given by the shell is
        // sent as it is; without one the client's current token is used.
        await api.request('DELETE', `/devices/${encodeURIComponent(deviceId)}`, {
          silent: true,
          timeoutMs: options.timeoutMs,
          token: options.bearer ?? undefined,
        });
      },
    },
    device: {
      getDeviceId,
      async getDeviceInfo() {
        const info = await getDeviceInfo();
        return { id: info.id, platform: info.platform, app_version: info.app_version, os_version: info.os_version };
      },
    },
    storage: {
      get: <T>(name: string) => kv.get<T>(name),
      set: (name, value) => kv.set(name, value),
      remove: (name) => kv.remove(name),
    },
    now: () => Date.now(),
    sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  };
}

let nativeDeps: PushDeps | null = null;

/** The real ports, built on first use. */
export function getNativeDeps(): PushDeps {
  if (nativeDeps === null) nativeDeps = buildNativeDeps();
  return nativeDeps;
}

/** The real ports with any of them replaced (tests, or a shell with its own storage). */
export function resolveDeps(overrides?: Partial<PushDeps>): PushDeps {
  return overrides ? { ...getNativeDeps(), ...overrides } : getNativeDeps();
}
