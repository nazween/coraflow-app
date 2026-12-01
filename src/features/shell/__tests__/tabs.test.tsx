import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { api, configureApi } from '@/lib/api';
import { resetApiConfig } from '@/lib/api/config';
import { createFakeFetch } from '@/lib/api/testing/fakeFetch';
import { resetAuthForTests, useSessionStore } from '@/lib/auth/session';
import { CapsProvider, createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { confirm } from '@/ui/overlays/confirm';

import { ConnectionBanner, SYNCED_SHOWN_MS, connectionStatus } from '../ConnectionBanner';
import { EndShiftButton, EndShiftDock, endShiftMessage } from '../EndShiftButton';
import { TabRoute } from '../TabRoute';
import { TAB_SCREENS, TabsLayout } from '../TabsLayout';
import { inboxBadge, useInboxBadge } from '../useInboxBadge';
import { setNetMonitorForTests } from '../network';

let mockRegistry = createRegistry([]);
jest.mock('@/lib/modules/installed', () => ({
  getRegistry: () => mockRegistry,
  getInstalledManifests: () => [],
  resetRegistryForTests: () => undefined,
}));

const mockEndShift = jest.fn();
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  endShift: (...args: unknown[]) => mockEndShift(...args),
}));
jest.mock('@/ui/overlays/confirm', () => ({ confirm: jest.fn() }));

let mockPending = 0;
jest.mock('@/lib/outbox', () => ({
  ...jest.requireActual('@/lib/outbox'),
  useOutbox: () => ({ pending: mockPending, entries: [], loaded: true }),
}));

const mockTabsProps = jest.fn();
jest.mock('expo-router/js-tabs', () => {
  const Tabs = (props: unknown) => {
    mockTabsProps(props);
    return null;
  };
  const Screen = () => null;
  Screen.displayName = 'MockTabsScreen';
  Tabs.Screen = Screen;
  Tabs.displayName = 'MockTabs';
  return { Tabs };
});

const flush = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

// No garbage-collection timers: a cache entry that waits five minutes to go would keep the test process alive.
const testClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });

let online = true;

beforeEach(() => {
  jest.clearAllMocks();
  resetAuthForTests();
  resetApiConfig();
  mockRegistry = createRegistry([]);
  mockPending = 0;
  online = true;
  mockEndShift.mockResolvedValue('signed_out');
  setNetMonitorForTests({ isOnline: () => online, subscribe: () => () => undefined });
});

afterEach(() => setNetMonitorForTests(null));

describe('the tab routes', () => {
  const Home = () => <Text testID="module-home">module home</Text>;

  it('render the module that fills the slot', async () => {
    mockRegistry = createRegistry([fakeManifest('home', { entry: '/(tabs)/home', tab: { slot: 'home', component: Home } })]);
    await render(<TabRoute slot="home" />);
    expect(screen.getByTestId('module-home')).toBeTruthy();
    expect(screen.queryByText('Coming in this build soon')).toBeNull();
  });

  it('show "Coming in this build soon" for a slot no module fills', async () => {
    await render(<TabRoute slot="feed" />);
    expect(screen.getByText('Coming in this build soon')).toBeTruthy();
  });

  it.each([
    ['home', true],
    ['me', true],
    ['feed', false],
    ['inbox', false],
  ] as const)('on a shared phone the %s tab has End shift: %s', async (slot, expected) => {
    useSessionStore.setState({ status: 'signedIn', shared: true });
    await render(<TabRoute slot={slot} />);
    expect(screen.queryByTestId('end-shift') !== null).toBe(expected);
  });

  it('show no End shift on a personal phone', async () => {
    useSessionStore.setState({ status: 'signedIn', shared: false });
    await render(<TabRoute slot="home" />);
    expect(screen.queryByTestId('end-shift')).toBeNull();
  });
});

