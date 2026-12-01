import { act, render, screen } from '@testing-library/react-native';
import React from 'react';

import { playAppOpenChimeOnce } from '@/features/sound';
import { apiEvents } from '@/lib/api';
import { parseAppSettings, type AppSettings, type Me, type SessionStatus } from '@/lib/auth';
import { resetAuthForTests, useSessionStore } from '@/lib/auth/session';
import { clearPendingLink, hasPendingLink, setPendingLink } from '@/lib/links';
import { resetRegistryForTests } from '@/lib/modules/installed';

import { BootGateProvider, GateIndex, NavigationGate, goToDestination } from '../NavigationGate';
import { setNetMonitorForTests } from '../network';
import { markGateSettled } from '../splash';
import { resetUpgradeForTests } from '../upgrade';
import { refreshSettings, resetSettingsForTests } from '../useSettings';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  navigate: jest.fn(),
  canGoBack: jest.fn(() => false),
  canDismiss: jest.fn(() => false),
  dismissAll: jest.fn(),
};
let mockSegments: string[] = [];
let mockNavKey: string | undefined = 'root';
const mockRedirect = jest.fn((_props: { href: string }) => null);

jest.mock('expo-router', () => {
  const Stack = Object.assign(() => null, { Screen: () => null });
  return {
    Stack,
    Redirect: (props: { href: string }) => mockRedirect(props),
    useRouter: () => mockRouter,
    useSegments: () => mockSegments,
    useRootNavigationState: () => ({ key: mockNavKey }),
  };
});

jest.mock('@/features/handoff', () => ({
  HandoffHost: () => null,
  useHandoff: () => ({ status: 'done', run: jest.fn(async () => 'none') }),
}));

jest.mock('../splash', () => ({ markGateSettled: jest.fn(), markFontsReady: jest.fn(), holdSplash: jest.fn() }));

// The app-open chime is the sound feature's own business (its tests are in src/features/sound); here only the gate's calls to it count.
jest.mock('@/features/sound', () => ({ playAppOpenChimeOnce: jest.fn(async () => 'played') }));

jest.mock('@/features/signin/screens/AuthEntryScreen', () => ({
  AuthEntryScreen: () => {
    const { Text } = jest.requireActual('react-native');
    return <Text testID="auth-entry">entry</Text>;
  },
}));

const settings = (over: Record<string, unknown> = {}): AppSettings =>
  parseAppSettings({ min_supported: { ios: '0.0.0', android: '0.0.0' }, mode: 'native', ...over }) as AppSettings;

const meWith = (capabilities: string[]): Me =>
  ({
    user: { id: 7, staff_id: 'TEST0007', name: 'Test Person', role: 'Employee', department: 'Test', position: null, avatar_url: '', email: null, executive_office: false },
    forced: null,
    shared_device: false,
    signin: { pin: 'none', passkeys: null, google: null, apple: null, prompt: null },
    capabilities,
    quick_actions: [],
    versions: { me: 1, settings: 1 },
  }) as Me;

const setSession = (status: SessionStatus, me: Me | null = null) =>
  act(() => {
    useSessionStore.setState({ status, me });
  });

async function mount() {
  await render(
    <BootGateProvider>
      <NavigationGate />
    </BootGateProvider>,
  );
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockSegments = [];
  mockNavKey = 'root';
  mockRouter.canGoBack.mockReturnValue(false);
  mockRouter.canDismiss.mockReturnValue(false);
  resetAuthForTests();
  resetSettingsForTests();
  resetUpgradeForTests();
  resetRegistryForTests();
  clearPendingLink();
  apiEvents.clear();
  setNetMonitorForTests({ isOnline: () => true, subscribe: () => () => undefined });
  await refreshSettings({ fetcher: async () => settings() });
});

afterEach(() => setNetMonitorForTests(null));

