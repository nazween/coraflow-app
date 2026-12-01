/**
 * The Feed calls (wave A plan 3.2). Every answer goes through a zod mapper (`schemas.ts`), so a screen only ever sees the
 * shapes it declares. A heart is a write and goes through the outbox (`setReaction`).
 *
 *   GET /feed?cursor&limit=10          one page of the unified feed         {data: [item], meta: {next_cursor, has_more}}
 *   GET /feed/posts/{id}               one staff post (the push deep link)  404 when it is gone or not visible
 *   GET /feed/instagram                the strip                            [{id, permalink, image_url, caption, posted_at}]
 *   GET /feed/reactions?keys[]=        the heart counts of up to 50 keys    {"post_12": {count, reacted}}
 *   PUT /feed/items/{key}/reaction     {reacted}: the wanted state, never a toggle, so a retry is safe  {count, reacted}
 *
 * Nothing here logs a name, a text or a picture address.
 */
import { api } from '@/lib/api';
import { getOutbox } from '@/lib/outbox';

import { withPendingHearts } from './pending';
import { parseFeedItem, parseFeedItems, parseInstagramTiles, parseReactionMap } from './schemas';
import { FEED_MODULE } from './keys';
import { MAX_REACTION_KEYS } from './items';
import type { FeedItem, FeedPageMeta, InstagramTile, ReactionMap } from './types';

/** How many entries one page holds (the website's own page size). */
export const FEED_PAGE_SIZE = 10;

/** The outbox kind of a heart, declared in the manifest. */
export const REACTION_KIND = 'reaction';

/** The path of an item's heart. The key comes from the server, so it is encoded: it can never change the path. */
export function reactionPath(key: string): string {
  return `/feed/items/${encodeURIComponent(key)}/reaction`;
}

/** The body of a heart: the wanted state. */
export function reactionBody(reacted: boolean): { reacted: boolean } {
  return { reacted };
}

/** GET /feed: one page. The cursor of the first call is undefined. The hearts that are still on their way are applied. */
export async function getFeed(cursor: string | undefined, signal?: AbortSignal): Promise<{ data: FeedItem[]; meta: FeedPageMeta }> {
  const { data, meta } = await api.get<unknown, FeedPageMeta>('/feed', { query: { cursor, limit: FEED_PAGE_SIZE }, signal });
  return { data: withPendingHearts(parseFeedItems(data)), meta };
}

/** GET /feed/posts/{id}: one staff post. `id` is digits (the route checks it). */
export async function getPost(id: string, signal?: AbortSignal): Promise<FeedItem> {
  const { data } = await api.get<unknown>(`/feed/posts/${encodeURIComponent(id)}`, { signal });
  const item = parseFeedItem(data);
  if (item === null) throw new TypeError('The post answer is not a post');
  return withPendingHearts([item])[0];
}

/** GET /feed/instagram: the strip. An empty list is a normal answer. */
export async function getInstagram(signal?: AbortSignal): Promise<InstagramTile[]> {
  const { data } = await api.get<unknown>('/feed/instagram', { signal });
  return parseInstagramTiles(data);
}

/** GET /feed/reactions: the heart counts of up to 50 keys. More are cut, because the server refuses them. */
export async function getReactions(keys: readonly string[], signal?: AbortSignal): Promise<ReactionMap> {
  const asked = keys.slice(0, MAX_REACTION_KEYS);
  const { data } = await api.get<unknown>('/feed/reactions', { query: { keys: asked }, signal });
  return parseReactionMap(data);
}

/**
 * Queues the heart: PUT /feed/items/{key}/reaction {reacted} in the outbox (kind `reaction`). The outbox sends it when the
 * phone is online, with the entry's id as the Idempotency-Key, so a lost answer never repeats it. Answers the entry's id.
 * Throws when the outbox is not set up yet (before sign-in) or cannot save.
 */
export async function setReaction(key: string, reacted: boolean): Promise<string> {
  const outbox = getOutbox();
  if (!outbox) throw new Error('The outbox is not ready');
  return outbox.enqueue({ module: FEED_MODULE, kind: REACTION_KIND, method: 'PUT', path: reactionPath(key), body: reactionBody(reacted) });
}
