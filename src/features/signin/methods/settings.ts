/**
 * Which of the optional sign-in methods the server has switched on (GET /settings/app, `signin`). All three are off
 * by default until the owner has verified them live, so every doubt counts as "off": while the answer is on its way,
 * when the request fails, and for a switch the answer does not carry.
 *
 * The screen that renders SigninMethods can pass the switches it already has (`signin` prop); the shell registers the
 * component without props, so by default this reads the public settings itself and keeps the answer for five minutes
 * (the same time the shell keeps its own copy). A failed read is tried again every 30 seconds while the screen is open,
 * and at once when the app comes back to the foreground, so a phone that was offline when the screen opened shows its
 * methods once the connection returns.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getAppSettings, type AppSettings } from '@/lib/auth';

export type SigninSwitches = Pick<AppSettings['signin'], 'passkey' | 'google' | 'apple'>;

/** What may be passed in: the `signin` block of the settings, whole or in part. */
export type SigninSwitchesInput = Partial<AppSettings['signin']>;

export const NO_METHODS: SigninSwitches = { passkey: false, google: false, apple: false };

const FRESH_MS = 5 * 60 * 1000;

/** How long after a failed read the hook asks again. */
export const RETRY_MS = 30 * 1000;

interface Read {
  value: SigninSwitches;
  /** False when the server could not be read (the value is then "all off"). */
  ok: boolean;
}

let cached: { at: number; value: SigninSwitches } | null = null;
let pending: Promise<Read> | null = null;

/** Only a literal `true` switches a method on. */
export function normalizeSwitches(input: SigninSwitchesInput | null | undefined): SigninSwitches {
  return { passkey: input?.passkey === true, google: input?.google === true, apple: input?.apple === true };
}

function freshValue(): SigninSwitches | null {
  return cached !== null && Date.now() - cached.at < FRESH_MS ? cached.value : null;
}

function readSwitches(): Promise<Read> {
  const fresh = freshValue();
  if (fresh) return Promise.resolve({ value: fresh, ok: true });
  if (!pending) {
    pending = getAppSettings()
      .then((settings): Read => {
        const value = normalizeSwitches(settings.signin);
        cached = { at: Date.now(), value };
        return { value, ok: true };
      })
      .catch((): Read => ({ value: NO_METHODS, ok: false }))
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

/** The switches from the server, from the cache while it is fresh. Never rejects: a failed read answers "all off". */
export async function loadSigninSwitches(): Promise<SigninSwitches> {
  return (await readSwitches()).value;
}

/** The switches to show buttons for: the ones passed in, else the server's (all off until they arrive). */
export function useSigninSwitches(given?: SigninSwitchesInput | null): SigninSwitches {
  const passedIn = given !== undefined && given !== null;
  const [loaded, setLoaded] = useState<SigninSwitches>(() => freshValue() ?? NO_METHODS);

  useEffect(() => {
    if (passedIn) return undefined;
    let current = true;
    let failed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const read = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      void readSwitches().then(({ value, ok }) => {
        if (!current) return;
        setLoaded(value);
        failed = !ok;
        // One timer at a time: two reads in flight together share one request and answer twice.
        if (failed && timer === null) timer = setTimeout(read, RETRY_MS);
      });
    };

    read();
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active' && failed) read();
    });
    return () => {
      current = false;
      if (timer !== null) clearTimeout(timer);
      foreground.remove();
    };
  }, [passedIn]);

  return passedIn ? normalizeSwitches(given) : loaded;
}

/** For tests: forgets the cached answer. */
export function resetSigninSwitchesForTests(): void {
  cached = null;
  pending = null;
}
