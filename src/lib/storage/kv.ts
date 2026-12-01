import AsyncStorage from '@react-native-async-storage/async-storage';

import { StorageError, slotOf, toStorageError } from './errors';

/** Every key-value key is "coraflow:<name>"; other keys in AsyncStorage (for example the query cache) are not ours. */
const PREFIX = 'coraflow:';

/**
 * Names that belong to the phone and not to the person using it, so a sign-out keeps them: the device id, the
 * launch hand-off flag and the theme and haptics preferences. Names starting with one of the prefixes below are
 * kept too, which lets a feature add a device-wide setting ("device.<thing>") without editing this file.
 * Everything else is user-scoped and is removed by kv.clearUser().
 */
export const DEVICE_KV_KEYS = ['deviceId', 'handoffDone', 'theme', 'haptics'] as const;
export const DEVICE_KV_PREFIXES = ['device.', 'theme.', 'haptics.'] as const;

export function isDeviceKey(name: string): boolean {
  return (DEVICE_KV_KEYS as readonly string[]).includes(name) || DEVICE_KV_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function keyFor(name: string): string {
  if (typeof name !== 'string' || name === '') {
    throw new StorageError({ area: 'kv', operation: 'validate' }, 'Key-value store refused an empty name');
  }
  return PREFIX + name;
}

/** The stored value, or `fallback` (default null) when nothing usable is stored. Never throws. */
async function get<T>(name: string, fallback?: undefined): Promise<T | null>;
async function get<T>(name: string, fallback: T): Promise<T>;
async function get<T>(name: string, fallback: T | null = null): Promise<T | null> {
  try {
    const text = await AsyncStorage.getItem(keyFor(name));
    if (text === null || text === undefined) return fallback;
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

async function remove(name: string): Promise<void> {
  const key = keyFor(name);
  try {
    await AsyncStorage.removeItem(key);
  } catch (cause) {
    throw toStorageError('kv', 'delete', name, cause);
  }
}

/** Stores `value` as JSON. Setting `undefined` removes the key. */
async function set(name: string, value: unknown): Promise<void> {
  const key = keyFor(name);
  if (value === undefined) {
    return remove(name);
  }
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    throw new StorageError({ area: 'kv', operation: 'serialise', slot: slotOf(name) });
  }
  if (text === undefined) {
    // A function or symbol has no JSON form; refuse it instead of writing the word "undefined".
    throw new StorageError({ area: 'kv', operation: 'serialise', slot: slotOf(name) });
  }
  try {
    await AsyncStorage.setItem(key, text);
  } catch (cause) {
    throw toStorageError('kv', 'write', name, cause);
  }
}

/** Removes every user-scoped key and keeps the device-scoped ones (see DEVICE_KV_KEYS). */
async function clearUser(): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const doomed = keys.filter((key) => key.startsWith(PREFIX) && !isDeviceKey(key.slice(PREFIX.length)));
    if (doomed.length > 0) await AsyncStorage.multiRemove(doomed);
  } catch (cause) {
    throw toStorageError('kv', 'delete', 'clearUser', cause);
  }
}

/**
 * JSON key-value store over AsyncStorage. It is for small, non-secret data (drafts, the cached "me", preferences);
 * anything secret goes to `secure`. Reads never throw: a missing, unreadable or corrupt value gives the fallback.
 */
export const kv = { get, set, remove, clearUser };
