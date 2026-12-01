/**
 * Test helpers of the Feed actions: the fake server's write routes (`POST /feed/posts`, `PATCH` and `DELETE /feed/posts/:id`,
 * the reactors, translate) on top of the Feed's own read routes. Made-up people only. Tests only; the app never imports this file.
 */
import type { QueryClient } from '@tanstack/react-query';

import { busy, created, noContent, notFound, ok, validationFailed, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

import { installFeedRoutes, post, type FeedPortal } from '../testing/fixtures';
import type { FeedItem } from '../types';

/** A reactor as the server sends it. */
export interface RawReactor {
  person: { id: number; staff_id: string; name: string; avatar_url: string | null; department: string | null };
  reacted_at: string;
}

export function reactor(n: number, overrides: Partial<RawReactor['person']> = {}, reactedAt = '2026-11-22T08:10:00+05:00'): RawReactor {
  const digits = String(n).padStart(2, '0');
  return {
    person: { id: 900 + n, staff_id: `TEST09${digits}`, name: `Test Person ${digits}`, avatar_url: null, department: `Test Department ${digits}`, ...overrides },
    reacted_at: reactedAt,
  };
}

export interface ComposePortalOptions {
  /** The whole feed, newest first. */
  items?: readonly FeedItem[];
  /** The people who gave a heart, by item key. */
  reactors?: Record<string, RawReactor[]>;
  /** The translation of a text; null makes the call fail with 503. Default: "Translated: <text>". */
  translate?: (text: string) => string | null;
}

export interface ComposePortal extends FeedPortal {
  /** The feed as the server holds it, newest first. */
  readonly feed: () => FeedItem[];
  /** The last picture count and field values the server saw in a `POST /feed/posts`. */
  readonly created: { body: string | null; youtube: string | null; photos: number }[];
  /** Makes the next edit of any post answer this refusal. */
  refuseEdits(reply: FakeReply): void;
  /** Makes the next delete of any post answer this refusal. */
  refuseDeletes(reply: FakeReply): void;
  /** Sets the people who gave a heart to an item. */
  setReactors(key: string, rows: RawReactor[]): void;
  /** Keeps the answers of one route waiting (so a test can look at the loading state); the returned function lets them go. */
  hold(route: 'reactors' | 'translate' | 'posts'): () => void;
}

type Part = { fieldName: string; string?: string; uri?: string };

/**
 * The parts of a multipart body, in order. React Native's own FormData lists them with `getParts()`; the one the test
 * runtime provides is the standard one, whose `entries()` gives a string for a text field and something else for a file
 * (a file part counts by its field name, which is all these tests read).
 */
function partsOf(form: FormData | null): Part[] {
  if (form === null) return [];
  const native = (form as unknown as { getParts?: () => Part[] }).getParts?.();
  if (native !== undefined) return native;
  const standard = form as unknown as { entries?: () => Iterable<[string, unknown]> };
  return [...(standard.entries?.() ?? [])].map(([fieldName, value]) =>
    typeof value === 'string' ? { fieldName, string: value } : { fieldName, uri: 'file' },
  );
}

/** The 11-character id in a YouTube address (the real rule is the server's; the tests only use the ordinary addresses). */
function youtubeId(url: string): string | null {
  return /(?:v=|youtu\.be\/|embed\/|shorts\/)([A-Za-z0-9_-]{11})/.exec(url)?.[1] ?? null;
}

/** Installs the read routes of the Feed and the write routes of its actions on a fake server. */
export function installComposePortal(server: FakeServer, options: ComposePortalOptions = {}): ComposePortal {
  let items = [...(options.items ?? [])];
  const portal = installFeedRoutes(server, { items });
  const reactors: Record<string, RawReactor[]> = { ...(options.reactors ?? {}) };
  const log: ComposePortal['created'] = [];
  const gates: Record<'reactors' | 'translate' | 'posts', Promise<void>> = {
    reactors: Promise.resolve(),
    translate: Promise.resolve(),
    posts: Promise.resolve(),
  };
  let nextId = 500;
  let editRefusal: FakeReply | null = null;
  let deleteRefusal: FakeReply | null = null;

  const publish = () => portal.setItems(items);

  server.post(
    '/feed/posts',
    async (request: FakeRequest) => {
      await gates.posts;
      const parts = partsOf(request.form);
      const body = parts.find((part) => part.fieldName === 'body')?.string ?? null;
      const link = parts.find((part) => part.fieldName === 'youtube_url')?.string ?? null;
      const photos = parts.filter((part) => part.fieldName === 'media[]').length;
      if (body === null && link === null && photos === 0) return validationFailed({ body: ['The body field is required when there is no photo or link.'] });
      if (link !== null && youtubeId(link) === null) return validationFailed({ youtube_url: ['The YouTube link is not valid.'] });
      log.push({ body, youtube: link, photos });
      nextId += 1;
      const id = nextId;
      const item = post(id % 100, {
        key: `post_${id}`,
        post_id: id,
        text: body,
        author: { name: 'Test Poster 01', avatar_url: null, staff_id: 'TEST0001' },
        media:
          link !== null
            ? { type: 'youtube', url: youtubeId(link), images: [] }
            : photos > 0
              ? { type: 'image', url: 'https://example.test/new.jpg', images: Array.from({ length: photos }, (_, n) => `https://example.test/new-${n}.jpg`) }
              : { type: null, url: null, images: [] },
        can: { edit: true, delete: true },
      });
      items = [item, ...items];
      publish();
      return created(item);
    },
    { idempotency: 'required' },
  );

  server.patch(
    '/feed/posts/:id',
    (request: FakeRequest) => {
      if (editRefusal !== null) {
        const refusal = editRefusal;
        editRefusal = null;
        return refusal;
      }
      const found = items.find((item) => item.post_id === Number(request.params.id));
      if (!found) return notFound();
      const next = { ...found, text: (request.body as { body: string }).body };
      items = items.map((item) => (item === found ? next : item));
      publish();
      return ok(next);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/feed/posts/:id',
    (request: FakeRequest) => {
      if (deleteRefusal !== null) {
        const refusal = deleteRefusal;
        deleteRefusal = null;
        return refusal;
      }
      const found = items.find((item) => item.post_id === Number(request.params.id));
      if (!found) return notFound();
      items = items.filter((item) => item !== found);
      publish();
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.get('/feed/items/:key/reactors', async (request: FakeRequest) => {
    await gates.reactors;
    // The server lists at most 100 people and counts every heart in meta.total.
    const rows = reactors[request.params.key] ?? [];
    return ok(rows.slice(0, 100), { total: rows.length });
  });

  server.post('/feed/translate', async (request: FakeRequest) => {
    await gates.translate;
    const text = (request.body as { text?: string } | null)?.text ?? '';
    const translated = options.translate ? options.translate(text) : `Translated: ${text}`;
    if (translated === null) return busy();
    return ok({ translated_text: translated, source_language: 'auto', target_language: 'en' });
  });

  return {
    ...portal,
    feed: () => items,
    created: log,
    refuseEdits: (refusal) => {
      editRefusal = refusal;
    },
    refuseDeletes: (refusal) => {
      deleteRefusal = refusal;
    },
    setReactors: (key, rows) => {
      reactors[key] = rows;
    },
    hold: (route) => {
      let release: () => void = () => undefined;
      gates[route] = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

/**
 * The keys of the entries in the cached list, in order, across every page. The cache is the order the screen shows: the
 * list view keeps one cell per key, so the order of the rendered tree is not the order of the cards on screen.
 */
export function cachedFeedKeys(client: QueryClient): string[] {
  const keys: string[] = [];
  for (const query of client.getQueryCache().findAll({ queryKey: ['feed', 'list'] })) {
    const data = query.state.data as { pages?: { data?: FeedItem[] }[] } | undefined;
    for (const page of data?.pages ?? []) for (const item of page.data ?? []) keys.push(item.key);
  }
  return keys;
}
