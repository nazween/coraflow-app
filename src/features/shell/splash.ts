/**
 * The splash screen stays up until two things are true: the brand fonts have loaded (or failed: the system font then
 * stands in), and the boot gate has put the app on the right screen. A time limit guards against a hang, so the person
 * is never stuck on the splash screen.
 */
import * as SplashScreen from 'expo-splash-screen';

/** The splash never stays longer than this: the hand-off takes up to about 8 s plus its redeem call. */
export const SPLASH_MAX_MS = 20_000;

let fontsReady = false;
let gateSettled = false;
let hidden = false;
let held = false;
let limit: ReturnType<typeof setTimeout> | null = null;

/** Keeps the native splash screen up. Call once at start-up, before the first render. */
export function holdSplash(): void {
  if (held) return;
  held = true;
  void Promise.resolve(SplashScreen.preventAutoHideAsync()).catch(() => undefined);
  limit = setTimeout(hide, SPLASH_MAX_MS);
  // A pending limit must never keep a test runner (or anything else) alive.
  (limit as { unref?: () => void }).unref?.();
}

function hide(): void {
  if (hidden) return;
  hidden = true;
  if (limit) clearTimeout(limit);
  limit = null;
  void Promise.resolve(SplashScreen.hideAsync()).catch(() => undefined);
}

function maybeHide(): void {
  if (fontsReady && gateSettled) hide();
}

export function markFontsReady(): void {
  fontsReady = true;
  maybeHide();
}

export function markGateSettled(): void {
  gateSettled = true;
  maybeHide();
}

/** For tests. */
export function resetSplashForTests(): void {
  fontsReady = false;
  gateSettled = false;
  hidden = false;
  held = false;
  if (limit) clearTimeout(limit);
  limit = null;
}
