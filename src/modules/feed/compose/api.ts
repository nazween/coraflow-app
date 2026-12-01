/**
 * The calls of the Feed actions (wave A plan 3.2). Answers go through the zod readers in `schemas.ts`.
 *
 *   POST   /feed/posts                     multipart: body, media[] (images), youtube_url => 201 and the new entry
 *   PATCH  /feed/posts/{id}   {body}       => the entry. Queued in the outbox (kind `post_update`)
 *   DELETE /feed/posts/{id}                => 204. Queued in the outbox (kind `post_delete`)
 *   GET    /feed/items/{key}/reactors      [{person, reacted_at}]
 *   POST   /feed/translate    {text}       {translated_text, source_language, target_language}
 *
 * A new post is sent straight away, never queued: the photos are files in the cache folder, which may be gone when the
 * phone comes back online. The caller gives the one Idempotency-Key of the compose session, so a retry after a lost answer
 * cannot post twice. Edit and delete carry no files, so they wait in the outbox like a heart.
 *
 * Nothing here logs a name, a text or a picture address.
 */
import { api } from '@/lib/api';
import { appendFile, type FormFileSource } from '@/lib/files';
import { getOutbox } from '@/lib/outbox';

import { FEED_MODULE } from '../keys';
import { parseFeedItem } from '../schemas';
import type { FeedItem } from '../types';

import { parseReactors, parseTranslation, type Reactor, type Translation } from './schemas';

/** The outbox kinds of edit and delete, declared in the manifest next to `reaction`. */
export const POST_UPDATE_KIND = 'post_update';
export const POST_DELETE_KIND = 'post_delete';

/** The path of one staff post. `id` is the post's number. */
export function postPath(id: number): string {
  return `/feed/posts/${encodeURIComponent(String(id))}`;
}

export interface NewPost {
  /** The text. Left out of the form when it is blank. */
  body: string;
  /** The pasted YouTube address. Left out when blank. */
  youtube: string;
  /** The photos, already shrunk by `pickImage`. */
  photos: readonly FormFileSource[];
}

/** The multipart body of a new post: `body`, one `media[]` part per photo and `youtube_url`. */
export function buildPostForm(post: NewPost): FormData {
  const form = new FormData();
  const body = post.body.trim();
  if (body !== '') form.append('body', body);
  for (const photo of post.photos) appendFile(form, 'media[]', photo);
  const link = post.youtube.trim();
  if (link !== '') form.append('youtube_url', link);
  return form;
}

/**
 * POST /feed/posts with the compose session's key. Answers the new entry, or null when the server accepted the post but
 * its answer is not an entry the app can read (the feed shows the post at its next read).
 */
export async function createPost(form: FormData, key: string): Promise<FeedItem | null> {
  const { data } = await api.upload<unknown>('/feed/posts', form, { idempotencyKey: key });
  return parseFeedItem(data);
}

/**
 * Queues the edit: PATCH /feed/posts/{id} {body} in the outbox (kind `post_update`). Answers the entry's id. Throws when the
 * outbox is not set up yet (before sign-in) or cannot save.
 */
export async function updatePost(id: number, body: string): Promise<string> {
  const outbox = getOutbox();
  if (!outbox) throw new Error('The outbox is not ready');
  return outbox.enqueue({ module: FEED_MODULE, kind: POST_UPDATE_KIND, method: 'PATCH', path: postPath(id), body: { body } });
}

/** Queues the delete: DELETE /feed/posts/{id} in the outbox (kind `post_delete`). Answers the entry's id. Throws like `updatePost`. */
export async function deletePost(id: number): Promise<string> {
  const outbox = getOutbox();
  if (!outbox) throw new Error('The outbox is not ready');
  return outbox.enqueue({ module: FEED_MODULE, kind: POST_DELETE_KIND, method: 'DELETE', path: postPath(id) });
}

/** One answer of the reactors call: the people listed (the server lists at most 100) and how many hearts there are in all. */
export interface ReactorsPage {
  people: Reactor[];
  /** `meta.total`: every heart, also the ones past the listed 100. Null when the server sent no usable number. */
  total: number | null;
}

/** GET /feed/items/{key}/reactors: the people who gave a heart, newest first as the server sent them. The key comes from the server, so it is encoded. */
export async function getReactors(key: string, signal?: AbortSignal): Promise<ReactorsPage> {
  const { data, meta } = await api.get<unknown, { total?: unknown }>(`/feed/items/${encodeURIComponent(key)}/reactors`, { signal });
  const total = typeof meta.total === 'number' && Number.isInteger(meta.total) && meta.total >= 0 ? meta.total : null;
  return { people: parseReactors(data), total };
}

/** POST /feed/translate {text}: the English text. Null when the answer has no translation in it. */
export async function translate(text: string, signal?: AbortSignal): Promise<Translation | null> {
  const { data } = await api.post<unknown>('/feed/translate', { text }, { signal });
  return parseTranslation(data);
}
