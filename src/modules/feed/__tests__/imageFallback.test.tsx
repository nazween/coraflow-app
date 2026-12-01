import { StyleSheet } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { configureHeldToken, configureTestToken, forgetTestToken, portalSource } from '@/lib/api/testing/portalToken';
import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor, setNetMonitor } from '@/lib/net';
import { createFakeNetMonitor } from '@/lib/net/testing';
import { renderWithApp } from '@/testing';
import { SCHEMES, renderThemed, themed } from '@/ui/primitives/testing';

import { FeedCard } from '../components/FeedCard';
import { FeedImage, hasImageFailed, resetFailedImagesForTests } from '../components/FeedImage';
import { InstagramStrip } from '../components/InstagramStrip';
import { IMAGE_ASPECT } from '../components/MediaPager';
import manifest from '../module';
import type { FeedItem } from '../types';
import { FEED_CAPS, instagramPost, post, tile } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  // FeedImage remembers failed addresses for the life of the app: every test starts with none.
  resetFailedImagesForTests();
});

const HIDDEN = { includeHiddenElements: true } as const;
const flatten = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

async function showCard(item: FeedItem, extras: { instagramUrl?: string | null } = {}) {
  return renderWithApp(<FeedCard item={item} onToggleHeart={jest.fn()} {...extras} />, {
    session: 'employee',
    caps: FEED_CAPS,
    manifests: [manifest, fakeManifest('trip'), fakeManifest('event'), fakeManifest('activity')],
  });
}

