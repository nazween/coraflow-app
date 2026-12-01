import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { conflict, createFakeServer, forbidden, notFound, renderWithApp, validationFailed, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { resetWanted } from '../../pending';
import { forgetReactionState } from '../../reactions';
import { FeedScreen } from '../../screens/FeedScreen';
import { PostDetailScreen } from '../../screens/PostDetailScreen';
import { FEED_CAPS, post } from '../../testing/fixtures';
import type { FeedItem } from '../../types';
import { clearDraft } from '../draft';
import { forgetComposeState } from '../outbox';
import { EMPTY_EDIT } from '../schemas';
import { cachedFeedKeys, installComposePortal, type ComposePortal } from '../testing';
import { forgetTranslations } from '../translations';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

const manifests = [manifest, fakeManifest('trip')];
const BOTH = { edit: true, delete: true };
const PATCH = 'PATCH /feed/posts/:id';
const DELETE = 'DELETE /feed/posts/:id';
const OLD_TEXT = 'Text of test post 01.';

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
  forgetComposeState();
  forgetTranslations();
  clearDraft();
});

interface Started {
  app: ScreenHarness;
  server: FakeServer;
  portal: ComposePortal;
}

async function start(items: FeedItem[] = [post(1, { can: BOTH }), post(2)]): Promise<Started> {
  const server = createFakeServer();
  const portal = installComposePortal(server, { items });
  const app = await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });
  await screen.findByTestId(`feed-card-${items[0].key}`);
  return { app, server, portal };
}

const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const optionsOf = (key: string) => within(screen.getByTestId(`feed-card-${key}`)).getByLabelText('Post options');

async function chooseFromMenu(key: string, action: 'Edit post' | 'Delete post') {
  await fireEvent.press(optionsOf(key));
  await fireEvent.press(await screen.findByLabelText(action));
}

/** Opens the edit sheet of a post, types the new text and saves it. */
async function edit(key: string, text: string) {
  await chooseFromMenu(key, 'Edit post');
  await screen.findByTestId('feed-edit-form');
  await fireEvent.changeText(screen.getByLabelText('Your post'), text);
  await press('Save');
  await waitFor(() => expect(screen.queryByTestId('feed-edit-form')).toBeNull());
}

/** Asks to delete a post and answers the question. */
async function remove(key: string, answer: 'Delete post' | 'Cancel' = 'Delete post') {
  await chooseFromMenu(key, 'Delete post');
  await screen.findByText('Delete this post?');
  await fireEvent.press(screen.getByLabelText(answer));
}

const pendingKinds = async (app: ScreenHarness) => (await app.outbox().list({ module: 'feed' })).map((entry) => entry.kind);

