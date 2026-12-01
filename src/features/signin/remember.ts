/**
 * "Remember me on this device": what the tick means in the app.
 *
 * On the website the box keeps the browser signed in (Laravel's remember cookie). The app has no such thing to
 * lengthen: its token is one per phone, kept in the secure store until the person signs out, and the auth core owns
 * it. What the app can offer, and what people understand by "remember me" on a phone, is who they are:
 *
 *  - ticked (the default, as on the website): after the sign-in the phone keeps the staff ID (the next sign-in starts
 *    with its prefix and number filled in), the name for the quick PIN screen and the PIN device secret. This is what
 *    the auth core has always kept after a normal sign-out, so a ticked box changes nothing there.
 *  - unticked: the session is the same while it lasts, but when it ends, for any reason (sign out, idle limit, a
 *    password changed on the web), the phone forgets that person before the sign-in screen is drawn: the staff ID, the
 *    name and the device secret of that ID are deleted. The next sign-in starts empty and has no PIN tab.
 *
 * The choice is stored on the device, in the key-value store under a `device.` name, which a sign-out does not wipe. It
 * is only written after a sign-in has succeeded, so a failed attempt never costs the remembered person their place.
 * Nothing here changes a sign-in call or the token: it reads and deletes what the auth core stored.
 */
import { kv, stored } from '@/lib/storage';

/** `false` is stored when the last sign-in was done with the box unticked; the key is absent otherwise. */
const FORGET_KEY = 'device.signin.keep';

/** Records the tick of the sign-in that has just succeeded. Never throws: the sign-in must not fail over a preference. */
export async function recordRememberChoice(remember: boolean): Promise<void> {
  try {
    if (remember) await kv.remove(FORGET_KEY);
    else await kv.set(FORGET_KEY, false);
  } catch {
    // The worst case is that a person who unticked the box is remembered after all: the old behaviour.
  }
}

/** Whether the phone is keeping the last person (true unless their sign-in was done with the box unticked). */
export async function isRemembering(): Promise<boolean> {
  return (await kv.get<boolean>(FORGET_KEY)) !== false;
}

/**
 * The staff ID to start the sign-in form with, or null: the last person who signed in, when the phone is keeping them.
 * The sign-in screen only uses it when it was not given an ID by the PIN screen.
 */
export async function rememberedStaffId(): Promise<string | null> {
  try {
    if (!(await isRemembering())) return null;
    const id = await stored.lastStaffId.get();
    return id && id.trim() !== '' ? id : null;
  } catch {
    return null;
  }
}

/**
 * Deletes what the phone kept about the last person, when that person unticked the box. Call it while nobody is signed
 * in, before the sign-in front door asks the phone who to show (the app's AuthEntryScreen does). It resolves to whether
 * anything was forgotten, and never throws. The marker is removed only when every deletion worked, so a store that failed
 * is tried again on the next visit.
 */
export async function forgetPersonUnlessRemembered(): Promise<boolean> {
  try {
    if (await isRemembering()) return false;

    let clean = true;
    const staffId = await stored.lastStaffId.get().catch(() => null);
    if (staffId) {
      try {
        await stored.deviceSecret.clear(staffId);
      } catch {
        clean = false;
      }
    }
    try {
      await stored.lastStaffId.clear();
      await stored.lastUserName.clear();
    } catch {
      clean = false;
    }

    if (clean) await kv.remove(FORGET_KEY);
    return clean;
  } catch {
    return false;
  }
}
