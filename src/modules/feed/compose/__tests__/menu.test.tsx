import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp } from '@/testing';

import manifest from '../../module';
import { resetWanted } from '../../pending';
import { forgetReactionState } from '../../reactions';
import { FeedScreen } from '../../screens/FeedScreen';
import { PostDetailScreen } from '../../screens/PostDetailScreen';
import { FEED_CAPS, installFeedRoutes, linkCard, post, review } from '../../testing/fixtures';
import type { FeedItem } from '../../types';
import { forgetComposeState } from '../outbox';
import { PostMenu, hasMenu, menuActions } from '../PostMenu';
import { forgetTranslations } from '../translations';
import { clearDraft } from '../draft';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

const manifests = [manifest, fakeManifest('trip')];
const BOTH = { edit: true, delete: true };

beforeEach(() => {
  resetNetMonitor();
  resetWanted();
  forgetReactionState();
  forgetComposeState();
  forgetTranslations();
  clearDraft();
});

describe('what the menu offers, from `can`', () => {
  const noop = () => undefined;

  it('has a menu for an entry the person may edit or delete, and none for any other', () => {
    expect(hasMenu(post(1, { can: BOTH }))).toBe(true);
    expect(hasMenu(post(1, { can: { edit: true, delete: false } }))).toBe(true);
    expect(hasMenu(post(1, { can: { edit: false, delete: true } }))).toBe(true);
    expect(hasMenu(post(1))).toBe(false);
  });

  it('offers "Edit post" only when it can be edited and "Delete post" only when it can be deleted', () => {
    const labels = (can: { edit: boolean; delete: boolean }) => menuActions(post(1, { can }), noop, noop).map((action) => action.label);
    expect(labels(BOTH)).toEqual(['Edit post', 'Delete post']);
    expect(labels({ edit: true, delete: false })).toEqual(['Edit post']);
    expect(labels({ edit: false, delete: true })).toEqual(['Delete post']);
    expect(labels({ edit: false, delete: false })).toEqual([]);
  });

  it('marks delete as the destructive action', () => {
    const actions = menuActions(post(1, { can: BOTH }), noop, noop);
    expect(actions.find((action) => action.label === 'Delete post')?.destructive).toBe(true);
    expect(actions.find((action) => action.label === 'Edit post')?.destructive).toBeFalsy();
  });

  it('runs the action with the entry it was built for', () => {
    const edit = jest.fn();
    const remove = jest.fn();
    const item = post(7, { can: BOTH });
    const [first, second] = menuActions(item, edit, remove);
    first.onPress?.();
    second.onPress?.();
    expect(edit).toHaveBeenCalledWith(item);
    expect(remove).toHaveBeenCalledWith(item);
  });
});

async function openFeed(items: FeedItem[]) {
  const server = createFakeServer();
  installFeedRoutes(server, { items });
  const app = await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });
  await screen.findByTestId(`feed-card-${items[0].key}`);
  return { app, server };
}

const optionsOf = (key: string) => within(screen.getByTestId(`feed-card-${key}`)).queryByLabelText('Post options');

describe('the card menu in the feed', () => {
  it('shows "Post options" on the cards the server says can be edited or deleted, and on no other', async () => {
    await openFeed([
      post(1, { can: BOTH }),
      post(2, { can: { edit: true, delete: false } }),
      post(3, { can: { edit: false, delete: true } }),
      post(4),
      review(5),
      linkCard(6, 'trip'),
    ]);
    expect(optionsOf('post_1')).toBeTruthy();
    expect(optionsOf('post_2')).toBeTruthy();
    expect(optionsOf('post_3')).toBeTruthy();
    expect(optionsOf('post_4')).toBeNull();
    expect(optionsOf('trip_6')).toBeNull();
    // A guest review is on the Reviews tab, and has no menu either.
    await fireEvent.press(screen.getByTestId('feed-tab-reviews'));
    expect(await screen.findByTestId('feed-card-ta_5')).toBeTruthy();
    expect(optionsOf('ta_5')).toBeNull();
  });

  it('opens an action sheet with both actions for a post the person may edit and delete', async () => {
    await openFeed([post(1, { can: BOTH })]);
    await fireEvent.press(optionsOf('post_1')!);
    expect(await screen.findByLabelText('Edit post')).toBeTruthy();
    expect(screen.getByLabelText('Delete post')).toBeTruthy();
    expect(screen.getByLabelText('Cancel')).toBeTruthy();
  });

  it('offers only "Edit post" when the post cannot be deleted', async () => {
    await openFeed([post(2, { can: { edit: true, delete: false } })]);
    await fireEvent.press(optionsOf('post_2')!);
    expect(await screen.findByLabelText('Edit post')).toBeTruthy();
    expect(screen.queryByLabelText('Delete post')).toBeNull();
  });

  it('offers only "Delete post" when the post cannot be edited', async () => {
    await openFeed([post(3, { can: { edit: false, delete: true } })]);
    await fireEvent.press(optionsOf('post_3')!);
    expect(await screen.findByLabelText('Delete post')).toBeTruthy();
    expect(screen.queryByLabelText('Edit post')).toBeNull();
  });

  it('closes with Cancel and changes nothing', async () => {
    const { server } = await openFeed([post(1, { can: BOTH })]);
    await fireEvent.press(optionsOf('post_1')!);
    await fireEvent.press(await screen.findByLabelText('Cancel'));
    await waitFor(() => expect(screen.queryByLabelText('Edit post')).toBeNull());
    expect(screen.getByTestId('feed-card-post_1')).toBeTruthy();
    expect(server.requests('PATCH /feed/posts/:id')).toHaveLength(0);
    expect(server.requests('DELETE /feed/posts/:id')).toHaveLength(0);
  });

  it('gives the menu button a button role and a label', async () => {
    await openFeed([post(1, { can: BOTH })]);
    const button = optionsOf('post_1')!;
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe('Post options');
  });
});

describe('the card menu on the post screen', () => {
  it('shows "Post options" for a post the person may edit', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12, { can: BOTH })] });
    await renderWithApp(<PostDetailScreen id="12" />, { session: 'employee', caps: FEED_CAPS, server, manifests });
    const card = await screen.findByTestId('feed-post-card');
    expect(within(card).getByLabelText('Post options')).toBeTruthy();
  });

  it('shows none for a post the person may not edit or delete', async () => {
    const server = createFakeServer();
    installFeedRoutes(server, { items: [post(12)] });
    await renderWithApp(<PostDetailScreen id="12" />, { session: 'employee', caps: FEED_CAPS, server, manifests });
    const card = await screen.findByTestId('feed-post-card');
    expect(within(card).queryByLabelText('Post options')).toBeNull();
  });
});

describe('PostMenu on its own', () => {
  it('draws nothing for no entry', async () => {
    await renderWithApp(<PostMenu item={null} onClose={jest.fn()} onEdit={jest.fn()} onDelete={jest.fn()} />, { session: 'employee', caps: FEED_CAPS });
    expect(screen.queryByLabelText('Edit post')).toBeNull();
  });

  it('draws nothing for an entry with no action behind it', async () => {
    await renderWithApp(<PostMenu item={post(1)} onClose={jest.fn()} onEdit={jest.fn()} onDelete={jest.fn()} />, { session: 'employee', caps: FEED_CAPS });
    expect(screen.queryByLabelText('Edit post')).toBeNull();
    expect(screen.queryByLabelText('Delete post')).toBeNull();
  });
});
