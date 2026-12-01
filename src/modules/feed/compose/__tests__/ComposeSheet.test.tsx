import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { pickImage, type PickedImage } from '@/lib/files';
import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp, validationFailed, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { resetWanted } from '../../pending';
import { forgetReactionState } from '../../reactions';
import { FeedScreen } from '../../screens/FeedScreen';
import { FEED_CAPS, post } from '../../testing/fixtures';
import { LOST_ANSWER_MESSAGE } from '../ComposeSheet';
import { clearDraft, readDraft } from '../draft';
import { forgetComposeState } from '../outbox';
import { BAD_YOUTUBE, LINK_WITH_PHOTOS_HINT, NOTHING_TO_POST, PHOTOS_OR_LINK } from '../schemas';
import { cachedFeedKeys, installComposePortal, type ComposePortal } from '../testing';
import { forgetTranslations } from '../translations';

// Only the picker is replaced; every other file helper is the real one.
jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), pickImage: jest.fn() }));

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

const pick = pickImage as jest.MockedFunction<typeof pickImage>;
const CAN_POST = [...FEED_CAPS, 'feed.post'];
const manifests = [manifest, fakeManifest('trip')];
const WRITE = 'POST /feed/posts';

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
  forgetComposeState();
  forgetTranslations();
  clearDraft();
  pick.mockReset();
});

function photo(n: number): PickedImage {
  return { uri: `file:///cache/ImagePicker/photo-${n}.jpg`, name: `photo-${n}.jpg`, type: 'image/jpeg', size: 4000, width: 1600, height: 1200 };
}

interface Started {
  app: ScreenHarness;
  server: FakeServer;
  portal: ComposePortal;
}

async function start(caps: string[] = CAN_POST, items = [post(1), post(2)]): Promise<Started> {
  const server = createFakeServer();
  const portal = installComposePortal(server, { items });
  const app = await renderWithApp(<FeedScreen />, { session: 'employee', caps, server, manifests });
  await screen.findByTestId('feed-card-post_1');
  return { app, server, portal };
}

async function openSheet() {
  await fireEvent.press(screen.getByRole('button', { name: 'New post' }));
  return screen.findByTestId('feed-compose-form');
}

const type = (text: string) => fireEvent.changeText(screen.getByLabelText('Your post'), text);
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));

