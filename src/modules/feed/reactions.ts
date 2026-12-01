/**
 * Hearts (FEED-06): the optimistic change, the outbox write and its two answers, and the patching of the cached pages.
 *
 *   1. The heart and the count change at once, in the cached list and in the cached post. The change is also kept in
 *      `pending.ts`, so a read that was already on its way cannot paint the old numbers back.
 *   2. The write is queued (`reaction`, PUT /feed/items/{key}/reaction {reacted}). A newer tap for the same item replaces
 *      an older write that has not been tried yet: the older entry is cancelled and the new one is queued. The server takes
 *      the wanted state, never a toggle, so a retry and a lost answer are harmless.
 *   3. When the server accepted it, the count it answered with is written into the cache. When it refused for good (422, 403,
 *      404, a conflict), the numbers go back to what they were before the first unsent tap and the server's own sentence is
 *      shown; the heart counts are then asked again.
 *
 * The handler knows no screen: it uses the app's query client, bound by every Feed screen when it mounts (`bindReactionClient`,
 * from `useReactionSync` and the post screen) and by every tap. So after a restart with a heart still waiting in the outbox,
 * the accepted count is still written and a refusal still puts the heart back and asks the counts again, as soon as a Feed
 * screen has been shown. Nothing here keeps or logs a name or a text: only item keys, numbers and entry ids.
 */
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice, type ApiPage } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { REACTION_KIND, reactionPath, setReaction } from './api';
import { reactionKeysOf, withReactions } from './items';
import { FEED_DETAIL_ROOT, FEED_LIST_ROOT, FEED_MODULE, feedReactionsKey } from './keys';
import { clearWanted, overlayHeart, resetWanted, setWanted, wantedFor } from './pending';
import { parseReactionAnswer } from './schemas';
import type { FeedItem, FeedPageMeta, ReactionMap } from './types';

export const NOT_SAVED_MESSAGE = "We couldn't save that. Try again.";
export const REJECTED_FALLBACK = "That heart wasn't accepted.";

type Numbers = { count: number; reacted: boolean };
type ListData = InfiniteData<ApiPage<FeedItem[], FeedPageMeta>, string | undefined>;
type DetailData = ApiPage<FeedItem, FeedPageMeta>;

let boundClient: QueryClient | null = null;
/** Numbers the taps, so the note of a tap that is still waiting for its entry can be told from a newer tap's. */
let ticket = 0;
/** What an item showed before its first unsent tap, by outbox entry: where a refusal puts it back. */
const baselines = new Map<string, Numbers>();
/** The async part of taps runs one after the other, so a second tap always finds the first one's entry to replace. */
let tail: Promise<unknown> = Promise.resolve();

/**
 * Forgets the bound client, every saved state and every heart that was waiting to be confirmed. It runs when the person signs
 * out and at the end of a shift (the outbox drops their writes then, so nothing would ever confirm those hearts, and the next
 * person must not see them), and between two tests.
 */
export function forgetReactionState(): void {
  boundClient = null;
  baselines.clear();
  resetWanted();
  ticket = 0;
  tail = Promise.resolve();
}

registerWipeHook('feed.reactions', () => forgetReactionState());

/**
 * Gives the outbox handler the query client to write into. The Feed tab and the post screen call it when they mount, so an
 * answer to a heart that was queued before the app restarted still reaches the cache. The same client twice changes nothing.
 */
export function bindReactionClient(client: QueryClient): void {
  boundClient = client;
}

// ---------------------------------------------------------------------------------------------------------
// Walking the cache
// ---------------------------------------------------------------------------------------------------------

function isList(data: unknown): data is ListData {
  return typeof data === 'object' && data !== null && Array.isArray((data as ListData).pages);
}

function isDetail(data: unknown): data is DetailData {
  return typeof data === 'object' && data !== null && typeof (data as DetailData).data === 'object' && (data as DetailData).data !== null;
}

