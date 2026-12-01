import { StyleSheet } from 'react-native';
import { act, fireEvent, screen, waitFor, within, configure } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { wipeUserData } from '@/lib/storage';
import { apiError, createFakeServer, forbidden, ok, renderWithApp, validationFailed, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../module';
import { overlayHeart, resetWanted } from '../pending';
import { forgetReactionState, toggleReaction } from '../reactions';
import type { FeedItem } from '../types';
import { FeedScreen } from '../screens/FeedScreen';
import { FEED_CAPS, installFeedRoutes, instagramPost, post, review, type FeedPortal } from '../testing/fixtures';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
});

const manifests = [manifest, fakeManifest('trip')];
const WRITE = 'PUT /feed/items/:key/reaction';

const HIDDEN = { includeHiddenElements: true } as const;
/** The count beside a heart. It is read out as the heart's value, so the text itself is hidden from a screen reader. */
const countOf = (key: string) => screen.queryByTestId(`feed-card-${key}-heart-count`, HIDDEN);
const heartOf = (key: string) => screen.getByTestId(`feed-card-${key}-heart`);
/** Whether the heart of a card is the filled one (given) or the outline. The icon is hidden from a screen reader, so it is asked for by testID. */
const filled = (key: string) => within(heartOf(key)).queryByTestId('icon-heart-f', HIDDEN) !== null;
const outlined = (key: string) => within(heartOf(key)).queryByTestId('icon-heart', HIDDEN) !== null;
/** Waits for the count a card shows: the cache change reaches the screen a moment after the tap. */
const shows = (key: string, count: number) => waitFor(() => expect(countOf(key)).toHaveTextContent(String(count)));

async function start(items = [post(1, { reactions: { enabled: true, count: 3, reacted: false } }), post(2)], server: FakeServer = createFakeServer()) {
  const portal = installFeedRoutes(server, { items });
  const app = await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });
  await screen.findByTestId('feed-card-post_1');
  return { app, portal, server };
}

/** Holds back the answer of the heart write until `release()`, as a slow network would. */
function gateWrite(portal: FeedPortal) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const hearts = portal.hearts;
  portal.server.put(
    '/feed/items/:key/reaction',
    async (request) => {
      await gate;
      const wanted = (request.body as { reacted: boolean }).reacted;
      const current = hearts.get(request.params.key) ?? { count: 0, reacted: false };
      const next = current.reacted === wanted ? current : { reacted: wanted, count: current.count + (wanted ? 1 : -1) };
      hearts.set(request.params.key, next);
      return ok(next);
    },
    { idempotency: 'required' },
  );
  return release;
}

/** Holds back the answer of the heart write until `release()`, and then refuses it. */
function holdRefusal(server: FakeServer, refuse: () => ReturnType<typeof forbidden>) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.put(
    '/feed/items/:key/reaction',
    async () => {
      await gate;
      return refuse();
    },
    { idempotency: 'required' },
  );
  return release;
}

