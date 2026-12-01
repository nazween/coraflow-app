import { resolveChimeDeps } from './native';
import type { ChimeDeps } from './types';

/**
 * The local sound preferences: the things about sound that belong to this phone and not to the person's account, so the server
 * knows nothing of them.
 *
 * "Play a chime when the app opens" is stored under a `device.` key. That keeps it through a sign-out (it is the phone's own
 * habit, like the theme), and lets the app read it at launch before anybody has signed in. It is on by default.
 *
 * Reads never throw: a missing, unreadable or wrong-typed value is the default.
 */
export const APP_OPEN_CHIME_KEY = 'device.sound.appOpenChime';

export async function readAppOpenChime(overrides?: Partial<ChimeDeps>): Promise<boolean> {
  try {
    const stored = await resolveChimeDeps(overrides).storage.get<unknown>(APP_OPEN_CHIME_KEY);
    return typeof stored === 'boolean' ? stored : true;
  } catch {
    return true;
  }
}

/** Saves the choice. Throws when the phone cannot write it, so that the screen can say the switch did not stick. */
export async function writeAppOpenChime(on: boolean, overrides?: Partial<ChimeDeps>): Promise<void> {
  await resolveChimeDeps(overrides).storage.set(APP_OPEN_CHIME_KEY, on);
}
