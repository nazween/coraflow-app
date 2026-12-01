import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { FileError, pickImage, type PickedImage } from '@/lib/files';
import { VIEWER_EXIT_MS } from '@/ui/media';
import { advance, renderWithHosts, resetAllOverlays, withHosts } from '@/ui/overlays/testing';
import { SCHEMES, flat } from '@/ui/primitives/testing';
import { iconInk } from '@/ui/display/testing';

import {
  CAMERA_DENIED_MESSAGE,
  LIBRARY_DENIED_MESSAGE,
  PHOTO_TILE,
  PhotoStrip,
  REMOVE_TITLE,
  type PhotoStripProps,
  type StripPhoto,
} from '../PhotoStrip';

jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  pickImage: jest.fn(),
}));
const pick = pickImage as jest.MockedFunction<typeof pickImage>;

// A test renderer has no native views, so findNodeHandle finds nothing: give any ref'd view a handle (as the sheets' own tests do).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const PICKED: PickedImage = { uri: 'file:///cache/ImagePicker/new.jpg', name: 'new.jpg', type: 'image/jpeg', size: 80_000, width: 1200, height: 900 };

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  pick.mockReset();
  pick.mockResolvedValue({ canceled: true });
});
afterEach(async () => {
  await act(async () => {
    resetAllOverlays();
  });
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const PHOTOS: StripPhoto[] = [
  { id: 'a', uri: 'https://portal.example.test/photos/1.jpg', headers: { Authorization: 'Bearer test-token-1' }, caption: 'Test Person · 12 Nov · expires in 5 days' },
  { id: 'b', uri: 'file:///cache/b.jpg', state: 'uploading' },
  { id: 'c', uri: 'file:///cache/c.jpg', state: 'failed' },
];

function strip(props: Partial<PhotoStripProps> = {}) {
  return <PhotoStrip photos={PHOTOS} onAdd={jest.fn()} onRemove={jest.fn()} onRetry={jest.fn()} {...props} />;
}

const settle = () => advance(50);

describe.each(SCHEMES)('PhotoStrip in %s', (scheme, colors) => {
  it('shows the Add tile first and a thumbnail for each photo', async () => {
    await renderWithHosts(strip(), { scheme });
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeTruthy();
    expect(screen.getAllByTestId('photo-strip-photo')).toHaveLength(3);
    expect(screen.getAllByTestId('photo-strip-image')).toHaveLength(3);
  });

  it('draws a local file and a remote picture with expo-image, and gives the remote one its sign-in headers', async () => {
    await renderWithHosts(strip(), { scheme });
    const [remote, local] = screen.getAllByTestId('photo-strip-image');
    expect(remote.props.source).toEqual({ uri: 'https://portal.example.test/photos/1.jpg', headers: { Authorization: 'Bearer test-token-1' } });
    expect(local.props.source).toEqual({ uri: 'file:///cache/b.jpg' });
    expect(remote.props.accessibilityIgnoresInvertColors).toBe(true);
    expect(flat(screen.getAllByTestId('photo-strip-photo')[0].props.style).width).toBe(PHOTO_TILE);
  });

  it('says "Uploading" with a spinner, and "Upload failed" with an alert icon and the Retry button: icon and word, never colour alone', async () => {
    await renderWithHosts(strip(), { scheme });
    const statuses = screen.getAllByTestId('photo-strip-status');
    expect(statuses.map((node) => node.props.children)).toEqual(['Uploading', 'Upload failed']);
    expect(screen.getAllByTestId('spinner', { includeHiddenElements: true }).length).toBeGreaterThanOrEqual(1);
    expect(iconInk('alert')).toBe(colors.danger.toUpperCase());
    expect(flat(statuses[1].props.style).color).toBe(colors.danger);
    expect(screen.getByRole('button', { name: 'Retry sending photo 3' })).toBeTruthy();
    // The word wraps inside the 88 pt column instead of running into the next tile at large text sizes.
    for (const node of statuses) expect(flat(node.props.style).flexShrink).toBe(1);
  });

  it('names the state in the label of the picture, so a screen reader hears one stop per photo', async () => {
    await renderWithHosts(strip(), { scheme });
    expect(screen.getByRole('imagebutton', { name: 'Photo 1 of 3, opens full screen' })).toBeTruthy();
    expect(screen.getByRole('imagebutton', { name: 'Photo 2 of 3, uploading, opens full screen' })).toBeTruthy();
    expect(screen.getByRole('imagebutton', { name: 'Photo 3 of 3, upload failed, opens full screen' })).toBeTruthy();
  });

  it('writes the module\'s own words under a photo', async () => {
    await renderWithHosts(strip(), { scheme });
    expect(screen.getByText('Test Person · 12 Nov · expires in 5 days')).toBeTruthy();
  });

  it('has a Remove button of at least 44 x 44 on each photo, named for the photo', async () => {
    await renderWithHosts(strip(), { scheme });
    const remove = screen.getByRole('button', { name: 'Remove photo 2' });
    expect(flat(remove.props.style)).toMatchObject({ width: 44, height: 44 });
    expect(screen.getAllByTestId('photo-strip-remove')).toHaveLength(3);
  });

  it('gives each photo its own name for a screen reader, or the one the module gave it', async () => {
    await renderWithHosts(
      strip({ photos: [{ id: 'a', uri: 'file:///a.jpg', label: 'Bathroom ceiling' }, { id: 'b', uri: 'file:///b.jpg' }] }),
      { scheme },
    );
    expect(screen.getByRole('imagebutton', { name: 'Bathroom ceiling, opens full screen' })).toBeTruthy();
    expect(screen.getByRole('imagebutton', { name: 'Photo 2 of 2, opens full screen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove bathroom ceiling' })).toBeTruthy();
  });

  it('calls a lone photo just "Photo"', async () => {
    await renderWithHosts(strip({ photos: [{ id: 'a', uri: 'file:///a.jpg' }] }), { scheme });
    expect(screen.getByRole('imagebutton', { name: 'Photo, opens full screen' })).toBeTruthy();
    // Remove and Retry keep naming the photo by its place.
    expect(screen.getByRole('button', { name: 'Remove photo 1' })).toBeTruthy();
  });
});

describe('PhotoStrip opening a photo full screen', () => {
  const VIEWER = 'photo-strip-viewer';
  const HIDDEN = { includeHiddenElements: true } as const;
  const count = () => screen.getByTestId(`${VIEWER}-count`, HIDDEN).props.children as string;
  const closeIt = async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'Close photo' }));
    await advance(VIEWER_EXIT_MS + 60);
  };

  it('is closed until a photo is pressed', async () => {
    await renderWithHosts(strip());
    expect(screen.queryByTestId(VIEWER)).toBeNull();
  });

  it('opens at the photo that was pressed, with the photo count', async () => {
    await renderWithHosts(strip());
    await fireEvent.press(screen.getByRole('imagebutton', { name: 'Photo 2 of 3, uploading, opens full screen' }));
    expect(screen.getByTestId(VIEWER)).toBeTruthy();
    expect(count()).toBe('2 of 3');
    expect(screen.getByTestId(`${VIEWER}-image-1`, HIDDEN).props.source).toEqual({ uri: 'file:///cache/b.jpg' });
  });

  it('opens from a read-only strip too, with the photo and its headers', async () => {
    await renderWithHosts(strip({ readOnly: true }));
    await fireEvent.press(screen.getAllByTestId('photo-strip-open')[0]);
    expect(screen.getByTestId(`${VIEWER}-image-0`, HIDDEN).props.source).toEqual({
      uri: 'https://portal.example.test/photos/1.jpg',
      headers: { Authorization: 'Bearer test-token-1' },
    });
  });

  it("writes the photo's own line under it in the viewer", async () => {
    await renderWithHosts(strip());
    await fireEvent.press(screen.getAllByTestId('photo-strip-open')[0]);
    expect(screen.getByTestId(`${VIEWER}-caption`).props.children).toBe('Test Person · 12 Nov · expires in 5 days');
  });

  it('closes with its button, and screen reader focus goes back to the tile that was pressed', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus');
    await renderWithHosts(strip());
    await fireEvent.press(screen.getAllByTestId('photo-strip-open')[2]);
    focus.mockClear();
    await closeIt();
    expect(screen.queryByTestId(VIEWER)).toBeNull();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('keeps showing the photo that was opened when the list changes under it, and closes when that photo is taken off', async () => {
    const view = await renderWithHosts(strip(), { scheme: 'light' });
    await fireEvent.press(screen.getAllByTestId('photo-strip-open')[1]);
    expect(count()).toBe('2 of 3');

    // A photo is put in front: the one that was open is now the third, and still the one shown.
    const added: StripPhoto = { id: 'z', uri: 'file:///cache/z.jpg' };
    await view.rerender(withHosts(strip({ photos: [added, ...PHOTOS] }), { scheme: 'light' }));
    expect(count()).toBe('3 of 4');
    expect(screen.getByTestId(`${VIEWER}-image-2`, HIDDEN).props.source).toEqual({ uri: 'file:///cache/b.jpg' });

    // The photo that is open is taken off.
    await view.rerender(withHosts(strip({ photos: [added, PHOTOS[0], PHOTOS[2]] }), { scheme: 'light' }));
    await advance(VIEWER_EXIT_MS + 60);
    expect(screen.queryByTestId(VIEWER)).toBeNull();
  });
});