describe('where a heart is shown', () => {
  it('shows a heart with its count on a post and on a review', async () => {
    await start([post(1, { reactions: { enabled: true, count: 3, reacted: false } }), review(2, 'tripadvisor', { reactions: { enabled: true, count: 12, reacted: true } })]);
    await waitFor(() => expect(outlined('post_1')).toBe(true));
    await shows('post_1', 3);
    // The review is on the Reviews tab.
    await fireEvent.press(screen.getByTestId('feed-tab-reviews'));
    await waitFor(() => expect(filled('ta_2')).toBe(true));
    await shows('ta_2', 12);
  });

  it('shows neither the heart nor the count when the entry says hearts are off', async () => {
    await start([post(1, { reactions: { enabled: false, count: 9, reacted: true } }), instagramPost(2)]);
    expect(screen.queryByTestId('feed-card-post_1-heart')).toBeNull();
    expect(screen.queryByText('9')).toBeNull();
    // The Instagram card is on the Reviews tab.
    await fireEvent.press(screen.getByTestId('feed-tab-reviews'));
    expect(await screen.findByTestId('feed-card-instagram_2')).toBeTruthy();
    expect(screen.queryByTestId('feed-card-instagram_2-heart')).toBeNull();
    expect(screen.queryByRole('togglebutton')).toBeNull();
  });

  it('shows no count at zero, and says "0 hearts" to a screen reader', async () => {
    await start([post(1, { reactions: { enabled: true, count: 0, reacted: false } })]);
    expect(countOf('post_1')).toBeNull();
    expect(screen.getByRole('togglebutton', { name: 'Heart' })).toHaveProp('accessibilityValue', { text: '0 hearts' });
  });

  it('is a 44 pt toggle button with a name, a value and a checked state', async () => {
    await start();
    const button = screen.getByTestId('feed-card-post_1-heart');
    expect(button).toHaveProp('accessibilityRole', 'togglebutton');
    expect(button).toHaveProp('accessibilityLabel', 'Heart');
    expect(button).toHaveProp('accessibilityValue', { text: '3 hearts' });
    expect(button).toHaveProp('accessibilityState', { checked: false });
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ minWidth: 44, minHeight: 44 });
  });
});

describe('giving a heart', () => {
  it('shows the heart and the count at once, before the server has answered', async () => {
    const { portal } = await start();
    const release = gateWrite(portal);

    await fireEvent.press(heartOf('post_1'));

    await waitFor(() => expect(filled('post_1')).toBe(true));
    await shows('post_1', 4);
    await waitFor(() => expect(heartOf('post_1')).toHaveProp('accessibilityState', { checked: true }));
    release();
    await waitFor(() => expect(portal.server.applied(WRITE)).toHaveLength(1));
  });

  it('plays a light haptic', async () => {
    const Haptics = jest.requireMock('expo-haptics') as { impactAsync: jest.Mock };
    await start();
    await fireEvent.press(heartOf('post_1'));
    expect(Haptics.impactAsync).toHaveBeenCalledWith('light');
  });

  it('sends PUT /feed/items/{key}/reaction with the wanted state, once, with an Idempotency-Key', async () => {
    const { server } = await start();
    await fireEvent.press(heartOf('post_1'));

    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(1));
    const [sent] = server.requests(WRITE);
    expect(sent.path).toBe('/feed/items/post_1/reaction');
    expect(sent.method).toBe('PUT');
    expect(sent.body).toEqual({ reacted: true });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.status).toBe(200);
  });

  it("takes the server's count when it answers", async () => {
    const { portal } = await start();
    // Another person gave a heart in the meantime: the answer's count is the true one.
    portal.someoneElse('post_1', 2);
    await fireEvent.press(heartOf('post_1'));

    await shows('post_1', 6);
    await waitFor(() => expect(filled('post_1')).toBe(true));
  });

  it('takes the heart back with reacted false, one less', async () => {
    const { server } = await start([post(1, { reactions: { enabled: true, count: 3, reacted: true } })]);
    await fireEvent.press(heartOf('post_1'));

    await shows('post_1', 2);
    await waitFor(() => expect(outlined('post_1')).toBe(true));
    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)[0].body).toEqual({ reacted: false });
  });

  it('shows a first heart on a post that had none', async () => {
    await start([post(1, { reactions: { enabled: true, count: 0, reacted: false } })]);
    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 1);
  });
});

