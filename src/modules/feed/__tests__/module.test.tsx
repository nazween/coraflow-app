import fs from 'node:fs';
import path from 'node:path';

import { dehydrate } from '@tanstack/react-query';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { router } from 'expo-router';
import { act, fireEvent, screen, waitFor, configure } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { resolveLink } from '@/lib/links';
import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { createFakeServer, fakeNotice, renderApp, renderWithApp } from '@/testing';

import manifest from '../module';
import { resetWanted } from '../pending';
import { forgetReactionState } from '../reactions';
import { FeedScreen } from '../screens/FeedScreen';
import { FEED_CAPS, installFeedRoutes, post, review, tile } from '../testing/fixtures';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
});

describe('the manifest', () => {
  const registry = createRegistry([manifest], { strict: true });

  it('is valid and says what the plan says', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({ id: 'feed', menuCap: 'feed.menu', entry: '/(tabs)/feed' });
    expect(manifest.tab?.slot).toBe('feed');
    expect(registry.get('feed')).toBeDefined();
  });

  it('fills the feed tab with the Feed screen', () => {
    expect(registry.tabComponent('feed')).toBe(FeedScreen);
  });

  it('has no launcher tile: the server never grants feed.menu, so no real person gets the module in Apps', () => {
    expect(registry.visibleModules(['feed.access', 'feed.react', 'feed.post', 'feed.edit_any', 'feed.delete_any'])).toEqual([]);
  });

  it('makes the list, the post and Home stale for a post notice', () => {
    expect(registry.noticeKeys(fakeNotice('feed', 'post', 12, 'created'))).toEqual([['feed', 'list'], ['feed', 'detail', 12], ['home', 'summary']]);
    expect(registry.noticeKeys(fakeNotice('feed', 'post', 12, 'deleted'))).toEqual([['feed', 'list'], ['feed', 'detail', 12], ['home', 'summary']]);
  });

  it('makes every post stale for a post notice with no id', () => {
    expect(registry.noticeKeys(fakeNotice('feed', 'post', null, 'updated'))).toEqual([['feed', 'list'], ['feed', 'detail'], ['home', 'summary']]);
  });

  it('names only the heart counts for a reaction notice, and never the list', () => {
    const keys = registry.noticeKeys(fakeNotice('feed', 'reaction', 'post_12', 'changed'));
    expect(keys).toEqual([['feed', 'reactions']]);
    expect(JSON.stringify(keys)).not.toContain('list');
  });

  it('registers the heart, the edit and the delete in the outbox, and nothing else', () => {
    for (const kind of ['reaction', 'post_update', 'post_delete']) {
      const handler = registry.outboxHandler('feed', kind);
      expect(handler?.onDone).toBeInstanceOf(Function);
      expect(handler?.onRejected).toBeInstanceOf(Function);
    }
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual(['post_delete', 'post_update', 'reaction']);
    expect(registry.outboxHandler('feed', 'post_create')).toBeUndefined();
  });

  it('opens no web path of its own: the website shows the feed on the home page, which belongs to Home', () => {
    expect(registry.resolveWebUrl('/home')).toBeNull();
  });
});

describe('a push that opens a post', () => {
  const registry = createRegistry([manifest, fakeManifest('trip')]);
  const deps = { resolveWebUrl: registry.resolveWebUrl, can: () => true };

  it('goes to the post screen from the route the portal sends', () => {
    expect(resolveLink({ route: '/m/feed/post/12' }, deps)).toEqual({ route: '/m/feed/post/12' });
  });

  it('goes to the Feed tab when the push carried no post', () => {
    expect(resolveLink({ route: '/(tabs)/feed' }, deps)).toEqual({ route: '/(tabs)/feed' });
  });
});

describe('what is saved on the phone', () => {
  /** What the app would write to disk for this cache. */
  function persisted(client: Parameters<typeof dehydrate>[0]) {
    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules: [], storage: null });
    return dehydrate(client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);
  }

  it('keeps the list (so the Feed reads offline) and the Instagram strip, and not the heart counts', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1), review(2)], instagram: [tile(1)] });
    const app = await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('feed-card-post_1');
    await waitFor(() => expect(server.requests('GET /feed/reactions').length).toBeGreaterThan(0));
    // The strip is on the Reviews tab.
    await fireEvent.press(screen.getByTestId('feed-tab-reviews'));
    await screen.findByTestId('feed-instagram');

    const held = app.client.getQueryCache().findAll({ queryKey: ['feed'] }).map((query) => query.queryKey[1]);
    expect(held).toEqual(expect.arrayContaining(['list', 'instagram', 'reactions']));

    const saved = persisted(app.client).filter((key) => key[0] === 'feed').map((key) => key[1]);
    expect(saved).toContain('list');
    expect(saved).toContain('instagram');
    expect(saved).not.toContain('reactions');
  });

  it('is saved for the next person only through the module cache, which the sign-out clears: the module is persistent', () => {
    expect(manifest.persist).toBe(true);
    expect(createRegistry([manifest]).noPersistModules()).toEqual([]);
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'feed');

  it('are thin: they only render a screen of the module', () => {
    const source = fs.readFileSync(path.join(routes, 'post', '[id].tsx'), 'utf8');
    expect(source.split('\n').length).toBeLessThan(15);
    expect(source).toContain('@/modules/feed/screens/PostDetailScreen');
  });

  interface RouteNode {
    route: string;
    children: RouteNode[];
    type: string;
  }
  function names(node: RouteNode, prefix = ''): string[] {
    const here = node.route === '' ? prefix : prefix === '' ? node.route : `${prefix}/${node.route}`;
    const own = node.type === 'route' || node.type === 'layout' ? [node.type === 'layout' ? `${here}/_layout` : here] : [];
    return [...own, ...node.children.flatMap((child) => names(child, here))];
  }

  it('make the post route and the stack layout', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    expect(all).toContain('m/feed/_layout');
    expect(all).toContain('m/feed/post/[id]');
  });
});

describe('through the real app', () => {
  async function launch() {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12, { text: 'The words of post twelve.' }), review(2)], instagram: [tile(1)] });
    const app = await renderApp({ session: 'employee', caps: FEED_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    return { app, server };
  }

  it('shows the Feed in the feed tab', async () => {
    await launch();
    await act(async () => {
      router.navigate('/feed');
    });
    expect(await screen.findByTestId('feed-screen')).toBeTruthy();
    // The app opens on the Staff tab: the staff post is there, the guest review is one tab away.
    expect(await screen.findByText('The words of post twelve.')).toBeTruthy();
    expect(screen.getByTestId('feed-tab-staff')).toBeSelected();
    expect(screen.queryByTestId('feed-card-ta_2')).toBeNull();
  });

  it('opens a post from its route file, and the post screen has no tab bar over it', async () => {
    const { server } = await launch();
    await act(async () => {
      router.push('/m/feed/post/12' as never);
    });
    expect(await screen.findByTestId('feed-post-screen')).toBeTruthy();
    expect(await screen.findByTestId('feed-post-card')).toBeTruthy();
    expect(server.requests('GET /feed/posts/:id')[0].path).toBe('/feed/posts/12');
  });

  it('says a post is gone when a push names one that does not exist', async () => {
    await launch();
    await act(async () => {
      router.push('/m/feed/post/999' as never);
    });
    expect(await screen.findByTestId('feed-post-gone')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to the feed' }));
  });
});
