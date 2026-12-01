import { StorageError } from './errors';
import { kv } from './kv';
import { stored } from './stored';

export interface WipeOptions {
  /**
   * true  (normal sign-out): the PIN device secrets and the last staff id and name stay, so the PIN still works
   *       on this phone.
   * false (shared-device mode, "End shift"): they are deleted too, and the next person finds nothing.
   */
  keepDeviceSecrets: boolean;
}

/** A hook clears one more place that holds user data (query cache, outbox, downloaded files, ...). */
export type WipeHook = (options: WipeOptions) => void | Promise<void>;

/** A hook that has not finished after this long is given up on, so that "End shift" can never hang on it. */
export const WIPE_HOOK_TIMEOUT_MS = 10_000;

// A Map keeps the order in which names were first registered; registering a name again swaps the function only.
const hooks = new Map<string, WipeHook>();

/**
 * Registers a hook that wipeUserData() calls, in registration order, after the storage itself is cleared.
 * Registering the same name again replaces the earlier hook (a reload does not add it twice). Returns a function
 * that removes this registration.
 */
export function registerWipeHook(name: string, fn: WipeHook): () => void {
  hooks.set(name, fn);
  return () => {
    if (hooks.get(name) === fn) hooks.delete(name);
  };
}

/** Logs the hook's name and nothing the hook threw: an error message can hold user data. */
function logHookFailure(name: string, why: 'failed' | 'timed out'): void {
  console.warn(`[storage] wipe hook "${name}" ${why}`);
}

async function runHook(name: string, fn: WipeHook, options: WipeOptions): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = Symbol('timeout');
  try {
    const outcome = await Promise.race([
      Promise.resolve().then(() => fn(options)),
      new Promise<typeof timedOut>((resolve) => {
        timer = setTimeout(() => resolve(timedOut), WIPE_HOOK_TIMEOUT_MS);
      }),
    ]);
    if (outcome === timedOut) logHookFailure(name, 'timed out');
  } catch {
    logHookFailure(name, 'failed');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function wipe(options: WipeOptions): Promise<void> {
  const failedSteps: string[] = [];
  const step = async (name: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch {
      failedSteps.push(name);
    }
  };

  // The bearer first: nothing else matters if the session cannot be left behind.
  await step('token', () => stored.token.clear());
  if (!options.keepDeviceSecrets) {
    await step('deviceSecrets', () => stored.deviceSecret.clearAll());
    await step('lastStaffId', () => stored.lastStaffId.clear());
    await step('lastUserName', () => stored.lastUserName.clear());
  }
  await step('userData', () => kv.clearUser());

  // Not touched on purpose: pendingLogouts (only the auth core removes entries, once the server confirmed the
  // logout), sharedMode and biometricEnabled (settings of the phone), and the device-scoped key-value items.

  for (const [name, fn] of [...hooks]) {
    await runHook(name, fn, options);
  }

  if (failedSteps.length > 0) {
    // Reported only after the hooks ran, so one stuck step cannot leave the other places full.
    throw new StorageError({ area: 'wipe', operation: 'delete' }, `Wipe incomplete: ${failedSteps.join(', ')}`);
  }
}

// Overlapping wipes (a 401 during "End shift") run one after the other, so no hook runs twice at the same time.
let tail: Promise<unknown> = Promise.resolve();

/**
 * Clears everything that belongs to the person who used the app: the token, the user-scoped key-value items
 * and, through the registered hooks, the query cache, the outbox and anything else. It resolves even when a
 * hook throws or hangs. It rejects only when the token, the device secrets or the key-value items could not be
 * removed (after everything else was attempted); the error holds no value.
 *
 * It never clears pendingLogouts.
 */
export function wipeUserData(options: WipeOptions = { keepDeviceSecrets: true }): Promise<void> {
  const result = tail.then(() => wipe({ keepDeviceSecrets: options.keepDeviceSecrets !== false }));
  tail = result.catch(() => undefined);
  return result;
}