describe('a refusal', () => {
  it('puts the heart and the count back and shows the sentence of the server', async () => {
    const { server } = await start();
    const release = holdRefusal(server, () => forbidden('You cannot give a heart to this.'));

    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 4);
    release();

    expect(await screen.findByText('You cannot give a heart to this.')).toBeTruthy();
    await shows('post_1', 3);
    await waitFor(() => expect(outlined('post_1')).toBe(true));
    await waitFor(() => expect(heartOf('post_1')).toHaveProp('accessibilityState', { checked: false }));
  });

  it('does the same for a 422, and never retries it', async () => {
    const { server } = await start();
    server.put('/feed/items/:key/reaction', validationFailed({ key: ['That item cannot have a heart.'] }, 'That item cannot have a heart.'), { idempotency: 'required' });

    await fireEvent.press(heartOf('post_1'));

    expect(await screen.findByText('That item cannot have a heart.')).toBeTruthy();
    await shows('post_1', 3);
    expect(server.requests(WRITE)).toHaveLength(1);
  });

  it('puts back an un-heart as well', async () => {
    const { server } = await start([post(1, { reactions: { enabled: true, count: 3, reacted: true } })]);
    const release = holdRefusal(server, () => apiError('not_found', 'That post is gone.', 404));

    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 2);
    release();

    expect(await screen.findByText('That post is gone.')).toBeTruthy();
    await shows('post_1', 3);
    await waitFor(() => expect(filled('post_1')).toBe(true));
  });
});

describe('offline', () => {
  async function offlineWithHeart() {
    const started = await start();
    await started.app.setOnline(false);
    return started;
  }

  const pendingHearts = (app: ScreenHarness) => app.outbox().list({ module: 'feed', kind: 'reaction', states: ['pending'] });

  it('shows the heart at once, holds the write in the outbox, and sends it when the connection is back', async () => {
    const { app, server } = await offlineWithHeart();

    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 4);
    await waitFor(async () => expect(await pendingHearts(app)).toHaveLength(1));
    expect(server.requests(WRITE)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(1));
    await shows('post_1', 4);
  });

  it('replaces a heart that has not been sent yet with the newer tap, so only the newest is sent', async () => {
    const { app, server } = await offlineWithHeart();

    await fireEvent.press(heartOf('post_1'));
    await waitFor(async () => expect(await pendingHearts(app)).toHaveLength(1));
    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 3);
    await waitFor(async () => {
      const entries = await pendingHearts(app);
      expect(entries).toHaveLength(1);
      expect(entries[0].body).toEqual({ reacted: false });
    });

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)).toHaveLength(1);
    expect(server.requests(WRITE)[0].body).toEqual({ reacted: false });
    await shows('post_1', 3);
  });

  it('reads the state of the heart from the cache, not from the card, so two taps in one go give and take back', async () => {
    const { app, server } = await offlineWithHeart();

    // Both taps are made on the entry the card was drawn from, before it is drawn again, so the second one meets a card that
    // is one tap behind. They are made in one act through the card's own handler (two awaited presses would redraw between).
    const drawn = (app.client.getQueryData(['feed', 'list']) as { pages: { data: FeedItem[] }[] }).pages[0].data[0];
    expect(drawn.key).toBe('post_1');
    await act(async () => {
      void toggleReaction(app.client, drawn);
      void toggleReaction(app.client, drawn);
    });

    await shows('post_1', 3);
    await waitFor(async () => {
      const entries = await pendingHearts(app);
      expect(entries).toHaveLength(1);
      expect(entries[0].body).toEqual({ reacted: false });
    });
    expect(server.requests(WRITE)).toHaveLength(0);
  });

  it('keeps taps on two different items apart', async () => {
    const { app, server } = await offlineWithHeart();

    await fireEvent.press(heartOf('post_1'));
    await fireEvent.press(heartOf('post_2'));
    await waitFor(async () => expect(await pendingHearts(app)).toHaveLength(2));

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(2));
    expect(server.requests(WRITE).map((read) => read.path).sort()).toEqual(['/feed/items/post_1/reaction', '/feed/items/post_2/reaction']);
  });

  it('puts the numbers back to what they were before the first unsent tap when the server refuses the newest', async () => {
    const { app, server } = await offlineWithHeart();
    server.put('/feed/items/:key/reaction', forbidden('No heart for you.'), { idempotency: 'required' });

    await fireEvent.press(heartOf('post_1'));
    await waitFor(async () => expect(await pendingHearts(app)).toHaveLength(1));
    await fireEvent.press(heartOf('post_1'));
    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 4);

    await app.setOnline(true);
    expect(await screen.findByText('No heart for you.')).toBeTruthy();
    await shows('post_1', 3);
    await waitFor(() => expect(outlined('post_1')).toBe(true));
  });
});