describe.each(SCHEMES)('FeedImage, in the %s scheme', (scheme, colors) => {
  const uri = 'https://example.test/a.jpg';

  it('shows the picture while it loads, and a placeholder of the same size once it has failed', async () => {
    const onFail = jest.fn();
    await renderThemed(<FeedImage testID="pic" uri={uri} width={200} height={150} onFail={onFail} />, { scheme });

    const image = screen.getByTestId('pic', HIDDEN);
    expect(image).toHaveProp('source', { uri });
    expect(flatten(image.props.style)).toMatchObject({ width: 200, height: 150 });
    expect(screen.queryByTestId('pic-placeholder', HIDDEN)).toBeNull();

    await fireEvent(image, 'error');

    expect(screen.queryByTestId('pic', HIDDEN)).toBeNull();
    const placeholder = screen.getByTestId('pic-placeholder', HIDDEN);
    expect(flatten(placeholder.props.style)).toMatchObject({ width: 200, height: 150, backgroundColor: colors.fill });
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(onFail).toHaveBeenCalledWith(uri);
  });

  it('shows the placeholder at once for a null, an undefined and an empty address', async () => {
    for (const missing of [null, undefined, ''] as const) {
      const { unmount } = await renderThemed(<FeedImage testID="pic" uri={missing} width={96} height={96} />, { scheme });
      expect(screen.queryByTestId('pic', HIDDEN)).toBeNull();
      expect(flatten(screen.getByTestId('pic-placeholder', HIDDEN).props.style)).toMatchObject({ width: 96, height: 96, backgroundColor: colors.fill });
      await unmount();
    }
  });

  it('wears the camera for a photo and the Instagram mark for an Instagram picture', async () => {
    const { unmount } = await renderThemed(<FeedImage testID="pic" uri={null} width={96} height={96} />, { scheme });
    expect(within(screen.getByTestId('pic-placeholder', HIDDEN)).getByTestId('icon-camera', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('glyph-instagram', HIDDEN)).toBeNull();
    await unmount();

    await renderThemed(<FeedImage testID="pic" uri={null} fallback="instagram" width={96} height={96} />, { scheme });
    expect(within(screen.getByTestId('pic-placeholder', HIDDEN)).getByTestId('glyph-instagram', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('icon-camera', HIDDEN)).toBeNull();
  });

  it('hides the placeholder from a screen reader', async () => {
    await renderThemed(<FeedImage testID="pic" uri={null} width={96} height={96} />, { scheme });
    const placeholder = screen.getByTestId('pic-placeholder', HIDDEN);
    expect(placeholder).toHaveProp('accessible', false);
    expect(placeholder).toHaveProp('importantForAccessibility', 'no-hide-descendants');
    expect(placeholder).toHaveProp('accessibilityElementsHidden', true);
    // A query that respects what a screen reader can reach does not find it.
    expect(screen.queryByTestId('pic-placeholder')).toBeNull();
  });

  it('tries a fresh address after a failed one, and keeps the failed one out', async () => {
    const view = await renderThemed(<FeedImage testID="pic" uri={uri} width={96} height={96} />, { scheme });
    await fireEvent(screen.getByTestId('pic', HIDDEN), 'error');
    expect(screen.getByTestId('pic-placeholder', HIDDEN)).toBeTruthy();

    await view.rerender(themed(<FeedImage testID="pic" uri="https://example.test/b.jpg" width={96} height={96} />, { scheme }));
    expect(screen.getByTestId('pic', HIDDEN)).toHaveProp('source', { uri: 'https://example.test/b.jpg' });
    expect(screen.queryByTestId('pic-placeholder', HIDDEN)).toBeNull();

    await view.rerender(themed(<FeedImage testID="pic" uri={uri} width={96} height={96} />, { scheme }));
    expect(screen.getByTestId('pic-placeholder', HIDDEN)).toBeTruthy();
  });

  it('remembers a failed address after it is unmounted, and does not ask for it again', async () => {
    const first = await renderThemed(<FeedImage testID="pic" uri={uri} width={96} height={96} />, { scheme });
    await fireEvent(screen.getByTestId('pic', HIDDEN), 'error');
    expect(hasImageFailed(uri)).toBe(true);
    await first.unmount();

    const again = await renderThemed(<FeedImage testID="pic" uri={uri} width={96} height={96} />, { scheme });
    expect(screen.queryByTestId('pic', HIDDEN)).toBeNull();
    expect(screen.getByTestId('pic-placeholder', HIDDEN)).toBeTruthy();
    await again.unmount();

    await renderThemed(<FeedImage testID="pic" uri="https://example.test/b.jpg" width={96} height={96} />, { scheme });
    expect(screen.getByTestId('pic', HIDDEN)).toHaveProp('source', { uri: 'https://example.test/b.jpg' });
  });

  it('does not remember a failure while the phone is offline, so the picture is tried again later', async () => {
    const net = createFakeNetMonitor(false);
    setNetMonitor(net.monitor);
    const first = await renderThemed(<FeedImage testID="pic" uri={uri} width={96} height={96} />, { scheme });
    await fireEvent(screen.getByTestId('pic', HIDDEN), 'error');
    // While it is on the screen it shows the placeholder all the same.
    expect(screen.getByTestId('pic-placeholder', HIDDEN)).toBeTruthy();
    expect(hasImageFailed(uri)).toBe(false);
    await first.unmount();

    net.set(true);
    await renderThemed(<FeedImage testID="pic" uri={uri} width={96} height={96} />, { scheme });
    expect(screen.getByTestId('pic', HIDDEN)).toHaveProp('source', { uri });
  });

  it('says what a picture is to a screen reader only when it is given a label, and not for a placeholder', async () => {
    const view = await renderThemed(<FeedImage testID="pic" uri={uri} width={96} height={96} accessibilityLabel="Photo" />, { scheme });
    expect(screen.getByRole('image', { name: 'Photo' })).toBeTruthy();

    await fireEvent(screen.getByTestId('pic', HIDDEN), 'error');
    expect(screen.queryByRole('image', { name: 'Photo' })).toBeNull();
    await view.unmount();

    // A different address: the first one is remembered as failed and would show the placeholder at once.
    await renderThemed(<FeedImage testID="pic" uri="https://example.test/b.jpg" width={96} height={96} />, { scheme });
    expect(screen.getByTestId('pic', HIDDEN)).toHaveProp('accessible', false);
  });
});

describe.each(SCHEMES)('the Instagram strip with pictures that cannot load, in the %s scheme', (scheme, colors) => {
  const tiles = [tile(1), tile(2), tile(3)];

  it('shows the Instagram mark in the tile whose picture fails, and keeps the other tiles', async () => {
    await renderThemed(<InstagramStrip tiles={tiles} onOpen={jest.fn()} />, { scheme });
    expect(screen.getByText('Instagram')).toBeTruthy();

    await fireEvent(screen.getByTestId('feed-instagram-tile-2-image', HIDDEN), 'error');

    const failed = screen.getByTestId('feed-instagram-tile-2-image-placeholder', HIDDEN);
    expect(flatten(failed.props.style)).toMatchObject({ width: 96, height: 96, backgroundColor: colors.fill });
    expect(within(failed).getByTestId('glyph-instagram', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('feed-instagram')).toBeTruthy();
    expect(screen.getByText('Instagram')).toBeTruthy();
    expect(screen.getByTestId('feed-instagram-tile-1-image', HIDDEN)).toHaveProp('source', { uri: 'https://example.test/tile-1.jpg' });
    expect(screen.getByTestId('feed-instagram-tile-3-image', HIDDEN)).toBeTruthy();
    expect(screen.getAllByTestId(/^feed-instagram-tile-\d$/)).toHaveLength(3);
  });

  it('hides the whole strip, heading and all, when every tile fails', async () => {
    await renderThemed(<InstagramStrip tiles={tiles} onOpen={jest.fn()} />, { scheme });

    await fireEvent(screen.getByTestId('feed-instagram-tile-1-image', HIDDEN), 'error');
    await fireEvent(screen.getByTestId('feed-instagram-tile-2-image', HIDDEN), 'error');
    // One tile still has a picture that may load: the strip stays.
    expect(screen.getByTestId('feed-instagram')).toBeTruthy();

    await fireEvent(screen.getByTestId('feed-instagram-tile-3-image', HIDDEN), 'error');
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
    expect(screen.queryByText('Instagram')).toBeNull();
  });

  it('is hidden when no tile has a picture address at all, and shows when one does', async () => {
    const view = await renderThemed(
      <InstagramStrip tiles={[tile(1, { image_url: null }), tile(2, { image_url: null })]} onOpen={jest.fn()} />,
      { scheme },
    );
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
    expect(screen.queryByText('Instagram')).toBeNull();

    await view.rerender(themed(<InstagramStrip tiles={[tile(1, { image_url: null }), tile(2)]} onOpen={jest.fn()} />, { scheme }));
    expect(screen.getByTestId('feed-instagram')).toBeTruthy();
    // The tile with no address wears the mark from the start.
    expect(within(screen.getByTestId('feed-instagram-tile-1-image-placeholder', HIDDEN)).getByTestId('glyph-instagram', HIDDEN)).toBeTruthy();
  });

  it('comes back when the server sends fresh links for the tiles that failed', async () => {
    const view = await renderThemed(<InstagramStrip tiles={[tile(1)]} onOpen={jest.fn()} />, { scheme });
    await fireEvent(screen.getByTestId('feed-instagram-tile-1-image', HIDDEN), 'error');
    expect(screen.queryByTestId('feed-instagram')).toBeNull();

    // Same links again (a refetch with nothing new): still hidden.
    await view.rerender(themed(<InstagramStrip tiles={[tile(1)]} onOpen={jest.fn()} />, { scheme }));
    expect(screen.queryByTestId('feed-instagram')).toBeNull();

    await view.rerender(themed(<InstagramStrip tiles={[tile(1, { image_url: 'https://example.test/fresh-1.jpg' })]} onOpen={jest.fn()} />, { scheme }));
    expect(screen.getByTestId('feed-instagram')).toBeTruthy();
    expect(screen.getByTestId('feed-instagram-tile-1-image', HIDDEN)).toHaveProp('source', { uri: 'https://example.test/fresh-1.jpg' });
  });

  it('stays hidden when it is drawn again with the same failed links, and shows again with a fresh link', async () => {
    // FeedScreen draws the strip only on the Reviews tab, so a switch to Staff and back unmounts and mounts it again.
    const first = await renderThemed(<InstagramStrip tiles={tiles} onOpen={jest.fn()} />, { scheme });
    for (const id of [1, 2, 3]) await fireEvent(screen.getByTestId(`feed-instagram-tile-${id}-image`, HIDDEN), 'error');
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
    await first.unmount();

    const again = await renderThemed(<InstagramStrip tiles={tiles} onOpen={jest.fn()} />, { scheme });
    // No heading over a row of empty tiles, and no tile asks for its dead picture again.
    expect(screen.queryByTestId('feed-instagram')).toBeNull();
    expect(screen.queryByText('Instagram')).toBeNull();
    expect(screen.queryByTestId(/^feed-instagram-tile-\d-image$/, HIDDEN)).toBeNull();
    await again.unmount();

    await renderThemed(
      <InstagramStrip tiles={[tile(1), tile(2, { image_url: 'https://example.test/fresh-2.jpg' }), tile(3)]} onOpen={jest.fn()} />,
      { scheme },
    );
    expect(screen.getByTestId('feed-instagram')).toBeTruthy();
    expect(screen.getByTestId('feed-instagram-tile-2-image', HIDDEN)).toHaveProp('source', { uri: 'https://example.test/fresh-2.jpg' });
    // The tiles whose links failed before show the mark at once.
    expect(screen.getByTestId('feed-instagram-tile-1-image-placeholder', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('feed-instagram-tile-3-image-placeholder', HIDDEN)).toBeTruthy();
  });

  it('still opens its post when a tile shows the placeholder, and keeps its accessible label', async () => {
    const onOpen = jest.fn();
    await renderThemed(<InstagramStrip tiles={[tile(1), tile(2)]} onOpen={onOpen} />, { scheme });
    await fireEvent(screen.getByTestId('feed-instagram-tile-1-image', HIDDEN), 'error');
    expect(screen.getByTestId('feed-instagram-tile-1-image-placeholder', HIDDEN)).toBeTruthy();

    const link = screen.getByRole('link', { name: 'Instagram post: Caption of tile 1' });
    expect(link).toHaveProp('accessibilityHint', 'Opens the post outside the app');
    // The placeholder inside it is decoration: it adds nothing a screen reader would speak.
    expect(within(link).queryByTestId('feed-instagram-tile-1-image-placeholder')).toBeNull();

    await fireEvent.press(link);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1, permalink: 'https://example.test/p/1' }));
  });

  it('still opens the post of a tile that has no picture address', async () => {
    const onOpen = jest.fn();
    await renderThemed(<InstagramStrip tiles={[tile(1, { image_url: null }), tile(2)]} onOpen={onOpen} />, { scheme });
    await fireEvent.press(screen.getByRole('link', { name: 'Instagram post: Caption of tile 1' }));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });
});

describe('an Instagram card whose picture cannot load', () => {
  it('keeps its caption and its link, and shows the Instagram mark in a box that is still 4 by 3', async () => {
    await showCard(instagramPost(9, { text: 'A caption.' }), { instagramUrl: 'https://example.test/p/9' });

    const box = screen.getByTestId('feed-card-instagram_9-media');
    expect(screen.getByTestId('feed-card-instagram_9-media-image-0', HIDDEN)).toBeTruthy();

    await fireEvent(screen.getByTestId('feed-card-instagram_9-media-image-0', HIDDEN), 'error');

    expect(screen.queryByTestId('feed-card-instagram_9-media-image-0', HIDDEN)).toBeNull();
    const placeholder = screen.getByTestId('feed-card-instagram_9-media-image-0-placeholder', HIDDEN);
    expect(within(placeholder).getByTestId('glyph-instagram', HIDDEN)).toBeTruthy();
    expect(flatten(placeholder.props.style)).toMatchObject({ width: '100%', height: '100%' });
    // The box around it is the same 4 by 3 box as before, so the card does not change height.
    expect(flatten(box.props.style)).toMatchObject({ aspectRatio: IMAGE_ASPECT });
    expect(screen.getByText('A caption.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View on Instagram' })).toBeTruthy();
    expect(screen.getByText('Instagram')).toBeTruthy();
    // It is decoration: the "Photo" label belongs to a picture that is there.
    expect(screen.queryByRole('image', { name: 'Photo' })).toBeNull();
  });

  // Real data never gets here: schemas.ts turns a missing address into no media, and the card then has no picture area at all.
  // This covers an empty address that reaches the pager anyway.
  it('shows the placeholder at once when an empty picture address reaches an Instagram card', async () => {
    await showCard(instagramPost(9, { text: 'A caption.', media: { type: 'image', url: null, images: [''] } }));
    expect(within(screen.getByTestId('feed-card-instagram_9-media-image-0-placeholder', HIDDEN)).getByTestId('glyph-instagram', HIDDEN)).toBeTruthy();
    expect(screen.getByText('A caption.')).toBeTruthy();
  });
});