describe('the End shift button', () => {
  it('is visible on a shared phone, labelled, and at least 44 pt high', async () => {
    useSessionStore.setState({ status: 'signedIn', shared: true });
    await render(<EndShiftButton />);
    const button = screen.getByTestId('end-shift');
    expect(button.props.accessibilityLabel).toBe('End shift');
    expect(button.props.accessibilityRole).toBe('button');
    const style = Array.isArray(button.props.style) ? Object.assign({}, ...button.props.style.flat(Infinity).filter(Boolean)) : button.props.style;
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });

  it('is not there on a personal phone', async () => {
    useSessionStore.setState({ status: 'signedIn', shared: false });
    await render(<EndShiftButton />);
    expect(screen.queryByTestId('end-shift')).toBeNull();
    await render(<EndShiftDock />);
    expect(screen.queryByTestId('end-shift-dock')).toBeNull();
  });

  it('confirms first and ends the shift only when told to', async () => {
    useSessionStore.setState({ status: 'signedIn', shared: true });
    await render(<EndShiftButton />);

    (confirm as jest.Mock).mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'End your shift?', destructive: true, confirmLabel: 'End shift' }));
    expect(mockEndShift).not.toHaveBeenCalled();

    (confirm as jest.Mock).mockResolvedValueOnce(true);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    expect(mockEndShift).toHaveBeenCalledTimes(1);
  });

  it('warns about changes that were not sent yet', async () => {
    mockPending = 2;
    useSessionStore.setState({ status: 'signedIn', shared: true });
    await render(<EndShiftButton />);
    (confirm as jest.Mock).mockResolvedValueOnce(false);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await flush();
    expect((confirm as jest.Mock).mock.calls[0][0].message).toContain('2 changes have not been sent yet');
    expect(endShiftMessage(0)).not.toContain('not been sent');
    expect(endShiftMessage(1)).toContain('1 change has not been sent yet');
  });

  it('ignores a second press while it works', async () => {
    useSessionStore.setState({ status: 'signedIn', shared: true });
    let answer: (value: boolean) => void = () => undefined;
    (confirm as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await render(<EndShiftButton />);
    await fireEvent.press(screen.getByTestId('end-shift'));
    await fireEvent.press(screen.getByTestId('end-shift'));
    expect(confirm).toHaveBeenCalledTimes(1);
    await act(async () => {
      answer(false);
    });
  });
});

function queryWrapper({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={testClient()}>{children}</QueryClientProvider>;
}

describe('the tab navigator', () => {
  it('has the five tabs, in order, with the glass tab bar', async () => {
    await render(<TabsLayout />, { wrapper: queryWrapper });
    const props = mockTabsProps.mock.calls[0][0] as { children: React.ReactElement[]; tabBar: unknown; screenOptions: { headerShown: boolean } };
    expect(TAB_SCREENS.map((tab) => tab.name)).toEqual(['home', 'feed', 'apps', 'inbox', 'me']);
    const screens = React.Children.toArray(props.children) as React.ReactElement<{ name: string; options: { title: string } }>[];
    expect(screens.map((child) => child.props.name)).toEqual(['home', 'feed', 'apps', 'inbox', 'me']);
    expect(screens.map((child) => child.props.options.title)).toEqual(['Home', 'Feed', 'Apps', 'Inbox', 'Me']);
    expect(props.screenOptions.headerShown).toBe(false);
    expect(typeof props.tabBar).toBe('function');
  });

  it('the Inbox tab has no badge until a module declares an Inbox section', async () => {
    await render(<TabsLayout />, { wrapper: queryWrapper });
    const props = mockTabsProps.mock.calls[0][0] as { children: React.ReactElement[] };
    const inbox = (React.Children.toArray(props.children) as React.ReactElement<{ name: string; options: { tabBarBadge?: number } }>[]).find(
      (child) => child.props.name === 'inbox',
    );
    expect(inbox?.props.options.tabBarBadge).toBeUndefined();
  });
});

describe('the Inbox badge', () => {
  const Section = () => null;
  const manifests = [
    fakeManifest('exit_pass', { inbox: { title: 'Exit passes', cap: 'exit_pass.approve', count: (c) => c.counts['exit_pass.pending'] ?? 0, component: Section } }),
    fakeManifest('task', { inbox: { title: 'Tasks', cap: 'task.access', count: (c) => c.counts['task.open'] ?? 0, component: Section } }),
    fakeManifest('wifi', { inbox: { title: 'WiFi', cap: 'wifi.admin', count: (c) => c.counts['wifi.requests'] ?? 0, component: Section } }),
  ];

  function wrapperFor(capabilities: string[], client = testClient()) {
    return function Wrapper({ children }: { children: React.ReactNode }) {
      return (
        <QueryClientProvider client={client}>
          <CapsProvider capabilities={capabilities}>{children}</CapsProvider>
        </QueryClientProvider>
      );
    };
  }

  function wire(counts: Record<string, number>) {
    const fake = createFakeFetch(() => ({ json: { data: { counts, badge: 99, rows: [] } } }));
    configureApi({ baseUrl: 'https://portal.test/api/v1', appVersion: '3.0.0', buildNumber: '1', platform: 'ios', getToken: async () => 'tok', getDeviceId: async () => 'dev', fetch: fake.fetch, random: () => 0 });
    return fake;
  }

  it('is the server badge, whatever the sections count', () => {
    expect(inboxBadge({ counts: { 'exit_pass.pending': 3, 'task.open': 2, 'wifi.requests': 9 }, badge: 14, rows: [] })).toBe(14);
    expect(inboxBadge({ counts: {}, badge: 0, rows: [] })).toBe(0);
    expect(inboxBadge(null)).toBe(0);
    expect(inboxBadge(undefined)).toBe(0);
    // Only a whole, positive number is shown.
    expect(inboxBadge({ counts: {}, badge: -2, rows: [] })).toBe(0);
    expect(inboxBadge({ counts: {}, badge: Number.NaN, rows: [] })).toBe(0);
    expect(inboxBadge({ counts: {}, badge: 4.9, rows: [] })).toBe(4);
  });

  it('is counts.badge from GET /inbox/counts (not the sum of the visible sections)', async () => {
    mockRegistry = createRegistry(manifests);
    const fake = wire({ 'exit_pass.pending': 3, 'task.open': 2, 'wifi.requests': 9 });
    useSessionStore.setState({ status: 'signedIn' });
    const { result } = await renderHook(() => useInboxBadge(), { wrapper: wrapperFor(['exit_pass.approve', 'task.access']) });
    expect(result.current).toBe(0);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    // The sections the person sees add up to 5; the server's badge is 99.
    expect(result.current).toBe(99);
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0].url).toBe('https://portal.test/api/v1/inbox/counts');
  });

  it('is 0 and asks nothing while no module declares a section', async () => {
    mockRegistry = createRegistry([fakeManifest('exit_pass')]);
    const fake = wire({});
    useSessionStore.setState({ status: 'signedIn' });
    const { result } = await renderHook(() => useInboxBadge(), { wrapper: wrapperFor(['exit_pass.approve']) });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current).toBe(0);
    expect(fake.calls).toHaveLength(0);
  });

  it('asks nothing for a person who is not signed in', async () => {
    mockRegistry = createRegistry(manifests);
    const fake = wire({ 'exit_pass.pending': 3 });
    useSessionStore.setState({ status: 'signedOut' });
    const { result } = await renderHook(() => useInboxBadge(), { wrapper: wrapperFor(['exit_pass.approve']) });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(result.current).toBe(0);
    expect(fake.calls).toHaveLength(0);
    expect(api).toBeDefined();
  });
});

