import { Linking, ScrollView, StyleSheet } from 'react-native';
import { act, fireEvent, screen, waitFor, within, configure } from '@testing-library/react-native';
import { NavigationContext } from 'expo-router/build/react-navigation/core';
import * as measureLayout from '@shopify/flash-list/dist/recyclerview/utils/measureLayout';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, createTestQueryClient, forbidden, page, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../module';
import { forgetReactionState } from '../reactions';
import { resetWanted } from '../pending';
import { FEED_SEARCH_PAGES, FeedScreen } from '../screens/FeedScreen';
import { FEED_CAPS, installFeedRoutes, instagramPost, linkCard, post, review, tile } from '../testing/fixtures';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
});

const manifests = [manifest, fakeManifest('trip'), fakeManifest('event'), fakeManifest('activity')];
const feedReads = (server: FakeServer) => server.requests('GET /feed');

async function open(server: FakeServer, options: { client?: ReturnType<typeof createTestQueryClient>; offline?: boolean; caps?: string[] } = {}) {
  return renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests, ...options });
}

/** What a screen reader says for each tab, and the way the tests find them. */
const STAFF_TAB = 'Staff, tab, 1 of 2';
const REVIEWS_TAB = 'Reviews, tab, 2 of 2';
const pickTab = (label: string) => fireEvent.press(screen.getByLabelText(label));

describe('the list', () => {
  it('shows the large title and the posts of the first page, newest first as the server sent them', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1), post(2), post(3)] });
    await open(server);

    expect(await screen.findByText('Text of test post 01.')).toBeTruthy();
    expect(screen.getAllByText('Feed').length).toBeGreaterThan(0);
    expect(screen.getByText('Text of test post 02.')).toBeTruthy();
    expect(screen.getByText('Text of test post 03.')).toBeTruthy();
    expect(screen.getByText('Test Poster 01')).toBeTruthy();
  });

  it('asks for ten entries a page, with no cursor for the first', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    await open(server);
    await screen.findByText('Text of test post 01.');

    expect(feedReads(server)[0].query).toEqual({ limit: '10' });
  });

  it('reads the next page when the end is near, with the cursor of the page before, and stops on the last', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: Array.from({ length: 14 }, (_, index) => post(index + 1)) });
    await open(server);
    await screen.findByText('Text of test post 01.');

    // The test viewport is short, so the end of ten cards is already near: the second page is asked for by itself.
    await waitFor(() => expect(feedReads(server)).toHaveLength(2));
    expect(feedReads(server)[0].query).toEqual({ limit: '10' });
    expect(feedReads(server)[1].query).toEqual({ cursor: '2', limit: '10' });
    expect(await screen.findByTestId('feed-card-post_14')).toBeTruthy();

    // The last page had no cursor: another end of list asks for nothing.
    await act(async () => {
      fireEvent(screen.getByTestId('feed-list'), 'endReached');
    });
    expect(feedReads(server)).toHaveLength(2);
  });

  it('shows each entry once when the feed moved between two pages and repeated one', async () => {
    const server = createFakeServer();
    // The second page starts with an entry the first page already had.
    installFeedRoutes(server, { items: [...Array.from({ length: 10 }, (_, index) => post(index + 1)), post(10), post(12)] });
    await open(server);
    await screen.findByText('Text of test post 01.');

    expect(await screen.findByTestId('feed-card-post_12')).toBeTruthy();
    expect(screen.getAllByTestId('feed-card-post_10')).toHaveLength(1);
  });

  it('says so on each tab when there is nothing to show', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [] });
    await open(server);
    expect(await screen.findByText('No staff posts yet')).toBeTruthy();
    expect(screen.getByText('Posts from your colleagues will appear here.')).toBeTruthy();

    await pickTab(REVIEWS_TAB);
    expect(await screen.findByText('No reviews yet')).toBeTruthy();
    expect(screen.getByText('Guest reviews and the resort’s Instagram posts will appear here.')).toBeTruthy();
    expect(screen.queryByText('No staff posts yet')).toBeNull();
  });

  it('shows skeleton cards while the first page loads', async () => {
    const server = createFakeServer();
    const portal = installFeedRoutes(server, { items: [post(1)] });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/feed', async () => {
      await gate;
      return page([post(1)]);
    });
    await open(server);

    expect(await screen.findByTestId('feed-skeleton')).toBeTruthy();
    expect(screen.getByLabelText('Loading the feed')).toBeTruthy();
    release();
    await screen.findByText('Text of test post 01.');
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();
    expect(portal.server).toBe(server);
  });

  it('pulls to refresh by asking for the first page again', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: Array.from({ length: 14 }, (_, index) => post(index + 1)) });
    await open(server);
    await screen.findByText('Text of test post 01.');
    await act(async () => {
      fireEvent(screen.getByTestId('feed-list'), 'endReached');
    });
    await screen.findByTestId('feed-card-post_14');
    const startedWith = feedReads(server).length;

    const control = screen.getByTestId('feed-list').props.refreshControl;
    await act(async () => {
      control.props.onRefresh();
    });

    // One request for the first page, not one for every page that was loaded: the pages after it are dropped first.
    await waitFor(() => expect(feedReads(server).filter((read) => read.query.cursor === undefined)).toHaveLength(2));
    expect(feedReads(server).length).toBeGreaterThan(startedWith);
    await waitFor(() => expect(screen.getByTestId('feed-list').props.refreshControl.props.refreshing).toBe(false));
  });
});

