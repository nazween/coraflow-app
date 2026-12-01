/**
 * The photos of a post open full screen (owner feedback on build 210). One photo, or several in the card's pager: a tap opens the
 * shared viewer at that photo; the card's pager follows the viewer; a photo that cannot load is not a button.
 */
import { AccessibilityInfo } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { renderWithApp } from '@/testing';

import { FeedCard } from '../components/FeedCard';
import { resetFailedImagesForTests } from '../components/FeedImage';
import manifest from '../module';
import type { FeedItem } from '../types';
import { FEED_CAPS, post } from '../testing/fixtures';

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle, so the focus that goes back
// to the photo on close can be seen.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetFailedImagesForTests();
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Watches screen reader focus; call `clear` once the viewer is open, so only the focus set on close is counted. */
function watchFocus() {
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  return jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {});
}

const HIDDEN = { includeHiddenElements: true } as const;
const photos = ['https://example.test/1.jpg', 'https://example.test/2.jpg', 'https://example.test/3.jpg'];
const MEDIA = 'feed-card-post_1-media';
const VIEWER = `${MEDIA}-viewer`;

function showCard(item: FeedItem) {
  return renderWithApp(<FeedCard item={item} onToggleHeart={jest.fn()} />, {
    session: 'employee',
    caps: FEED_CAPS,
    manifests: [manifest, fakeManifest('trip'), fakeManifest('event'), fakeManifest('activity')],
  });
}

/** The card's box is measured, so the several photos are laid side by side in a pager. */
async function layOut() {
  fireEvent(screen.getByTestId(MEDIA), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 225 } } });
  await screen.findByTestId(`${MEDIA}-scroll`);
}

const count = () => screen.getByTestId(`${VIEWER}-count`, HIDDEN).props.children;

describe('one photo of a post', () => {
  it('is an image button that says it opens full screen', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: [photos[0]] } }));
    const button = screen.getByRole('imagebutton', { name: 'Photo, opens full screen' });
    expect(button).toBe(screen.getByTestId(`${MEDIA}-image-0-open`));
  });

  it('opens full screen when it is pressed, with the picture and no counter', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: [photos[0]] } }));
    expect(screen.queryByTestId(VIEWER)).toBeNull();

    await fireEvent.press(screen.getByRole('imagebutton', { name: 'Photo, opens full screen' }));

    expect(screen.getByTestId(VIEWER)).toBeTruthy();
    expect(screen.getByTestId(`${VIEWER}-image-0`, HIDDEN).props.source).toEqual({ uri: photos[0] });
    expect(screen.queryByTestId(`${VIEWER}-count`, HIDDEN)).toBeNull();
  });

  it('closes with the Close button and leaves the card as it was, with screen reader focus back on the photo', async () => {
    const focus = watchFocus();
    await showCard(post(1, { text: 'A caption.', media: { type: 'image', url: photos[0], images: [photos[0]] } }));
    await fireEvent.press(screen.getByRole('imagebutton', { name: 'Photo, opens full screen' }));
    focus.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo' }));
    expect(focus).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId(VIEWER)).toBeNull(), { timeout: 3000 });
    expect(screen.getByText('A caption.')).toBeTruthy();
  });

  it('is not a button when it cannot load: the placeholder opens nothing', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: [photos[0]] } }));
    await fireEvent(screen.getByTestId(`${MEDIA}-image-0`, HIDDEN), 'error');
    expect(screen.queryByRole('imagebutton')).toBeNull();
    expect(screen.queryByTestId(VIEWER)).toBeNull();
  });
});

describe('several photos of a post', () => {
  it('make each photo an image button, named by its place', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    await layOut();
    for (const [index] of photos.entries()) {
      expect(screen.getByRole('imagebutton', { name: `Photo ${String(index + 1)} of 3, opens full screen` })).toBeTruthy();
    }
  });

  it('open at the photo that was pressed, with its place among the others', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    await layOut();

    await fireEvent.press(screen.getByRole('imagebutton', { name: 'Photo 2 of 3, opens full screen' }));

    expect(screen.getByTestId(VIEWER)).toBeTruthy();
    expect(count()).toBe('2 of 3');
    expect(screen.getByTestId(`${VIEWER}-image-1`, HIDDEN).props.source).toEqual({ uri: photos[1] });
  });

  it('page in the viewer, and the pager of the card is on the photo the person left it on, with screen reader focus on it', async () => {
    const focus = watchFocus();
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    await layOut();
    await fireEvent.press(screen.getByRole('imagebutton', { name: 'Photo 1 of 3, opens full screen' }));

    const stage = screen.getByTestId(`${VIEWER}-stage`);
    await fireEvent(stage, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent(screen.getByTestId(`${VIEWER}-stage`), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(count()).toBe('3 of 3');

    focus.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo' }));
    expect(focus).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId(VIEWER)).toBeNull(), { timeout: 3000 });
    expect(screen.getByLabelText('Photos')).toHaveProp('accessibilityValue', { text: 'Photo 3 of 3' });
  });

  it('open for a screen reader that double-taps the "Photos" control, at the photo it is on', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    await layOut();
    await fireEvent(screen.getByLabelText('Photos'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await waitFor(() => expect(screen.getByLabelText('Photos')).toHaveProp('accessibilityValue', { text: 'Photo 2 of 3' }));

    await fireEvent(screen.getByLabelText('Photos'), 'accessibilityTap');

    expect(screen.getByTestId(VIEWER)).toBeTruthy();
    expect(count()).toBe('2 of 3');
  });

  it('fail one photo on its own: that one is not a button, the others still open', async () => {
    await showCard(post(1, { media: { type: 'image', url: photos[0], images: photos } }));
    await layOut();
    await fireEvent(screen.getByTestId(`${MEDIA}-image-1`, HIDDEN), 'error');

    expect(screen.queryByRole('imagebutton', { name: 'Photo 2 of 3, opens full screen' })).toBeNull();
    expect(screen.getByRole('imagebutton', { name: 'Photo 3 of 3, opens full screen' })).toBeTruthy();
  });
});
