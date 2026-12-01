import type { LoginPayload } from '@/lib/auth';

import { HANDOFF_TIMEOUT_MS, runHandoff } from '../runHandoff';
import type { HandoffDeps } from '../runHandoff';

const WEB_BASE = 'https://portal.example.test';
const CODE = 'c0de'.repeat(16); // 64 hex characters
const VERIFIER = 'v'.repeat(43);
const CHALLENGE = 'h'.repeat(43);

const person = { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' };
const payload: LoginPayload = { token: 'bearer-1', token_type: 'Bearer', forced: null, device_secret: null, shared_device: false, user: person };

interface Harness {
  deps: HandoffDeps;
  flag: { done: boolean };
  log: string[];
  mocks: {
    hasRun: jest.Mock;
    markRun: jest.Mock;
    hasToken: jest.Mock;
    createPkce: jest.Mock;
    loadPage: jest.Mock;
    redeem: jest.Mock;
    accept: jest.Mock;
    clearCookies: jest.Mock;
  };
}

/** Fake dependencies that keep the "already ran" flag in memory and log the order of the important calls. */
function harness(over: Partial<HandoffDeps> = {}, page: string | null = JSON.stringify({ code: CODE })): Harness {
  const flag = { done: false };
  const log: string[] = [];
  const mocks = {
    hasRun: jest.fn(async () => flag.done),
    markRun: jest.fn(async () => {
      log.push('mark');
      flag.done = true;
    }),
    hasToken: jest.fn(async () => false),
    createPkce: jest.fn(async () => ({ verifier: VERIFIER, challenge: CHALLENGE })),
    loadPage: jest.fn(async () => {
      log.push('load');
      return page;
    }),
    redeem: jest.fn(async () => {
      log.push('redeem');
      return payload;
    }),
    accept: jest.fn(async () => {
      log.push('accept');
    }),
    clearCookies: jest.fn(async () => {
      log.push('clear');
    }),
  };
  const deps: HandoffDeps = { webBase: WEB_BASE, ...mocks, ...over };
  return { deps, flag, log, mocks };
}

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('runHandoff: a code', () => {
  it('marks the run, loads the migrate page, redeems the code with the verifier and accepts the login', async () => {
    const { deps, mocks, log } = harness();

    await expect(runHandoff(deps)).resolves.toBe('signed_in');

    expect(mocks.loadPage).toHaveBeenCalledWith(`${WEB_BASE}/auth/app/migrate?challenge=${CHALLENGE}`, expect.any(AbortSignal));
    expect(mocks.redeem).toHaveBeenCalledWith({ code: CODE, verifier: VERIFIER });
    expect(mocks.accept).toHaveBeenCalledWith(payload);
    expect(log).toEqual(['mark', 'load', 'clear', 'redeem', 'accept']);
  });

  it('records the run before the page is loaded, so a crash or a kill cannot lead to a second try', async () => {
    const { deps, log } = harness();
    await runHandoff(deps);
    expect(log.indexOf('mark')).toBeLessThan(log.indexOf('load'));
  });

  it('clears the cookies of the hidden web view as soon as the page is read', async () => {
    const { deps, mocks, log } = harness();
    await runHandoff(deps);
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
    expect(log.indexOf('clear')).toBeLessThan(log.indexOf('redeem'));
  });

  it('still signs in when clearing the cookies fails', async () => {
    const { deps, mocks } = harness({ clearCookies: jest.fn(async () => Promise.reject(new Error('no cookie store'))) });
    await expect(runHandoff(deps)).resolves.toBe('signed_in');
    expect(mocks.accept).toHaveBeenCalled();
  });

  it('never writes the code, the verifier or the challenge to the log', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => jest.spyOn(console, name).mockImplementation(() => {}));
    const failing = harness({ redeem: jest.fn(async () => Promise.reject(new Error(`bad ${CODE} ${VERIFIER}`))) });

    await runHandoff(harness().deps);
    await runHandoff(failing.deps);

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe('runHandoff: ends quietly at the sign-in screen', () => {
  it('answers none for {"code": null} and redeems nothing', async () => {
    const { deps, mocks } = harness({}, '{"code":null}');
    await expect(runHandoff(deps)).resolves.toBe('none');
    expect(mocks.redeem).not.toHaveBeenCalled();
    expect(mocks.accept).not.toHaveBeenCalled();
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
  });

  it('answers none for an HTML page, such as the login page after a redirect', async () => {
    const { deps, mocks } = harness({}, 'Sign in\nStaff ID\nPassword');
    await expect(runHandoff(deps)).resolves.toBe('none');
    expect(mocks.redeem).not.toHaveBeenCalled();
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
  });

  it('answers none when no page came back', async () => {
    const { deps, mocks } = harness({}, null);
    await expect(runHandoff(deps)).resolves.toBe('none');
    expect(mocks.redeem).not.toHaveBeenCalled();
  });

  it('answers none when the page load fails', async () => {
    const { deps, mocks } = harness({ loadPage: jest.fn(async () => Promise.reject(new Error('offline'))) });
    await expect(runHandoff(deps)).resolves.toBe('none');
    expect(mocks.redeem).not.toHaveBeenCalled();
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
  });

  it('gives up after 8 seconds, stops the page and clears the cookies', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    const { deps, mocks, flag } = harness({
      loadPage: jest.fn((_url: string, given: AbortSignal) => {
        signal = given;
        return new Promise<string | null>(() => {});
      }),
    });

    const result = runHandoff(deps);
    await jest.advanceTimersByTimeAsync(HANDOFF_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);

    await expect(result).resolves.toBe('none');
    expect(HANDOFF_TIMEOUT_MS).toBe(8000);
    expect(signal?.aborted).toBe(true);
    expect(mocks.redeem).not.toHaveBeenCalled();
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
    expect(flag.done).toBe(true);
  });

  it('takes the time limit from the dependencies when they give one', async () => {
    jest.useFakeTimers();
    const { deps } = harness({ timeoutMs: 1000, loadPage: jest.fn(() => new Promise<string | null>(() => {})) });
    const result = runHandoff(deps);
    await jest.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBe('none');
  });

  it('answers none when the redeem fails, and does not try again', async () => {
    const redeem = jest.fn(async () => Promise.reject(new Error('expired')));
    const { deps, mocks, flag } = harness({ redeem });
    await expect(runHandoff(deps)).resolves.toBe('none');
    expect(redeem).toHaveBeenCalledTimes(1);
    expect(mocks.accept).not.toHaveBeenCalled();
    expect(mocks.clearCookies).toHaveBeenCalledTimes(1);
    expect(flag.done).toBe(true);
  });

  it('answers none when accepting the login fails', async () => {
    const { deps } = harness({ accept: jest.fn(async () => Promise.reject(new Error('storage'))) });
    await expect(runHandoff(deps)).resolves.toBe('none');
  });

  it('answers none when the PKCE pair cannot be made, before anything is loaded', async () => {
    const { deps, mocks } = harness({ createPkce: jest.fn(async () => Promise.reject(new Error('no entropy'))) });
    await expect(runHandoff(deps)).resolves.toBe('none');
    expect(mocks.loadPage).not.toHaveBeenCalled();
  });
});

describe('runHandoff: at most once, and only without a token', () => {
  it('does nothing when the hand-off already ran on this install', async () => {
    const { deps, flag, mocks } = harness();
    flag.done = true;

    await expect(runHandoff(deps)).resolves.toBe('none');

    expect(mocks.hasToken).not.toHaveBeenCalled();
    expect(mocks.loadPage).not.toHaveBeenCalled();
    expect(mocks.markRun).not.toHaveBeenCalled();
    expect(mocks.clearCookies).not.toHaveBeenCalled();
  });

  it('does not run a second time, whatever the first run ended with', async () => {
    for (const page of [JSON.stringify({ code: CODE }), '{"code":null}', 'a login page', null]) {
      const { deps, mocks } = harness({}, page);
      await runHandoff(deps);
      await runHandoff(deps);
      await runHandoff(deps);
      expect(mocks.loadPage).toHaveBeenCalledTimes(1);
    }
  });

  it('does not run when a token exists, and closes the window so a later sign-out cannot bring the old session back', async () => {
    const { deps, mocks, flag } = harness({ hasToken: jest.fn(async () => true) });

    await expect(runHandoff(deps)).resolves.toBe('none');

    expect(mocks.loadPage).not.toHaveBeenCalled();
    expect(flag.done).toBe(true);
  });

  it('does nothing, and records nothing, when it cannot tell whether a token exists', async () => {
    const { deps, mocks, flag } = harness({ hasToken: jest.fn(async () => Promise.reject(new Error('keychain locked'))) });

    await expect(runHandoff(deps)).resolves.toBe('none');

    expect(mocks.loadPage).not.toHaveBeenCalled();
    expect(flag.done).toBe(false);
  });

  it('does not run when the run cannot be recorded, because it could then repeat on every launch', async () => {
    const { deps, mocks } = harness({ markRun: jest.fn(async () => Promise.reject(new Error('disk full'))) });

    await expect(runHandoff(deps)).resolves.toBe('none');

    expect(mocks.loadPage).not.toHaveBeenCalled();
  });

  it('still answers none when closing the window for an existing token fails', async () => {
    const { deps } = harness({ hasToken: jest.fn(async () => true), markRun: jest.fn(async () => Promise.reject(new Error('disk full'))) });
    await expect(runHandoff(deps)).resolves.toBe('none');
  });

  it('treats an unreadable flag as "ran": better no hand-off than a repeated one', async () => {
    const { deps, mocks } = harness({ hasRun: jest.fn(async () => Promise.reject(new Error('storage'))) });
    await expect(runHandoff(deps)).resolves.toBe('none');
    expect(mocks.loadPage).not.toHaveBeenCalled();
  });
});
