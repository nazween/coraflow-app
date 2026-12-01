/**
 * The hearts this phone has given or taken back and the server has not confirmed yet (one entry of the outbox each).
 *
 * A read that was already on its way when the person tapped, or one that comes while the phone is offline and the write
 * waits in the outbox, carries the server's old numbers. Every answer the Feed reads (the list, a post, the heart counts)
 * goes through `overlayHeart`, so a heart that is still on its way is not painted back to what it was. The map holds the
 * newest wanted state per item; it is cleared when the outbox says the write was accepted or refused.
 */
import type { FeedItem } from './types';

interface Wanted {
  /** The outbox entry that carries the write. Empty for the moment between the tap and the entry's creation. */
  entryId: string;
  reacted: boolean;
}

const wanted = new Map<string, Wanted>();

/** Records the heart the person wants for an item. A newer tap replaces an older one. */
export function setWanted(key: string, entryId: string, reacted: boolean): void {
  wanted.set(key, { entryId, reacted });
}

export function wantedFor(key: string): Wanted | undefined {
  return wanted.get(key);
}

/** Forgets the wanted state, but only when `entryId` is the entry that set it: a newer tap's state stays. Answers whether it was cleared. */
export function clearWanted(key: string, entryId: string): boolean {
  if (wanted.get(key)?.entryId !== entryId) return false;
  wanted.delete(key);
  return true;
}

/** Forgets everything. Tests call it between cases; sign-out clears it through the outbox's own rules. */
export function resetWanted(): void {
  wanted.clear();
}

/** The numbers an item should show: the server's, with a heart that is still on its way applied on top. */
export function overlayHeart(key: string, reactions: { count: number; reacted: boolean }): { count: number; reacted: boolean } {
  const want = wanted.get(key);
  if (!want || want.reacted === reactions.reacted) return reactions;
  return { reacted: want.reacted, count: Math.max(0, reactions.count + (want.reacted ? 1 : -1)) };
}

/** The entries with the hearts that are still on their way applied. The same objects when nothing is pending. */
export function withPendingHearts(items: FeedItem[]): FeedItem[] {
  if (wanted.size === 0) return items;
  return items.map((item) => {
    const next = overlayHeart(item.key, item.reactions);
    return next === item.reactions ? item : { ...item, reactions: { ...item.reactions, ...next } };
  });
}
