/**
 * The designed cards inside the real Feed screen and the post screen (X-APP-06): the details travel from the server's answer through
 * the schema to the card, an entry without usable details keeps its text card, and "Home" shows the same pieces.
 */
import { configure, fireEvent, screen, within } from '@testing-library/react-native';

import { configureTestToken, forgetTestToken } from '@/lib/api/testing/portalToken';
import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp } from '@/testing';
import { ThemeProvider } from '@/ui';

import { FeedHighlight } from '../../home/components/FeedHighlight';
import { resetFailedImagesForTests } from '../components/FeedImage';
import manifest from '../module';
import { resetWanted } from '../pending';
import { forgetReactionState } from '../reactions';
import { parseFeedItems } from '../schemas';
import { FeedScreen } from '../screens/FeedScreen';
import { PostDetailScreen } from '../screens/PostDetailScreen';
import { FEED_CAPS, installFeedRoutes, mentionsCard, planCard, post } from '../testing/fixtures';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
  resetFailedImagesForTests();
});

afterEach(() => forgetTestToken());

const HIDDEN = { includeHiddenElements: true } as const;
const manifests = [manifest, fakeManifest('trip'), fakeManifest('event'), fakeManifest('activity')];

describe('the Feed tab', () => {
  it('draws the leaderboard, the trip and the event cards from the details the server sent, next to a plain post', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, {
      items: [mentionsCard(1, 12), planCard(2, 'trip'), planCard(3, 'event', { ends_at: null, ends_time: null }), post(4, { text: 'A plain post.' })],
    });
    await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });

    expect(await screen.findByTestId('feed-card-post_1-row-1')).toBeTruthy();
    expect(screen.getByText('Show all 12')).toBeTruthy();
    expect(screen.getByTestId('feed-card-trip_2-date-day', HIDDEN)).toHaveTextContent('3');
    expect(screen.getByTestId('feed-card-trip_2-seats-text', HIDDEN)).toHaveTextContent('12 of 20 places');
    expect(screen.getByTestId('feed-card-event_3-when')).toHaveTextContent('08:30');
    expect(screen.getByText('A plain post.')).toBeTruthy();
  });

  it('opens "Show all" inside the list', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [mentionsCard(1, 12)] });
    await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });

    await screen.findByTestId('feed-card-post_1-row-1');
    expect(screen.queryByTestId('feed-card-post_1-row-12', HIDDEN)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Show all 12' }));
    expect(screen.getByTestId('feed-card-post_1-row-12', HIDDEN)).toBeTruthy();
  });

  it('keeps the text card of a trip and of a mentions post that arrived without details', async () => {
    const server = createFakeServer();
    const withoutDetails = [mentionsCard(1, 5), planCard(2, 'trip')].map((item) => {
      const copy = { ...item };
      delete copy.details;
      return copy;
    });
    installFeedRoutes(server, { items: withoutDetails });
    await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });

    expect(await screen.findByText('Top-rated Freedom Fighters: the list as text.')).toBeTruthy();
    expect(screen.getByText('Guest mention')).toBeTruthy();
    expect(screen.getByTestId('feed-card-trip_2-going')).toHaveTextContent('4 of 10 going');
    expect(screen.queryByTestId('feed-card-post_1-row-1', HIDDEN)).toBeNull();
  });

  it('shows an announcement and a pinned post with their own look in the list', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(1, { type: 'announcement', is_pinned: true }), post(2, { type: 'announcement' })] });
    await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });

    await screen.findByTestId('feed-card-post_1-band');
    expect(screen.getByTestId('feed-card-post_2-band')).toBeTruthy();
    expect(within(screen.getByTestId('feed-card-post_1-pinned')).getByText('Pinned')).toBeTruthy();
  });
});

describe('the post screen', () => {
  it('draws the leaderboard of a guest-mentions post that was opened by itself', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [mentionsCard(7, 4)] });
    await renderWithApp(<PostDetailScreen id="7" />, { session: 'employee', caps: FEED_CAPS, server, manifests });

    expect(await screen.findByTestId('feed-post-card')).toBeTruthy();
    expect(screen.getByTestId('feed-post-card-row-1')).toHaveProp('accessibilityLabel', 'Rank 1, Test Person 01, Spa, 11 mentions');
  });
});

describe('from the server’s answer to the card', () => {
  it('reads the leaderboard and a trip out of the raw details, and drops details that do not fit', () => {
    const raw = [
      {
        key: 'post_1',
        type: 'ta_mentions',
        source: 'tripadvisor',
        details: {
          period_label: '21 Oct - 20 Nov 2026',
          total: 5,
          employees: 2,
          leaderboard: [
            { rank: 1, name: 'Test Person 01', department: 'Spa', count: 3, staff_id: 'TEST0901', avatar_url: null },
            { rank: 2, name: 'Test Person 02', department: null, count: 2, staff_id: 'TEST0902', avatar_url: 'https://example.test/p2.jpg' },
          ],
        },
      },
      { key: 'trip_2', type: 'trip', source: 'staff', details: { reference_id: '2', name: 'Test trip', starts_label: '03.12.2026', participants: [] } },
      { key: 'post_3', type: 'post', source: 'staff', details: { leaderboard: [{ name: 'Test Person 03', count: 1 }] } },
    ];
    const [mentions, trip, plain] = parseFeedItems(raw);
    expect(mentions.details).toMatchObject({ total: 5, employees: 2 });
    expect(trip.details).toMatchObject({ name: 'Test trip', participants: [] });
    expect(plain.details).toBeUndefined();
  });
});

describe('"From the feed" on Home', () => {
  const render = (ui: React.ReactElement) => {
    configureTestToken();
    return renderWithApp(<ThemeProvider scheme="light">{ui}</ThemeProvider>, { session: 'employee', caps: FEED_CAPS, manifests });
  };

  const highlight = {
    key: 'post-1',
    post_id: 1,
    author: { name: 'Test Poster 01', avatar_url: null },
    text: 'A post on Home',
    image_url: 'https://example.test/home.jpg',
    published_at: null,
    route: '/m/feed/post/1',
  };

  it('keeps the post photo with the feed’s placeholder: a picture that cannot load shows the mark, not a blank box', async () => {
    await render(<FeedHighlight post={highlight} review={null} />);
    const image = screen.getByTestId('post-image', HIDDEN);
    expect(image).toHaveProp('source', { uri: 'https://example.test/home.jpg' });

    await fireEvent(image, 'error');
    expect(screen.queryByTestId('post-image', HIDDEN)).toBeNull();
    const placeholder = screen.getByTestId('post-image-placeholder', HIDDEN);
    expect(within(placeholder).getByTestId('icon-camera', HIDDEN)).toBeTruthy();
  });

  it('shows the review with the platform pill and the star, as the Feed’s review card does', async () => {
    await render(
      <FeedHighlight
        post={null}
        review={{ key: 'ta-1', source: 'tripadvisor', rating: 5, author: 'Test Guest 01', text: 'Lovely stay.', published_at: '2026-11-20T10:00:00+05:00' }}
      />,
    );
    expect(within(screen.getByTestId('feed-review-source')).getByText('TripAdvisor')).toBeTruthy();
    expect(screen.getByText('5 of 5')).toBeTruthy();
    expect(screen.getByTestId('glyph-star', HIDDEN)).toBeTruthy();
    // The sentence a screen reader hears is the one it always was.
    expect(screen.getByTestId('feed-review')).toHaveProp('accessibilityLabel', 'Guest review, 5 of 5 on TripAdvisor · 20 Nov. Lovely stay. By Test Guest 01.');
  });
});
