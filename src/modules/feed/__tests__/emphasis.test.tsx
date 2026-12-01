/**
 * Announcements and pinned posts (X-APP-06): an accent edge, a tinted header band and the pills on white capsules, with the words
 * of the pills carrying the meaning, and the photos and their placeholders of the post still in place.
 */
import { StyleSheet } from 'react-native';
import { fireEvent, screen, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { renderWithApp } from '@/testing';
import { SCHEMES, renderThemed } from '@/ui/primitives/testing';

import { FeedCard } from '../components/FeedCard';
import { resetFailedImagesForTests } from '../components/FeedImage';
import { PostCard } from '../components/PostCard';
import manifest from '../module';
import type { FeedItem } from '../types';
import { FEED_CAPS, post } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  resetFailedImagesForTests();
});

const HIDDEN = { includeHiddenElements: true } as const;
const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

async function show(item: FeedItem) {
  return renderWithApp(<FeedCard item={item} onToggleHeart={jest.fn()} />, {
    session: 'employee',
    caps: FEED_CAPS,
    manifests: [manifest, fakeManifest('trip')],
  });
}

describe('an announcement', () => {
  it('has a sky accent edge and a tinted header band, and says "Announcement" in a word and an icon', async () => {
    await show(post(1, { type: 'announcement' }));

    expect(flat(screen.getByTestId('feed-card-post_1-accent', HIDDEN).props.style)).toMatchObject({ width: 4 });
    const pill = screen.getByTestId('feed-card-post_1-type');
    expect(within(pill).getByText('Announcement')).toBeTruthy();
    expect(within(pill).getByTestId('icon-board', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_1-band')).toBeTruthy();
  });

  it('keeps the header inside the band and the words, the photos and the heart under it', async () => {
    await show(post(1, { type: 'announcement', media: { type: 'image', url: 'https://example.test/a.jpg', images: ['https://example.test/a.jpg'] } }));
    const band = screen.getByTestId('feed-card-post_1-band');
    expect(within(band).getByTestId('feed-card-post_1-header')).toBeTruthy();
    expect(within(band).queryByTestId('feed-card-post_1-text')).toBeNull();
    expect(screen.getByText('Text of test post 01.')).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_1-media')).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_1-heart-row')).toBeTruthy();
  });

  it('hides the edge from a screen reader: the pill already says what the post is', async () => {
    await show(post(1, { type: 'announcement' }));
    const edge = screen.getByTestId('feed-card-post_1-accent', HIDDEN);
    expect(edge).toHaveProp('accessible', false);
    expect(edge).toHaveProp('accessibilityElementsHidden', true);
    expect(edge).toHaveProp('importantForAccessibility', 'no-hide-descendants');
  });
});

describe('a pinned post', () => {
  it('has a coral accent edge, a tinted band and a Pinned pill with a pin and the word', async () => {
    await show(post(1, { is_pinned: true }));

    expect(screen.getByTestId('feed-card-post_1-accent', HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_1-band')).toBeTruthy();
    const pinned = screen.getByTestId('feed-card-post_1-pinned');
    expect(within(pinned).getByText('Pinned')).toBeTruthy();
    expect(within(pinned).getByTestId('icon-pin', HIDDEN)).toBeTruthy();
  });

  it('shows both pills on a pinned announcement', async () => {
    await show(post(1, { type: 'announcement', is_pinned: true }));
    expect(within(screen.getByTestId('feed-card-post_1-pinned')).getByText('Pinned')).toBeTruthy();
    expect(within(screen.getByTestId('feed-card-post_1-type')).getByText('Announcement')).toBeTruthy();
  });

  it('is emphasised for any kind of staff entry, a job included', async () => {
    await show(post(1, { type: 'job', is_pinned: true }));
    expect(screen.getByTestId('feed-card-post_1-band')).toBeTruthy();
    expect(screen.getByText('Job opening')).toBeTruthy();
  });
});

describe('every other post', () => {
  it.each([
    ['a plain staff post', post(1)],
    ['a job', post(1, { type: 'job' })],
    ['an entry of an unknown type', post(1, { type: 'something_new' })],
  ] as const)('has no edge and no band: %s', async (_name, item) => {
    await show(item);
    expect(screen.queryByTestId('feed-card-post_1-accent', HIDDEN)).toBeNull();
    expect(screen.queryByTestId('feed-card-post_1-band')).toBeNull();
  });
});

describe('the pills and the colours', () => {
  it.each(SCHEMES)('puts the pills on a capsule of the card colour so that they stand out on the tinted band, in the %s scheme', async (scheme, colors) => {
    await renderThemed(<PostCard item={post(1, { type: 'announcement', is_pinned: true })} onToggleHeart={jest.fn()} />, { scheme });
    expect(flat(screen.getByTestId('feed-card-post_1-pinned').props.style).backgroundColor).toBe(colors.card);
    expect(flat(screen.getByTestId('feed-card-post_1-type').props.style).backgroundColor).toBe(colors.card);
    // A pinned post wins over an announcement: coral edge, coral wash.
    expect(flat(screen.getByTestId('feed-card-post_1-accent', HIDDEN).props.style).backgroundColor).toBe(colors.coral);
    expect(flat(screen.getByTestId('feed-card-post_1-band').props.style).backgroundColor).toBe(colors.coralTint);
  });

  it.each(SCHEMES)('draws an announcement with the sky edge and the sky wash, in the %s scheme', async (scheme, colors) => {
    await renderThemed(<PostCard item={post(1, { type: 'announcement' })} onToggleHeart={jest.fn()} />, { scheme });
    expect(flat(screen.getByTestId('feed-card-post_1-accent', HIDDEN).props.style).backgroundColor).toBe(colors.skyInk);
    expect(flat(screen.getByTestId('feed-card-post_1-band').props.style).backgroundColor).toBe(colors.skyTint);
  });
});

describe('the photos of an emphasised post', () => {
  const photo = 'https://example.test/a.jpg';

  it('keep their placeholder when the picture cannot load', async () => {
    await show(post(1, { type: 'announcement', is_pinned: true, media: { type: 'image', url: photo, images: [photo] } }));
    const image = screen.getByTestId('feed-card-post_1-media-image-0', HIDDEN);
    expect(image).toHaveProp('source', { uri: photo });

    await fireEvent(image, 'error');
    expect(screen.queryByTestId('feed-card-post_1-media-image-0', HIDDEN)).toBeNull();
    expect(screen.getByTestId('feed-card-post_1-media-image-0-placeholder', HIDDEN)).toBeTruthy();
  });

  it('show the placeholder at once for a picture with no address', async () => {
    await show(post(1, { is_pinned: true, media: { type: 'image', url: '', images: [''] } }));
    expect(screen.getByTestId('feed-card-post_1-media-image-0-placeholder', HIDDEN)).toBeTruthy();
  });
});
