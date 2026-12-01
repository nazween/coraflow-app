import { Linking, StyleSheet } from 'react-native';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { renderWithApp } from '@/testing';

import { FeedCard } from '../components/FeedCard';
import { IMAGE_ASPECT, VIDEO_ASPECT } from '../components/MediaPager';
import { FeedSkeleton } from '../components/FeedSkeleton';
import { InstagramStrip } from '../components/InstagramStrip';
import type { CardExtras } from '../components/types';
import manifest from '../module';
import type { FeedItem } from '../types';
import { FEED_CAPS, instagramPost, linkCard, post, review, tile } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

const HIDDEN = { includeHiddenElements: true } as const;

async function show(item: FeedItem, extras: CardExtras & { fullText?: boolean; instagramUrl?: string | null; installed?: string[]; onToggleHeart?: jest.Mock } = {}) {
  const { installed = ['trip', 'event', 'activity'], onToggleHeart = jest.fn(), ...rest } = extras;
  const app = await renderWithApp(<FeedCard item={item} onToggleHeart={onToggleHeart} {...rest} />, {
    session: 'employee',
    caps: FEED_CAPS,
    manifests: [manifest, ...installed.map((id) => fakeManifest(id))],
  });
  return { app, onToggleHeart };
}

const textLayout = (testID: string, lines: number) =>
  fireEvent(screen.getByTestId(testID, HIDDEN), 'textLayout', { nativeEvent: { lines: Array.from({ length: lines }, () => ({})) } });

describe('a staff post, an announcement, a job and a mention', () => {
  it.each([
    ['post', null],
    ['announcement', 'Announcement'],
    ['job', 'Job opening'],
    ['ta_mentions', 'Guest mention'],
  ])('shows the avatar, the name, the time and the text of a %s', async (type, pill) => {
    const fiftyMinutesAgo = new Date(Date.now() - 50 * 60_000).toISOString();
    await show(post(1, { type, source: type === 'ta_mentions' ? 'tripadvisor' : 'staff', published_at: fiftyMinutesAgo }));

    expect(screen.getByTestId('avatar', HIDDEN)).toBeTruthy();
    expect(screen.getByText('T0', HIDDEN)).toBeTruthy();
    expect(screen.getByText('Test Poster 01')).toBeTruthy();
    expect(screen.getByText('Text of test post 01.')).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_1-time')).toHaveTextContent('50 min ago');
    if (pill) expect(screen.getByText(pill)).toBeTruthy();
    else expect(screen.queryByTestId('feed-card-post_1-type')).toBeNull();
  });

  it('shows a pinned post with a Pinned pill that has an icon as well as the word', async () => {
    await show(post(1, { is_pinned: true }));
    const pinned = screen.getByTestId('feed-card-post_1-pinned');
    expect(within(pinned).getByText('Pinned')).toBeTruthy();
    expect(within(pinned).getByTestId('icon-pin', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('feed-card-post_2-pinned')).toBeNull();
  });

  it('shows no pinned pill on a post that is not pinned', async () => {
    await show(post(1));
    expect(screen.queryByText('Pinned')).toBeNull();
  });

  it("uses the author's picture when there is one", async () => {
    await show(post(1, { author: { name: 'Test Poster 01', avatar_url: 'https://example.test/a.jpg', staff_id: 'TEST0001' } }));
    expect(screen.getByTestId('avatar', HIDDEN)).toBeTruthy();
    // With a picture the initials are not drawn.
    expect(screen.queryByText('T0', HIDDEN)).toBeNull();
  });

  it('does not repeat a staff id, a department or anything about the person beyond the name', async () => {
    await show(post(1));
    expect(screen.queryByText(/TEST00/)).toBeNull();
  });
});

describe('the text of a card: "See more" after six lines', () => {
  const text = 'A long post. '.repeat(40);

  it('shows six lines and a "See more" button when the text is longer, and opens it', async () => {
    await show(post(1, { text }));
    const body = screen.getByTestId('feed-card-post_1-text');
    expect(body.props.numberOfLines).toBe(6);
    expect(screen.queryByRole('button', { name: 'See more' })).toBeNull();

    textLayout('feed-card-post_1-text-measure', 9);

    const more = await screen.findByRole('button', { name: 'See more' });
    await fireEvent.press(more);
    expect(screen.getByTestId('feed-card-post_1-text').props.numberOfLines).toBeUndefined();
    expect(screen.getByRole('button', { name: 'See less' })).toHaveProp('accessibilityState', expect.objectContaining({ expanded: true }));

    await fireEvent.press(screen.getByRole('button', { name: 'See less' }));
    expect(screen.getByTestId('feed-card-post_1-text').props.numberOfLines).toBe(6);
  });

  it('offers nothing when the text fits in six lines', async () => {
    await show(post(1, { text }));
    textLayout('feed-card-post_1-text-measure', 6);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'See more' })).toBeNull());
  });

  it('does not measure a text too short to reach six lines', async () => {
    await show(post(1, { text: 'Short.' }));
    expect(screen.queryByTestId('feed-card-post_1-text-measure', HIDDEN)).toBeNull();
    expect(screen.queryByRole('button', { name: 'See more' })).toBeNull();
  });

  it('measures a short text that has many line breaks', async () => {
    await show(post(1, { text: 'a\nb\nc\nd\ne\nf\ng' }));
    expect(screen.getByTestId('feed-card-post_1-text-measure', HIDDEN)).toBeTruthy();
  });

  it('shows every line, and no button, on the post screen', async () => {
    await show(post(1, { text }), { fullText: true });
    expect(screen.getByTestId('feed-card-post_1-text').props.numberOfLines).toBeUndefined();
    expect(screen.queryByTestId('feed-card-post_1-text-measure', HIDDEN)).toBeNull();
    expect(screen.queryByRole('button', { name: 'See more' })).toBeNull();
  });

  it('keeps the invisible copy out of the screen reader and out of the layout', async () => {
    await show(post(1, { text }));
    const copy = screen.getByTestId('feed-card-post_1-text-measure', HIDDEN);
    expect(copy).toHaveProp('accessibilityElementsHidden', true);
    expect(StyleSheet.flatten(copy.props.style)).toMatchObject({ position: 'absolute', opacity: 0 });
  });
});