describe('the New post button', () => {
  it('is in the navigation bar for a person who may post', async () => {
    await start();
    expect(screen.getByRole('button', { name: 'New post' })).toBeTruthy();
  });

  it('is not there without feed.post', async () => {
    await start(FEED_CAPS);
    expect(screen.queryByRole('button', { name: 'New post' })).toBeNull();
  });

  it('opens a sheet with the text box, the photos, the link and Post', async () => {
    await start();
    await openSheet();
    expect(screen.getByLabelText('Your post')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add photos' })).toBeTruthy();
    expect(screen.getByLabelText('Add a YouTube link')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Post' })).toBeTruthy();
  });
});

describe('the rule before sending', () => {
  it('says what is missing when there is nothing to post, and sends nothing', async () => {
    const { server } = await start();
    await openSheet();
    await press('Post');
    expect(await screen.findByText(NOTHING_TO_POST)).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(0);
  });

  it('says a link that is not a YouTube address is not one, and sends nothing', async () => {
    const { server } = await start();
    await openSheet();
    await type('Hello team');
    await fireEvent.changeText(screen.getByLabelText('Add a YouTube link'), 'https://example.com/video');
    await press('Post');
    expect(await screen.findByText(BAD_YOUTUBE)).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(0);
  });

  it('refuses photos and a YouTube link together before uploading anything, and lets go once the photos are removed', async () => {
    const { server, portal } = await start();
    pick.mockResolvedValueOnce(photo(1));
    await openSheet();
    expect(screen.queryByText(LINK_WITH_PHOTOS_HINT)).toBeNull();
    await press('Add photos');
    await press('Choose from library');
    await screen.findByTestId('feed-photos-photo');
    // The link field says the rule as soon as there is a photo.
    expect(screen.getByText(LINK_WITH_PHOTOS_HINT)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Add a YouTube link'), 'https://youtu.be/dQw4w9WgXcQ');
    await press('Post');
    expect(await screen.findByText(PHOTOS_OR_LINK)).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(0);

    await press('Remove photo 1');
    await waitFor(() => expect(screen.queryByText(PHOTOS_OR_LINK)).toBeNull());
    await press('Post');
    await waitFor(() => expect(portal.created).toHaveLength(1));
    expect(portal.created[0]).toEqual({ body: null, youtube: 'https://youtu.be/dQw4w9WgXcQ', photos: 0 });
  });

  it('shows a counter of the characters left near the limit, and not before', async () => {
    await start();
    await openSheet();
    await type('a'.repeat(4000));
    expect(screen.queryByText(/characters left/)).toBeNull();
    await type('a'.repeat(4600));
    expect(await screen.findByText('400 characters left')).toBeTruthy();
  });
});

describe('sending a post', () => {
  it('sends the text as one multipart request with an Idempotency-Key, and shows the new post at the top', async () => {
    const { app, server, portal } = await start();
    await openSheet();
    await type('  A new post for everyone  ');
    await press('Post');

    await waitFor(() => expect(portal.created).toHaveLength(1));
    expect(portal.created[0]).toEqual({ body: 'A new post for everyone', youtube: null, photos: 0 });
    const [sent] = server.requests(WRITE);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.headers['content-type'] ?? '').not.toContain('application/json');

    // The sheet is gone and the new post is the first card.
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());
    expect(await screen.findByText('A new post for everyone')).toBeTruthy();
    expect(screen.getByText('Posted')).toBeTruthy();
    expect(screen.getByTestId('feed-card-post_501')).toBeTruthy();
    expect(cachedFeedKeys(app.client)).toEqual(['post_501', 'post_1', 'post_2']);
    // Nothing of it is kept as a draft.
    expect(readDraft().body).toBe('');
  });

  it('sends a YouTube link with no text', async () => {
    const { portal } = await start();
    await openSheet();
    await fireEvent.changeText(screen.getByLabelText('Add a YouTube link'), 'https://youtu.be/dQw4w9WgXcQ');
    await press('Post');
    await waitFor(() => expect(portal.created).toHaveLength(1));
    expect(portal.created[0]).toEqual({ body: null, youtube: 'https://youtu.be/dQw4w9WgXcQ', photos: 0 });
  });

  it('adds photos from the library, shows each with a remove button, and sends them as media[] parts', async () => {
    const { portal } = await start();
    pick.mockResolvedValueOnce(photo(1)).mockResolvedValueOnce(photo(2)).mockResolvedValueOnce(photo(3));
    await openSheet();
    for (let n = 0; n < 3; n += 1) {
      await press('Add photos');
      await press('Choose from library');
      await waitFor(() => expect(screen.getAllByTestId('feed-photos-photo')).toHaveLength(n + 1));
    }
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ source: 'library' }));
    expect(screen.getByText('3 of 10 photos')).toBeTruthy();

    await press('Remove photo 2');
    await waitFor(() => expect(screen.getAllByTestId('feed-photos-photo')).toHaveLength(2));
    expect(screen.getByText('2 of 10 photos')).toBeTruthy();

    await press('Post');
    await waitFor(() => expect(portal.created).toHaveLength(1));
    expect(portal.created[0]).toEqual({ body: null, youtube: null, photos: 2 });
  });

  it('takes a photo with the camera', async () => {
    await start();
    pick.mockResolvedValueOnce(photo(1));
    await openSheet();
    await press('Add photos');
    await press('Take a photo');
    expect(await screen.findByTestId('feed-photos-photo')).toBeTruthy();
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ source: 'camera' }));
  });

  it('explains a refused camera permission and adds nothing', async () => {
    await start();
    pick.mockResolvedValueOnce({ denied: true, permission: 'camera', canAskAgain: false });
    await openSheet();
    await press('Add photos');
    await press('Take a photo');
    expect(await screen.findByText(/Allow CoraFlow to use the camera in Settings/, { hidden: true })).toBeTruthy();
    expect(screen.queryByTestId('feed-photos-photo')).toBeNull();
  });

  it('stops offering "Add photos" at ten photos', async () => {
    await start();
    for (let n = 1; n <= 10; n += 1) pick.mockResolvedValueOnce(photo(n));
    await openSheet();
    for (let n = 1; n <= 10; n += 1) {
      await press('Add photos');
      await press('Choose from library');
      await waitFor(() => expect(screen.getAllByTestId('feed-photos-photo')).toHaveLength(n));
    }
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
    expect(screen.getByText('10 of 10 photos')).toBeTruthy();
  });

  it('shows the server field errors under the fields (422)', async () => {
    const { server, portal } = await start();
    server.failNext(validationFailed({ body: ['The body may not be greater than 5000 characters.'], youtube_url: ['The YouTube link is not valid.'] }), {
      match: WRITE,
    });
    await openSheet();
    await type('Hello');
    await press('Post');
    expect(await screen.findByText('The body may not be greater than 5000 characters.')).toBeTruthy();
    expect(screen.getByText('The YouTube link is not valid.')).toBeTruthy();
    expect(portal.created).toHaveLength(0);
    // The sheet stays open with the text still in it.
    expect(screen.getByLabelText('Your post').props.value).toBe('Hello');
  });
});