describe('the Staff and Reviews tabs', () => {
  const mixed = () => [
    post(1),
    review(2, 'tripadvisor'),
    post(3, { source: 'tripadvisor', type: 'ta_mentions' }),
    linkCard(4, 'trip'),
    review(5, 'google'),
    post(6, { type: 'announcement' }),
    instagramPost(7),
    post(8, { type: 'job' }),
    linkCard(9, 'activity'),
    review(10, 'booking'),
  ];
  const STAFF_KEYS = ['post_1', 'post_3', 'trip_4', 'post_6', 'post_8', 'activity_9'];
  const REVIEW_KEYS = ['ta_2', 'gp_5', 'instagram_7', 'ext_10'];
  const card = (key: string) => screen.queryByTestId(`feed-card-${key}`);

  it('opens on Staff, with Staff first and chosen, and shows what colleagues create', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: mixed() });
    await open(server);
    await screen.findByText('Text of test post 01.');

    expect(screen.getByTestId('feed-tab-staff')).toBeSelected();
    expect(screen.getByTestId('feed-tab-reviews')).not.toBeSelected();
    expect(screen.getByLabelText(STAFF_TAB)).toBe(screen.getByTestId('feed-tab-staff'));
    expect(screen.getByLabelText(REVIEWS_TAB)).toBe(screen.getByTestId('feed-tab-reviews'));
    // Posts, announcements, jobs, the TripAdvisor mentions card (post_3) and trip and activity cards.
    for (const key of STAFF_KEYS) expect(card(key)).toBeTruthy();
    for (const key of REVIEW_KEYS) expect(card(key)).toBeNull();
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
  });

  it('says "Staff, tab, 1 of 2, selected" and "Reviews, tab, 2 of 2" to a screen reader, and moves "selected" with the choice', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: mixed() });
    await open(server);
    await screen.findByText('Text of test post 01.');

    const staff = screen.getByTestId('feed-tab-staff');
    const reviews = screen.getByTestId('feed-tab-reviews');
    expect(staff).toHaveProp('accessibilityLabel', 'Staff, tab, 1 of 2');
    expect(staff).toHaveProp('accessibilityState', { selected: true });
    expect(reviews).toHaveProp('accessibilityLabel', 'Reviews, tab, 2 of 2');
    expect(reviews).toHaveProp('accessibilityState', { selected: false });
    // The word "tab" is in the label, so the segment has no role of its own that would say it a second time.
    expect(staff).toHaveProp('accessibilityRole', 'none');

    await pickTab(REVIEWS_TAB);
    expect(screen.getByTestId('feed-tab-reviews')).toBeSelected();
    expect(screen.getByTestId('feed-tab-staff')).not.toBeSelected();
  });

  it('shows only the guest reviews and the resort’s Instagram posts on Reviews, and only the rest on Staff', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: mixed() });
    await open(server);
    await screen.findByText('Text of test post 01.');

    await pickTab(REVIEWS_TAB);
    expect(await screen.findByTestId('feed-card-gp_5')).toBeTruthy();
    for (const key of REVIEW_KEYS) expect(card(key)).toBeTruthy();
    for (const key of STAFF_KEYS) expect(card(key)).toBeNull();

    await pickTab(STAFF_TAB);
    expect(await screen.findByTestId('feed-card-post_6')).toBeTruthy();
    for (const key of STAFF_KEYS) expect(card(key)).toBeTruthy();
    for (const key of REVIEW_KEYS) expect(card(key)).toBeNull();
  });

  it('is done on the phone: no tab goes to the server, and switching asks for nothing', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: mixed() });
    await open(server);
    await screen.findByText('Text of test post 01.');
    await pickTab(REVIEWS_TAB);
    await pickTab(STAFF_TAB);

    expect(feedReads(server)).toHaveLength(1);
    expect(feedReads(server)[0].query).toEqual({ limit: '10' });
  });

  it('opens on Staff at every start of the app, even after Reviews was the last one chosen, and keeps the choice while it runs', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: mixed() });
    const first = await open(server);
    await screen.findByText('Text of test post 01.');
    await pickTab(REVIEWS_TAB);
    await screen.findByTestId('feed-card-gp_5');

    // While the app runs: a refresh of the list does not move the person.
    await act(async () => {
      screen.getByTestId('feed-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(screen.getByTestId('feed-list').props.refreshControl.props.refreshing).toBe(false));
    expect(screen.getByTestId('feed-tab-reviews')).toBeSelected();
    expect(card('gp_5')).toBeTruthy();

    // A new start of the app: nothing was kept, so it is Staff again.
    await first.unmount();
    await open(server);
    await screen.findByText('Text of test post 01.');
    expect(screen.getByTestId('feed-tab-staff')).toBeSelected();
    expect(card('gp_5')).toBeNull();
  });

  it('keeps the chosen tab when the Feed tab of the app is left and entered again', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: mixed() });
    const listeners: Record<string, Set<() => void>> = { focus: new Set(), blur: new Set() };
    let focused = true;
    const navigation = {
      isFocused: () => focused,
      addListener: (type: string, listener: () => void) => {
        listeners[type].add(listener);
        return () => listeners[type].delete(listener);
      },
    };
    const move = (value: boolean) =>
      act(async () => {
        focused = value;
        for (const listener of listeners[value ? 'focus' : 'blur']) listener();
      });
    await renderWithApp(
      <NavigationContext.Provider value={navigation as never}>
        <FeedScreen />
      </NavigationContext.Provider>,
      { session: 'employee', caps: FEED_CAPS, server, manifests },
    );
    await screen.findByText('Text of test post 01.');
    await pickTab(REVIEWS_TAB);
    await screen.findByTestId('feed-card-gp_5');

    await move(false);
    await move(true);

    expect(screen.getByTestId('feed-tab-reviews')).toBeSelected();
    expect(card('gp_5')).toBeTruthy();
    expect(card('post_1')).toBeNull();
  });

  describe('the "New post" button', () => {
    const CAN_POST = [...FEED_CAPS, 'feed.post'];

    it('is on Staff, goes away on Reviews, and comes back on Staff', async () => {
      const server = createFakeServer();
      installFeedRoutes(server, { items: mixed() });
      await open(server, { caps: CAN_POST });
      await screen.findByText('Text of test post 01.');
      expect(screen.getByTestId('feed-new-post')).toBeTruthy();

      await pickTab(REVIEWS_TAB);
      await screen.findByTestId('feed-card-gp_5');
      expect(screen.queryByTestId('feed-new-post')).toBeNull();
      expect(screen.queryByLabelText('New post')).toBeNull();

      await pickTab(STAFF_TAB);
      expect(await screen.findByTestId('feed-new-post')).toBeTruthy();
    });

    it('is not there for a person who may not post, on either tab', async () => {
      const server = createFakeServer();
      installFeedRoutes(server, { items: mixed() });
      await open(server);
      await screen.findByText('Text of test post 01.');
      expect(screen.queryByTestId('feed-new-post')).toBeNull();
      await pickTab(REVIEWS_TAB);
      expect(screen.queryByTestId('feed-new-post')).toBeNull();
    });
  });

  describe('where each tab was scrolled to', () => {
    // The list's layout is stubbed in jest.setup.ts: a 900 pt high list, the cards start at the top (no header) and are 100 pt.
    // Here the cards are 300 pt, so a tab is longer than the list, and the cards start where they do on a phone: under the
    // list's top padding (the floating bar's height) and the header, whose height can be set per tab.
    const layout = measureLayout as unknown as { measureFirstChildLayout: jest.Mock; measureItemLayout: jest.Mock };
    const defaults = {
      firstChild: layout.measureFirstChildLayout.getMockImplementation(),
      item: layout.measureItemLayout.getMockImplementation(),
    };
    const CARD = 300;
    let headerHeight = 0;
    const topPadding = (): number => {
      try {
        const style = StyleSheet.flatten(screen.queryByTestId('feed-list')?.props.contentContainerStyle) as { paddingTop?: number } | undefined;
        return style?.paddingTop ?? 0;
      } catch {
        return 0;
      }
    };
    beforeEach(() => {
      headerHeight = 0;
      layout.measureFirstChildLayout.mockImplementation(() => ({ x: 0, y: topPadding() + headerHeight, width: 400, height: 900 }));
      layout.measureItemLayout.mockImplementation(() => ({ x: 0, y: 0, width: 400, height: CARD }));
    });
    afterEach(() => {
      layout.measureFirstChildLayout.mockImplementation(defaults.firstChild);
      layout.measureItemLayout.mockImplementation(defaults.item);
    });

    /** The calls that put the list somewhere: the mocked ScrollView of the test renderer answers `scrollTo`. */
    const scrollTo = () => (ScrollView.prototype as unknown as { scrollTo: jest.Mock }).scrollTo;
    const scrollList = (y: number) => fireEvent.scroll(screen.getByTestId('feed-list'), { nativeEvent: { contentOffset: { x: 0, y } } });
    const lastPlaceGiven = () => {
      const calls = scrollTo().mock.calls;
      return calls.length === 0 ? undefined : (calls[calls.length - 1][0] as { x: number; y: number; animated: boolean });
    };
    /** On a phone a `scrollTo` sends a scroll event; the test renderer's ScrollView does not, so the test sends it. */
    const settleAt = async (y: number) => {
      await waitFor(() => expect(lastPlaceGiven()).toEqual({ x: 0, y, animated: false }));
      await scrollList(y);
    };
    /** Picks a tab whose header is `height` pt high (the Reviews header holds the Instagram strip, so it is the taller one). */
    const pickTabWithHeader = async (label: string, height: number) => {
      headerHeight = height;
      await pickTab(label);
    };

    it('puts each tab back at the card the person left, and a tab never visited at the top', async () => {
      const server = createFakeServer();
      installFeedRoutes(server, { items: mixed() });
      await open(server);
      await screen.findByText('Text of test post 01.');
      scrollTo().mockClear();

      // Staff: halfway down its second card (post_3, from 300 to 600).
      await scrollList(450);
      await pickTab(REVIEWS_TAB);
      // Reviews was never visited: it starts at the top.
      await settleAt(0);

      // Reviews: 250 into its first card.
      await scrollList(250);
      await pickTab(STAFF_TAB);
      await settleAt(450);

      await pickTab(REVIEWS_TAB);
      await settleAt(250);
    });

    it('leaves both tabs at the top when they are switched without a scroll, though the Reviews header is taller', async () => {
      const server = createFakeServer();
      installFeedRoutes(server, { items: mixed() });
      await open(server);
      await screen.findByText('Text of test post 01.');
      scrollTo().mockClear();

      await pickTabWithHeader(REVIEWS_TAB, 190);
      await screen.findByTestId('feed-card-gp_5');
      await pickTabWithHeader(STAFF_TAB, 40);
      await screen.findByTestId('feed-card-post_6');
      await pickTabWithHeader(REVIEWS_TAB, 190);
      await screen.findByTestId('feed-card-gp_5');
      await pickTabWithHeader(STAFF_TAB, 40);
      await screen.findByTestId('feed-card-post_6');

      // Every place given is the top: neither tab is moved by the other one's header height.
      await waitFor(() => expect(scrollTo().mock.calls.length).toBeGreaterThanOrEqual(4));
      for (const [place] of scrollTo().mock.calls) expect(place).toEqual({ x: 0, y: 0, animated: false });
    });

    it('finds the card that was left by its key when new entries arrived on top while the tab was not showing', async () => {
      const server = createFakeServer();
      installFeedRoutes(server, { items: mixed() });
      const client = createTestQueryClient();
      await open(server, { client });
      await screen.findByText('Text of test post 01.');

      // Staff: 150 into post_3, its second card.
      await scrollList(450);
      await pickTab(REVIEWS_TAB);
      await settleAt(0);

      // A new staff post arrives at the top of the feed: post_3 is now the third Staff card.
      await act(async () => {
        client.setQueryData<{ pages: { data: unknown[]; meta: unknown }[]; pageParams: unknown[] }>(['feed', 'list'], (data) =>
          data === undefined ? data : { ...data, pages: [{ ...data.pages[0], data: [post(99), ...data.pages[0].data] }, ...data.pages.slice(1)] },
        );
      });
      await pickTab(STAFF_TAB);

      // 2 cards of 300 above post_3, and 150 into it: not the 450 the list was at.
      await settleAt(2 * CARD + 150);
      expect(card('post_99')).toBeTruthy();
    });

    it('puts the other tab at the top after a pull to refresh, as the refresh drops the pages after the first', async () => {
      const server = createFakeServer();
      installFeedRoutes(server, { items: mixed() });
      await open(server);
      await screen.findByText('Text of test post 01.');

      await scrollList(450);
      await pickTab(REVIEWS_TAB);
      await settleAt(0);

      await act(async () => {
        screen.getByTestId('feed-list').props.refreshControl.props.onRefresh();
      });
      await waitFor(() => expect(screen.getByTestId('feed-list').props.refreshControl.props.refreshing).toBe(false));
      scrollTo().mockClear();

      await pickTab(STAFF_TAB);
      await waitFor(() => expect(lastPlaceGiven()).toEqual({ x: 0, y: 0, animated: false }));
      expect(scrollTo().mock.calls.every(([place]) => (place as { y: number }).y === 0)).toBe(true);
    });
  });
});

