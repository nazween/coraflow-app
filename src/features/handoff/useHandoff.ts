import { useSyncExternalStore } from 'react';

import { env } from '@/env';
import { api } from '@/lib/api';
import {
  acceptLogin,
  getSession,
  hasHandoffRun,
  hasSession,
  isPhoneSharedMode,
  markHandoffRun,
  parseLoginPayload,
} from '@/lib/auth';
import type { LoginPayload } from '@/lib/auth';
import { getDeviceInfo } from '@/lib/device';
import { stored } from '@/lib/storage';

import { getStatus, requestPage, setStatus, subscribe } from './bridge';
import type { HandoffStatus } from './bridge';
import { clearPortalCookies } from './cookies';
import { createPkce } from './pkce';
import { runHandoff } from './runHandoff';
import type { HandoffDeps, HandoffResult } from './runHandoff';

/** How long the redeem call may take. The code lives 60 seconds; the boot should not wait for a stuck request. */
const REDEEM_TIMEOUT_MS = 10_000;

/** True when a session is open in memory or a token is stored. Rejects when the store cannot be read. */
async function hasToken(): Promise<boolean> {
  if (hasSession(getSession())) return true;
  return (await stored.token.get()) !== null;
}

/**
 * POST /api/v1/auth/social/redeem {code, verifier, device}. No bearer (there is none yet) and no events (a failed
 * redeem is not a "signed out" signal). The answer is the same sign-in payload as every other method.
 */
async function redeem(input: { code: string; verifier: string }): Promise<LoginPayload> {
  const device = { ...(await getDeviceInfo()), shared: isPhoneSharedMode() };
  const { data } = await api.request<unknown>('POST', '/auth/social/redeem', {
    body: { code: input.code, verifier: input.verifier, device },
    token: null,
    silent: true,
    timeoutMs: REDEEM_TIMEOUT_MS,
  });
  const payload = parseLoginPayload(data);
  if (!payload) throw new Error('The redeem answer was not a sign-in.');
  return payload;
}

function realDeps(): HandoffDeps {
  return {
    webBase: env.webBase,
    hasRun: hasHandoffRun,
    markRun: markHandoffRun,
    hasToken,
    createPkce,
    loadPage: requestPage,
    redeem,
    accept: (payload) => acceptLogin(payload, 'migrate'),
    clearCookies: clearPortalCookies,
  };
}

// One run per process: every caller shares it, and once it ended it is never started again.
let inFlight: Promise<HandoffResult> | null = null;
let finished: HandoffResult | null = null;

/**
 * Runs the launch hand-off once and answers how it ended. Calling it again while it runs gives the same promise;
 * calling it after it ended answers the same result without loading anything. It never rejects.
 *
 * `deps` is for tests; the app calls it without arguments.
 */
export function runHandoffOnce(deps: HandoffDeps = realDeps()): Promise<HandoffResult> {
  if (finished !== null) return Promise.resolve(finished);
  if (inFlight) return inFlight;

  setStatus('running');
  inFlight = runHandoff(deps)
    .catch((): HandoffResult => 'none')
    .then((result) => {
      finished = result;
      inFlight = null;
      setStatus('done');
      return result;
    });
  return inFlight;
}

export interface UseHandoff {
  status: HandoffStatus;
  /** Starts (or joins) the hand-off. 'signed_in': the session is open now. 'none': show the sign-in screen. */
  run: () => Promise<HandoffResult>;
}

/**
 * The hook's run: takes no argument, so that passing it as a callback (`.then(run)`, `onPress={run}`) cannot hand
 * a stray value in as the test-only deps. One function for the life of the app, so its identity never changes.
 */
const run = (): Promise<HandoffResult> => runHandoffOnce();

/**
 * For the shell (F-APP-18): after the auth core has booted without a session, `await run()` before deciding to show
 * the sign-in screen. A <HandoffHost /> must be mounted somewhere in the tree while it runs (the /handoff route
 * does it too). `run` keeps the same identity for the life of the app.
 */
export function useHandoff(): UseHandoff {
  const status = useSyncExternalStore(subscribe, getStatus, getStatus);
  return { status, run };
}

/** For tests: forgets that the hand-off ran in this process. The stored "already ran" flag is not touched. */
export function resetHandoffForTests(): void {
  inFlight = null;
  finished = null;
}
