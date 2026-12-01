import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp, type FakeServer, type ScreenHarness } from '@/testing';

import manifest from '../../module';
import { resetWanted } from '../../pending';
import { forgetReactionState } from '../../reactions';
import { FeedScreen } from '../../screens/FeedScreen';
import { PostDetailScreen } from '../../screens/PostDetailScreen';
import { FEED_CAPS, post, review } from '../../testing/fixtures';
import type { FeedItem } from '../../types';
import { clearDraft } from '../draft';
import { forgetComposeState } from '../outbox';
import { installComposePortal, type ComposePortal } from '../testing';
import { TRANSLATION_UNAVAILABLE, forgetTranslations } from '../translations';

// The machine that runs the suite is often busy: a screen gets a few seconds, not one, to show what a test waits for.
configure({ asyncUtilTimeout: 4000 });

const manifests = [manifest, fakeManifest('trip')];
const WRITE = 'POST /feed/translate';
/** Made-up sentences in Thaana and Bengali script: not Latin, so "Translate" is offered. */
const THAANA = 'ޓެސްޓް ޕޯސްޓެއް ހުރިހާ މީހުންނަށް';
const BENGALI = 'সবাইকে আজকের টেস্ট পোস্টের জন্য ধন্যবাদ';
const ENGLISH = 'A plain English post with nothing to translate.';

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

async function start(items: FeedItem[], translate?: (text: string) => string | null, tab: 'staff' | 'reviews' = 'staff'): Promise<Started> {
  const server = createFakeServer();
  const portal = installComposePortal(server, { items, translate });
  const app = await renderWithApp(<FeedScreen />, { session: 'employee', caps: FEED_CAPS, server, manifests });
  // A guest review is on the Reviews tab.
  if (tab === 'reviews') await fireEvent.press(await screen.findByTestId('feed-tab-reviews'));
  await screen.findByTestId(`feed-card-${items[0].key}`);
  return { app, server, portal };
}

const linkOf = (key: string) => within(screen.getByTestId(`feed-card-${key}`)).queryByRole('button', { name: /^(Translate|Show original)$/ });
const press = (key: string, name: 'Translate' | 'Show original') =>
  fireEvent.press(within(screen.getByTestId(`feed-card-${key}`)).getByRole('button', { name }));

describe('when the link is offered', () => {
  it('is under the text of a post in a script that is not Latin, and under no other', async () => {
    await start([post(1, { text: THAANA }), post(2, { text: BENGALI }), post(3, { text: ENGLISH }), post(4, { text: 'Café ünïcode façade' })]);
    expect(linkOf('post_1')).toBeTruthy();
    expect(linkOf('post_2')).toBeTruthy();
    expect(linkOf('post_3')).toBeNull();
    expect(linkOf('post_4')).toBeNull();
  });

  it('is under a guest review that is not in Latin script too', async () => {
    await start([review(1, 'tripadvisor', { text: BENGALI })], undefined, 'reviews');
    expect(linkOf('ta_1')).toBeTruthy();
  });

  it('is not shown for a post with no text', async () => {
    await start([post(1, { text: null, media: { type: 'image', url: 'https://example.test/a.jpg', images: ['https://example.test/a.jpg'] } })]);
    expect(linkOf('post_1')).toBeNull();
  });

  it('makes no request until the link is pressed', async () => {
    const { server } = await start([post(1, { text: THAANA })]);
    expect(server.requests(WRITE)).toHaveLength(0);
  });
});