describe('the read-on search for a tab with nothing on the pages loaded', () => {
  it(`stops after ${FEED_SEARCH_PAGES} pages in a row, says so, and reads the next batch on "Look further back"`, async () => {
    const server = createFakeServer();
    // Eight pages of reviews, then a staff post on the ninth.
    installFeedRoutes(server, { items: [...Array.from({ length: 80 }, (_, index) => review(index + 1)), post(90)] });
    await open(server);

    // The first page, then five more by itself, then it stops.
    expect(await screen.findByTestId('feed-staff-searched')).toBeTruthy();
    expect(feedReads(server)).toHaveLength(1 + FEED_SEARCH_PAGES);
    expect(screen.getByText('No staff posts yet')).toBeTruthy();
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();
    // It stays stopped: nothing more is read while the person does nothing, the list's end included.
    await act(async () => {
      fireEvent(screen.getByTestId('feed-list'), 'endReached');
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(feedReads(server)).toHaveLength(1 + FEED_SEARCH_PAGES);

    await fireEvent.press(screen.getByText('Look further back'));

    // The next batch finds the post on the ninth page and stops there.
    expect(await screen.findByTestId('feed-card-post_90')).toBeTruthy();
    expect(feedReads(server)).toHaveLength(9);
    expect(feedReads(server)[8].query).toEqual({ cursor: '9', limit: '10' });
    expect(screen.queryByTestId('feed-staff-searched')).toBeNull();
  });
});

describe('the Staff tab when its posts are further down the feed', () => {
  it('goes on to the next page by itself when the pages loaded hold no staff post', async () => {
    const server = createFakeServer();
    const items = [...Array.from({ length: 20 }, (_, index) => review(index + 1)), post(50)];
    installFeedRoutes(server, { items });
    await open(server);

    // The app opens on Staff, finds nothing on the first page and reads on, one page at a time.
    expect(await screen.findByTestId('feed-card-post_50')).toBeTruthy();
    expect(feedReads(server)).toHaveLength(3);
    expect(feedReads(server)[1].query).toEqual({ cursor: '2', limit: '10' });
    expect(feedReads(server)[2].query).toEqual({ cursor: '3', limit: '10' });
    expect(screen.queryByTestId('feed-card-ta_1')).toBeNull();
  });

  it('says so when no staff post is loaded and there are no more pages', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [review(1), review(2, 'google')] });
    await open(server);
    expect(await screen.findByTestId('feed-empty-staff')).toBeTruthy();
    expect(screen.getByText('No staff posts yet')).toBeTruthy();
    expect(screen.queryByTestId('feed-card-ta_1')).toBeNull();

    // The reviews are one tap away.
    await pickTab(REVIEWS_TAB);
    expect(await screen.findByTestId('feed-card-ta_1')).toBeTruthy();
    expect(screen.queryByTestId('feed-empty-reviews')).toBeNull();
  });
});

