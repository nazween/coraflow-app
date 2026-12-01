import { act, fireEvent, screen, waitFor, configure } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, forbidden, ok, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { resetWanted } from '../pending';
import { forgetReactionState } from '../reactions';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { FEED_CAPS, installFeedRoutes, linkCard, post } from '../testing/fixtures';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
});

const manifests = [manifest, fakeManifest('trip')];
const LONG = Array.from({ length: 40 }, (_, index) => `Line ${index + 1} of a long post.`).join('\n');
const HIDDEN = { includeHiddenElements: true } as const;

/** Back or the Feed tab: the post went away, one way or the other (which one depends on whether anything is behind it). */
const left = (app: ScreenHarness) => (app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0);

async function open(server: FakeServer, id: string | undefined = '12', options: { client?: ReturnType<typeof createTestQueryClient>; offline?: boolean } = {}) {
  return renderWithApp(<PostDetailScreen id={id} />, { session: 'employee', caps: FEED_CAPS, server, manifests, ...options });
}

describe('a post', () => {
  it('reads GET /feed/posts/{id} and shows the whole card, with the full text and no "See more"', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12, { text: LONG, can: { edit: true, delete: true } })] });
    await open(server);

    expect(await screen.findByTestId('feed-post-card')).toBeTruthy();
    expect(server.requests('GET /feed/posts/:id')[0].path).toBe('/feed/posts/12');
    const text = screen.getByTestId('feed-post-card-text');
    expect(text).toHaveTextContent(/Line 40 of a long post./);
    expect(text.props.numberOfLines).toBeUndefined();
    expect(screen.queryByText('See more')).toBeNull();
    expect(screen.getByText('Test Poster 12')).toBeTruthy();
  });

  it('has a navigation bar with the title and a Back button that goes to the Feed tab when there is nothing behind it', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    const app = await open(server);
    await screen.findByTestId('feed-post-card');

    expect(screen.getAllByText('Post').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(left(app)).toBeGreaterThan(0);
  });

  it('gives a heart that is sent through the outbox, as in the list', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12, { reactions: { enabled: true, count: 3, reacted: false } })] });
    await open(server);
    await screen.findByTestId('feed-post-card');

    await fireEvent.press(screen.getByTestId('feed-post-card-heart'));

    await waitFor(() => expect(screen.getByTestId('feed-post-card-heart-count', HIDDEN)).toHaveTextContent('4'));
    await waitFor(() => expect(server.applied('PUT /feed/items/:key/reaction')).toHaveLength(1));
    expect(server.requests('PUT /feed/items/:key/reaction')[0].path).toBe('/feed/items/post_12/reaction');
  });

  it('shows a review-free card for an announcement, with its pill', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12, { type: 'announcement', is_pinned: true })] });
    await open(server);
    await screen.findByTestId('feed-post-card');
    expect(screen.getByText('Announcement')).toBeTruthy();
    expect(screen.getByText('Pinned')).toBeTruthy();
  });

  it('asks again when pulled down', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    await open(server);
    await screen.findByTestId('feed-post-card');

    const control = screen.getByTestId('screen-scroll').props.refreshControl;
    await act(async () => {
      control.props.onRefresh();
    });

    await waitFor(() => expect(server.requests('GET /feed/posts/:id')).toHaveLength(2));
  });
});

describe('a post that is gone', () => {
  it('says so in plain words on a 404, and offers the way back', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    const app = await open(server, '404');

    expect(await screen.findByTestId('feed-post-gone')).toBeTruthy();
    expect(screen.getByText('This post is gone')).toBeTruthy();
    expect(screen.getByText('It may have been removed, or it is not one you can see.')).toBeTruthy();
    // It is not an error: nothing to retry.
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Back to the feed' }));
    expect(left(app)).toBeGreaterThan(0);
  });

  it('says the same for a trip card, which the server refuses with a 404 as well', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [linkCard(5, 'trip')] });
    await open(server, '5');
    expect(await screen.findByTestId('feed-post-gone')).toBeTruthy();
  });

  it('does not ask the server for an id that is not digits', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    for (const id of ['abc', '1/../2', '', '12abc', undefined]) {
      // Rendered directly: the helper's default would turn an undefined id into 12.
      const app = await renderWithApp(<PostDetailScreen id={id} />, { session: 'employee', caps: FEED_CAPS, server, manifests });
      expect(await screen.findByTestId('feed-post-gone')).toBeTruthy();
      await app.unmount();
    }
    expect(server.requests('GET /feed/posts/:id')).toHaveLength(0);
  });

  it('says the post was removed when a cached copy is refreshed and the server now says 404', async () => {
    const server = createFakeServer();
    const portal = installFeedRoutes(server, { items: [post(12)] });
    const app = await open(server);
    await screen.findByTestId('feed-post-card');
    portal.setItems([]);

    await app.client.invalidateQueries({ queryKey: ['feed', 'detail', 12] });

    expect(await screen.findByTestId('feed-post-gone')).toBeTruthy();
  });
});

describe('the other states', () => {
  it('shows a skeleton while it loads', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/feed/posts/:id', async () => {
      await gate;
      return ok(post(12));
    });
    await open(server);

    expect(await screen.findByTestId('feed-post-skeleton')).toBeTruthy();
    release();
    expect(await screen.findByTestId('feed-post-card')).toBeTruthy();
    expect(screen.queryByTestId('feed-post-skeleton')).toBeNull();
  });

  it('shows an error with "Try again" that asks again', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    server.failNext(apiError('server_error', 'The server broke.', 500), { match: 'GET /feed/posts/:id', times: 4 });
    await open(server);

    expect(await screen.findByText("Couldn't load the post", {}, { timeout: 8000 })).toBeTruthy();
    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('feed-post-card')).toBeTruthy();
  });

  it('says the person has no access on a 403', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    server.get('/feed/posts/:id', forbidden());
    await open(server);
    expect(await screen.findByTestId('feed-post-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('hides a cached copy on a 403, as the list does: a 403 is final', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    const app = await open(server);
    await screen.findByTestId('feed-post-card');
    server.get('/feed/posts/:id', forbidden());

    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['feed', 'detail', 12] });
    });

    expect(await screen.findByTestId('feed-post-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('feed-post-card')).toBeNull();
  });

  it('draws its own offline cue, because a pushed screen has no global banner, and keeps the cached post', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    const client = createTestQueryClient();
    client.setQueryData(['feed', 'detail', 12], { data: post(12), meta: {} });

    await open(server, '12', { client, offline: true });

    expect(await screen.findByTestId('feed-post-card')).toBeTruthy();
    expect(screen.getByText('Text of test post 12.')).toBeTruthy();
    expect(screen.getByText(/Offline/)).toBeTruthy();
    expect(screen.queryByTestId('feed-post-offline')).toBeNull();
  });

  it('says it cannot load, with another try, when offline with nothing cached', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    await open(server, '12', { offline: true });
    expect(await screen.findByTestId('feed-post-offline')).toBeTruthy();
    expect(screen.getByText(/Offline/)).toBeTruthy();
  });

  it('shows no offline cue while online', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    await open(server);
    await screen.findByTestId('feed-post-card');
    expect(screen.queryByText(/Offline/)).toBeNull();
  });
});
