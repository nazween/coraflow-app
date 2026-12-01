/**
 * The list when the Feed tab gains focus: a tab stays mounted once it has been opened, so TanStack never sees it mount again. The
 * list is read again only when it is stale (30 s), and never while the tab is away.
 */
import { act, screen, waitFor, configure } from '@testing-library/react-native';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { createFakeServer, page, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { resetWanted } from '../pending';
import { forgetReactionState } from '../reactions';
import { FeedScreen } from '../screens/FeedScreen';
import { FEED_CAPS, installFeedRoutes, post } from '../testing/fixtures';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
});

const LIST_KEY = ['feed', 'list'];
const listReads = (server: FakeServer) => server.requests('GET /feed').length;

function fakeNavigation() {
  const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
  let focused = true;
  const navigation = {
    isFocused: () => focused,
    addListener: (type: string, listener: () => void) => {
      listeners[type].add(listener);
      return () => listeners[type].delete(listener);
    },
  };
  const set = (value: boolean) =>
    act(async () => {
      focused = value;
      for (const listener of listeners[value ? 'focus' : 'blur']) listener();
    });
  return { navigation, set };
}

async function start(items = [post(1)]) {
  const server = createFakeServer();
  installFeedRoutes(server, { items });
  const tab = fakeNavigation();
  const app = await renderWithApp(
    <NavigationContext.Provider value={tab.navigation as never}>
      <FeedScreen />
    </NavigationContext.Provider>,
    { session: 'employee', caps: FEED_CAPS, server, manifests: [manifest, fakeManifest('trip')] },
  );
  await screen.findByText('Text of test post 01.');
  if (items.length <= 10) expect(listReads(server)).toBe(1);
  return { app, server, tab };
}

/** Makes the cached list 31 seconds old, the way half a minute of waiting would. */
function age(app: ScreenHarness) {
  const cached = app.client.getQueryData(LIST_KEY);
  expect(cached).toBeTruthy();
  app.client.setQueryData(LIST_KEY, cached, { updatedAt: Date.now() - 31_000 });
}

describe('the Feed tab gaining focus', () => {
  it('reads the list again when it is more than 30 seconds old', async () => {
    const { app, server, tab } = await start();
    await tab.set(false);
    age(app);

    await tab.set(true);

    await waitFor(() => expect(listReads(server)).toBe(2));
  });

  it('leaves a fresh list alone', async () => {
    const { server, tab } = await start();
    await tab.set(false);
    await tab.set(true);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(listReads(server)).toBe(1);
  });

  it('does not read the list while the tab is away, however old it is', async () => {
    const { app, server, tab } = await start();
    await tab.set(false);
    age(app);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(listReads(server)).toBe(1);
  });
});

/** Pages loaded in the cache now. */
const pagesOf = (app: ScreenHarness) => (app.client.getQueryData(LIST_KEY) as { pages: unknown[] } | undefined)?.pages.length ?? 0;

describe('what a read the list starts by itself costs the server', () => {
  const many = () => Array.from({ length: 14 }, (_, index) => post(index + 1));

  it('drops the later pages and reads only the first one again when the tab gains focus with a stale list', async () => {
    const { app, server, tab } = await start(many());
    await waitFor(() => expect(pagesOf(app)).toBe(2));
    await tab.set(false);
    age(app);
    const before = listReads(server);
    // The read is held, so what it asks for can be looked at before the list on screen asks for more.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/feed', async () => {
      await gate;
      return page(many().slice(0, 10), '2');
    });

    await tab.set(true);

    await waitFor(() => expect(listReads(server)).toBe(before + 1));
    expect(server.requests('GET /feed')[before].query).toEqual({ limit: '10' });
    // A refetch of every loaded page would still hold two pages here, and ask for the second one once the first is back.
    expect(pagesOf(app)).toBe(1);
    await act(async () => {
      release();
    });
    expect(await screen.findByText('Text of test post 01.')).toBeTruthy();
  });

  it('only marks the list stale on a notice while the tab is away, and the next focus reads it', async () => {
    const { app, server, tab } = await start();
    await tab.set(false);

    await act(async () => {
      await invalidateForNotice(app.client, [LIST_KEY]);
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(listReads(server)).toBe(1);

    await tab.set(true);

    await waitFor(() => expect(listReads(server)).toBe(2));
  });

  it('reads a stale list again when the app comes back to the foreground on the Feed tab', async () => {
    const { app, server } = await start();
    await app.appState.set('background');
    age(app);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(listReads(server)).toBe(1);

    await app.appState.set('active');

    await waitFor(() => expect(listReads(server)).toBe(2));
  });
});
