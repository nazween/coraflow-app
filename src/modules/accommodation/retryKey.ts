import { useState } from 'react';

import { isApiError, newIdempotencyKey } from '@/lib/api';

/**
 * True when the server gave a final answer to a write: a 4xx it stores against the key and would replay for the same key and
 * the same request for 7 days (plan section 5.5), for example a 422 "room full". Sending the same key again would only bring
 * that refusal back, so the key is forgotten. Not final: no answer (network, timeout, status 0), an answer the app could not
 * read, 408, 429, every 5xx and a 409 `idempotency_in_progress`; then the write may have gone through and only its answer was
 * lost, and the same key makes the server replay its first answer.
 */
export function isFinalAnswer(error: unknown): boolean {
  if (!isApiError(error)) return false;
  const { status, code } = error;
  if (status < 400 || status >= 500) return false;
  if (status === 408 || status === 429) return false;
  return !(status === 409 && code === 'idempotency_in_progress');
}

/**
 * How long the key of a try whose answer was lost is sent again: a press on the same write within this time is that try again.
 * After it the press is a new write. The bound matters on a screen that is used for many writes in a row: an answer that was
 * stored for a lost try describes the room as it was then, and it must not be brought back for a press made much later, after
 * the room was changed again in between.
 */
export const REUSE_WINDOW_MS = 5 * 60_000;

/**
 * The Idempotency-Key of the writes of one screen, each by what the write is (plan section 5.5).
 *
 * This module has no outbox: a person sends a write again by pressing again. When the first try's answer was lost on the resort
 * network, the next press within `REUSE_WINDOW_MS` sends the same key and the server answers with its first answer, so a room is
 * not told twice about a new captain and a photo is not stored twice. A write that went through, or that the server refused for
 * good, forgets its key at once: the next press is a new write.
 *
 * A held key is only safe while nothing else has changed what it is about. The server's stored answer describes the room as it
 * was at the first try, and replaying it after another change (captain P2 lost, captain P3 made, captain P2 pressed again) would
 * do nothing on the server while the screen says P2 is captain. So each write names its scopes (the room, the block, the person
 * it touches), and a write that went through also forgets the held keys of every other write that shares one of them. The
 * scope `ANY` (Rotate captains) shares every scope. A `sticky` write (a photo upload) is never forgotten for another write's
 * sake: sending the same photo twice would store it twice, so Retry keeps replaying, and the screen reads the rooms again after
 * any try that reused a key.
 */
export interface RetryKeys {
  /**
   * The key of this write: the one of an earlier try made within `REUSE_WINDOW_MS` whose answer never arrived, else a new one.
   * `now` is the clock (milliseconds); a test may give it.
   */
  keyFor(write: Write, now?: number): string;
  /** True when `keyFor` would give the key of an earlier try: the answer may be a replay of that try. */
  holds(write: Write, now?: number): boolean;
  /**
   * The write ended. It went through (`error` left out): its key is forgotten, and so are the held keys of the other writes that
   * share a scope with it (sticky ones excepted). The server refused it for good: only its own key is forgotten.
   */
  settle(write: Write, error?: unknown): void;
}

/** What names a write: the same text is always the same request (method, path and body), so one key fits every try of it. */
export type WriteIdentity = string;

/** The scope every other scope shares: a write that may change any room (Rotate captains). */
export const ANY = '*';

/** A write by its identity alone (no scopes), or with the scopes it touches. */
export type Write =
  | WriteIdentity
  | {
      id: WriteIdentity;
      /** What the write changes: "room:4", "block:B", "person:TEST0001", or `ANY`. */
      scopes: readonly string[];
      /** Kept when another write in its scopes goes through (only its own answer forgets it). */
      sticky?: boolean;
    };

interface Held {
  key: string;
  triedAt: number;
  scopes: readonly string[];
  sticky: boolean;
}

const idOf = (write: Write): WriteIdentity => (typeof write === 'string' ? write : write.id);
const scopesOf = (write: Write): readonly string[] => (typeof write === 'string' ? [] : write.scopes);

/** True when two writes touch something in common. */
function overlaps(a: readonly string[], b: readonly string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  if (a.includes(ANY) || b.includes(ANY)) return true;
  return a.some((scope) => b.includes(scope));
}

export function createRetryKeys(): RetryKeys {
  const held = new Map<WriteIdentity, Held>();
  const live = (write: Write, now: number): Held | undefined => {
    const earlier = held.get(idOf(write));
    return earlier !== undefined && now - earlier.triedAt < REUSE_WINDOW_MS ? earlier : undefined;
  };
  return {
    keyFor(write, now = Date.now()) {
      const earlier = live(write, now);
      if (earlier !== undefined) {
        // Each try of the write counts from its own moment, so a row of retries stays one row.
        earlier.triedAt = now;
        return earlier.key;
      }
      const key = newIdempotencyKey();
      held.set(idOf(write), { key, triedAt: now, scopes: scopesOf(write), sticky: typeof write !== 'string' && write.sticky === true });
      return key;
    },
    holds(write, now = Date.now()) {
      return live(write, now) !== undefined;
    },
    settle(write, error) {
      const id = idOf(write);
      if (error !== undefined) {
        if (isFinalAnswer(error)) held.delete(id);
        return;
      }
      const scopes = scopesOf(write).length > 0 ? scopesOf(write) : (held.get(id)?.scopes ?? []);
      held.delete(id);
      // The write changed what these scopes name: an answer stored for another write in them is out of date.
      for (const [other, entry] of held) {
        if (!entry.sticky && overlaps(entry.scopes, scopes)) held.delete(other);
      }
    },
  };
}

/** `createRetryKeys()` that lives as long as the screen that renders this hook. */
export function useRetryKeys(): RetryKeys {
  const [keys] = useState(createRetryKeys);
  return keys;
}