describe('a staff post whose photos cannot load', () => {
  const photos = ['https://example.test/1.jpg', 'https://example.test/2.jpg'];

  it('shows the camera in the place of a photo, and keeps the text and the heart', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: [photos[0]] }, reactions: { enabled: true, count: 2, reacted: false } }));
    await fireEvent(screen.getByTestId('feed-card-post_1-media-image-0', HIDDEN), 'error');

    const placeholder = screen.getByTestId('feed-card-post_1-media-image-0-placeholder', HIDDEN);
    expect(within(placeholder).getByTestId('icon-camera', HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('glyph-instagram', HIDDEN)).toBeNull();
    expect(flatten(screen.getByTestId('feed-card-post_1-media').props.style)).toMatchObject({ aspectRatio: IMAGE_ASPECT });
    expect(screen.getByText('Text of test post 01.')).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_1-heart')).toBeTruthy();
  });

  it('fails one page of several on its own, and keeps the pager and its dots', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    fireEvent(screen.getByTestId('feed-card-post_1-media'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 225 } } });
    await screen.findByTestId('feed-card-post_1-media-scroll');

    await fireEvent(screen.getByTestId('feed-card-post_1-media-image-1', HIDDEN), 'error');

    const placeholder = screen.getByTestId('feed-card-post_1-media-image-1-placeholder', HIDDEN);
    expect(flatten(placeholder.props.style)).toMatchObject({ width: 300, height: 300 / IMAGE_ASPECT });
    expect(screen.getByTestId('feed-card-post_1-media-image-0', HIDDEN)).toBeTruthy();
    expect(screen.getByLabelText('Photos')).toHaveProp('accessibilityValue', { text: 'Photo 1 of 2' });
    expect(screen.getAllByTestId(/^feed-card-post_1-media-dot-/, HIDDEN)).toHaveLength(2);
  });

  it('shows a plain tile under the play mark for a video thumbnail that cannot load, and still opens the video', async () => {
    await showCard(post(1, { media: { type: 'youtube', url: 'dQw4w9WgXcQ', images: [] } }));
    await fireEvent(screen.getByTestId('feed-card-post_1-media-video-image', HIDDEN), 'error');

    const placeholder = screen.getByTestId('feed-card-post_1-media-video-image-placeholder', HIDDEN);
    expect(flatten(placeholder.props.style)).toMatchObject({ width: '100%', height: '100%' });
    // The play mark covers the middle, so the tile has no mark of its own.
    expect(within(placeholder).queryByTestId('icon-camera', HIDDEN)).toBeNull();
    expect(within(placeholder).queryByTestId('glyph-instagram', HIDDEN)).toBeNull();
    expect(screen.getByTestId('glyph-play', HIDDEN)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Play video on YouTube' })).toBeTruthy();
  });
});

