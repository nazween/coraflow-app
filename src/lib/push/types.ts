/**
 * Types of the push layer (see README.md in this folder).
 *
 * Every native module sits behind a small "port" below, so the logic can be tested with plain fakes. The real
 * ports are built in native.ts, the only file that imports expo-notifications, React Native Firebase, the API
 * client and the device helpers.
 */

export type PushPlatform = 'ios' | 'android';

/**
 * Where push stands on this phone, for the screens:
 *  - `unknown`      nothing has been tried yet, or the person signed out
 *  - `registering`  a registration is running
 *  - `registered`   the server has this phone's FCM token
 *  - `denied`       the person has not allowed notifications. A normal state: nothing is retried
 *  - `failed`       the permission is fine but the token or the server call failed (retries run in the background
 *                   when the failure can pass)
 */
export type PushStatus = 'unknown' | 'registering' | 'registered' | 'denied' | 'failed';

/** The data object of a push: FCM data values (type, url, notification_id, route, ...). Untrusted text. */
export type PushData = Record<string, unknown>;

export type PermissionState = 'granted' | 'denied' | 'undetermined';

/** What the app does with a notification that arrives while it is open. */
export interface PresentationBehavior {
  shouldShowBanner: boolean;
  shouldShowList: boolean;
  shouldPlaySound: boolean;
  shouldSetBadge: boolean;
}

/** The part of an expo-notifications notification the push layer reads. */
export interface RawNotification {
  request?: {
    identifier?: string;
    content?: { data?: unknown };
    trigger?: unknown;
  };
  date?: number;
}

/** A tap on a notification (or one of its actions). */
export interface RawResponse {
  actionIdentifier: string;
  notification: RawNotification;
}

export interface Subscription {
  remove(): void;
}

export interface ChannelSpec {
  id: string;
  name: string;
  /** `high` for the channel with the sound; `default` for the silent one (shown in the tray and the list, no pop-up). */
  importance: 'high' | 'default';
  /** Name of a raw resource, without the extension, or null for a channel with no sound at all. */
  sound: string | null;
  vibrationPattern: number[];
  lightColor: string;
  showBadge: boolean;
}

/** expo-notifications: permission, presentation, Android channel, badge and taps. The only library that does these. */
export interface NotificationsPort {
  /** Value of Notifications.DEFAULT_ACTION_IDENTIFIER: the action id of a plain tap. */
  readonly defaultActionIdentifier: string;
  getPermission(): Promise<PermissionState>;
  requestPermission(): Promise<PermissionState>;
  setNotificationHandler(handler: { handleNotification(notification: RawNotification): Promise<PresentationBehavior> } | null): void;
  addNotificationReceivedListener(listener: (notification: RawNotification) => void): Subscription;
  addNotificationResponseReceivedListener(listener: (response: RawResponse) => void): Subscription;
  getLastNotificationResponse(): Promise<RawResponse | null>;
  clearLastNotificationResponse(): void | Promise<void>;
  setBadgeCount(count: number): Promise<boolean>;
  dismissAllNotifications(): Promise<void>;
  setAndroidChannel(channel: ChannelSpec): Promise<void>;
  /**
   * expo-notifications' device push token listener, handed the token string. Used on Android only: there the
   * device push token IS the FCM registration token (expo's PushTokenModule reads FirebaseMessaging's token and
   * ExpoFirebaseMessagingService.onNewToken feeds it), and plugins/with-android-push-owner.js removes the service
   * that fed React Native Firebase's onTokenRefresh, so this is the only refresh signal left there.
   */
  addPushTokenListener(listener: (token: string) => void): Subscription;
}

/** React Native Firebase messaging: the FCM token and nothing else. */
export interface MessagingPort {
  registerDeviceForRemoteMessages(): Promise<void>;
  isDeviceRegisteredForRemoteMessages(): boolean;
  getAPNSToken(): Promise<string | null>;
  getToken(): Promise<string>;
  deleteToken(): Promise<void>;
  onTokenRefresh(listener: (token: string) => void): () => void;
}

/** The two device calls of /api/v1 (plan section 8). */
export interface DevicesPort {
  putDevice(deviceId: string, body: DeviceRegistrationBody): Promise<void>;
  deleteDevice(deviceId: string, options: { bearer?: string | null; timeoutMs: number }): Promise<void>;
}

export interface DeviceRegistrationBody {
  push_token: string;
  platform: PushPlatform;
  provider: 'fcm';
  app_version: string;
  os_version: string | null;
}

export interface DeviceFactsPort {
  getDeviceId(): Promise<string>;
  getDeviceInfo(): Promise<{ id: string; platform: PushPlatform; app_version: string; os_version: string | null }>;
}

/** The key-value store (src/lib/storage). `get` never throws; `set` and `remove` may. */
export interface StoragePort {
  get<T>(name: string): Promise<T | null>;
  set(name: string, value: unknown): Promise<void>;
  remove(name: string): Promise<void>;
}

export interface PushDeps {
  platform: PushPlatform;
  notifications: NotificationsPort;
  messaging: MessagingPort;
  devices: DevicesPort;
  device: DeviceFactsPort;
  storage: StoragePort;
  now(): number;
  sleep(ms: number): Promise<void>;
}

export type PushErrorCode =
  /** The old token could not be deleted, so no token is asked for (the next person must never get it). */
  | 'stale_token_delete_failed'
  /** iOS did not hand out an APNs token in time. */
  | 'apns_token_missing'
  | 'token_empty'
  | 'token_failed'
  | 'timeout';

/** An error of this folder. The message never holds a token. */
export class PushError extends Error {
  readonly code: PushErrorCode;

  constructor(code: PushErrorCode, message: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'PushError';
    this.code = code;
  }
}

export interface RegisterInput {
  /**
   * Who is signed in. Only compared with the last registration (an opaque text, never sent anywhere and never
   * logged), so a different person on the same phone registers again.
   */
  userId: string | number;
  /** Show the system permission prompt when the person has not been asked yet. Default true. */
  askPermission?: boolean;
}

export interface RegisterResult {
  status: PushStatus;
  /** The server knows this phone's token now (also true when the call was skipped). */
  registered: boolean;
  /** Nothing was sent because token, app version and person match the last registration. */
  skipped: boolean;
  /** Milliseconds until the next automatic retry, or null when none is waiting. */
  retryInMs: number | null;
  errorCode: string | null;
}

export interface UnregisterOptions {
  /**
   * The bearer of the session that is ending, when the shell has already cleared the stored one. Left out: the
   * API client's current token.
   */
  bearer?: string | null;
}

export interface UnregisterResult {
  /** The server answered the DELETE. Nothing is queued when this is false. */
  ok: boolean;
  errorCode: string | null;
}

export interface ResetResult {
  /** The FCM token was deleted. */
  ok: boolean;
  /** The delete failed, so the "stale token" flag is set and the next registration deletes first. */
  stale: boolean;
}

export interface PushHandlerCallbacks {
  /** Called once per tap on a notification, with the push data. The shell resolves it with resolveLink. */
  onOpen(data: PushData): void | Promise<void>;
  /** Called for every notification that arrives while the app is open (for example to refresh the unread count). */
  onForeground?(data: PushData): void;
}

export interface InstalledPushHandlers {
  /** Removes the listeners and the foreground handler. */
  remove(): void;
  /** Settles when the cold-start check (the notification that launched the app) has finished. */
  ready: Promise<void>;
}