describe('PhotoStrip opening a photo: what it adds to the strip', () => {
  it('keeps the Remove button a sibling of the photo, so each is a stop of its own', async () => {
    await renderWithHosts(strip());
    const tile = screen.getAllByTestId('photo-strip-open')[0];
    const remove = screen.getAllByTestId('photo-strip-remove')[0];
    expect(within(tile).queryByTestId('photo-strip-remove')).toBeNull();
    expect(remove).toBeTruthy();
  });
});

describe('PhotoStrip adding a photo', () => {
  it('offers the camera and the library, and adds what the camera gives', async () => {
    pick.mockResolvedValueOnce(PICKED);
    const onAdd = jest.fn();
    await renderWithHosts(strip({ onAdd }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    expect(await screen.findByRole('button', { name: 'Choose from library' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Take a photo' }));
    await settle();
    expect(pick).toHaveBeenCalledWith({ source: 'camera', maxBytes: undefined, tooLargeMessage: undefined });
    expect(onAdd).toHaveBeenCalledWith(PICKED);
  });

  it('adds what the library gives, with the byte limit and its sentence', async () => {
    pick.mockResolvedValueOnce(PICKED);
    const onAdd = jest.fn();
    await renderWithHosts(strip({ onAdd, maxBytes: 5 * 1024 * 1024, tooLargeMessage: 'Choose a picture under 5 MB.' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    await settle();
    expect(pick).toHaveBeenCalledWith({ source: 'library', maxBytes: 5 * 1024 * 1024, tooLargeMessage: 'Choose a picture under 5 MB.' });
    expect(onAdd).toHaveBeenCalledWith(PICKED);
  });

  it('adds nothing when the person closes the picker', async () => {
    const onAdd = jest.fn();
    await renderWithHosts(strip({ onAdd }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Take a photo' }));
    await settle();
    expect(pick).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('explains a refused camera and a refused library in a toast', async () => {
    pick.mockResolvedValueOnce({ denied: true, permission: 'camera', canAskAgain: false });
    await renderWithHosts(strip());
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Take a photo' }));
    await settle();
    expect(await screen.findByText(CAMERA_DENIED_MESSAGE)).toBeTruthy();

    pick.mockResolvedValueOnce({ denied: true, permission: 'library', canAskAgain: false });
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    await settle();
    expect(await screen.findByText(LIBRARY_DENIED_MESSAGE)).toBeTruthy();
  });

  it('refuses a picture that is too large with the sentence pickImage gives, before anything is added', async () => {
    pick.mockRejectedValueOnce(
      new FileError({ status: 0, code: 'file_too_large', message: 'That picture is too large (6.2 MB). The limit is 5 MB. Choose a smaller one.' }),
    );
    const onAdd = jest.fn();
    await renderWithHosts(strip({ onAdd, maxBytes: 5 * 1024 * 1024 }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Choose from library' }));
    await settle();
    expect(await screen.findByText('That picture is too large (6.2 MB). The limit is 5 MB. Choose a smaller one.')).toBeTruthy();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('goes straight to the one source it is limited to', async () => {
    pick.mockResolvedValueOnce(PICKED);
    const onAdd = jest.fn();
    await renderWithHosts(strip({ onAdd, sources: ['camera'] }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    await settle();
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ source: 'camera' }));
    expect(onAdd).toHaveBeenCalledWith(PICKED);
    expect(screen.queryByRole('button', { name: 'Choose from library' })).toBeNull();
  });

  it('ignores a second press while the picker is open', async () => {
    let release: (value: { canceled: true }) => void = () => {};
    pick.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await renderWithHosts(strip({ sources: ['library'] }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    expect(screen.getByRole('button', { name: 'Add photo' }).props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Add photo' }));
    expect(pick).toHaveBeenCalledTimes(1);
    await act(async () => release({ canceled: true }));
    expect(screen.getByRole('button', { name: 'Add photo' }).props.accessibilityState).toMatchObject({ busy: false });
  });

  it('is a tile of at least 44 pt with a plain label', async () => {
    await renderWithHosts(strip({ addLabel: 'Add room photo' }));
    const add = screen.getByRole('button', { name: 'Add room photo' });
    expect(flat(add.props.style)).toMatchObject({ width: PHOTO_TILE, height: PHOTO_TILE });
    expect(PHOTO_TILE).toBeGreaterThanOrEqual(44);
  });

  it('has no Add tile at the limit, or when it only looks', async () => {
    const first = await renderWithHosts(strip({ max: 3 }));
    expect(screen.queryByRole('button', { name: 'Add photo' })).toBeNull();
    await first.unmount();

    await renderWithHosts(strip({ max: 4 }));
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeTruthy();
  });
});

describe('PhotoStrip removing and retrying', () => {
  it('asks first, and removes the photo only when the person confirms', async () => {
    const onRemove = jest.fn();
    await renderWithHosts(strip({ onRemove }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove photo 1' }));
    expect(await screen.findByText(REMOVE_TITLE)).toBeTruthy();
    expect(onRemove).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove' }));
    await settle();
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(PHOTOS[0]);
  });

  it('keeps the photo when the person cancels', async () => {
    const onRemove = jest.fn();
    await renderWithHosts(strip({ onRemove }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove photo 2' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await settle();
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('sends a failed photo again with Retry', async () => {
    const onRetry = jest.fn();
    await renderWithHosts(strip({ onRetry }));
    await fireEvent.press(screen.getByRole('button', { name: 'Retry sending photo 3' }));
    expect(onRetry).toHaveBeenCalledWith(PHOTOS[2]);
    expect(screen.getAllByRole('button', { name: /Retry/ })).toHaveLength(1);
  });

  it('shows no Remove, Retry or Add when it only looks', async () => {
    await renderWithHosts(strip({ readOnly: true }));
    expect(screen.queryByRole('button', { name: 'Add photo' })).toBeNull();
    expect(screen.queryAllByTestId('photo-strip-remove')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
    // The state is still told.
    expect(screen.getByText('Upload failed')).toBeTruthy();
    expect(within(screen.getAllByTestId('photo-strip-photo')[1]).getByText('Uploading')).toBeTruthy();
  });

  it('shows an empty strip as just the Add tile', async () => {
    await renderWithHosts(strip({ photos: [] }));
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeTruthy();
    expect(screen.queryAllByTestId('photo-strip-photo')).toHaveLength(0);
  });
});