describe('FeedImage with a picture on the portal', () => {
  afterEach(() => forgetTestToken());

  it('loads a staff photo that is a path on the portal with the bearer, and shows a plain tile (no failure mark) until the headers are read', async () => {
    const held = configureHeldToken();
    await renderThemed(<FeedImage testID="pic" uri="uploads/feed/test-1.jpg" width={200} height={150} />);
    expect(screen.queryByTestId('pic', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('pic-placeholder', HIDDEN)).toBeNull();
    expect(flatten(screen.getByTestId('pic-pending', HIDDEN).props.style)).toMatchObject({ width: 200, height: 150 });

    await act(async () => held.release());
    const image = await screen.findByTestId('pic', HIDDEN);
    expect(image.props.source).toEqual(portalSource('uploads/feed/test-1.jpg'));
    expect(screen.queryByTestId('pic-pending', HIDDEN)).toBeNull();
    // Nothing was remembered as failed: the wait is not a failure.
    expect(hasImageFailed('uploads/feed/test-1.jpg')).toBe(false);
  });

  it('keeps the placeholder after a failure of a portal photo, and tries the next address', async () => {
    configureTestToken();
    const view = await renderThemed(<FeedImage testID="pic" uri="uploads/feed/test-2.jpg" width={96} height={96} />);
    await fireEvent(await screen.findByTestId('pic', HIDDEN), 'error');
    expect(screen.getByTestId('pic-placeholder', HIDDEN)).toBeTruthy();

    await view.rerender(themed(<FeedImage testID="pic" uri="uploads/feed/test-3.jpg" width={96} height={96} />));
    expect((await screen.findByTestId('pic', HIDDEN)).props.source).toEqual(portalSource('uploads/feed/test-3.jpg'));
  });

  it('never sends the bearer to an Instagram or ibb.co picture: it is loaded as it is, at once', async () => {
    configureTestToken();
    for (const address of ['https://scontent.cdninstagram.example.test/v/t51/test.jpg', 'https://i.ibb.co/abc123/test.jpg']) {
      const { unmount } = await renderThemed(<FeedImage testID="pic" uri={address} width={96} height={96} />);
      const image = screen.getByTestId('pic', HIDDEN);
      expect(image.props.source).toEqual({ uri: address });
      expect(image.props.source).not.toHaveProperty('headers');
      await unmount();
    }
  });
});