describe('translating', () => {
  it('shows the translation under the original, with "Show original", and keeps the original text', async () => {
    const { server } = await start([post(1, { text: THAANA })], (text) => `English of ${text.length} letters`);
    await press('post_1', 'Translate');

    expect(await screen.findByText(`English of ${THAANA.length} letters`)).toBeTruthy();
    expect(screen.getByText('Translated to English')).toBeTruthy();
    // The original is still there, above the translation.
    expect(screen.getByText(THAANA)).toBeTruthy();
    expect(linkOf('post_1')?.props.accessibilityLabel).toBe('Show original');
    expect(server.requests(WRITE)).toHaveLength(1);
    expect(server.requests(WRITE)[0].body).toEqual({ text: THAANA });
  });

  it('shows "Translating" while the server works, and the link comes back after', async () => {
    const { portal } = await start([post(1, { text: THAANA })]);
    const release = portal.hold('translate');
    await press('post_1', 'Translate');
    expect(await screen.findByLabelText('Translating')).toBeTruthy();
    expect(linkOf('post_1')).toBeNull();
    release();
    expect(await screen.findByText(`Translated: ${THAANA}`)).toBeTruthy();
    expect(screen.queryByLabelText('Translating')).toBeNull();
  });

  it('"Show original" hides the translation and "Translate" shows it again without asking the server again', async () => {
    const { server } = await start([post(1, { text: THAANA })]);
    await press('post_1', 'Translate');
    await screen.findByText(`Translated: ${THAANA}`);

    await press('post_1', 'Show original');
    await waitFor(() => expect(screen.queryByText(`Translated: ${THAANA}`)).toBeNull());
    expect(screen.getByText(THAANA)).toBeTruthy();
    expect(linkOf('post_1')?.props.accessibilityLabel).toBe('Translate');

    await press('post_1', 'Translate');
    expect(await screen.findByText(`Translated: ${THAANA}`)).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(1);
  });

  it('keeps one translation per post: another post asks for its own', async () => {
    const { server } = await start([post(1, { text: THAANA }), post(2, { text: BENGALI })]);
    await press('post_1', 'Translate');
    await screen.findByText(`Translated: ${THAANA}`);
    expect(screen.queryByText(`Translated: ${BENGALI}`)).toBeNull();
    expect(linkOf('post_2')?.props.accessibilityLabel).toBe('Translate');

    await press('post_2', 'Translate');
    expect(await screen.findByText(`Translated: ${BENGALI}`)).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(2);
    expect(server.requests(WRITE).map((request) => (request.body as { text: string }).text)).toEqual([THAANA, BENGALI]);
  });

  it('shows the translation again after the list is drawn again (it is kept in memory by the post)', async () => {
    const { app, server } = await start([post(1, { text: THAANA }), post(2)]);
    await press('post_1', 'Translate');
    await screen.findByText(`Translated: ${THAANA}`);

    // A refreshed list gives the card new data; the translation of the same text is still there.
    await app.client.invalidateQueries({ queryKey: ['feed', 'list'] });
    await waitFor(() => expect(server.requests('GET /feed').length).toBeGreaterThan(1));
    expect(await screen.findByText(`Translated: ${THAANA}`)).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(1);
  });
});

describe('when it does not work', () => {
  it('says "Translation is not available right now." when the server cannot translate, and leaves the link to try again', async () => {
    let fail = true;
    const { server } = await start([post(1, { text: THAANA })], (text) => (fail ? null : `Translated: ${text}`));
    await press('post_1', 'Translate');
    expect(await screen.findByText(TRANSLATION_UNAVAILABLE)).toBeTruthy();
    expect(TRANSLATION_UNAVAILABLE).toBe('Translation is not available right now.');
    expect(screen.queryByText('Translated to English')).toBeNull();
    // The post's own text is untouched, and the link is still there.
    expect(screen.getByText(THAANA)).toBeTruthy();
    expect(linkOf('post_1')?.props.accessibilityLabel).toBe('Translate');

    fail = false;
    await press('post_1', 'Translate');
    expect(await screen.findByText(`Translated: ${THAANA}`)).toBeTruthy();
    expect(screen.queryByText(TRANSLATION_UNAVAILABLE)).toBeNull();
    expect(server.requests(WRITE)).toHaveLength(2);
  });

  it('is not available when the answer has no text in it', async () => {
    await start([post(1, { text: THAANA })], () => '   ');
    await press('post_1', 'Translate');
    expect(await screen.findByText(TRANSLATION_UNAVAILABLE)).toBeTruthy();
  });

  it('says "Needs a connection" and sends nothing when the phone is offline', async () => {
    const { app, server } = await start([post(1, { text: THAANA })]);
    await app.setOnline(false);
    await press('post_1', 'Translate');
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests(WRITE)).toHaveLength(0);
    expect(screen.queryByText(TRANSLATION_UNAVAILABLE)).toBeNull();
    expect(linkOf('post_1')?.props.accessibilityLabel).toBe('Translate');
  });

  it('still shows a translation the phone already holds when the phone is offline', async () => {
    const { app, server } = await start([post(1, { text: THAANA })]);
    await press('post_1', 'Translate');
    await screen.findByText(`Translated: ${THAANA}`);
    await press('post_1', 'Show original');
    await waitFor(() => expect(screen.queryByText(`Translated: ${THAANA}`)).toBeNull());

    await app.setOnline(false);
    await press('post_1', 'Translate');
    expect(await screen.findByText(`Translated: ${THAANA}`)).toBeTruthy();
    expect(screen.queryByText('Needs a connection')).toBeNull();
    expect(server.requests(WRITE)).toHaveLength(1);
  });
});

describe('on the post screen', () => {
  it('translates the whole text of the post', async () => {
    const server = createFakeServer();
    installComposePortal(server, { items: [post(12, { text: BENGALI })] });
    await renderWithApp(<PostDetailScreen id="12" />, { session: 'employee', caps: FEED_CAPS, server, manifests });
    const card = await screen.findByTestId('feed-post-card');
    await fireEvent.press(within(card).getByRole('button', { name: 'Translate' }));
    expect(await screen.findByText(`Translated: ${BENGALI}`)).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Show original' })).toBeTruthy();
  });
});