describe('the Reviews tab when its entries are further down the feed', () => {
  it('says so when no review is loaded and there are no more pages', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1), post(2)] });
    await open(server);
    await screen.findByText('Text of test post 01.');
    await pickTab(REVIEWS_TAB);

    expect(await screen.findByTestId('feed-empty-reviews')).toBeTruthy();
    expect(screen.getByText('No reviews yet')).toBeTruthy();
  });

  it('goes on to the next page by itself when the Reviews tab leaves nothing on the pages loaded', async () => {
    const server = createFakeServer();
    const items = [...Array.from({ length: 20 }, (_, index) => post(index + 1)), review(50)];
    installFeedRoutes(server, { items });
    await open(server);
    await screen.findByText('Text of test post 01.');
    await waitFor(() => expect(feedReads(server)).toHaveLength(2));
    expect(screen.queryByTestId('feed-card-ta_50')).toBeNull();

    await pickTab(REVIEWS_TAB);

    expect(await screen.findByTestId('feed-card-ta_50')).toBeTruthy();
    expect(feedReads(server)).toHaveLength(3);
    expect(feedReads(server)[2].query).toEqual({ cursor: '3', limit: '10' });
  });
});

/**
 * The fake feed with a gate: `hold()` makes every list read wait until `release()`, as a slow network would, and `failPage`
 * answers a 500 for the page with that cursor. Paging is the fixture's own: ten a page, the cursor is the next page's number.
 */
