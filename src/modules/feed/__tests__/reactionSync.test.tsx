/**
 * The heart counts of the loaded cards (FEED-06): a reaction notice, the tab gaining focus and a 60-second timer all ask
 * `GET /feed/reactions` for the keys on screen and patch the cached pages, and none of them refetches the list. The server
 * sends at most one reaction notice per item per 10 seconds and drops the change that follows, which is why the other two
 * exist.
 */
import { act, fireEvent, screen, waitFor, configure } from '@testing-library/react-native';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { createFakeServer, createTestQueryClient, fakeNotice, fakeSocket, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { resetWanted } from '../pending';
import { forgetReactionState } from '../reactions';
import { FeedScreen } from '../screens/FeedScreen';
import { REACTION_POLL_MS } from '../hooks/useReactionSync';
import { FEED_CAPS, installFeedRoutes, instagramPost, post, review, type FeedPortal } from '../testing/fixtures';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
});
afterEach(() => {
  jest.useRealTimers();
});

const manifests = [manifest, fakeManifest('trip')];
const registry = createRegistry([manifest]);
const REACTIONS = 'GET /feed/reactions';
const SOCKET = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };

const reactionReads = (server: FakeServer) => server.requests(REACTIONS);
const listReads = (server: FakeServer) => server.requests('GET /feed');
const countOf = (key: string) => screen.queryByTestId(`feed-card-${key}-heart-count`, { includeHiddenElements: true });

/** A navigator's own navigation object: a tab that can be focused and blurred. */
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

interface Started {
  app: ScreenHarness;
  portal: FeedPortal;
  server: FakeServer;
  tab: ReturnType<typeof fakeNavigation>;
}

async function start(
  options: { items?: ReturnType<typeof post>[]; settings?: Record<string, unknown>; client?: ReturnType<typeof createTestQueryClient> } = {},
): Promise<Started> {
  const server = createFakeServer();
  const portal = installFeedRoutes(server, {
    items: options.items ?? [post(1, { reactions: { enabled: true, count: 3, reacted: false } }), review(2, 'tripadvisor', { reactions: { enabled: true, count: 5, reacted: false } }), instagramPost(3)],
  });
  const tab = fakeNavigation();
  const app = await renderWithApp(
    <NavigationContext.Provider value={tab.navigation as never}>
      <FeedScreen />
    </NavigationContext.Provider>,
    { session: 'employee', caps: FEED_CAPS, server, manifests, settings: options.settings as never, noJitter: true, client: options.client },
  );
  await screen.findByTestId('feed-card-post_1');
  // The counts are asked for once when the list has loaded; wait for that, so what follows is counted from a quiet start.
  await waitFor(() => expect(reactionReads(server)).toHaveLength(1));
  await settle(app);
  return { app, portal, server, tab };
}

async function settle(app: ScreenHarness, ms = 60) {
  for (let i = 0; i < 3; i += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

describe('a reaction notice', () => {
  it('names only the heart counts, so the list is not refetched for it', () => {
    expect(registry.noticeKeys(fakeNotice('feed', 'reaction', 'post_12', 'changed'))).toEqual([['feed', 'reactions']]);
  });

  it('asks for the counts of the loaded keys and patches the cached pages, and does not refetch the list', async () => {
    const { app, portal, server } = await start();
    const listBefore = listReads(server).length;
    portal.someoneElse('post_1', 2);

    await invalidateForNotice(app.client, registry.noticeKeys(fakeNotice('feed', 'reaction', 'post_1', 'changed')));

    await waitFor(() => expect(reactionReads(server)).toHaveLength(2));
    // Only the entries that show a heart are asked for: the Instagram card has none.
    expect(reactionReads(server)[1].query).toEqual({ keys: ['post_1', 'ta_2'] });
    await waitFor(() => expect(countOf('post_1')).toHaveTextContent('5'));
    // The review is on the Reviews tab; its count was patched into the cached list all the same.
    await fireEvent.press(screen.getByTestId('feed-tab-reviews'));
    expect(countOf('ta_2')).toHaveTextContent('5');
    expect(listReads(server)).toHaveLength(listBefore);

    // The cached page holds the new number: this is what survives a restart of the screen.
    const cached = app.client.getQueryData(['feed', 'list']) as { pages: { data: { key: string; reactions: { count: number } }[] }[] };
    expect(cached.pages[0].data.find((item) => item.key === 'post_1')?.reactions.count).toBe(5);
  });

  it("patches the person's own heart too, when it was given on another phone", async () => {
    const { app, portal, server } = await start();
    portal.hearts.set('post_1', { count: 4, reacted: true });

    await invalidateForNotice(app.client, registry.noticeKeys(fakeNotice('feed', 'reaction', 'post_1', 'changed')));

    await waitFor(() => expect(screen.getByTestId('feed-card-post_1-heart')).toHaveProp('accessibilityState', { checked: true }));
    expect(countOf('post_1')).toHaveTextContent('4');
    expect(listReads(server)).toHaveLength(1);
  });

  it('puts a heart that is still on its way on top of the counts it brings, so a tap in flight is not undone', async () => {
    const { app, portal, server } = await start();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.put(
      '/feed/items/:key/reaction',
      async (request) => {
        await gate;
        const current = portal.hearts.get(request.params.key) ?? { count: 0, reacted: false };
        const next = { reacted: true, count: current.count + 1 };
        portal.hearts.set(request.params.key, next);
        return ok(next);
      },
      { idempotency: 'required' },
    );

    await fireEvent.press(screen.getByTestId('feed-card-post_1-heart'));
    await waitFor(() => expect(countOf('post_1')).toHaveTextContent('4'));
    // Somebody else gave one in the meantime: the server says 5 (without ours, which it has not seen).
    portal.someoneElse('post_1', 2);
    await invalidateForNotice(app.client, registry.noticeKeys(fakeNotice('feed', 'reaction', 'post_1', 'changed')));

    await waitFor(() => expect(reactionReads(server)).toHaveLength(2));
    await waitFor(() => expect(countOf('post_1')).toHaveTextContent('6'));

    release();
    await waitFor(() => expect(server.applied('PUT /feed/items/:key/reaction')).toHaveLength(1));
    await waitFor(() => expect(countOf('post_1')).toHaveTextContent('6'));
  });

  it('is limited to 50 keys, the most the server takes', async () => {
    const items = Array.from({ length: 60 }, (_, index) => post(index + 1, { reactions: { enabled: true, count: 1, reacted: false } }));
    const client = createTestQueryClient();
    client.setQueryData(['feed', 'list'], { pages: [{ data: items, meta: { next_cursor: null, has_more: false } }], pageParams: [undefined] });
    const server = createFakeServer();
    installFeedRoutes(server, { items });
    await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests, client });

    await waitFor(() => expect(reactionReads(server).length).toBeGreaterThanOrEqual(1));
    const asked = reactionReads(server)[0].query.keys as string[];
    expect(asked).toHaveLength(50);
    expect(asked[0]).toBe('post_1');
    expect(asked[49]).toBe('post_50');
  });

  it('arrives through the relay, end to end, and still does not refetch the list', async () => {
    const { app, portal, server } = await start({ settings: SOCKET });
    const socket = fakeSocket(app.me?.user.id ?? 0);
    await waitFor(() => expect(socket.exists).toBe(true));
    await act(async () => {
      socket.connect();
    });
    await waitFor(() => expect(socket.live).toBe(true));
    await settle(app);
    await fireEvent.press(screen.getByTestId('feed-tab-reviews'));
    const before = { reactions: reactionReads(server).length, list: listReads(server).length };
    portal.someoneElse('ta_2', 4);

    socket.emit([fakeNotice('feed', 'reaction', 'ta_2', 'changed', 7001)]);

    await waitFor(() => expect(reactionReads(server)).toHaveLength(before.reactions + 1));
    await waitFor(() => expect(countOf('ta_2')).toHaveTextContent('9'));
    await settle(app);
    expect(listReads(server)).toHaveLength(before.list);
  });

  it('makes the list stale, and not the counts, for a post notice', () => {
    expect(registry.noticeKeys(fakeNotice('feed', 'post', 12, 'created'))).toEqual([['feed', 'list'], ['feed', 'detail', 12], ['home', 'summary']]);
  });
});

