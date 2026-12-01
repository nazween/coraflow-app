import * as SecureStore from 'expo-secure-store';

import { StorageError, slotOf, toStorageError } from './errors';

/** Every secure key is "coraflow.<name>". */
const NAMESPACE = 'coraflow.';

/** What expo-secure-store accepts: letters, digits, ".", "-" and "_". */
const NAME_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * The item is readable after the first unlock since boot (so a push that wakes the app can still log a session
 * out) and is never copied to another phone by a backup or a restore.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

function keyFor(name: string): string {
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
    throw new StorageError({ area: 'secure', operation: 'validate' }, 'Secure store refused an invalid name');
  }
  return NAMESPACE + name;
}

/**
 * Thin wrapper over expo-secure-store. Names are namespaced and checked. Every failure is a StorageError
 * that holds no value (see errors.ts), so nothing secret can travel inside an error.
 */
export const secure = {
  /** The stored text, or null when nothing is stored under this name. */
  async get(name: string): Promise<string | null> {
    const key = keyFor(name);
    try {
      return await SecureStore.getItemAsync(key, OPTIONS);
    } catch (cause) {
      throw toStorageError('secure', 'read', name, cause);
    }
  },

  async set(name: string, value: string): Promise<void> {
    const key = keyFor(name);
    if (typeof value !== 'string') {
      throw new StorageError({ area: 'secure', operation: 'validate', slot: slotOf(name) });
    }
    try {
      await SecureStore.setItemAsync(key, value, OPTIONS);
    } catch (cause) {
      throw toStorageError('secure', 'write', name, cause);
    }
  },

  /** Removes the item. Removing an item that is not there is not an error. */
  async delete(name: string): Promise<void> {
    const key = keyFor(name);
    try {
      await SecureStore.deleteItemAsync(key, OPTIONS);
    } catch (cause) {
      throw toStorageError('secure', 'delete', name, cause);
    }
  },
};
