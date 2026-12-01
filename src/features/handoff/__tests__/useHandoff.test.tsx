import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { createHash } from 'node:crypto';
import React from 'react';
import { Text } from 'react-native';

import { env } from '@/env';
import { ApiError, api } from '@/lib/api';
import { getSession, getSessionToken } from '@/lib/auth';
import { resetAuthForTests } from '@/lib/auth/session';
import { resetSharedForTests, setSharedMode } from '@/lib/auth/shared';
import { kv, stored } from '@/lib/storage';

import { getRequest, resetBridgeForTests } from '../bridge';
import { HandoffHost } from '../HandoffWebView';
import { HANDOFF_TIMEOUT_MS } from '../runHandoff';
import { resetHandoffForTests, runHandoffOnce, useHandoff } from '../useHandoff';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { get: jest.fn(), post: jest.fn(), request: jest.fn() },
}));

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const mockApi = api as unknown as { get: jest.Mock; post: jest.Mock; request: jest.Mock };

const CODE = 'c0de'.repeat(16);
const person = { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' };
const loginPayload = { token: 'bearer-1', token_type: 'Bearer', forced: null, device_secret: null, shared_device: false, user: person };
const meAnswer = {
  user: { ...person, email: null, executive_office: false },
  forced: null,
  shared_device: false,
  signin: { pin: 'active', passkeys: null, google: null, apple: null, prompt: null },
  capabilities: ['home.access'],
  quick_actions: [],
  versions: { me: 1, settings: 1 },
};

function Probe() {
  const { status: current } = useHandoff();
  return <Text testID="status">{current}</Text>;
}

const view = () => screen.getByTestId('handoff-webview', { includeHiddenElements: true });
const noView = () => screen.queryByTestId('handoff-webview', { includeHiddenElements: true });
const status = () => screen.getByTestId('status').props.children;
const migrateReply = (data: unknown) => ({ nativeEvent: { data, url: `${env.webBase}/auth/app/migrate` } });
const loginPage = (data: string) => ({ nativeEvent: { data, url: `${env.webBase}/login` } });

/** Lets the chain of already-resolved promises (flag, token, PKCE) run until the web view is mounted. */
async function untilViewMounted() {
  for (let i = 0; i < 30 && noView(); i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
  expect(view()).toBeTruthy();
}

/** Starts the hand-off inside act(); the answer is wrapped so that awaiting this does not wait for the hand-off. */
async function start(): Promise<{ pending: Promise<'signed_in' | 'none'> }> {
  let pending!: Promise<'signed_in' | 'none'>;
  await act(async () => {
    pending = runHandoffOnce();
  });
  return { pending };
}

beforeEach(async () => {
  resetAuthForTests();
  resetSharedForTests();
  resetBridgeForTests();
  resetHandoffForTests();
  mockApi.get.mockReset().mockImplementation(async (path: string) => {
    if (path === '/me') return { data: meAnswer, meta: {} };
    throw new Error(`unexpected GET ${path}`);
  });
  mockApi.request.mockReset().mockImplementation(async (_method: string, path: string) => {
    if (path === '/auth/social/redeem') return { data: loginPayload, meta: {} };
    throw new Error(`unexpected request ${path}`);
  });
  await kv.set('deviceId', 'dev-1');
  await render(
    <>
      <Probe />
      <HandoffHost />
    </>,
  );
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useHandoff: the old session is handed over', () => {
  it('loads the migrate page, redeems the code with the matching verifier and signs the person in as "migrate"', async () => {
    expect(status()).toBe('idle');
    const { pending } = await start();
    expect(status()).toBe('running');
    await untilViewMounted();

    const uri: string = view().props.source.uri;
    const challenge = new URL(uri).searchParams.get('challenge') ?? '';
    expect(uri.startsWith(`${env.webBase}/auth/app/migrate?challenge=`)).toBe(true);
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(view().props.applicationNameForUserAgent).toContain('CoraFlowSignin/3');
    expect(view().props).toMatchObject({ sharedCookiesEnabled: true, incognito: false });

    await fireEvent(view(), 'message', migrateReply(JSON.stringify({ code: CODE })));
    await expect(pending).resolves.toBe('signed_in');

    expect(mockApi.request).toHaveBeenCalledTimes(1);
    const [method, path, options] = mockApi.request.mock.calls[0];
    expect(method).toBe('POST');
    expect(path).toBe('/auth/social/redeem');
    expect(options).toMatchObject({
      body: {
        code: CODE,
        device: { id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0', shared: false },
      },
      token: null,
      silent: true,
    });
    // The verifier is the one behind the challenge that went to the portal, and it was never in the URL.
    const verifier: string = options.body.verifier;
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);
    expect(uri).not.toContain(verifier);

    expect(getSession()).toMatchObject({ status: 'signedIn', method: 'migrate', userId: 7 });
    expect(await getSessionToken()).toBe('bearer-1');
    expect(await stored.handoffDone.get()).toBe(true);
    expect(noView()).toBeNull();
    expect(status()).toBe('done');
  });

  it('never writes the code or the verifier to the log, whether the redeem works or not', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => jest.spyOn(console, name).mockImplementation(() => {}));

    const verifiers: string[] = [];
    for (const redeemFails of [false, true]) {
      resetAuthForTests();
      resetHandoffForTests();
      await kv.remove('handoffDone');
      await stored.token.clear();
      mockApi.request.mockReset().mockImplementation(async (_method: string, _path: string, options: { body: { code: string; verifier: string } }) => {
        verifiers.push(options.body.verifier);
        if (redeemFails) throw new Error(`rejected ${options.body.code} ${options.body.verifier}`);
        return { data: loginPayload, meta: {} };
      });

      const { pending } = await start();
      await untilViewMounted();
      await fireEvent(view(), 'message', migrateReply(JSON.stringify({ code: CODE })));
      await expect(pending).resolves.toBe(redeemFails ? 'none' : 'signed_in');
    }

    expect(verifiers).toHaveLength(2);
    const written = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(written).not.toContain(CODE);
    for (const verifier of verifiers) expect(written).not.toContain(verifier);
    spies.forEach((spy) => spy.mockRestore());
  });

  it('tells the portal when the phone was switched to shared mode', async () => {
    await setSharedMode(true);
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply(JSON.stringify({ code: CODE })));
    await pending;

    expect(mockApi.request.mock.calls[0][2].body.device.shared).toBe(true);
  });
});