describe('the Feed tab gaining focus', () => {
  it('asks for the counts again, every time it gains focus', async () => {
    const { portal, server, tab } = await start();
    await tab.set(false);
    portal.someoneElse('post_1', 1);

    await tab.set(true);

    await waitFor(() => expect(reactionReads(server)).toHaveLength(2));
    await waitFor(() => expect(countOf('post_1')).toHaveTextContent('4'));

    await tab.set(false);
    await tab.set(true);
    await waitFor(() => expect(reactionReads(server)).toHaveLength(3));
  });

  it('does not ask while the tab is away, and a notice that comes then asks for nothing', async () => {
    const { app, server, tab } = await start();
    await tab.set(false);

    await invalidateForNotice(app.client, registry.noticeKeys(fakeNotice('feed', 'reaction', 'post_1', 'changed')));
    await settle(app, 150);

    expect(reactionReads(server)).toHaveLength(1);
  });
});

describe('every 60 seconds', () => {
  const fake = () => jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'], advanceTimers: true });
  const advance = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });

  it('asks again each minute while the tab is focused and the app is in the foreground', async () => {
    fake();
    const { server } = await start();
    const before = reactionReads(server).length;

    await advance(REACTION_POLL_MS + 100);
    await waitFor(() => expect(reactionReads(server)).toHaveLength(before + 1));
    await advance(REACTION_POLL_MS);
    await waitFor(() => expect(reactionReads(server)).toHaveLength(before + 2));
    expect(listReads(server)).toHaveLength(1);
  });

  it('shows what the timer brings', async () => {
    fake();
    const { portal } = await start();
    portal.someoneElse('post_1', 3);

    await advance(REACTION_POLL_MS + 100);

    await waitFor(() => expect(countOf('post_1')).toHaveTextContent('6'));
  });

  it('does not run while the tab is not focused', async () => {
    fake();
    const { server, tab } = await start();
    await tab.set(false);
    const before = reactionReads(server).length;

    await advance(REACTION_POLL_MS * 4);

    expect(reactionReads(server)).toHaveLength(before);
  });

  it('starts again when the tab is focused again', async () => {
    fake();
    const { server, tab } = await start();
    await tab.set(false);
    await advance(REACTION_POLL_MS * 2);
    await tab.set(true);
    await waitFor(() => expect(reactionReads(server).length).toBeGreaterThanOrEqual(2));
    const before = reactionReads(server).length;

    await advance(REACTION_POLL_MS + 100);

    await waitFor(() => expect(reactionReads(server).length).toBeGreaterThan(before));
  });

  it('does not run while the app is in the background', async () => {
    fake();
    const { app, server } = await start();
    await app.appState.set('background');
    const before = reactionReads(server).length;

    await advance(REACTION_POLL_MS * 4);

    expect(reactionReads(server)).toHaveLength(before);
  });

  it('stops when the screen goes away', async () => {
    fake();
    const { app, server } = await start();
    await act(async () => {
      await app.unmount();
    });
    const before = reactionReads(server).length;

    await advance(REACTION_POLL_MS * 3);

    expect(reactionReads(server)).toHaveLength(before);
  });
});
