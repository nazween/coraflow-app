/**
 * Edit and delete of a staff post (FEED-04, FEED-05): the optimistic change, the outbox write and its two answers.
 *
 *   1. The change shows at once, in every cached list page and in the cached post: an edit puts the new text in the card, a
 *      delete takes the card out of the list. What was there before is kept (the old text; where the card sat).
 *   2. The write is queued (`post_update`: PATCH /feed/posts/{id}; `post_delete`: DELETE /feed/posts/{id}). The outbox sends it
 *      when the phone is online, with the entry's id as the Idempotency-Key, so a lost answer never repeats it.
 *   3. When the server accepted it, an edit writes the server's own copy of the entry into the cache. When it refused for good
 *      (422, 403, 404, a conflict such as `managed_elsewhere`), an edit puts the old text back and a delete puts the card back
 *      where it was, the server's own sentence is shown, and the list and the post are read again, so the screen ends up with
 *      what the server holds whatever happened in between.
 *
 * Until the server has answered, a read of the list that was already on its way (or one that comes while the phone is offline
 * and the write waits) would paint the old text, or the deleted card, back. A small watcher on the query cache lays the wanted
 * state over every list or post answer that arrives, the way `pending.ts` does for hearts.
 *
 * The handlers know no screen: they write into the query client that the Feed screens bind when they mount (`bindComposeClient`)
 * and that every action binds. After a restart with a write still in the outbox, an answer reaches the cache only once a Feed
 * screen has been shown; the toast on a refusal always shows, and the list is read again when the tab is next focused and stale.
 * Nothing here keeps or logs a name or a text beyond the cache's own copy.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry, OutboxError, OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { HOME_SUMMARY_ROOT, feedKeys } from '../keys';
import { withPendingHearts } from '../pending';
import { parseFeedItem } from '../schemas';
import type { FeedItem } from '../types';

import { deletePost, updatePost } from './api';
import { cachedPostText, dropPostRows, removePostRows, replaceEntry, restoreRows, setPostText, type RemovedRow } from './cache';

export const NOT_SAVED_MESSAGE = "We couldn't save that. Try again.";
export const EDIT_REJECTED_FALLBACK = "That change wasn't saved.";
export const DELETE_REJECTED_FALLBACK = "That post wasn't deleted.";
export const ALREADY_GONE_MESSAGE = 'That post was already removed.';

interface PendingEdit {
  /** The outbox entry that carries the newest edit. `pending:<n>` for the moment between the tap and the entry's creation. */
  entryId: string;
  /** What the card shows now. */
  text: string;
  /** What it showed before the first edit that has not been answered: where a refusal puts it back. */
  baseline: string | null;
}

interface PendingDelete {
  entryId: string;
  removed: RemovedRow[];
}

/** The edits and deletes that were made on this phone and not answered yet, by post id. */
const edits = new Map<number, PendingEdit>();
const deletes = new Map<number, PendingDelete>();

let boundClient: QueryClient | null = null;
let unwatch: (() => void) | null = null;
/** Numbers the actions, so a note of an action whose entry is still being saved can be told from a newer action's. */
let ticket = 0;

// ---------------------------------------------------------------------------------------------------------
// The client and the watcher
// ---------------------------------------------------------------------------------------------------------

/** Lays the wanted state of every unanswered edit and delete over the cached list and posts. Writes only what differs, so it can run again at once. */
function layOver(client: QueryClient): void {
  for (const postId of deletes.keys()) dropPostRows(client, postId);
  for (const [postId, edit] of edits) setPostText(client, postId, edit.text);
}

function isFeedRead(queryKey: readonly unknown[]): boolean {
  return queryKey[0] === 'feed' && (queryKey[1] === 'list' || queryKey[1] === 'detail');
}

/**
 * Gives the outbox handlers the query client to write into, and starts the watcher that keeps an unanswered edit or delete
 * on top of the answers the Feed reads in the meantime. The Feed screens and every action call it. The same client twice
 * changes nothing; another client replaces the first.
 */
export function bindComposeClient(client: QueryClient): void {
  if (boundClient === client && unwatch !== null) return;
  unwatch?.();
  boundClient = client;
  unwatch = client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return;
    if (edits.size === 0 && deletes.size === 0) return;
    if (!isFeedRead(event.query.queryKey)) return;
    layOver(client);
  });
}

/**
 * Forgets the bound client, the watcher and every note of an unanswered edit or delete. It runs when the person signs out and
 * at the end of a shift (the outbox drops their writes then, so nothing would ever answer those notes, and the next person must
 * not see them), and between two tests.
 */
export function forgetComposeState(): void {
  unwatch?.();
  unwatch = null;
  boundClient = null;
  edits.clear();
  deletes.clear();
  ticket = 0;
}

registerWipeHook('feed.compose', () => forgetComposeState());

// ---------------------------------------------------------------------------------------------------------
// Edit
// ---------------------------------------------------------------------------------------------------------

/**
 * Edit: the new text shows in the card before this returns, and the write follows through the outbox. Answers the outbox
 * entry's id, or null when nothing could be saved (the old text is put back and a toast says so). Never rejects.
 */