/**
 * Applies `change` to every cached entry (every list page and every cached post). `change` answers the same object when it
 * has nothing to change. A query is written only when something in it changed, and keeps its age, so a heart does not make
 * the list look freshly fetched.
 */
export function patchCachedItems(client: QueryClient, change: (item: FeedItem) => FeedItem): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...FEED_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isList(data)) continue;
    let touched = false;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data)) return page;
      let moved = false;
      const rows = page.data.map((item) => {
        const next = change(item);
        if (next !== item) moved = true;
        return next;
      });
      if (!moved) return page;
      touched = true;
      return { ...page, data: rows };
    });
    if (touched) client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }
  for (const query of client.getQueryCache().findAll({ queryKey: [...FEED_DETAIL_ROOT] })) {
    const data = query.state.data;
    if (!isDetail(data)) continue;
    const next = change(data.data);
    if (next !== data.data) client.setQueryData(query.queryKey, { ...data, data: next }, { updatedAt: query.state.dataUpdatedAt });
  }
}

/** Sets the numbers of one item in every cached copy. */
export function setCachedReactions(client: QueryClient, key: string, next: Numbers): void {
  patchCachedItems(client, (item) => (item.key === key ? withReactions(item, next) : item));
}

/** What the cache shows for an item right now, from the first copy found; undefined when it is not cached. */
function cachedNumbers(client: QueryClient, key: string): Numbers | undefined {
  for (const query of client.getQueryCache().findAll({ queryKey: [...FEED_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isList(data)) continue;
    for (const page of data.pages) {
      const found = page && Array.isArray(page.data) ? page.data.find((item) => item.key === key) : undefined;
      if (found) return { count: found.reactions.count, reacted: found.reactions.reacted };
    }
  }
  for (const query of client.getQueryCache().findAll({ queryKey: [...FEED_DETAIL_ROOT] })) {
    const data = query.state.data;
    if (isDetail(data) && data.data.key === key) return { count: data.data.reactions.count, reacted: data.data.reactions.reacted };
  }
  return undefined;
}

/**
 * What an item shows now. A card is drawn a moment after the cache changes, so the item a tap was made on can be one tap behind
 * (two quick taps): the cache, which is changed at once, is the truth, and the item the card was drawn from is the fallback.
 */
export function latestNumbers(client: QueryClient, item: FeedItem): Numbers {
  return cachedNumbers(client, item.key) ?? { count: item.reactions.count, reacted: item.reactions.reacted };
}

/** The keys the heart-count call asks for: the loaded entries that show a heart, at most 50. Read when the call runs. */
export function loadedReactionKeys(client: QueryClient): string[] {
  const items: FeedItem[] = [];
  for (const query of client.getQueryCache().findAll({ queryKey: [...FEED_LIST_ROOT] })) {
    const data = query.state.data;
    if (!isList(data)) continue;
    for (const page of data.pages) if (page && Array.isArray(page.data)) items.push(...page.data);
  }
  return reactionKeysOf(items);
}

/**
 * Writes the heart counts the server answered into the cached list and posts. A heart that is still on its way is applied on
 * top of the server's numbers (the server has not seen it yet), so a count that comes in the middle of a tap does not undo it.
 */
export function applyReactionMap(client: QueryClient, map: ReactionMap): void {
  patchCachedItems(client, (item) => {
    const answer = map[item.key];
    return answer === undefined ? item : withReactions(item, overlayHeart(item.key, answer));
  });
}

// ---------------------------------------------------------------------------------------------------------
// The tap
// ---------------------------------------------------------------------------------------------------------

export interface ReactionRequest {
  /** The screen's query client. It is kept for the outbox handler. */
  client: QueryClient;
  /** The entry the tap was made on. Its key says which heart; its numbers are only the fallback when the cache does not hold it. */
  item: FeedItem;
  /** The wanted state: true to give a heart, false to take it back. */
  reacted: boolean;
}

/** The count after the tap: one more for a heart given, one less for a heart taken back, never below 0. */
export function nextNumbers(current: Numbers, reacted: boolean): Numbers {
  if (current.reacted === reacted) return current;
  return { reacted, count: Math.max(0, current.count + (reacted ? 1 : -1)) };
}

/** A tap on the heart: gives one when there is none, takes it back when there is. See `requestReaction`. */
export function toggleReaction(client: QueryClient, item: FeedItem): Promise<string | null> {
  return requestReaction({ client, item, reacted: !latestNumbers(client, item).reacted });
}

/**
 * Gives or takes back a heart. The heart changes on screen before this returns; the write follows through the outbox.
 * Answers the outbox entry's id, or null when nothing could be saved (the heart is put back and a toast says so). Never rejects.
 */
export function requestReaction({ client, item, reacted }: ReactionRequest): Promise<string | null> {
  boundClient = client;
  const key = item.key;
  const before = latestNumbers(client, item);
  const next = nextNumbers(before, reacted);

  // At once: the heart and the count, and the note that a write is on its way (its entry id follows once it exists).
  const mine = `pending:${(ticket += 1)}`;
  setWanted(key, mine, reacted);
  setCachedReactions(client, key, next);
  void client.cancelQueries({ queryKey: [...feedReactionsKey()] });

  const run = async (): Promise<string | null> => {
    const outbox = getOutbox();
    if (!outbox) return fail(client, key, before, mine);
    let baseline = before;
    try {
      // A heart that was tapped before and has not been tried yet is replaced by this one.
      const older = await outbox.list({ module: FEED_MODULE, kind: REACTION_KIND, states: ['pending'] });
      for (const entry of older) {
        if (entry.path !== reactionPath(key)) continue;
        const kept = baselines.get(entry.id);
        if (await outbox.cancel(entry.id)) {
          baselines.delete(entry.id);
          if (kept) baseline = kept;
        }
      }
      const entryId = await setReaction(key, reacted);
      baselines.set(entryId, baseline);
      // A newer tap may have replaced the note while this entry was being saved: then the note stays the newer tap's.
      if (wantedFor(key)?.entryId === mine) setWanted(key, entryId, reacted);
      return entryId;
    } catch {
      return fail(client, key, baseline, mine);
    }
  };
  const result = tail.then(run, run);
  tail = result;
  return result;
}

/** The tap could not be saved: the numbers go back, the note is dropped, a toast says so. */
function fail(client: QueryClient, key: string, back: Numbers, entryId: string): null {
  clearWanted(key, entryId);
  setCachedReactions(client, key, back);
  toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// The outbox handler
// ---------------------------------------------------------------------------------------------------------

/** The item key of an entry, from its path (`/feed/items/<key>/reaction`). */
function keyOf(entry: OutboxEntry): string | null {
  const match = /^\/feed\/items\/([^/]+)\/reaction$/.exec(entry.path);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** The manifest's handler for the kind `reaction`: the server accepted the heart, or refused it for good. */
export const reactionHandler: OutboxHandler = {
  onDone(entry: OutboxEntry, data: unknown) {
    const key = keyOf(entry);
    baselines.delete(entry.id);
    if (key === null) return;
    const cleared = clearWanted(key, entry.id);
    const answer = parseReactionAnswer(data);
    // A newer tap for the same item is still on its way: its numbers stay; its own answer comes later.
    if (boundClient && answer && (cleared || wantedFor(key) === undefined)) setCachedReactions(boundClient, key, answer);
  },

  onRejected(entry: OutboxEntry, error: OutboxError) {
    const key = keyOf(entry);
    const baseline = baselines.get(entry.id);
    baselines.delete(entry.id);
    if (key !== null) {
      const latest = clearWanted(key, entry.id);
      if (boundClient) {
        // Only the newest tap puts the numbers back; an older one that died changes nothing the newer tap still wants.
        if (latest && baseline) setCachedReactions(boundClient, key, baseline);
        void invalidateForNotice(boundClient, [[...feedReactionsKey()]]);
      }
    }
    toast({ message: error.message?.trim() || REJECTED_FALLBACK, tone: 'danger' });
  },
};