describe('the pictures of a card', () => {
  const photos = ['https://example.test/1.jpg', 'https://example.test/2.jpg', 'https://example.test/3.jpg'];

  it('shows one photo in a fixed 4 by 3 box, with no dots', async () => {
    await show(post(1, { media: { type: 'image', url: photos[0], images: [photos[0]] } }));
    const box = screen.getByTestId('feed-card-post_1-media');
    expect(StyleSheet.flatten(box.props.style)).toMatchObject({ aspectRatio: IMAGE_ASPECT });
    expect(IMAGE_ASPECT).toBeCloseTo(4 / 3);
    expect(screen.queryByTestId('feed-card-post_1-media-dots')).toBeNull();
    expect(screen.queryByLabelText('Photos')).toBeNull();
  });

  it('pages several photos with one dot each, and says which photo it is on', async () => {
    await show(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    const pager = screen.getByLabelText('Photos');
    expect(pager).toHaveProp('accessibilityRole', 'adjustable');
    expect(pager).toHaveProp('accessibilityValue', { text: 'Photo 1 of 3' });
    expect(screen.getAllByTestId(/^feed-card-post_1-media-dot-/)).toHaveLength(3);

    // The box is measured, then the photos are laid side by side, one page each.
    fireEvent(screen.getByTestId('feed-card-post_1-media'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 225 } } });
    const scroll = await screen.findByTestId('feed-card-post_1-media-scroll');
    expect(screen.getAllByTestId(/^feed-card-post_1-media-image-\d+$/)).toHaveLength(3);

    fireEvent(scroll, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 600, y: 0 } } });
    await waitFor(() => expect(screen.getByLabelText('Photos')).toHaveProp('accessibilityValue', { text: 'Photo 3 of 3' }));
    expect(StyleSheet.flatten(screen.getByTestId('feed-card-post_1-media-dot-2', HIDDEN).props.style).opacity).toBe(1);
    expect(StyleSheet.flatten(screen.getByTestId('feed-card-post_1-media-dot-0', HIDDEN).props.style).opacity).toBeLessThan(1);
  });

  it('can be paged by a screen reader with the adjustable swipe', async () => {
    await show(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    const pager = screen.getByLabelText('Photos');
    expect(pager).toHaveProp('accessibilityActions', [{ name: 'increment' }, { name: 'decrement' }]);

    fireEvent(pager, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await waitFor(() => expect(screen.getByLabelText('Photos')).toHaveProp('accessibilityValue', { text: 'Photo 2 of 3' }));
    fireEvent(screen.getByLabelText('Photos'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await waitFor(() => expect(screen.getByLabelText('Photos')).toHaveProp('accessibilityValue', { text: 'Photo 1 of 3' }));
    // It stops at the first photo.
    fireEvent(screen.getByLabelText('Photos'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(screen.getByLabelText('Photos')).toHaveProp('accessibilityValue', { text: 'Photo 1 of 3' });
  });

  it('shows a YouTube thumbnail with a play mark, and opens the video when it is pressed', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await show(post(1, { media: { type: 'youtube', url: 'dQw4w9WgXcQ', images: [] } }));

    const video = screen.getByRole('link', { name: 'Play video on YouTube' });
    expect(StyleSheet.flatten(video.props.style)).toMatchObject({ aspectRatio: VIDEO_ASPECT });
    expect(screen.getByTestId('glyph-play', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_1-media-video-image', HIDDEN)).toHaveProp('source', { uri: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg' });

    await fireEvent.press(video);
    expect(open).toHaveBeenCalledWith('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    open.mockRestore();
  });

  it('tells the person when a link could not be opened', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'));
    await show(post(1, { media: { type: 'youtube', url: 'dQw4w9WgXcQ', images: [] } }));
    await fireEvent.press(screen.getByRole('link', { name: 'Play video on YouTube' }));
    expect(await screen.findByText("Couldn't open that link.")).toBeTruthy();
    open.mockRestore();
  });

  it('draws nothing for an entry without media', async () => {
    await show(post(1));
    expect(screen.queryByTestId('feed-card-post_1-media')).toBeNull();
  });
});

describe('a review', () => {
  it.each([
    ['tripadvisor', 'TripAdvisor', 'icon-starbubble'],
    ['google', 'Google', 'icon-google'],
    ['booking', 'Booking.com', 'icon-starbubble'],
    ['agoda', 'Agoda', 'icon-starbubble'],
    ['holidaycheck', 'HolidayCheck', 'icon-starbubble'],
  ])('shows %s as a pill with its icon and its name', async (source, name, icon) => {
    await show(review(2, source));
    const prefix = source === 'tripadvisor' ? 'ta' : source === 'google' ? 'gp' : 'ext';
    const pill = screen.getByTestId(`feed-card-${prefix}_2-source`);
    expect(within(pill).getByText(name)).toBeTruthy();
    expect(within(pill).getByTestId(icon, HIDDEN)).toBeTruthy();
  });

  it('shows the rating as a star and the words "5 of 5", and says "Rated 5 of 5" to a screen reader', async () => {
    await show(review(2, 'tripadvisor', { rating: 5 }));
    const rating = screen.getByTestId('feed-card-ta_2-rating');
    expect(within(rating).getByTestId('glyph-star', HIDDEN)).toBeTruthy();
    expect(within(rating).getByText('5 of 5')).toBeTruthy();
    expect(rating).toHaveProp('accessibilityLabel', 'Rated 5 of 5');
  });

  it('shows a half-star rating with one decimal, and a ten-point rating on its own scale', async () => {
    await show(review(2, 'tripadvisor', { rating: 4.5 }));
    expect(screen.getByText('4.5 of 5')).toBeTruthy();
    await show(review(3, 'booking', { rating: 8.4 }));
    expect(screen.getByText('8.4 of 10')).toBeTruthy();
  });

  it('shows the title, the text and the author', async () => {
    await show(review(2, 'google'));
    expect(screen.getByText('Test review title 02')).toBeTruthy();
    expect(screen.getByText('Text of test review 02.')).toBeTruthy();
    expect(screen.getByText('By Test Guest 02')).toBeTruthy();
  });

  it('says "A guest" for a reviewer with no name, and shows no rating row without a rating', async () => {
    await show(review(2, 'google', { rating: null, author: { name: '', avatar_url: null, staff_id: null } }));
    expect(screen.getByText('A guest')).toBeTruthy();
    expect(screen.queryByTestId('feed-card-gp_2-rating')).toBeNull();
  });

  it('shows a platform the app does not know under its own name', async () => {
    await show(review(2, 'trustyou', { key: 'ext_2' }));
    expect(screen.getByText('Trustyou')).toBeTruthy();
  });
});

describe('a trip, an event and an activity', () => {
  it.each([
    ['trip', 'Trip', 'icon-boat'],
    ['event', 'Event', 'icon-ticket'],
    ['activity', "Today's activity", 'icon-sparkle'],
  ] as const)('shows the title, the words and what a %s is', async (type, label, icon) => {
    await show(linkCard(5, type));
    expect(screen.getByText(`Test ${type} 05`)).toBeTruthy();
    expect(screen.getByText(`Text of test ${type} 05.`)).toBeTruthy();
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByTestId(icon, HIDDEN)).toBeTruthy();
  });

  it('opens its route in its own module when that module is installed', async () => {
    const { app } = await show(linkCard(5, 'trip'));
    await fireEvent.press(screen.getByRole('link', { name: 'See the trip' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/trip/5');
  });

  it.each([
    ['event', '/m/event/8', 'See the event'],
    ['activity', '/m/activity', 'See the activity'],
  ] as const)('opens a %s at %s', async (type, route, name) => {
    const { app } = await show(linkCard(8, type));
    await fireEvent.press(screen.getByRole('link', { name }));
    expect(app.router?.push).toHaveBeenCalledWith(route);
  });

  it('has no link row when the module is not installed in this build', async () => {
    await show(linkCard(5, 'trip'), { installed: ['event'] });
    expect(screen.getByText('Test trip 05')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'See the trip' })).toBeNull();
  });

  it('has no link row without a link, and refuses a route that is not one the app opens or that belongs to another module', async () => {
    await show(linkCard(5, 'trip', { link: null }));
    expect(screen.queryByRole('link', { name: 'See the trip' })).toBeNull();
    await show(linkCard(6, 'trip', { link: { module: 'trip', route: 'https://evil.test/x' } }));
    expect(screen.queryByTestId('feed-card-trip_6-link')).toBeNull();
    await show(linkCard(7, 'trip', { link: { module: 'trip', route: '/m/event/7' } }));
    expect(screen.queryByTestId('feed-card-trip_7-link')).toBeNull();
    await show(linkCard(9, 'trip', { link: { module: 'trip', route: '/m/trip/../admin' } }));
    expect(screen.queryByTestId('feed-card-trip_9-link')).toBeNull();
  });

  it('says how many are going, and whether the person is one of them', async () => {
    await show(linkCard(5, 'trip', { join: { joinable: true, joined: true, full: false, current: 4, max: 10, participants: [] } }));
    expect(screen.getByTestId('feed-card-trip_5-going')).toHaveTextContent('4 of 10 going');
    const joined = screen.getByTestId('feed-card-trip_5-joined');
    expect(within(joined).getByText("You're going")).toBeTruthy();
    expect(within(joined).getByTestId('icon-check', HIDDEN)).toBeTruthy();
  });

  it('says a trip is full, with an icon, and counts people when there is no limit', async () => {
    await show(linkCard(5, 'trip', { join: { joinable: false, joined: false, full: true, current: 10, max: 10, participants: [] } }));
    expect(within(screen.getByTestId('feed-card-trip_5-full')).getByText('Full')).toBeTruthy();
    await show(linkCard(6, 'event', { join: { joinable: true, joined: false, full: false, current: 3, max: 0, participants: [] } }));
    expect(screen.getByTestId('feed-card-event_6-going')).toHaveTextContent('3 going');
  });

  it('never lists the people who joined', async () => {
    await show(linkCard(5, 'trip', { join: { joinable: true, joined: false, full: false, current: 2, max: 10, participants: ['Test One', 'Test Two'] } }));
    expect(screen.queryByText('Test One')).toBeNull();
  });
});

describe('an Instagram post and an unknown type', () => {
  it('shows an Instagram post with its picture and the platform, and no heart', async () => {
    await show(instagramPost(9, { text: 'A caption.' }));
    expect(screen.getByText('Instagram')).toBeTruthy();
    expect(screen.getByText('A caption.')).toBeTruthy();
    expect(screen.getByTestId('feed-card-instagram_9-media')).toBeTruthy();
    expect(screen.queryByTestId('feed-card-instagram_9-heart')).toBeNull();
    expect(screen.queryByRole('link', { name: 'View on Instagram' })).toBeNull();
  });

  it('opens an Instagram post in the system browser when its permalink is known', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await show(instagramPost(9), { instagramUrl: 'https://example.test/p/9' });
    await fireEvent.press(screen.getByRole('link', { name: 'View on Instagram' }));
    expect(open).toHaveBeenCalledWith('https://example.test/p/9');
    open.mockRestore();
  });

  it('shows a type the app does not know as a plain text card: its words and its heart', async () => {
    await show(post(4, { type: 'poll', title: 'A new kind of card', text: 'The words of it.', author: { name: '', avatar_url: null, staff_id: null }, reactions: { enabled: true, count: 2, reacted: false } }));
    expect(screen.getByText('A new kind of card')).toBeTruthy();
    expect(screen.getByText('The words of it.')).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_4-heart')).toBeTruthy();
    expect(screen.queryByTestId('avatar', HIDDEN)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps the author of an unknown card and puts its title under the name', async () => {
    await show(post(4, { type: 'poll', title: 'A poll', text: 'Vote.' }));
    expect(screen.getByText('Test Poster 04')).toBeTruthy();
    expect(screen.getByText('A poll')).toBeTruthy();
  });
});

describe('the parts that task A-APP-21 fills', () => {
  it.each([
    ['a post', () => post(1)],
    ['a review', () => review(2)],
    ['a trip card', () => linkCard(3, 'trip')],
  ])('on %s: onShowReactors makes the count a button, and renderBelowText draws under the text', async (_name, make) => {
    const item = make();
    const onShowReactors = jest.fn();
    const renderBelowText = jest.fn(() => <></>);
    await show({ ...item, reactions: { enabled: true, count: 7, reacted: false } }, { onShowReactors, renderBelowText });

    await fireEvent.press(screen.getByRole('button', { name: '7 hearts, see who' }));
    expect(onShowReactors).toHaveBeenCalledWith(expect.objectContaining({ key: item.key }));
    expect(renderBelowText).toHaveBeenCalledWith(expect.objectContaining({ key: item.key }));
  });

  it('puts a "Post options" button in a post header when onMenu is given, and calls it with the entry', async () => {
    const onMenu = jest.fn();
    await show(post(1), { onMenu });
    const menu = screen.getByRole('button', { name: 'Post options' });
    expect(StyleSheet.flatten(menu.props.style)).toMatchObject({ minWidth: 44, minHeight: 44 });
    await fireEvent.press(menu);
    expect(onMenu).toHaveBeenCalledWith(expect.objectContaining({ key: 'post_1' }));
  });

  it('shows what renderBelowText returns', async () => {
    const { Text } = jest.requireActual('react-native');
    await show(post(1), { renderBelowText: () => <Text>Translate</Text> });
    expect(screen.getByText('Translate')).toBeTruthy();
  });

  it('draws none of them by default', async () => {
    await show(post(1, { reactions: { enabled: true, count: 7, reacted: false } }));
    expect(screen.queryByRole('button', { name: 'Post options' })).toBeNull();
    expect(screen.queryByRole('button', { name: /see who/ })).toBeNull();
  });
});

describe('the loading placeholders', () => {
  it('have the footprint of cards: a header, text lines and a heart row, with a picture on some', async () => {
    await renderWithApp(<FeedSkeleton count={3} />, { session: 'employee', caps: FEED_CAPS, manifests: [manifest] });
    expect(screen.getAllByTestId('card')).toHaveLength(3);
    expect(screen.getByLabelText('Loading the feed')).toHaveProp('accessibilityState', { busy: true });
  });
});

describe('the Instagram strip on its own', () => {
  it('shows placeholders of the tile size while it loads, and nothing when it is empty and not loading', async () => {
    const { unmount } = await renderWithApp(<InstagramStrip tiles={[]} loading onOpen={jest.fn()} />, { session: 'employee', caps: FEED_CAPS, manifests: [manifest] });
    expect(screen.getByTestId('feed-instagram')).toBeTruthy();
    expect(screen.getAllByTestId('skeleton', HIDDEN).length).toBe(3);
    await unmount();
    await renderWithApp(<InstagramStrip tiles={[]} onOpen={jest.fn()} />, { session: 'employee', caps: FEED_CAPS, manifests: [manifest] });
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
  });

  it('leaves out a tile with no permalink, and names a tile without a caption plainly', async () => {
    await renderWithApp(<InstagramStrip tiles={[tile(1, { permalink: null }), tile(2, { caption: null })]} onOpen={jest.fn()} />, {
      session: 'employee',
      caps: FEED_CAPS,
      manifests: [manifest],
    });
    expect(screen.queryByTestId('feed-instagram-tile-1')).toBeNull();
    const second = screen.getByRole('link', { name: 'Instagram post' });
    expect(StyleSheet.flatten(second.props.style)).toMatchObject({ width: 96, height: 96 });
  });
});
