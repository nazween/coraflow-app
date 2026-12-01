import { resolveDeps } from './native';
import type { PushDeps } from './types';

/**
 * The notification sound choice of "Notifications & sounds", kept on the phone so that the foreground handler can follow it
 * without asking the server on every notification.
 *
 * The server owns the choice (`sound` of `GET` and `PUT /me/push-preferences`) and applies it to the pushes it sends: a person
 * with the sound off gets no `aps.sound` and the `push-quiet` channel. This copy only makes a notification that arrives while the
 * app is open agree with it. It is written after every GET and PUT of the screen, and read when a notification arrives.
 *
 * The key is user-scoped (no `device.` prefix): it belongs to the person, so the sign-out wipe removes it and the next person on
 * a shared phone starts from the default. Until the screen has been opened once on this phone there is no copy, and the default
 * is "sound on", which is also the server's default.
 */
export const PUSH_SOUND_KEY = 'push.sound';

/** Remembers the person's sound choice. Never throws: a failed write only means the default is used next time. */
export async function rememberPushSound(sound: boolean, overrides?: Partial<PushDeps>): Promise<void> {
  try {
    await resolveDeps(overrides).storage.set(PUSH_SOUND_KEY, sound);
  } catch {
    // Not fatal: the notification then plays its sound, which is what it did before the choice existed.
  }
}

/** The remembered choice, or true (sound on) when there is none or it cannot be read. Never throws. */
export async function readPushSound(overrides?: Partial<PushDeps>): Promise<boolean> {
  try {
    const stored = await resolveDeps(overrides).storage.get<unknown>(PUSH_SOUND_KEY);
    return typeof stored === 'boolean' ? stored : true;
  } catch {
    return true;
  }
}