describe('edit', () => {
  it('opens a sheet with the post text, and sends nothing until Save', async () => {
    const { server } = await start();
    await chooseFromMenu('post_1', 'Edit post');
    expect(await screen.findByTestId('feed-edit-form')).toBeTruthy();
    expect(screen.getByLabelText('Your post').props.value).toBe(OLD_TEXT);
    expect(server.requests(PATCH)).toHaveLength(0);
  });

  it('shows the new text at once, queues it in the outbox, and sends it with the entry id as the key when the phone is online', async () => {
    const { app, server, portal } = await start();
    await app.setOnline(false);
    await edit('post_1', '  New words for everyone  ');

    // At once, with the phone offline: the card has the new text and the write waits in the outbox.
    expect(await screen.findByText('New words for everyone')).toBeTruthy();
    expect(screen.queryByText(OLD_TEXT)).toBeNull();
    expect(server.requests(PATCH)).toHaveLength(0);
    const entries = await app.outbox().list({ module: 'feed' });
    expect(entries.map((entry) => entry.kind)).toEqual(['post_update']);
    expect(entries[0]).toMatchObject({ method: 'PATCH', path: '/feed/posts/1', body: { body: 'New words for everyone' } });

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 8000 });
    const [sent] = server.requests(PATCH);
    expect(sent.path).toBe('/feed/posts/1');
    expect(sent.body).toEqual({ body: 'New words for everyone' });
    expect(sent.idempotencyKey).toBe(entries[0].id);
    expect(portal.feed()[0].text).toBe('New words for everyone');
    expect(screen.getByText('New words for everyone')).toBeTruthy();
  });

  it('keeps the new text when a read that was already on its way answers with the old one', async () => {
    const { app } = await start();
    await app.setOnline(false);
    const before = app.client.getQueryCache().find({ queryKey: ['feed', 'list'] })!.state.data;
    await edit('post_1', 'New words');
    expect(await screen.findByText('New words')).toBeTruthy();

    // The late read lands on the cache with the text of before the edit.
    await act(async () => {
      app.client.getQueryCache().find({ queryKey: ['feed', 'list'] })!.setData(before);
    });
    expect(screen.getByText('New words')).toBeTruthy();
    expect(screen.queryByText(OLD_TEXT)).toBeNull();
  });

  it('puts the old text back and shows the server sentence when the edit is refused', async () => {
    const { server, portal } = await start();
    portal.refuseEdits(validationFailed({ body: ['Not allowed.'] }, 'That text is not allowed.'));
    await edit('post_1', 'Refused words');

    expect(await screen.findByText('That text is not allowed.')).toBeTruthy();
    await waitFor(() => expect(screen.getByText(OLD_TEXT)).toBeTruthy());
    expect(screen.queryByText('Refused words')).toBeNull();
    // The list is read again, so the screen ends up with what the server holds.
    await waitFor(() => expect(server.requests('GET /feed').length).toBeGreaterThan(1));
    expect(portal.feed()[0].text).toBe(OLD_TEXT);
  });

  it('puts the old text back when the person is no longer allowed to edit it (403)', async () => {
    const { portal } = await start();
    portal.refuseEdits(forbidden('You can no longer edit this post.'));
    await edit('post_1', 'Words');
    expect(await screen.findByText('You can no longer edit this post.')).toBeTruthy();
    await waitFor(() => expect(screen.getByText(OLD_TEXT)).toBeTruthy());
  });

  it('closes without sending anything when the text did not change', async () => {
    const { server, app } = await start();
    await chooseFromMenu('post_1', 'Edit post');
    await screen.findByTestId('feed-edit-form');
    await press('Save');
    await waitFor(() => expect(screen.queryByTestId('feed-edit-form')).toBeNull());
    expect(await pendingKinds(app)).toEqual([]);
    expect(server.requests(PATCH)).toHaveLength(0);
  });

  it('will not save an empty text, and says so', async () => {
    const { server, app } = await start();
    await chooseFromMenu('post_1', 'Edit post');
    await screen.findByTestId('feed-edit-form');
    await fireEvent.changeText(screen.getByLabelText('Your post'), '   ');
    await press('Save');
    expect(await screen.findByText(EMPTY_EDIT)).toBeTruthy();
    expect(screen.getByTestId('feed-edit-form')).toBeTruthy();
    expect(await pendingKinds(app)).toEqual([]);
    expect(server.requests(PATCH)).toHaveLength(0);
  });

  it('only the newest of two edits puts its text back, and an older refusal changes nothing the newer edit wants', async () => {
    const { app, portal, server } = await start();
    await app.setOnline(false);
    await edit('post_1', 'First edit');
    await edit('post_1', 'Second edit');
    expect(await screen.findByText('Second edit')).toBeTruthy();
    expect(await pendingKinds(app)).toEqual(['post_update', 'post_update']);

    // The first one is refused when the phone is back online; the second one is accepted.
    portal.refuseEdits(validationFailed({ body: ['No.'] }, 'The first edit was refused.'));
    await app.setOnline(true);
    expect(await screen.findByText('The first edit was refused.')).toBeTruthy();
    await waitFor(() => expect(server.applied(PATCH).length).toBeGreaterThan(0), { timeout: 8000 });
    await waitFor(() => expect(screen.getByText('Second edit')).toBeTruthy());
    expect(screen.queryByText(OLD_TEXT)).toBeNull();
  });
});