describe('one Idempotency-Key for the compose session', () => {
  it('replays a post whose answer was lost: the second try carries the same key and posts nothing more', async () => {
    const { server, portal } = await start();
    server.dropResponse({ match: WRITE });
    await openSheet();
    await type('Posted once');
    await press('Post');

    // The server applied it, the answer was lost: the sheet says so and stays open for another try.
    expect(await screen.findByText(LOST_ANSWER_MESSAGE)).toBeTruthy();
    expect(portal.created).toHaveLength(1);
    expect(screen.getByLabelText('Your post').props.value).toBe('Posted once');

    await press('Post');
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());

    const writes = server.requests(WRITE);
    expect(writes).toHaveLength(2);
    expect(writes[0].idempotencyKey).toBeTruthy();
    expect(writes[1].idempotencyKey).toBe(writes[0].idempotencyKey);
    expect(writes[1].replayed).toBe(true);
    expect(server.applied(WRITE)).toHaveLength(1);
    expect(portal.created).toHaveLength(1);
    // The post of the replayed answer is in the list, once.
    expect(await screen.findAllByText('Posted once')).toHaveLength(1);
  });

  it('still replays it when the sheet was closed and opened again with the same draft', async () => {
    const { server, portal } = await start();
    server.dropResponse({ match: WRITE });
    await openSheet();
    await type('Posted once');
    await press('Post');
    await screen.findByText(LOST_ANSWER_MESSAGE);

    // Close it by the close button of the sheet (the sheet is not busy any more), then open it again.
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /close/i }));
    });
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());
    await openSheet();
    expect(screen.getByLabelText('Your post').props.value).toBe('Posted once');
    await press('Post');
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());

    const writes = server.requests(WRITE);
    expect(writes[1].idempotencyKey).toBe(writes[0].idempotencyKey);
    expect(portal.created).toHaveLength(1);
  });

  it('starts a new key when the content changed after a failed try', async () => {
    const { server } = await start();
    server.dropResponse({ match: WRITE });
    await openSheet();
    await type('First words');
    await press('Post');
    await screen.findByText(LOST_ANSWER_MESSAGE);
    await type('Other words');
    await press('Post');
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());

    const writes = server.requests(WRITE);
    expect(writes).toHaveLength(2);
    expect(writes[1].idempotencyKey).not.toBe(writes[0].idempotencyKey);
  });

  it('uses a new key for the next post after one went out', async () => {
    const { server } = await start();
    await openSheet();
    await type('One');
    await press('Post');
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());
    await openSheet();
    expect(screen.getByLabelText('Your post').props.value).toBe('');
    await type('Two');
    await press('Post');
    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(2));
    const writes = server.requests(WRITE);
    expect(writes[1].idempotencyKey).not.toBe(writes[0].idempotencyKey);
  });
});