function gatedFeed(server: FakeServer, items: ReturnType<typeof post>[]) {
  installFeedRoutes(server, { items });
  let gate: Promise<void> | null = null;
  let open: () => void = () => undefined;
  const state = { failPage: null as string | null };
  server.get('/feed', async (request) => {
    if (gate) await gate;
    const cursor = typeof request.query.cursor === 'string' ? request.query.cursor : '1';
    if (state.failPage === cursor) return apiError('server_error', 'The server broke.', 500);
    const from = (Number(cursor) - 1) * 10;
    return page(items.slice(from, from + 10), from + 10 < items.length ? String(Number(cursor) + 1) : null);
  });
  return {
    state,
    hold() {
      gate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    release() {
      gate = null;
      open();
    },
  };
}

describe('the search through later pages', () => {
  it('goes on reading pages when Reviews is picked while a read of the list is held, once that read ends', async () => {
    const server = createFakeServer();
    // Thirty staff posts, then a review on the fourth page.
    const feed = gatedFeed(server, [...Array.from({ length: 30 }, (_, index) => post(index + 1)), review(50)]);
    const app = await open(server);
    await screen.findByTestId('feed-card-post_1');
    await waitFor(() => expect(feedReads(server).length).toBeGreaterThanOrEqual(2));
    await app.flush();
    const loaded = feedReads(server).length;

    // A refetch of the list (a notice, the tab gaining focus) is on its way and held when the person picks Reviews.
    feed.hold();
    await act(async () => {
      void app.client.invalidateQueries({ queryKey: ['feed', 'list'] });
    });
    await waitFor(() => expect(feedReads(server).length).toBeGreaterThan(loaded));
    await pickTab(REVIEWS_TAB);
    expect(screen.getByTestId('feed-skeleton')).toBeTruthy();

    feed.release();

    expect(await screen.findByTestId('feed-card-ta_50', {}, { timeout: 8000 })).toBeTruthy();
    const cursors = feedReads(server).map((read) => read.query.cursor);
    expect(cursors).toContain('3');
    expect(cursors).toContain('4');
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();
  });

  it('says it could not load more reviews, with "Try again", when the next page fails during the search', async () => {
    const server = createFakeServer();
    const feed = gatedFeed(server, [...Array.from({ length: 20 }, (_, index) => post(index + 1)), review(50)]);
    feed.state.failPage = '3';
    await open(server);
    await screen.findByTestId('feed-card-post_1');
    await waitFor(() => expect(feedReads(server).length).toBeGreaterThanOrEqual(2));

    await pickTab(REVIEWS_TAB);

    expect(await screen.findByTestId('feed-reviews-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load more reviews")).toBeTruthy();
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();

    feed.state.failPage = null;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('feed-card-ta_50')).toBeTruthy();
  });

  it('says it could not load more posts on Staff, which is where the app opens, and tries again', async () => {
    const server = createFakeServer();
    const feed = gatedFeed(server, [...Array.from({ length: 20 }, (_, index) => review(index + 1)), post(50)]);
    feed.state.failPage = '2';
    await open(server);

    expect(await screen.findByTestId('feed-staff-error', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.getByText("Couldn't load more posts")).toBeTruthy();
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();

    feed.state.failPage = null;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('feed-card-post_50')).toBeTruthy();
  });

  it('says no review is saved on the phone, never an endless skeleton, when offline with more pages to read', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1), post(2), review(50)] });
    const client = createTestQueryClient();
    client.setQueryData(['feed', 'list'], {
      pages: [{ data: [post(1), post(2)], meta: { next_cursor: '2', has_more: true } }],
      pageParams: [undefined],
    });
    await open(server, { client, offline: true });
    await screen.findByTestId('feed-card-post_1');

    await pickTab(REVIEWS_TAB);

    expect(await screen.findByTestId('feed-reviews-offline')).toBeTruthy();
    expect(screen.getByText('No reviews yet')).toBeTruthy();
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();
    expect(feedReads(server)).toHaveLength(0);
  });

  it('says no staff post is saved on the phone when offline on Staff with only reviews saved and more pages to read', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [review(1), review(2, 'google'), post(50)] });
    const client = createTestQueryClient();
    client.setQueryData(['feed', 'list'], {
      pages: [{ data: [review(1), review(2, 'google')], meta: { next_cursor: '2', has_more: true } }],
      pageParams: [undefined],
    });
    await open(server, { client, offline: true });

    expect(await screen.findByTestId('feed-staff-offline')).toBeTruthy();
    expect(screen.getByText('No staff posts yet')).toBeTruthy();
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();
    expect(feedReads(server)).toHaveLength(0);
  });
});

