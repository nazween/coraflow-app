import type { LoginPayload } from '@/lib/auth';

import type { Pkce } from './pkce';
import { migrateUrl, parseMigrateBody } from './page';

/**
 * The launch hand-off, as pure orchestration: every outside thing (storage, the web view, the network, the auth
 * core) is passed in, so that the rules can be tested without a phone. useHandoff.ts wires the real ones.
 *
 * The old store app was a Capacitor wrapper with the same bundle id, so this app inherits its web view cookies,
 * including the portal session. The portal answers GET /auth/app/migrate?challenge=... with {"code": "..."} when
 * that session belongs to a signed-in, active person, and with {"code": null} otherwise. The code is single use,
 * lasts 60 seconds and is worth nothing without the verifier behind the challenge.
 *
 * The rules, each pinned by a test:
 *   - at most once per install: the run is recorded BEFORE the page is loaded, so a kill, a crash or a failure
 *     never leads to a second try (the portal's throttle is one budget per public IP, shared by every phone on
 *     the resort Wi-Fi, and a signed-out or shared phone must never be signed in again by an old session);
 *   - only when there is no token; a phone that already holds one just closes the window;
 *   - best effort: a missing session, a non-JSON page, a timeout, a failed redeem or any error ends quietly with
 *     'none', and the normal sign-in screen shows;
 *   - the code, the verifier and the challenge are never logged, and nothing here logs at all.
 */

/** How long the page may take, from the moment it is asked for. */
export const HANDOFF_TIMEOUT_MS = 8000;

/** 'signed_in': the person is signed in now. 'none': nobody was signed in; show the normal sign-in screen. */
export type HandoffResult = 'signed_in' | 'none';

export interface HandoffDeps {
  /** The portal website, for example https://portal.example.test (no trailing slash needed). */
  webBase: string;
  /** Time limit of the page load. Default 8000. */
  timeoutMs?: number;
  /** Has the hand-off already run on this install? (device-scoped flag, survives sign-out) */
  hasRun: () => Promise<boolean>;
  /** Records that it ran. Must reject when it cannot be kept. */
  markRun: () => Promise<void>;
  /** Is a token stored? Rejects when that cannot be told. */
  hasToken: () => Promise<boolean>;
  createPkce: () => Promise<Pkce>;
  /**
   * Loads the URL in the hidden web view and gives the text of the page that settled, or null. It must stop
   * (and free the web view) when the signal aborts. The time limit is kept here, not by the implementation.
   */
  loadPage: (url: string, signal: AbortSignal) => Promise<string | null>;
  /** POST /api/v1/auth/social/redeem. Rejects on any failure. */
  redeem: (input: { code: string; verifier: string }) => Promise<LoginPayload>;
  /** session.acceptLogin(payload, 'migrate') */
  accept: (payload: LoginPayload) => Promise<unknown>;
  /** Removes the portal cookies of the hidden web view. Failures are ignored. */
  clearCookies: () => Promise<unknown>;
}

/** The text of the page, or null after the time limit or any failure. Never rejects. */
async function readPage(deps: HandoffDeps, url: string): Promise<string | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), deps.timeoutMs ?? HANDOFF_TIMEOUT_MS);
  });
  try {
    const page = Promise.resolve()
      .then(() => deps.loadPage(url, controller.signal))
      .catch(() => null);
    return await Promise.race([page, timedOut]);
  } finally {
    clearTimeout(timer);
    // Whatever the outcome, the web view must not stay mounted.
    controller.abort();
  }
}

/** True when this install must not try: the hand-off already ran, or a token exists, or the state is unclear. */
async function mustSkip(deps: HandoffDeps): Promise<boolean> {
  try {
    if (await deps.hasRun()) return true;
  } catch {
    // An unreadable flag counts as "ran": better no hand-off than a repeated one.
    return true;
  }

  let token: boolean;
  try {
    token = await deps.hasToken();
  } catch {
    // Cannot tell whether somebody is signed in: do nothing and record nothing, the next launch may try.
    return true;
  }

  if (token) {
    // Somebody is signed in already (for example a session the Keychain kept across a reinstall). The hand-off is
    // not needed, and it must not wake up after a later sign-out either.
    try {
      await deps.markRun();
    } catch {
      // The window stays open; the token check above still protects every launch that has a token.
    }
    return true;
  }
  return false;
}

export async function runHandoff(deps: HandoffDeps): Promise<HandoffResult> {
  if (await mustSkip(deps)) return 'none';

  // Recorded first. If it cannot be kept, the hand-off could repeat on every launch, so it does not run at all.
  try {
    await deps.markRun();
  } catch {
    return 'none';
  }

  let pkce: Pkce;
  try {
    pkce = await deps.createPkce();
  } catch {
    return 'none';
  }

  const text = await readPage(deps, migrateUrl(deps.webBase, pkce.challenge));

  // The cookies are no use to this app after the page was read, whatever it said.
  try {
    await deps.clearCookies();
  } catch {
    // Best effort.
  }

  const code = parseMigrateBody(text);
  if (code === null) return 'none';

  try {
    const payload = await deps.redeem({ code, verifier: pkce.verifier });
    await deps.accept(payload);
    return 'signed_in';
  } catch {
    return 'none';
  }
}