describe('delete', () => {
  it('asks first, with a destructive "Delete post" button, and does nothing when the person cancels', async () => {
    const { server, app } = await start();
    await chooseFromMenu('post_1', 'Delete post');
    expect(await screen.findByText('Delete this post?')).toBeTruthy();
    expect(screen.getByText(/can’t be undone/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Cancel'));
    await waitFor(() => expect(screen.queryByText('Delete this post?')).toBeNull());
    expect(screen.getByTestId('feed-card-post_1')).toBeTruthy();
    expect(await pendingKinds(app)).toEqual([]);
    expect(server.requests(DELETE)).toHaveLength(0);
  });

  it('collapses the card at once, queues the delete, and sends DELETE with the entry id as the key when the phone is online', async () => {
    const { app, server, portal } = await start();
    await app.setOnline(false);
    await remove('post_1');

    await waitFor(() => expect(screen.queryByTestId('feed-card-post_1')).toBeNull());
    expect(screen.getByTestId('feed-card-post_2')).toBeTruthy();
    expect(server.requests(DELETE)).toHaveLength(0);
    const entries = await app.outbox().list({ module: 'feed' });
    expect(entries.map((entry) => entry.kind)).toEqual(['post_delete']);
    expect(entries[0]).toMatchObject({ method: 'DELETE', path: '/feed/posts/1' });

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(DELETE)).toHaveLength(1), { timeout: 8000 });
    expect(server.requests(DELETE)[0].idempotencyKey).toBe(entries[0].id);
    expect(portal.feed().map((item) => item.key)).toEqual(['post_2']);
    expect(screen.queryByTestId('feed-card-post_1')).toBeNull();
  });

  it('keeps the card out when a read that was already on its way brings the post back', async () => {
    const { app } = await start();
    await app.setOnline(false);
    const before = app.client.getQueryCache().find({ queryKey: ['feed', 'list'] })!.state.data;
    await remove('post_1');
    await waitFor(() => expect(screen.queryByTestId('feed-card-post_1')).toBeNull());

    await act(async () => {
      app.client.getQueryCache().find({ queryKey: ['feed', 'list'] })!.setData(before);
    });
    expect(cachedFeedKeys(app.client)).toEqual(['post_2']);
    expect(screen.queryByTestId('feed-card-post_1')).toBeNull();
  });

  it('puts the card back where it was and shows the server sentence for a 409 managed_elsewhere', async () => {
    const { portal, app } = await start([post(3), post(1, { can: BOTH }), post(2)]);
    portal.refuseDeletes(conflict('managed_elsewhere', 'This card is managed from its own screen.'));
    await remove('post_1');

    expect(await screen.findByText('This card is managed from its own screen.')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('feed-card-post_1')).toBeTruthy());
    expect(cachedFeedKeys(app.client)).toEqual(['post_3', 'post_1', 'post_2']);
    expect(portal.feed().map((item) => item.key)).toEqual(['post_3', 'post_1', 'post_2']);
  });

  it('puts the card back when the person may no longer delete it (403)', async () => {
    const { portal } = await start();
    portal.refuseDeletes(forbidden("You can't delete this post."));
    await remove('post_1');
    expect(await screen.findByText("You can't delete this post.")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('feed-card-post_1')).toBeTruthy());
  });

  it('leaves the card out when the post is already gone (404)', async () => {
    const { portal, app } = await start();
    // Somebody else deleted it first: the server no longer lists it, and the delete answers 404.
    portal.setItems([post(2)]);
    portal.refuseDeletes(notFound('That post was removed.'));
    await remove('post_1');
    expect(await screen.findByText('That post was removed.')).toBeTruthy();
    await waitFor(() => expect(cachedFeedKeys(app.client)).toEqual(['post_2']));
  });

  it('sends one DELETE for one delete, and nothing more once the card is gone', async () => {
    const { app, server } = await start();
    await app.setOnline(false);
    await remove('post_1');
    await waitFor(() => expect(screen.queryByTestId('feed-card-post_1')).toBeNull());
    expect(await pendingKinds(app)).toEqual(['post_delete']);
    await app.setOnline(true);
    await waitFor(() => expect(server.applied(DELETE)).toHaveLength(1), { timeout: 8000 });
    expect(server.requests(DELETE)).toHaveLength(1);
  });
});

describe('edit and delete on the post screen', () => {
  async function openPost(items: FeedItem[]) {
    const server = createFakeServer();
    const portal = installComposePortal(server, { items });
    const app = await renderWithApp(<PostDetailScreen id="1" />, { session: 'employee', caps: FEED_CAPS, server, manifests });
    await screen.findByTestId('feed-post-card');
    return { app, server, portal };
  }

  it('shows the new text in the post at once', async () => {
    const { app } = await openPost([post(1, { can: BOTH })]);
    await app.setOnline(false);
    await fireEvent.press(within(screen.getByTestId('feed-post-card')).getByLabelText('Post options'));
    await fireEvent.press(await screen.findByLabelText('Edit post'));
    await screen.findByTestId('feed-edit-form');
    await fireEvent.changeText(screen.getByLabelText('Your post'), 'Changed on the post screen');
    await press('Save');
    await waitFor(() => expect(screen.queryByTestId('feed-edit-form')).toBeNull());
    expect(await screen.findByText('Changed on the post screen')).toBeTruthy();
  });

  it('leaves the post screen after a delete that was queued', async () => {
    const { app } = await openPost([post(1, { can: BOTH })]);
    await app.setOnline(false);
    await fireEvent.press(within(screen.getByTestId('feed-post-card')).getByLabelText('Post options'));
    await fireEvent.press(await screen.findByLabelText('Delete post'));
    await screen.findByText('Delete this post?');
    await fireEvent.press(screen.getByLabelText('Delete post'));
    await waitFor(() => expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBeGreaterThan(0));
    expect(await pendingKinds(app)).toEqual(['post_delete']);
  });
});