describe('the navigation gate follows the session', () => {
  it('does nothing while the session boots, and does not release the splash', async () => {
    await mount();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(markGateSettled).not.toHaveBeenCalled();
  });

  it('signed out, on the index route: stays (the index shows the PIN or password screen) and releases the splash', async () => {
    await mount();
    await setSession('signedOut');
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(markGateSettled).toHaveBeenCalled();
  });

  it('signed out, on a screen of the session: resets to "/" with nothing of the old session left under it', async () => {
    mockSegments = ['m', 'exit_pass'];
    mockRouter.canDismiss.mockReturnValue(true);
    await mount();
    await setSession('signedOut');
    expect(mockRouter.dismissAll).toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  it('signed in, on the index route: goes to Home', async () => {
    await mount();
    await setSession('signedIn', meWith([]));
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/home');
    expect(markGateSettled).toHaveBeenCalled();
  });

  it('signed in, already on a tab: leaves it alone', async () => {
    mockSegments = ['(tabs)', 'inbox'];
    await mount();
    await setSession('signedIn', meWith([]));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('a forced step goes to its forced screen', async () => {
    await mount();
    await setSession('forced:first_login');
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/(auth)/forced-password');
    await setSession('forced:new_pin');
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/(auth)/forced-pin');
  });

  it('locked on a cold start goes to the lock screen', async () => {
    await mount();
    await setSession('locked');
    expect(mockRouter.replace).toHaveBeenCalledWith('/lock');
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('locked while the person is inside the app puts the lock screen on top of where they were', async () => {
    mockSegments = ['m', 'exit_pass'];
    await mount();
    await setSession('locked');
    expect(mockRouter.push).toHaveBeenCalledWith('/lock');
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('unlocking goes back to what the lock screen covered, or to Home when it covers nothing', () => {
    mockRouter.canGoBack.mockReturnValue(true);
    goToDestination('signedIn', ['lock'], mockRouter);
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();

    mockRouter.back.mockClear();
    mockRouter.canGoBack.mockReturnValue(false);
    goToDestination('signedIn', ['lock'], mockRouter);
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/home');
  });

  it('web mode and the update screen replace everything', async () => {
    await refreshSettings({ fetcher: async () => settings({ mode: 'web' }), force: true });
    await mount();
    await setSession('signedIn', meWith([]));
    expect(mockRouter.replace).toHaveBeenCalledWith('/web');

    mockRouter.replace.mockClear();
    await act(async () => {
      await refreshSettings({ fetcher: async () => settings({ min_supported: { ios: '99.0.0', android: '99.0.0' } }), force: true });
    });
    expect(mockRouter.replace).toHaveBeenCalledWith('/update-required');
  });

  it('waits until the root navigator is mounted', async () => {
    mockNavKey = undefined;
    await mount();
    await setSession('signedIn', meWith([]));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(markGateSettled).not.toHaveBeenCalled();
  });
});

describe('the app-open chime', () => {
  const chime = playAppOpenChimeOnce as jest.Mock;

  it('is not asked for while the session boots, or before the root navigator is mounted', async () => {
    await mount();
    expect(chime).not.toHaveBeenCalled();

    mockNavKey = undefined;
    await setSession('signedIn', meWith([]));
    expect(chime).not.toHaveBeenCalled();
    expect(markGateSettled).not.toHaveBeenCalled();
  });

  it('is asked for once, when the gate first settles on a real destination (signed in)', async () => {
    await mount();
    await setSession('signedIn', meWith([]));

    expect(markGateSettled).toHaveBeenCalled();
    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('is asked for on a signed-out cold start too: it is the first real screen', async () => {
    await mount();
    await setSession('signedOut');
    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('is asked for on a locked cold start, once', async () => {
    await mount();
    await setSession('locked');
    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('is not asked for again when the person is locked and unlocks (a return from the background)', async () => {
    mockSegments = ['(tabs)', 'home'];
    await mount();
    await setSession('signedIn', meWith([]));
    expect(chime).toHaveBeenCalledTimes(1);

    await setSession('locked', meWith([]));
    mockSegments = ['lock'];
    await setSession('signedIn', meWith([]));
    mockSegments = ['(tabs)', 'home'];
    await setSession('signedIn', meWith(['exit_pass.access']));

    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('is not asked for again after a sign-out or a forced step', async () => {
    mockSegments = ['(tabs)', 'home'];
    await mount();
    await setSession('signedIn', meWith([]));
    expect(chime).toHaveBeenCalledTimes(1);

    mockSegments = ['m', 'exit_pass'];
    await setSession('signedOut');
    await setSession('forced:first_login');
    await setSession('signedIn', meWith([]));

    expect(chime).toHaveBeenCalledTimes(1);
  });

  it('never delays the first screen: the gate moves the app before it asks, and does not wait for the answer', async () => {
    let finishChime: (value: string) => void = () => undefined;
    chime.mockImplementationOnce(() => new Promise((resolve) => (finishChime = resolve)));
    await mount();
    await setSession('signedIn', meWith([]));

    // The chime is still "playing" and the app is already on its screen.
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/home');
    expect(markGateSettled).toHaveBeenCalled();
    await act(async () => finishChime('played'));
  });

  it('survives a chime that rejects or throws: the gate carries on', async () => {
    chime.mockImplementationOnce(() => Promise.reject(new Error('no sound')));
    await mount();
    await setSession('signedIn', meWith([]));
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/home');
    expect(markGateSettled).toHaveBeenCalled();
  });

  it('survives a chime that throws at once', async () => {
    chime.mockImplementationOnce(() => {
      throw new Error('no sound');
    });
    await mount();
    await setSession('signedIn', meWith([]));
    expect(mockRouter.replace).toHaveBeenCalledWith('/(tabs)/home');
    expect(markGateSettled).toHaveBeenCalled();
  });
});

describe('a link that waited for sign-in and unlock', () => {
  it('opens after sign-in, once the capabilities are known', async () => {
    mockSegments = ['(tabs)', 'home'];
    setPendingLink('/m/exit_pass/12');
    await mount();
    await setSession('signedIn', null);
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(hasPendingLink()).toBe(true);

    await setSession('signedIn', meWith(['exit_pass.access']));
    expect(mockRouter.push).toHaveBeenCalledWith('/m/exit_pass/12');
    expect(hasPendingLink()).toBe(false);
  });

  it('shows the Inbox when the person may not open it', async () => {
    mockSegments = ['(tabs)', 'home'];
    setPendingLink('/m/exit_pass/12');
    await mount();
    await setSession('signedIn', meWith([]));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(tabs)/inbox');
  });

  it('stays pending while the app is locked', async () => {
    mockSegments = ['lock'];
    setPendingLink('/m/exit_pass/12');
    await mount();
    await setSession('locked', meWith(['exit_pass.access']));
    expect(mockRouter.push).not.toHaveBeenCalledWith('/m/exit_pass/12');
    expect(hasPendingLink()).toBe(true);
  });
});

describe('the index route', () => {
  it('shows the sign-in entry for a signed-out phone', async () => {
    await render(
      <BootGateProvider>
        <GateIndex />
      </BootGateProvider>,
    );
    await setSession('signedOut');
    expect(screen.getByTestId('auth-entry')).toBeTruthy();
  });

  it('is blank while the gate decides', async () => {
    await render(
      <BootGateProvider>
        <GateIndex />
      </BootGateProvider>,
    );
    expect(screen.getByTestId('gate-index')).toBeTruthy();
    expect(screen.queryByTestId('auth-entry')).toBeNull();
  });
});