describe('the Instagram strip', () => {
  it('shows the tiles under an Instagram heading on the Reviews tab and opens a post in the system browser', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)], instagram: [tile(1), tile(2)] });
    const open_ = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await open(server);
    await screen.findByText('Text of test post 01.');
    await pickTab(REVIEWS_TAB);

    const strip = await screen.findByTestId('feed-instagram');
    expect(within(strip).getByText('Instagram')).toBeTruthy();
    const first = await screen.findByRole('link', { name: 'Instagram post: Caption of tile 1' });
    await fireEvent.press(first);

    expect(open_).toHaveBeenCalledWith('https://example.test/p/1');
    expect(screen.getByRole('link', { name: 'Instagram post: Caption of tile 2' })).toBeTruthy();
    open_.mockRestore();
  });

  it('is on the Reviews tab only: Staff, where the app opens, has no strip', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)], instagram: [tile(1)] });
    await open(server);
    await screen.findByText('Text of test post 01.');
    await waitFor(() => expect(server.requests('GET /feed/instagram')).toHaveLength(1));
    expect(screen.queryByTestId('feed-instagram')).toBeNull();

    await pickTab(REVIEWS_TAB);
    expect(await screen.findByTestId('feed-instagram')).toBeTruthy();

    await pickTab(STAFF_TAB);
    await waitFor(() => expect(screen.queryByTestId('feed-instagram')).toBeNull());
  });

  it('is hidden when the strip is empty, and a failed strip does not touch the list', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)], instagram: [] });
    await open(server);
    await screen.findByText('Text of test post 01.');
    await waitFor(() => expect(server.requests('GET /feed/instagram')).toHaveLength(1));
    await pickTab(REVIEWS_TAB);
    expect(await screen.findByTestId('feed-empty-reviews')).toBeTruthy();
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
  });

  it('is hidden when its read fails', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    server.get('/feed/instagram', apiError('server_error', 'Down.', 500));
    await open(server);
    await screen.findByText('Text of test post 01.');
    await pickTab(REVIEWS_TAB);
    expect(await screen.findByTestId('feed-empty-reviews')).toBeTruthy();
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
    expect(screen.queryByTestId('feed-error')).toBeNull();
  });

  it('gives an Instagram card its permalink from the strip, because the entry carries none', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [instagramPost(7)], instagram: [tile(7)] });
    const open_ = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await open(server);
    await pickTab(REVIEWS_TAB);

    await fireEvent.press(await screen.findByRole('link', { name: 'View on Instagram' }));
    expect(open_).toHaveBeenCalledWith('https://example.test/p/7');
    open_.mockRestore();
  });
});

