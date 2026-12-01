/**
 * Storage for the app (see README.md in this folder):
 *
 *  - `secure`  : secrets in the Keychain / Keystore (expo-secure-store), names namespaced "coraflow.<name>"
 *  - `kv`      : small JSON values in AsyncStorage, keys prefixed "coraflow:"
 *  - `stored`  : typed accessors on top of both (token, deviceSecret, lastStaffId, lastUserName,
 *                biometricEnabled, sharedMode, handoffDone, pendingLogouts)
 *  - `registerWipeHook` / `wipeUserData`: one call that clears what belongs to the person who used the app
 */
export { StorageError } from './errors';
export type { StorageArea, StorageErrorInfo, StorageOperation } from './errors';
export { DEVICE_KV_KEYS, DEVICE_KV_PREFIXES, isDeviceKey, kv } from './kv';
export { secure } from './secure';
export { MAX_PENDING_LOGOUTS, stored } from './stored';
export type { PendingLogout } from './stored';
export { WIPE_HOOK_TIMEOUT_MS, registerWipeHook, wipeUserData } from './wipe';
export type { WipeHook, WipeOptions } from './wipe';
