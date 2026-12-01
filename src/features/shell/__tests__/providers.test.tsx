/**
 * The root layout end to end with the real providers: the API client is configured before the session boots, the
 * session boots, the capabilities of `me` reach the tree, the settings are read at launch and on each foreground (a copy
 * under five minutes old is reused), push registers for a signed-in person, and the splash screen is released once the
 * fonts have loaded and the gate is in place. Only the network (fetch), the router and native push are fake.
 */
import { act, render, screen, waitFor } from '@testing-library/react-native';
import * as SplashScreen from 'expo-splash-screen';
import React from 'react';
import { AppState, Text } from 'react-native';

import RootLayout from '@/app/_layout';
import { apiEvents, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch, errorBody, type FakeReply, type RecordedRequest } from '@/lib/api/testing/fakeFetch';
import { acceptLogin, getSession, getSessionToken, useSession } from '@/lib/auth';
import { resetAuthForTests } from '@/lib/auth/session';
import { resetSharedForTests } from '@/lib/auth/shared';
import { useCan } from '@/lib/modules';
import { getOutbox } from '@/lib/outbox';
import { registerForPush } from '@/lib/push';
import { stored } from '@/lib/storage';

import { setNetMonitorForTests } from '../network';
import { AppProviders } from '../providers';
import { resetSplashForTests } from '../splash';
import { resetUpgradeForTests } from '../upgrade';
import { SETTINGS_TTL_MS, resetSettingsForTests } from '../useSettings';

jest.mock('expo-router', () => {
  const Stack = Object.assign(
    ({ children }: { children?: React.ReactNode }) => {
      const { View } = jest.requireActual('react-native');
      return <View testID="root-stack">{children}</View>;
    },
    { Screen: () => null },
  );
  return {
    Stack,
    Redirect: () => null,
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false, canDismiss: () => false, dismissAll: jest.fn() }),
    useSegments: () => [],
    useRootNavigationState: () => ({ key: 'root' }),
  };
});

jest.mock('@/features/handoff', () => ({
  HandoffHost: () => null,
  useHandoff: () => ({ status: 'done', run: jest.fn(async () => 'none') }),
}));

jest.mock('@/lib/push', () => ({
  installPushHandlers: jest.fn(() => ({ remove: jest.fn(), ready: Promise.resolve() })),
  registerForPush: jest.fn(async () => ({ status: 'registered' })),
  unregisterForPush: jest.fn(async () => ({ ok: true, errorCode: null })),
  resetPushToken: jest.fn(async () => ({ ok: true, stale: false })),
}));

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const person = { id: 7, staff_id: 'TEST0007', name: 'Test Person', role: 'Employee', department: 'Test', position: 'Tester', avatar_url: '' };

const settingsBody = {
  min_supported: { ios: '0.0.0', android: '0.0.0' },
  latest: { ios: '3.0.0', android: '3.0.0' },
  mode: 'native',
  realtime: { versions: false, socket: false, scheme: 'https', host: null, port: 443, key: null, poll_seconds: 30 },
  signin: { password: true, pin: true, passkey: false, google: false, apple: false },
  uploads: { max_file_mb: 20, max_image_mb: 5 },
  timezone: 'Indian/Maldives',
  server_time: '2026-11-23T10:00:00+05:00',
};

const meBody = {
  user: { ...person, email: null, executive_office: false },
  forced: null,
  shared_device: false,
  signin: { pin: 'none', passkeys: null, google: null, apple: null, prompt: null },
  capabilities: ['exit_pass.access', 'exit_pass.menu'],
  quick_actions: [],
  versions: { me: 1, settings: 1 },
};

function makeFake() {
  const fake = createFakeFetch((request: RecordedRequest): FakeReply => {
    const path = request.url.replace(/^.*\/api\/v1/, '');
    if (request.method === 'GET' && path === '/settings/app') return { json: { data: settingsBody } };
    if (request.method === 'GET' && path === '/me') {
      return request.headers.authorization === 'Bearer token-A' ? { json: { data: meBody } } : { status: 401, json: errorBody('unauthenticated', 'x') };
    }
    return { status: 404, json: errorBody('not_found', 'No such route.') };
  });
  configureApi({ fetch: fake.fetch, random: () => 0 });
  return fake;
}

const settingsCalls = (fake: ReturnType<typeof createFakeFetch>) => fake.calls.filter((call) => call.url.endsWith('/settings/app')).length;

function Probe() {
  const { status } = useSession();
  const canExitPass = useCan('exit_pass.access');
  return <Text testID="probe">{`${status}|${canExitPass}`}</Text>;
}

let appStateHandlers: ((state: string) => void)[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  apiEvents.clear();
  resetApiConfig();
  resetAuthForTests();
  resetSharedForTests();
  resetSettingsForTests();
  resetUpgradeForTests();
  resetSplashForTests();
  appStateHandlers = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, handler: (state: string) => void) => {
    appStateHandlers.push(handler);
    return { remove: jest.fn() };
  }) as never);
  setNetMonitorForTests({ isOnline: () => true, subscribe: () => () => undefined });
});

afterEach(() => {
  setNetMonitorForTests(null);
  jest.restoreAllMocks();
});

/** The root layout with a probe in place of the navigator's screens. */
function Layout() {
  return <RootLayout />;
}

describe('the root layout', () => {
  it('boots the session with the API client already configured, reads the settings, and releases the splash', async () => {
    const fake = makeFake();
    await render(<Layout />);

    await waitFor(() => expect(getSession().status).toBe('signedOut'));
    await waitFor(() => expect(settingsCalls(fake)).toBe(1));
    await waitFor(() => expect(SplashScreen.hideAsync).toHaveBeenCalled());
    expect(getOutbox()).not.toBeNull();
    // Nobody is signed in, so push did not register.
    expect(registerForPush).not.toHaveBeenCalled();
  });

  it('mounts the root stack under all the providers', async () => {
    makeFake();
    await render(<Layout />);
    await waitFor(() => expect(screen.getByTestId('root-stack')).toBeTruthy());
  });
});

describe('the providers', () => {
  async function renderProviders() {
    // The real tree, with a probe where the navigator's screens would be.
    return render(
      <AppProviders>
        <Probe />
      </AppProviders>,
    );
  }

  it('gives the tree the capabilities of me once somebody signs in, and registers push for them', async () => {
    makeFake();
    await renderProviders();
    await waitFor(() => expect(screen.getByTestId('probe').props.children).toBe('signedOut|false'));

    await act(async () => {
      await acceptLogin({ token: 'token-A', token_type: 'Bearer', forced: null, device_secret: null, shared_device: false, user: person }, 'password');
    });

    await waitFor(() => expect(screen.getByTestId('probe').props.children).toBe('signedIn|true'));
    await waitFor(() => expect(registerForPush).toHaveBeenCalledWith({ userId: 7 }));
    expect(await getSessionToken()).toBe('token-A');
    expect(await stored.token.get()).toBe('token-A');
  });

  it('reads the settings again on a return to the foreground only after five minutes', async () => {
    const fake = makeFake();
    await renderProviders();
    await waitFor(() => expect(settingsCalls(fake)).toBe(1));

    const foreground = async () => {
      await act(async () => {
        appStateHandlers.forEach((handler) => handler('active'));
        await Promise.resolve();
      });
    };

    await foreground();
    expect(settingsCalls(fake)).toBe(1);

    const realNow = Date.now;
    Date.now = () => realNow() + SETTINGS_TTL_MS + 1000;
    try {
      await foreground();
      await waitFor(() => expect(settingsCalls(fake)).toBe(2));
    } finally {
      Date.now = realNow;
    }
  });
});