describe('the states', () => {
  it('shows an error with "Try again" that asks again', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    server.failNext(apiError('server_error', 'The server broke.', 500), { match: 'GET /feed', times: 4 });
    await open(server);

    expect(await screen.findByText("Couldn't load the feed", {}, { timeout: 8000 })).toBeTruthy();
    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Text of test post 01.')).toBeTruthy();
  });

  it('says the person has no access on a 403, with no "Try again"', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    server.get('/feed', forbidden());
    await open(server);

    expect(await screen.findByTestId('feed-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps the cached list on screen while the phone is offline, with no error and no skeleton', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1), post(2)] });
    const client = createTestQueryClient();
    client.setQueryData(['feed', 'list'], {
      pages: [{ data: [post(1), post(2)], meta: { next_cursor: null, has_more: false } }],
      pageParams: [undefined],
    });

    await open(server, { client, offline: true });

    expect(await screen.findByText('Text of test post 01.')).toBeTruthy();
    expect(screen.getByText('Text of test post 02.')).toBeTruthy();
    expect(screen.queryByTestId('feed-skeleton')).toBeNull();
    expect(screen.queryByTestId('feed-error')).toBeNull();
    expect(screen.queryByTestId('feed-offline')).toBeNull();
  });

  it('says it cannot load, and offers another try, when offline with nothing cached', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    await open(server, { offline: true });
    expect(await screen.findByTestId('feed-offline')).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
  });

  it('asks the person to connect, and starts nothing, when they pull to refresh offline', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    const app = await open(server);
    await screen.findByText('Text of test post 01.');
    await app.setOnline(false);
    const before = feedReads(server).length;

    const control = screen.getByTestId('feed-list').props.refreshControl;
    await act(async () => {
      control.props.onRefresh();
    });

    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.getByTestId('feed-list').props.refreshControl.props.refreshing).toBe(false);
    expect(feedReads(server)).toHaveLength(before);
  });
});