describe('the connection banner', () => {
  it('works out the state: offline wins, then changes waiting, then the moment they are all sent', () => {
    expect(connectionStatus({ online: false, pending: 0, justSynced: false })).toBe('offline');
    expect(connectionStatus({ online: false, pending: 3, justSynced: true })).toBe('offline');
    expect(connectionStatus({ online: true, pending: 2, justSynced: false })).toBe('syncing');
    expect(connectionStatus({ online: true, pending: 0, justSynced: true })).toBe('synced');
    expect(connectionStatus({ online: true, pending: 0, justSynced: false })).toBe('online');
  });

  it('shows nothing while all is well', async () => {
    await render(<ConnectionBanner />);
    expect(screen.queryByTestId('connection-banner')).toBeNull();
  });

  it('says it is offline, with the number of changes waiting', async () => {
    online = false;
    mockPending = 2;
    await render(<ConnectionBanner />);
    expect(screen.getByText('Offline · 2 changes waiting')).toBeTruthy();
  });

  it('says it is offline with nothing waiting', async () => {
    online = false;
    await render(<ConnectionBanner />);
    expect(screen.getByText('Offline')).toBeTruthy();
  });

  it('says it is sending while changes wait and the phone is online', async () => {
    mockPending = 1;
    await render(<ConnectionBanner />);
    expect(screen.getByText('Sending 1 change')).toBeTruthy();
  });

  it('says "Back online" for a moment once the last change is sent', async () => {
    jest.useFakeTimers();
    try {
      mockPending = 2;
      const view = await render(<ConnectionBanner />);
      mockPending = 0;
      await view.rerender(<ConnectionBanner />);
      expect(screen.getByText('Back online')).toBeTruthy();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(SYNCED_SHOWN_MS + 50);
      });
      expect(screen.queryByText('Back online')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
