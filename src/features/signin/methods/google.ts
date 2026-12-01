/**
 * Sign in with Google through the phone's browser (parity AUTH-04), with a PKCE proof so that a stolen return link
 * is useless.
 *
 *   1. verifier = 64 random url-safe characters, kept in memory only; challenge = base64url(SHA-256(verifier)).
 *   2. WebBrowser.openAuthSessionAsync opens <portal>/auth/app/google/start?challenge=<challenge>. The person signs
 *      in at Google; the portal matches a staff account and ends on a page that opens coraflow://signin?code=<code>.
 *   3. POST /auth/social/redeem {code, verifier, device, device_secret?} trades the one-time code for the login
 *      payload. This is the first and only time the verifier leaves the phone.
 *
 * Every refusal of the portal (no staff account for this Google address, the link expired) comes back as a 422 with
 * its own sentence, which is shown as it is. The redeem call needs the User-Agent marker "CoraFlowSignin/", which the
 * API client always sends.
 */
import { Linking, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { env } from '@/env';

import { challengeFor, createVerifier } from './pkce';
import { MESSAGES, SigninCancelled, SigninFailure, deviceFields, finishSignin, replayFirst, runSignin, type SigninOutcome } from './request';

/** Where the portal sends the phone back to (the app's scheme is "coraflow"). */
export const GOOGLE_RETURN_URL = 'coraflow://signin';

/** The portal's own limit for a code. */
const MAX_CODE_LENGTH = 200;

/**
 * Android only: how long to keep listening for the return link after the browser tab reports "closed". On Android
 * expo-web-browser answers "dismiss" as soon as the app is in front again, which can come just before the deep link
 * that brings the code. Waiting a moment keeps a finished sign-in from being taken for a cancel.
 */
export const LATE_LINK_MS = 1_500;

/** The page that starts the browser round trip. Only the challenge is in it, never the verifier. */
export function googleStartUrl(challenge: string): string {
  return `${env.webBase}/auth/app/google/start?challenge=${encodeURIComponent(challenge)}`;
}

function decode(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The one-time code in the link the portal opened, or null when the link is not ours or carries no code. */
export function codeFromReturnUrl(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  const [withoutFragment] = url.split('#');
  const questionMark = withoutFragment.indexOf('?');
  if (questionMark < 0) return null;
  if (withoutFragment.slice(0, questionMark).replace(/\/+$/, '').toLowerCase() !== GOOGLE_RETURN_URL) return null;

  for (const pair of withoutFragment.slice(questionMark + 1).split('&')) {
    const equals = pair.indexOf('=');
    if (equals < 0 || decode(pair.slice(0, equals)) !== 'code') continue;
    const code = decode(pair.slice(equals + 1));
    return code !== null && code !== '' && code.length <= MAX_CODE_LENGTH ? code : null;
  }
  return null;
}

/** Remembers the return link if it arrives, and can wait a moment for one that is late. */
function watchReturnLink() {
  let seen: string | null = null;
  let notify: ((url: string) => void) | null = null;
  const subscription = Linking.addEventListener('url', ({ url }) => {
    if (typeof url !== 'string' || !url.toLowerCase().startsWith(GOOGLE_RETURN_URL)) return;
    seen = seen ?? url;
    notify?.(url);
  });
  return {
    wait(ms: number): Promise<string | null> {
      if (seen !== null) return Promise.resolve(seen);
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          notify = null;
          resolve(null);
        }, ms);
        notify = (url) => {
          clearTimeout(timer);
          notify = null;
          resolve(url);
        };
      });
    },
    stop: () => subscription.remove(),
  };
}

/** Opens the portal's start page in the system browser. Resolves with the return link, or null when the person closed the browser. */
async function browseToGoogle(startUrl: string): Promise<string | null> {
  const watcher = watchReturnLink();
  try {
    const result = await WebBrowser.openAuthSessionAsync(startUrl, GOOGLE_RETURN_URL);
    if (result.type === 'success') return result.url;
    // cancel and dismiss: the person closed the browser. On Android the link may still be on its way.
    return Platform.OS === 'android' ? await watcher.wait(LATE_LINK_MS) : null;
  } finally {
    watcher.stop();
  }
}

/**
 * The whole Google sign-in. Resolves with an outcome and never throws: closing the browser is `cancelled` (nothing to
 * show), every other problem is `failed` with one sentence (the portal's own for a refusal).
 */
export function signInWithGoogle(): Promise<SigninOutcome> {
  return runSignin(MESSAGES.google, async () => {
    const verifier = createVerifier();
    const challenge = await challengeFor(verifier);
    await replayFirst();

    const link = await browseToGoogle(googleStartUrl(challenge));
    // The person closed the browser. Nothing is shown.
    if (link === null) throw new SigninCancelled();

    const code = codeFromReturnUrl(link);
    if (!code) throw new SigninFailure(MESSAGES.google);

    return finishSignin('/auth/social/redeem', { code, verifier, ...(await deviceFields()) }, 'google');
  });
}