describe('the optional parts that task A-APP-21 fills', () => {
  it('shows the menu button only on a card the server says the person can edit or delete', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1, { can: { edit: true, delete: true } }), post(2)] });
    await open(server);
    await screen.findByText('Text of test post 01.');
    expect(within(screen.getByTestId('feed-card-post_1')).getByLabelText('Post options')).toBeTruthy();
    expect(within(screen.getByTestId('feed-card-post_2')).queryByLabelText('Post options')).toBeNull();
  });

  it('makes the count of a card that has hearts a button that says who gave them', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1, { reactions: { enabled: true, count: 2, reacted: false } })] });
    await open(server);
    await screen.findByText('Text of test post 01.');
    expect(screen.getByLabelText(/2 hearts, see who/)).toBeTruthy();
  });

  it('shows what is given as headerRight at the end of the navigation bar', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1)] });
    const { Text } = jest.requireActual('react-native');
    await renderWithApp(<FeedScreen headerRight={<Text>Test button</Text>} />, { session: 'employee', caps: FEED_CAPS, server, manifests });
    expect(await screen.findByText('Test button')).toBeTruthy();
  });

  it('keeps what is given as headerRight on the Reviews tab too: only the built-in "New post" button is for Staff alone', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1), review(2)] });
    const { Text } = jest.requireActual('react-native');
    await renderWithApp(<FeedScreen headerRight={<Text>Test button</Text>} />, { session: 'employee', caps: [...FEED_CAPS, 'feed.post'], server, manifests });
    await screen.findByText('Text of test post 01.');
    expect(screen.queryByTestId('feed-new-post')).toBeNull();

    await pickTab(REVIEWS_TAB);
    expect(await screen.findByTestId('feed-card-ta_2')).toBeTruthy();
    expect(screen.getByText('Test button')).toBeTruthy();
  });
});