export async function requestPostEdit(client: QueryClient, item: FeedItem, text: string): Promise<string | null> {
  const postId = item.post_id;
  if (postId === null) return null;
  bindComposeClient(client);

  const shown = cachedPostText(client, postId);
  const before = shown === undefined ? item.text : shown;
  const mine = `pending:${(ticket += 1)}`;
  // A second edit before the first has been answered keeps the first one's baseline: the text from before either.
  const baseline = edits.has(postId) ? (edits.get(postId)?.baseline ?? null) : before;
  edits.set(postId, { entryId: mine, text, baseline });
  setPostText(client, postId, text);

  try {
    const entryId = await updatePost(postId, text);
    // A newer edit may have replaced the note while this entry was being saved: then the note stays the newer edit's.
    const current = edits.get(postId);
    if (current?.entryId === mine) edits.set(postId, { ...current, entryId });
    return entryId;
  } catch {
    const current = edits.get(postId);
    if (current?.entryId === mine) {
      edits.delete(postId);
      setPostText(client, postId, baseline);
    }
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** The post id of an entry, from its path (`/feed/posts/<id>`). */
function postIdOf(entry: OutboxEntry): number | null {
  const match = /^\/feed\/posts\/(\d{1,12})$/.exec(entry.path);
  return match ? Number(match[1]) : null;
}

function sentOf(entry: OutboxEntry): string | null {
  const body = entry.body as { body?: unknown } | null;
  return typeof body?.body === 'string' ? body.body : null;
}

/** The manifest's handler for the kind `post_update`. */
export const postUpdateHandler: OutboxHandler = {
  onDone(entry: OutboxEntry, data: unknown) {
    const postId = postIdOf(entry);
    if (postId === null) return;
    const current = edits.get(postId);
    // An older edit that was answered while a newer one is still on its way changes nothing: the newer one's answer follows.
    if (current !== undefined && current.entryId !== entry.id) return;
    edits.delete(postId);
    if (!boundClient) return;
    const item = parseFeedItem(data);
    if (item !== null && item.key === `post_${postId}`) replaceEntry(boundClient, withPendingHearts([item])[0]);
    else setPostText(boundClient, postId, sentOf(entry));
  },

  onRejected(entry: OutboxEntry, error: OutboxError) {
    const postId = postIdOf(entry);
    if (postId !== null) {
      const current = edits.get(postId);
      const newest = current === undefined || current.entryId === entry.id;
      if (current !== undefined && newest) edits.delete(postId);
      if (boundClient) {
        // Only the newest edit puts the text back; an older one that was refused changes nothing the newer edit still wants.
        if (current !== undefined && newest) setPostText(boundClient, postId, current.baseline);
        void invalidateForNotice(boundClient, [feedKeys.list(), feedKeys.detail(postId)]);
      }
    }
    toast({ message: error.message?.trim() || EDIT_REJECTED_FALLBACK, tone: 'danger' });
  },
};

// ---------------------------------------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------------------------------------

/**
 * Delete: the card leaves the list before this returns, and the write follows through the outbox. Answers the outbox entry's
 * id, or null when nothing could be saved (the card is put back and a toast says so) or when this post is already being
 * deleted. Never rejects.
 */
export async function requestPostDelete(client: QueryClient, item: FeedItem): Promise<string | null> {
  const postId = item.post_id;
  if (postId === null || deletes.has(postId)) return null;
  bindComposeClient(client);

  const mine = `pending:${(ticket += 1)}`;
  const removed = removePostRows(client, postId);
  deletes.set(postId, { entryId: mine, removed });
  // An edit of this post that is still on its way no longer matters to what the screen shows.
  edits.delete(postId);

  try {
    const entryId = await deletePost(postId);
    const current = deletes.get(postId);
    if (current?.entryId === mine) deletes.set(postId, { ...current, entryId });
    return entryId;
  } catch {
    if (deletes.get(postId)?.entryId === mine) deletes.delete(postId);
    restoreRows(client, removed);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** The manifest's handler for the kind `post_delete`. */
export const postDeleteHandler: OutboxHandler = {
  onDone(entry: OutboxEntry) {
    const postId = postIdOf(entry);
    if (postId === null) return;
    if (deletes.get(postId)?.entryId === entry.id) deletes.delete(postId);
    // The post is gone for everyone: Home's "From the feed" may have shown it.
    if (boundClient) void invalidateForNotice(boundClient, [[...HOME_SUMMARY_ROOT]]);
  },

  onRejected(entry: OutboxEntry, error: OutboxError) {
    const postId = postIdOf(entry);
    // The post is not there any more (404): it stays out of the list. Every other refusal (403, 409 `managed_elsewhere`, ...)
    // means the post is still there, so the card comes back and the server's sentence says why.
    const gone = error.status === 404;
    if (postId !== null) {
      const pending = deletes.get(postId);
      const mine = pending !== undefined && pending.entryId === entry.id;
      if (mine) deletes.delete(postId);
      if (boundClient) {
        if (mine && !gone) restoreRows(boundClient, pending.removed);
        void invalidateForNotice(boundClient, [feedKeys.list(), feedKeys.detail(postId)]);
      }
    }
    const sentence = error.message?.trim();
    toast({ message: gone ? sentence || ALREADY_GONE_MESSAGE : sentence || DELETE_REJECTED_FALLBACK, tone: 'danger' });
  },
};