describe('useHandoff: it ends quietly at the sign-in screen', () => {
  async function expectQuietEnd(pending: Promise<'signed_in' | 'none'>) {
    await expect(pending).resolves.toBe('none');
    expect(getSession().status).toBe('booting'); // the auth core is untouched: the shell decides what comes next
    expect(await stored.token.get()).toBeNull();
    expect(await stored.handoffDone.get()).toBe(true);
    expect(noView()).toBeNull();
    expect(status()).toBe('done');
  }

  it('for {"code": null}', async () => {
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply('{"code":null}'));

    await expectQuietEnd(pending);
    expect(mockApi.request).not.toHaveBeenCalled();
  });

  it('for an HTML page (the login page after a redirect)', async () => {
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', { nativeEvent: { data: 'Sign in\nStaff ID\nPassword', url: `${env.webBase}/login` } });

    await expectQuietEnd(pending);
    expect(mockApi.request).not.toHaveBeenCalled();
  });

  it('after 8 seconds when the migrate URL only ever shows a challenge or error page', async () => {
    jest.useFakeTimers();
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply('Checking your browser'));
    expect(view()).toBeTruthy();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(HANDOFF_TIMEOUT_MS);
    });

    await expectQuietEnd(pending);
    expect(mockApi.request).not.toHaveBeenCalled();
  });

  it('signs in when a challenge page at the migrate URL is followed by the real answer', async () => {
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply('Checking your browser'));
    await fireEvent(view(), 'message', migrateReply(JSON.stringify({ code: CODE })));

    await expect(pending).resolves.toBe('signed_in');
    expect(mockApi.request).toHaveBeenCalledTimes(1);
  });

  it('after 8 seconds without an answer', async () => {
    jest.useFakeTimers();
    const { pending } = await start();
    await untilViewMounted();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(HANDOFF_TIMEOUT_MS - 1);
    });
    expect(view()).toBeTruthy();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });

    await expectQuietEnd(pending);
    expect(mockApi.request).not.toHaveBeenCalled();
  });

  it('when the redeem fails', async () => {
    mockApi.request.mockReset().mockRejectedValue(
      new ApiError({ status: 422, code: 'validation_failed', message: 'This sign-in link has expired. Try again.' }),
    );
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply(JSON.stringify({ code: CODE })));

    await expectQuietEnd(pending);
    expect(mockApi.request).toHaveBeenCalledTimes(1);
  });

  it('when the redeem answers something that is not a sign-in', async () => {
    mockApi.request.mockReset().mockResolvedValue({ data: { hello: 'world' }, meta: {} });
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply(JSON.stringify({ code: CODE })));

    await expectQuietEnd(pending);
  });

  it('when the page cannot be loaded', async () => {
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'error', { nativeEvent: { description: 'The Internet connection appears to be offline.' } });

    await expectQuietEnd(pending);
  });

  it('ignores a "code" from another origin and ends at the time limit', async () => {
    jest.useFakeTimers();
    const { pending } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', { nativeEvent: { data: JSON.stringify({ code: CODE }), url: 'https://evil.test/auth/app/migrate' } });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(HANDOFF_TIMEOUT_MS);
    });

    await expectQuietEnd(pending);
    expect(mockApi.request).not.toHaveBeenCalled();
  });
});

