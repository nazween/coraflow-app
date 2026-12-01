/**
 * Push for the app (plan section 8, decision A1; see README.md in this folder).
 *
 *  - `registerForPush`   permission, FCM token, PUT /api/v1/devices/{deviceId}, token-refresh re-registration, retries
 *  - `unregisterForPush` sign-out: DELETE once (5 s cap), never queued; clears the badge and the tray
 *  - `resetPushToken`    deleteToken() at the end of a session; sets the "stale token" flag when it cannot
 *  - `installPushHandlers` foreground banners and taps through expo-notifications only; one onOpen per tap
 *  - `setBadge` / `clearBadge`, `ensureAndroidChannel` (both Android channels), `getFcmToken`
 *  - `getPushPermission`, `readPushSound` / `rememberPushSound`  what "Notifications & sounds" reads and keeps
 *  - `getPushStatus` / `usePushStatus`  unknown | registering | registered | denied | failed
 */
export { clearBadge, normalizeBadge, setBadge } from './badge';
export {
  PUSH_CHANNEL,
  PUSH_CHANNEL_ID,
  PUSH_CHANNEL_SOUND,
  PUSH_QUIET_CHANNEL,
  PUSH_QUIET_CHANNEL_ID,
  ensureAndroidChannel,
} from './channels';
export { FOREGROUND_BEHAVIOR, installPushHandlers, pushDataOf } from './handlers';
export { getPushPermission } from './permission';
export { PUSH_SOUND_KEY, readPushSound, rememberPushSound } from './sound';
export { IN_FLIGHT_WAIT_MS, PUSH_TOKEN_DEBOUNCE_MS, UNREGISTER_CAP_MS, registerForPush, unregisterForPush } from './register';
export { REREGISTER_AFTER_MS } from './records';
export { PUSH_RETRY_DELAYS_MS, isRetryableFailure, retryDelayFor } from './retry';
export { getPushStatus, subscribePushStatus, usePushStatus } from './status';
export { APNS_POLL_MS, APNS_POLL_TRIES, DELETE_TOKEN_CAP_MS, GET_TOKEN_CAP_MS, getFcmToken, resetPushToken } from './token';
export { PushError } from './types';
export type {
  InstalledPushHandlers,
  PermissionState,
  PushData,
  PushDeps,
  PushErrorCode,
  PushHandlerCallbacks,
  PushPlatform,
  PushStatus,
  RegisterInput,
  RegisterResult,
  ResetResult,
  UnregisterOptions,
  UnregisterResult,
} from './types';
