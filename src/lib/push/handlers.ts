import { ensureAndroidChannel } from './channels';
import { resolveDeps } from './native';
import { LAST_OPENED_KEY } from './records';
import { readPushSound } from './sound';
import type { InstalledPushHandlers, PushData, PushDeps, PushHandlerCallbacks, PresentationBehavior, RawNotification, RawResponse } from './types';
import { BoundedSet, fingerprint } from './util';

/**
 * How many tap identifiers are remembered for de-duplication. A person never taps this many notifications
 * between two identical deliveries; the bound only keeps the memory flat.
 */
const SEEN_LIMIT = 50;

/**
 * Foreground notifications look the same on both platforms: a banner, in the list, with the sound. The sound is the one
 * part a person can change: `shouldPlaySound` follows their "Notification sound" choice (see sound.ts), and this is its default.
 */
export const FOREGROUND_BEHAVIOR: PresentationBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  // iOS: apply the unread count the server puts in aps.badge.
  shouldSetBadge: true,
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The push data object of a notification. FCM data keys arrive in `content.data`; on a cold start from a remote
 * push they can sit in `trigger.payload` (iOS, next to `aps`) or `trigger.remoteMessage.data` (Android) instead.
 * The result is a fresh plain object; nothing is logged.
 */
export function pushDataOf(notification: RawNotification | null | undefined): PushData {
  const request = notification?.request;
  const fromContent = request?.content?.data;
  if (isObject(fromContent) && Object.keys(fromContent).length > 0) return { ...fromContent };

  const trigger = request?.trigger;
  if (isObject(trigger)) {
    if (isObject(trigger.payload)) {
      const { aps: _aps, ...rest } = trigger.payload;
      if (Object.keys(rest).length > 0) return rest;
    }
    const remote = trigger.remoteMessage;
    if (isObject(remote) && isObject(remote.data) && Object.keys(remote.data).length > 0) return { ...remote.data };
  }
  return {};
}

/** The identity of one notification, for de-duplicating taps. */
function responseKey(response: RawResponse): string {
  const identifier = response.notification?.request?.identifier;
  if (typeof identifier === 'string' && identifier !== '') return `id:${identifier}`;
  // No identifier (not seen in practice): the delivery time and the data stand in for it.
  return `data:${response.notification?.date ?? 0}:${JSON.stringify(pushDataOf(response.notification))}`;
}

let installed: InstalledPushHandlers | null = null;

/**
 * Wires the notification handling of the whole app. Call it once at start-up (the shell does). Presentation and
 * taps go through expo-notifications ONLY: no onMessage, onNotificationOpenedApp or getInitialNotification of
 * React Native Firebase is used, so the two libraries cannot both report one tap.
 *
 *  - Foreground: every notification is shown as a banner (with sound, in the list) on both platforms, and
 *    `onForeground(data)` is called for it. The sound follows the person's "Notification sound" choice.
 *  - Taps, from any state, call `onOpen(data)` exactly once per notification:
 *      foreground / background  addNotificationResponseReceivedListener
 *      cold start               getLastNotificationResponseAsync, read once at install
 *    A guard by notification identifier drops a second report of the same tap, and the last opened one is
 *    remembered across launches, so starting the app again from the same old notification does not open it twice.
 *  - Creates the Android channels.
 *
 * Calling it again replaces the earlier install. Returns `remove()` and `ready` (the cold-start check).
 */
export function installPushHandlers(callbacks: PushHandlerCallbacks, overrides?: Partial<PushDeps>): InstalledPushHandlers {
  installed?.remove();

  const deps = resolveDeps(overrides);
  const { notifications, storage } = deps;
  const seen = new BoundedSet(SEEN_LIMIT);
  let removed = false;

  void ensureAndroidChannel(deps);

  notifications.setNotificationHandler({
    // The sound follows the choice kept on this phone (default: on). Reading it never fails and never waits on the network.
    handleNotification: async () => ({ ...FOREGROUND_BEHAVIOR, shouldPlaySound: await readPushSound(deps) }),
  });

  const receivedSubscription = notifications.addNotificationReceivedListener((notification) => {
    if (removed || !callbacks.onForeground) return;
    try {
      callbacks.onForeground(pushDataOf(notification));
    } catch {
      // The shell's callback must not break the notification pipeline.
    }
  });

  /** Reports one tap to the shell, once. `checkStored` is for the cold start, which can replay an old tap. */
  const deliver = async (response: RawResponse, checkStored: boolean): Promise<void> => {
    if (removed) return;
    if (response.actionIdentifier !== notifications.defaultActionIdentifier) return;
    const key = responseKey(response);
    if (seen.has(key)) return;
    // Marked before anything is awaited, so the other path (listener or cold start) finds it taken.
    seen.add(key);
    const stamp = fingerprint(key);
    if (checkStored) {
      const last = await storage.get<unknown>(LAST_OPENED_KEY);
      if (last === stamp) return;
    }
    if (removed) return;
    void storage.set(LAST_OPENED_KEY, stamp).catch(() => undefined);
    try {
      await callbacks.onOpen(pushDataOf(response.notification));
    } catch {
      // The shell decides what a failed open means; nothing here may throw into the native listener.
    }
  };

  const responseSubscription = notifications.addNotificationResponseReceivedListener((response) => {
    void deliver(response, false);
  });

  const ready = (async () => {
    try {
      const last = await notifications.getLastNotificationResponse();
      if (last) await deliver(last, true);
    } catch {
      // No cold-start tap to report.
    }
    try {
      await notifications.clearLastNotificationResponse();
    } catch {
      // An older native module: harmless.
    }
  })();

  const handle: InstalledPushHandlers = {
    ready,
    remove() {
      if (removed) return;
      removed = true;
      receivedSubscription.remove();
      responseSubscription.remove();
      notifications.setNotificationHandler(null);
      if (installed === handle) installed = null;
    },
  };
  installed = handle;
  return handle;
}

/** For tests: forget the install without touching the native side. */
export function resetPushHandlersForTests(): void {
  installed = null;
}