describe('offline', () => {
  it('answers "Needs a connection", sends nothing and keeps the draft when the sheet is closed', async () => {
    const { app, server } = await start();
    await openSheet();
    await type('Written offline');
    await fireEvent.changeText(screen.getByLabelText('Add a YouTube link'), 'https://youtu.be/dQw4w9WgXcQ');
    await app.setOnline(false);
    await press('Post');
    expect(await screen.findByText('Needs a connection', { hidden: true })).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(0);

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /close/i }));
    });
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());
    expect(readDraft()).toMatchObject({ body: 'Written offline', youtube: 'https://youtu.be/dQw4w9WgXcQ' });

    await openSheet();
    expect(screen.getByLabelText('Your post').props.value).toBe('Written offline');
    expect(screen.getByLabelText('Add a YouTube link').props.value).toBe('https://youtu.be/dQw4w9WgXcQ');

    // Back online the same sheet posts it.
    await app.setOnline(true);
    await press('Post');
    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(1));
  });

  it('checks the rule before the connection: an empty post says what is missing, not "Needs a connection"', async () => {
    const { app } = await start();
    await openSheet();
    await app.setOnline(false);
    await press('Post');
    expect(await screen.findByText(NOTHING_TO_POST)).toBeTruthy();
    expect(screen.queryByText('Needs a connection', { hidden: true })).toBeNull();
  });
});

describe('closing the sheet', () => {
  it('keeps the text and the link and drops the photos', async () => {
    await start();
    pick.mockResolvedValueOnce(photo(1));
    await openSheet();
    await type('Half written');
    await press('Add photos');
    await press('Choose from library');
    await screen.findByTestId('feed-photos-photo');
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: /close/i }));
    });
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());
    await openSheet();
    expect(screen.getByLabelText('Your post').props.value).toBe('Half written');
    expect(screen.queryByTestId('feed-photos-photo')).toBeNull();
    expect(within(screen.getByTestId('feed-compose-form')).queryByText(/of 10 photos/)).toBeNull();
  });
});

describe('while the post is being sent', () => {
  it('shows the progress, cannot be sent twice or closed, and lets go once the server has answered', async () => {
    const { server, portal } = await start();
    const release = portal.hold('posts');
    pick.mockResolvedValueOnce(photo(1)).mockResolvedValueOnce(photo(2));
    await openSheet();
    await type('With two photos');
    for (let n = 1; n <= 2; n += 1) {
      await press('Add photos');
      await press('Choose from library');
      await waitFor(() => expect(screen.getAllByTestId('feed-photos-photo')).toHaveLength(n));
    }
    await press('Post');

    expect(await screen.findByText('Uploading 2 photos')).toBeTruthy();
    expect(screen.getByTestId('feed-compose-progress').props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getAllByTestId('feed-photos-status')).toHaveLength(2);
    // The sheet cannot be closed, photos cannot be added or removed, and a second press sends nothing more.
    expect(screen.queryByRole('button', { name: /close/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove photo/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull();
    await press('Posting');
    expect(server.requests(WRITE)).toHaveLength(1);

    release();
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());
    expect(portal.created).toEqual([{ body: 'With two photos', youtube: null, photos: 2 }]);
  });

  it('says "Posting" when there are no photos', async () => {
    const { portal } = await start();
    const release = portal.hold('posts');
    await openSheet();
    await type('Only words');
    await press('Post');
    expect((await screen.findByTestId('feed-compose-progress')).props.accessibilityLabel).toBe('Posting');
    release();
    await waitFor(() => expect(screen.queryByTestId('feed-compose-form')).toBeNull());
  });
});
