import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { relativeTime } from '@/lib/format';
import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { resetWanted } from '../../pending';
import { forgetReactionState } from '../../reactions';
import { FeedScreen } from '../../screens/FeedScreen';
import { PostDetailScreen } from '../../screens/PostDetailScreen';
import { FEED_CAPS, instagramPost, post } from '../../testing/fixtures';
import type { FeedItem } from '../../types';
import { clearDraft } from '../draft';
import { forgetComposeState } from '../outbox';
import { installComposePortal, reactor, type ComposePortal } from '../testing';
import { forgetTranslations } from '../translations';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

const manifests = [manifest, fakeManifest('trip')];
const READ = 'GET /feed/items/:key/reactors';
const hearts = (count: number, reacted = false) => ({ enabled: true, count, reacted });
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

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

async function start(items: FeedItem[], reactors: Parameters<typeof installComposePortal>[1] = {}, tab: 'staff' | 'reviews' = 'staff'): Promise<Started> {
  const server = createFakeServer();
  const portal = installComposePortal(server, { items, ...reactors });
  const app = await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });
  // An Instagram card is on the Reviews tab.
  if (tab === 'reviews') await fireEvent.press(await screen.findByTestId('feed-tab-reviews'));
  await screen.findByTestId(`feed-card-${items[0].key}`);
  return { app, server, portal };
}

const countOf = (key: string, text: RegExp) => within(screen.getByTestId(`feed-card-${key}`)).getByLabelText(text);

describe('the heart count', () => {
  it('is a button that says who gave a heart, on a card that has hearts', async () => {
    await start([post(1, { reactions: hearts(2) })]);
    const button = countOf('post_1', /2 hearts, see who/);
    expect(button.props.accessibilityRole).toBe('button');
  });

  it('is plain text on a card with no hearts yet', async () => {
    await start([post(1, { reactions: hearts(0) })]);
    expect(within(screen.getByTestId('feed-card-post_1')).queryByLabelText(/see who/)).toBeNull();
  });

  it('is not there on a card that cannot be hearted', async () => {
    await start([instagramPost(1)], {}, 'reviews');
    expect(within(screen.getByTestId('feed-card-instagram_1')).queryByLabelText(/see who/)).toBeNull();
  });
});