describe('a lost answer', () => {
  it('retries with the same key and the server counts the heart once', async () => {
    const { server } = await start();
    server.dropResponse({ match: WRITE });

    await fireEvent.press(heartOf('post_1'));

    // The first try is applied and its answer is lost; the retry (2 s later) is the same write and is replayed.
    await waitFor(() => expect(server.requests(WRITE).length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    const [first, second] = server.requests(WRITE);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(server.applied(WRITE)).toHaveLength(1);
    await shows('post_1', 4);
  });
});

describe('a read that was already on its way', () => {
  it('does not paint the old numbers back over a heart that has not been confirmed', async () => {
    const { app, portal } = await start();
    const release = gateWrite(portal);

    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 4);

    // The list is read again while the write is still on its way: the server has not seen the heart yet.
    await invalidateForNotice(app.client, [['feed', 'list']]);
    await waitFor(() => expect(portal.reads('GET /feed').length).toBeGreaterThanOrEqual(2));
    await app.flush();
    await shows('post_1', 4);
    await waitFor(() => expect(filled('post_1')).toBe(true));

    release();
    await waitFor(() => expect(portal.server.applied(WRITE)).toHaveLength(1));
    await shows('post_1', 4);
  });

  it('keeps the age of the list when a heart changes it, so a heart does not make the list look freshly fetched', async () => {
    const { app } = await start();
    const before = app.client.getQueryState(['feed', 'list'])?.dataUpdatedAt;
    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 4);
    expect(app.client.getQueryState(['feed', 'list'])?.dataUpdatedAt).toBe(before);
  });
});

describe('signing out', () => {
  it('forgets the hearts that were still waiting, so the next person never sees them', async () => {
    const { app } = await start();
    await app.setOnline(false);
    await fireEvent.press(heartOf('post_1'));
    await shows('post_1', 4);
    // While it waits, a read of the same item carries the person's own heart on top of the server's numbers.
    expect(overlayHeart('post_1', { count: 3, reacted: false })).toEqual({ count: 4, reacted: true });

    await wipeUserData();

    const numbers = { count: 3, reacted: false };
    expect(overlayHeart('post_1', numbers)).toBe(numbers);
  });
});

describe('a heart queued before the app restarted', () => {
  /** What a restart leaves: the entry in the outbox, and none of the memory of the tap (no client was handed over by a tap). */
  const leftOver = (app: ScreenHarness, reacted: boolean) =>
    act(async () => {
      await app.outbox().enqueue({ module: 'feed', kind: 'reaction', method: 'PUT', path: '/feed/items/post_1/reaction', body: { reacted } });
    });

  it('still writes the count the server accepted into the cache, with no tap in this run', async () => {
    const { app, portal } = await start();
    const release = gateWrite(portal);
    await leftOver(app, true);
    await waitFor(() => expect(portal.server.requests(WRITE)).toHaveLength(1));
    await shows('post_1', 3);

    release();

    await shows('post_1', 4);
    await waitFor(() => expect(filled('post_1')).toBe(true));
  });

  it('still asks the counts again when the server refuses it', async () => {
    const { app, server } = await start();
    await waitFor(() => expect(server.requests('GET /feed/reactions')).toHaveLength(1));
    const release = holdRefusal(server, () => forbidden());
    await leftOver(app, true);
    await waitFor(() => expect(server.requests(WRITE)).toHaveLength(1));

    release();

    await waitFor(() => expect(server.requests('GET /feed/reactions')).toHaveLength(2));
  });
});
