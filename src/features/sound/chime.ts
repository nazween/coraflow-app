import { resolveChimeDeps } from './native';
import { readAppOpenChime } from './preferences';
import type { ChimeDeps } from './types';

/**
 * The app-open chime: a short, soft sound as the app starts (see README.md in this folder).
 *
 *  - `playAppOpenChimeOnce()` is what the boot gate calls when it first puts the app on a real screen. It plays at most once per
 *    cold start: the first call takes the turn, whatever it ends in, so a later return from the background, a lock screen or a
 *    sign-out never plays it again. (The state is the JavaScript runtime's own: a new launch starts fresh.)
 *  - `playAppOpenChime()` plays it now, for the preview when the person switches the chime on.
 *
 * Neither throws or rejects, and nothing waits on them: the boot gate calls them without awaiting. Every way a sound can fail
 * (no native module, no audio session, no asset) ends in the result "failed" and nothing else.
 */

/** The result, for tests and for the preview. */
export type ChimeResult = 'played' | 'off' | 'already' | 'failed';

/** A player that never reports its end is released after this long (the chime lasts well under a second). */
export const RELEASE_AFTER_MS = 4_000;

let taken = false;

/** Plays the chime now when the person has it switched on. Never throws. */
export async function playAppOpenChime(overrides?: Partial<ChimeDeps>): Promise<Exclude<ChimeResult, 'already'>> {
  try {
    const deps = resolveChimeDeps(overrides);
    if (!(await readAppOpenChime(deps))) return 'off';

    // The silent switch and other audio first: when the mode cannot be set the chime is not played at all.
    await deps.audio.configure();
    const player = await deps.audio.createPlayer();

    let stopListening: () => void = () => undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const release = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      try {
        stopListening();
      } catch {
        // The listener is gone either way.
      }
      try {
        player.remove();
      } catch {
        // Already released.
      }
    };

    try {
      stopListening = player.onFinished(release);
      timer = setTimeout(release, RELEASE_AFTER_MS);
      // A pending timer must never keep a test runner (or anything else) alive.
      (timer as { unref?: () => void }).unref?.();
      player.play();
    } catch (error) {
      release();
      throw error;
    }
    return 'played';
  } catch {
    return 'failed';
  }
}

/** Plays the chime the first time it is called in this run, and answers "already" after that. Never throws. */
export function playAppOpenChimeOnce(overrides?: Partial<ChimeDeps>): Promise<ChimeResult> {
  if (taken) return Promise.resolve('already');
  taken = true;
  return playAppOpenChime(overrides);
}

/** For tests: back to a fresh launch. */
export function resetChimeForTests(): void {
  taken = false;
}
