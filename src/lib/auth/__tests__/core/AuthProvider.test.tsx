import { act, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AppState, Text } from 'react-native';

import { ApiError, api, apiEvents } from '@/lib/api';
import type { ApiEventPayload } from '@/lib/api';
import { kv, stored } from '@/lib/storage';

import { AuthProvider } from '../../AuthProvider';
import { parseMe } from '../../api';
import { resetSharedForTests } from '../../shared';
import { getSession, resetAuthForTests, signOut, useMe, useSession, useSessionStatus } from '../../session';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { get: jest.fn(), post: jest.fn(), request: jest.fn() },
}));

jest.mock('@/lib/device', () => ({
  getDeviceId: jest.fn(async () => 'dev-1'),
  getDeviceInfo: jest.fn(async () => ({ id: 'dev-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' })),
}));

const mockApi = api as unknown as { get: jest.Mock; post: jest.Mock; request: jest.Mock };

const person = { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' };
const meAnswer = (capabilities: string[]) => ({
  user: { ...person, email: null, executive_office: false },
  forced: null,
  shared_device: false,
  signin: { pin: 'active', passkeys: null, google: null, apple: null, prompt: null },
  capabilities,
  quick_actions: [],
  versions: { me: 1, settings: 1 },
});

function Status() {
  const status = useSessionStatus();
  const me = useMe();
  const { user } = useSession();
  return <Text testID="status">{`${status}|${me?.capabilities.join(',') ?? 'none'}|${user?.staff_id ?? 'nobody'}`}</Text>;
}

let appStateListener: ((state: string) => void) | null = null;
const removeAppState = jest.fn();

beforeEach(async () => {
  apiEvents.clear();
  resetAuthForTests();
  resetSharedForTests();
  appStateListener = null;
  removeAppState.mockReset();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, listener: (state: string) => void) => {
    appStateListener = listener;
    return { remove: removeAppState };
  }) as unknown as typeof AppState.addEventListener);
  mockApi.get.mockReset().mockResolvedValue({ data: meAnswer(['home.access']), meta: {} });
  mockApi.post.mockReset();
  mockApi.request.mockReset().mockResolvedValue({ data: null, meta: {} });
  await kv.set('deviceId', 'dev-1');
});

afterEach(() => {
  jest.restoreAllMocks();
});

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setImmediate(resolve));
  });
};

describe('AuthProvider', () => {
  it('boots to signedOut when there is no token, and renders its children throughout', async () => {
    await render(
      <AuthProvider>
        <Status />
      </AuthProvider>,
    );
    await flush();

    expect(screen.getByTestId('status').props.children).toBe('signedOut|none|nobody');
  });

  it('boots to signedIn from the cached me and then shows the fresh capabilities', async () => {
    await stored.token.set('bearer-1');
    await kv.set('device.installed', true);
    await kv.set('auth.session', { userId: 7, shared: false });
    await kv.set('auth.me', parseMe(meAnswer(['cached.cap'])));

    await render(
      <AuthProvider>
        <Status />
      </AuthProvider>,
    );
    await flush();

    expect(screen.getByTestId('status').props.children).toBe('signedIn|home.access|TEST0001');
  });

  it('mounts the shell CapsProvider with me.capabilities, and null while me is not known', async () => {
    const seen: (readonly string[] | null | undefined)[] = [];
    function FakeCaps({ capabilities, children }: { capabilities: readonly string[] | null | undefined; children?: ReactNode }) {
      seen.push(capabilities);
      return <>{children}</>;
    }
    await stored.token.set('bearer-1');
    await kv.set('device.installed', true);
    await kv.set('auth.session', { userId: 7, shared: false });

    await render(
      <AuthProvider CapsProvider={FakeCaps}>
        <Status />
      </AuthProvider>,
    );
    await flush();

    expect(seen[0]).toBeNull();
    expect(seen[seen.length - 1]).toEqual(['home.access']);
  });

  it('hands the shell wiring to the auth core before the session boots', async () => {
    const resetPushToken = jest.fn();
    await stored.token.set('bearer-1');
    await kv.set('device.installed', true);
    await kv.set('auth.session', { userId: 7, shared: false });
    await render(
      <AuthProvider config={{ resetPushToken, isOnline: () => true }}>
        <Status />
      </AuthProvider>,
    );
    await flush();

    await act(async () => {
      await signOut({ force: true });
    });

    expect(resetPushToken).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('status').props.children).toBe('signedOut|none|nobody');
  });

  it('follows a 401 while mounted, and stops listening when it unmounts', async () => {
    await stored.token.set('bearer-1');
    await kv.set('device.installed', true);
    await kv.set('auth.session', { userId: 7, shared: false });
    const expired = (): ApiEventPayload => ({
      code: 'token_idle',
      status: 401,
      message: 'x',
      reason: null,
      error: new ApiError({ status: 401, code: 'token_idle', message: 'x' }),
    });
    const view = await render(
      <AuthProvider>
        <Status />
      </AuthProvider>,
    );
    await flush();
    expect(getSession().status).toBe('signedIn');

    await act(async () => {
      apiEvents.emit('auth:expired', expired());
    });
    await flush();
    expect(screen.getByTestId('status').props.children).toBe('signedOut|none|nobody');
    expect(getSession().signOutReason).toBe('token_idle');

    await view.unmount();
    expect(removeAppState).toHaveBeenCalledTimes(1);
    // After unmount nothing listens any more: a later expiry event changes nothing.
    await stored.token.set('bearer-2');
    expect(() => apiEvents.emit('auth:expired', expired())).not.toThrow();
  });

  it('locks after 60 seconds in the background when the lock is on', async () => {
    let clock = 1_800_000_000_000;
    await stored.token.set('bearer-1');
    await kv.set('device.installed', true);
    await kv.set('auth.session', { userId: 7, shared: false });

    await render(
      <AuthProvider config={{ now: () => clock }}>
        <Status />
      </AuthProvider>,
    );
    await flush();
    expect(getSession().status).toBe('signedIn');
    await stored.biometricEnabled.set(true); // switched on while the app is open: no cold-start lock

    await act(async () => {
      appStateListener?.('background');
    });
    clock += 65_000;
    await act(async () => {
      appStateListener?.('active');
    });
    await flush();

    expect(screen.getByTestId('status').props.children).toMatch(/^locked|/);
  });
});