describe('the list of people', () => {
  it('opens a sheet with each person: picture, name, department and how long ago', async () => {
    const when = hoursAgo(3);
    const { server } = await start([post(1, { reactions: hearts(2) })], {
      reactors: { post_1: [reactor(1, {}, when), reactor(2, { department: null }, hoursAgo(26))] },
    });
    await fireEvent.press(countOf('post_1', /2 hearts, see who/));

    const list = await screen.findByTestId('feed-reactors-list');
    const first = within(screen.getByTestId('feed-reactor-901'));
    expect(first.getByText('Test Person 01')).toBeTruthy();
    expect(first.getByText('Test Department 01')).toBeTruthy();
    expect(first.getByText(relativeTime(when))).toBeTruthy();
    const second = within(screen.getByTestId('feed-reactor-902'));
    expect(second.getByText('Test Person 02')).toBeTruthy();
    expect(second.queryByText(/Test Department/)).toBeNull();
    expect(within(list).getAllByTestId(/^feed-reactor-/)).toHaveLength(2);
    expect(screen.getByText('Hearts')).toBeTruthy();
    expect(screen.getByText('2 hearts')).toBeTruthy();
    expect(server.requests(READ)[0].path).toBe('/feed/items/post_1/reactors');
    expect(screen.queryByTestId('feed-reactors-more')).toBeNull();
  });

  it('says how many more people there are past the 100 the server lists', async () => {
    const many = Array.from({ length: 103 }, (_, n) => reactor(n + 1));
    await start([post(1, { reactions: hearts(103) })], { reactors: { post_1: many } });
    await fireEvent.press(countOf('post_1', /103 hearts, see who/));
    const list = await screen.findByTestId('feed-reactors-list');
    expect(within(list).getAllByTestId(/^feed-reactor-/)).toHaveLength(100);
    expect(screen.getByTestId('feed-reactors-more').props.children).toBe('And 3 more people');
  });

  it('shows the picture of a person who has one, and initials for one who has not', async () => {
    await start([post(1, { reactions: hearts(2) })], {
      reactors: { post_1: [reactor(1, { avatar_url: 'https://example.test/person-1.jpg' }), reactor(2)] },
    });
    await fireEvent.press(countOf('post_1', /2 hearts, see who/));
    await screen.findByTestId('feed-reactors-list');
    // The avatar is decorative (the name is beside it), so its initials are hidden from the screen reader tree.
    const withPicture = within(screen.getByTestId('feed-reactor-901'));
    const withInitials = within(screen.getByTestId('feed-reactor-902'));
    // Inside the avatar there are initials (two characters) only for the person with no picture.
    const initialsOf = (row: typeof withPicture) => within(row.getByTestId('avatar', { hidden: true })).queryAllByText(/./, { hidden: true });
    expect(initialsOf(withPicture)).toEqual([]);
    expect(initialsOf(withInitials)).toHaveLength(1);
    expect(String(initialsOf(withInitials)[0].props.children)).toHaveLength(2);
  });

  it('shows a skeleton with the real footprint while the list loads', async () => {
    const { portal } = await start([post(1, { reactions: hearts(1) })], { reactors: { post_1: [reactor(1)] } });
    const release = portal.hold('reactors');
    await fireEvent.press(countOf('post_1', /1 heart, see who/));
    expect(await screen.findByTestId('feed-reactors-loading')).toBeTruthy();
    expect(screen.queryByTestId('feed-reactors-list')).toBeNull();
    release();
    expect(await screen.findByTestId('feed-reactors-list')).toBeTruthy();
    expect(screen.queryByTestId('feed-reactors-loading')).toBeNull();
  });

  it('says so when nobody has given a heart', async () => {
    await start([post(1, { reactions: hearts(1) })], { reactors: { post_1: [] } });
    await fireEvent.press(countOf('post_1', /1 heart, see who/));
    expect(await screen.findByTestId('feed-reactors-empty')).toBeTruthy();
    expect(screen.getByText('No hearts yet')).toBeTruthy();
  });

  it('says it could not load the hearts, and tries again when asked', async () => {
    const { server } = await start([post(1, { reactions: hearts(1) })], { reactors: { post_1: [reactor(1)] } });
    server.failNext(forbidden('Not for you.'), { match: READ });
    await fireEvent.press(countOf('post_1', /1 heart, see who/));
    expect(await screen.findByTestId('feed-reactors-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the hearts")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('feed-reactors-list')).toBeTruthy();
    expect(server.requests(READ)).toHaveLength(2);
  });

  it('says it could not load the hearts when the phone is offline and nothing is kept', async () => {
    const { app } = await start([post(1, { reactions: hearts(1) })], { reactors: { post_1: [reactor(1)] } });
    await app.setOnline(false);
    await fireEvent.press(countOf('post_1', /1 heart, see who/));
    expect(await screen.findByTestId('feed-reactors-offline')).toBeTruthy();
    expect(screen.queryByTestId('feed-reactors-loading')).toBeNull();
  });

  it('reads the list again each time the sheet is opened, because hearts change', async () => {
    const { server, portal } = await start([post(1, { reactions: hearts(1) })], { reactors: { post_1: [reactor(1)] } });
    await fireEvent.press(countOf('post_1', /1 heart, see who/));
    await screen.findByTestId('feed-reactor-901');
    await fireEvent.press(screen.getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByTestId('feed-reactors-list')).toBeNull());

    portal.setReactors('post_1', [reactor(1), reactor(2)]);
    await fireEvent.press(countOf('post_1', /1 heart, see who/));
    expect(await screen.findByTestId('feed-reactor-902')).toBeTruthy();
    expect(server.requests(READ)).toHaveLength(2);
  });

  it('asks about the item that was tapped, not another', async () => {
    const { server } = await start(
      [post(1, { reactions: hearts(1) }), post(2, { reactions: hearts(1) })],
      { reactors: { post_1: [reactor(1)], post_2: [reactor(2)] } },
    );
    // The second card can render a moment after the first on a busy machine.
    await screen.findByTestId('feed-card-post_2');
    await fireEvent.press(countOf('post_2', /1 heart, see who/));
    expect(await screen.findByTestId('feed-reactor-902')).toBeTruthy();
    expect(screen.queryByTestId('feed-reactor-901')).toBeNull();
    expect(server.requests(READ)[0].path).toBe('/feed/items/post_2/reactors');
  });

  it('never writes the list of people to the phone: the query is not persisted', async () => {
    const { app } = await start([post(1, { reactions: hearts(1) })], { reactors: { post_1: [reactor(1)] } });
    await fireEvent.press(countOf('post_1', /1 heart, see who/));
    await screen.findByTestId('feed-reactor-901');
    const query = app.client.getQueryCache().find({ queryKey: ['feed', 'reactors', 'post_1'] });
    expect(query?.meta?.persist).toBe(false);
  });
});

describe('on the post screen', () => {
  it('lists the people who gave a heart to the post', async () => {
    const server = createFakeServer();
    installComposePortal(server, { items: [post(12, { reactions: hearts(1) })], reactors: { post_12: [reactor(1)] } });
    await renderWithApp(<PostDetailScreen id="12" />, { session: 'employee', caps: FEED_CAPS, server, manifests });
    const card = await screen.findByTestId('feed-post-card');
    await fireEvent.press(within(card).getByLabelText(/1 heart, see who/));
    expect(await screen.findByTestId('feed-reactor-901')).toBeTruthy();
    expect(server.requests(READ)[0].path).toBe('/feed/items/post_12/reactors');
  });
});
