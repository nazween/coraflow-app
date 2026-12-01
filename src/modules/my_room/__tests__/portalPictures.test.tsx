/**
 * The room's photos are files on the portal, which serves files to signed-in people only (owner report after build 207). A photo whose
 * address is a path on the portal loads from the portal with the person's bearer, in the strip and in the full-screen view; a photo on
 * another host is loaded as it is, with no header.
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { configureHeldToken, configureTestToken, forgetTestToken, portalSource } from '@/lib/api/testing/portalToken';
import { ThemeProvider } from '@/ui';

import { RoomPhotoViewer } from '../components/RoomPhotoViewer';
import { RoomPhotos } from '../components/RoomPhotos';
import { MY_ROOM } from '../testing/model';
import { NOW } from '../testing/portal';

const HIDDEN = { includeHiddenElements: true } as const;

const [first, second] = MY_ROOM.photos;
const portalPhotos = [
  { ...first, url: 'uploads/room_photos/test-1.jpg' },
  { ...second, url: 'https://i.ibb.co/abc123/test-2.jpg' },
];

afterEach(() => forgetTestToken());

describe('the strip of photos', () => {
  it('loads a photo that is a path on the portal with the bearer, and one on another host with no header', async () => {
    configureTestToken();
    await render(
      <ThemeProvider scheme="light">
        <RoomPhotos photos={portalPhotos} now={NOW} />
      </ThemeProvider>,
    );
    const onPortal = await screen.findByTestId(`my-room-photo-image-${first.id}`, HIDDEN);
    expect(onPortal.props.source).toEqual(portalSource('uploads/room_photos/test-1.jpg'));

    const elsewhere = screen.getByTestId(`my-room-photo-image-${second.id}`, HIDDEN);
    expect(elsewhere.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-2.jpg' });
  });

  it('draws the tile of a portal photo with no picture in it until the headers are read, and the picture after', async () => {
    const held = configureHeldToken();
    await render(
      <ThemeProvider scheme="light">
        <RoomPhotos photos={portalPhotos} now={NOW} />
      </ThemeProvider>,
    );
    expect(screen.getByTestId(`my-room-photo-${first.id}`)).toBeTruthy();
    expect(screen.queryByTestId(`my-room-photo-image-${first.id}`, HIDDEN)).toBeNull();
    // A photo on another host does not wait for the token.
    expect(screen.getByTestId(`my-room-photo-image-${second.id}`, HIDDEN)).toBeTruthy();

    await act(async () => held.release());
    expect(await screen.findByTestId(`my-room-photo-image-${first.id}`, HIDDEN)).toBeTruthy();
  });

  it('opens the photo full screen from the same path, with the bearer', async () => {
    configureTestToken();
    await render(
      <ThemeProvider scheme="light">
        <RoomPhotos photos={portalPhotos} now={NOW} />
      </ThemeProvider>,
    );
    await fireEvent.press(await screen.findByTestId(`my-room-photo-${first.id}`));
    const viewer = await screen.findByTestId('my-room-viewer-image-0', HIDDEN);
    expect(viewer.props.source).toEqual(portalSource('uploads/room_photos/test-1.jpg'));
  });
});

describe('the full-screen photo', () => {
  it('loads a path on the portal with the bearer', async () => {
    configureTestToken();
    await render(
      <ThemeProvider scheme="light">
        <RoomPhotoViewer photos={portalPhotos} index={0} now={NOW} onClose={jest.fn()} onStep={jest.fn()} />
      </ThemeProvider>,
    );
    expect((await screen.findByTestId('my-room-viewer-image-0', HIDDEN)).props.source).toEqual(portalSource('uploads/room_photos/test-1.jpg'));
  });

  it('loads a photo on another host with no header', async () => {
    configureTestToken();
    await render(
      <ThemeProvider scheme="light">
        <RoomPhotoViewer photos={portalPhotos} index={1} now={NOW} onClose={jest.fn()} onStep={jest.fn()} />
      </ThemeProvider>,
    );
    const image = screen.getByTestId('my-room-viewer-image-1', HIDDEN);
    expect(image.props.source).toEqual({ uri: 'https://i.ibb.co/abc123/test-2.jpg' });
    expect(image.props.source).not.toHaveProperty('headers');
  });
});