describe('useHandoff: at most once', () => {
  it('shares one run between callers that ask while it runs', async () => {
    const { pending: first } = await start();
    const second = runHandoffOnce();
    expect(second).toBe(first);
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply('{"code":null}'));
    await first;
    expect(mockApi.request).not.toHaveBeenCalled();
  });

  it('answers the same result without loading anything when asked again in the same launch', async () => {
    const { pending: first } = await start();
    await untilViewMounted();
    await fireEvent(view(), 'message', migrateReply(JSON.stringify({ code: CODE })));
    await expect(first).resolves.toBe('signed_in');

    await expect(runHandoffOnce()).resolves.toBe('signed_in');
    await expect(runHandoffOnce()).resolves.toBe('signed_in');
    expect(noView()).toBeNull();
    expect(mockApi.request).toHaveBeenCalledTimes(1);
  });

  it('does not run on the next launch, whether the first run signed anyone in or not', async () => {
    for (const reply of [migrateReply('{"code":null}'), loginPage('a login page')]) {
      await act(async () => {
        await kv.remove('handoffDone');
      });
      resetHandoffForTests();
      const { pending: first } = await start();
      await untilViewMounted();
      await fireEvent(view(), 'message', reply);
      await first;
      expect(await stored.handoffDone.get()).toBe(true);

      resetHandoffForTests(); // a new launch: the flag is the only thing that survives
      await expect((await start()).pending).resolves.toBe('none');
      expect(noView()).toBeNull();
    }
    expect(mockApi.request).not.toHaveBeenCalled();
  });

  it('does not run on a phone that holds a token, and records that it did not need to', async () => {
    await stored.token.set('bearer-0');

    await expect((await start()).pending).resolves.toBe('none');

    expect(noView()).toBeNull();
    expect(mockApi.request).not.toHaveBeenCalled();
    expect(await stored.handoffDone.get()).toBe(true);
    expect(status()).toBe('done');
  });
});

describe('useHandoff: the hook', () => {
  it('hands out the same run function every time, so an effect that depends on it does not start twice', async () => {
    const { result, rerender } = await renderHook(() => useHandoff());
    const first = result.current.run;

    await rerender({});

    expect(result.current.run).toBe(first);
    expect(first).toHaveLength(0);
  });

  it('ignores a stray argument, so passing run as a callback still runs the real hand-off', async () => {
    const { result } = await renderHook(() => useHandoff());
    const run = result.current.run as unknown as (stray: unknown) => Promise<'signed_in' | 'none'>;

    let pending!: Promise<'signed_in' | 'none'>;
    await act(async () => {
      pending = run({ nativeEvent: {} });
    });
    for (let i = 0; i < 30 && getRequest() === null; i += 1) {
      await act(async () => {
        await Promise.resolve();
      });
    }

    const request = getRequest();
    expect(request?.url.startsWith(`${env.webBase}/auth/app/migrate?challenge=`)).toBe(true);
    await act(async () => request?.settle('{"code":null}'));
    await expect(pending).resolves.toBe('none');
    expect(await stored.handoffDone.get()).toBe(true);
  });
});
