import { useState } from 'react';

import { isApiError, newIdempotencyKey } from '@/lib/api';

/**
 * True when the server gave a final answer to a write: a 4xx it stores against the key and would replay for the same key and the
 * same request for 7 days (plan section 5.5), for example a 422 "the amount is too large". Sending the same key again would only
 * bring that refusal back, so the key is forgotten.
 *
 * Not final: no answer (network, timeout, status 0), an answer the app could not read, 408, 429, every 5xx and a 409
 * `idempotency_in_progress`. The write may then have gone through and only its answer was lost, and the same key makes the server
 * replay its first answer.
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
 * After it the press is a new write. A stored answer describes the month as it was then, and it must not be brought back for a press
 * made much later, after the month was changed again in between.
 */
export const REUSE_WINDOW_MS = 5 * 60_000;

/** What names a write: the same text is always the same request (method, path and body), so one key fits every try of it. */
export type WriteIdentity = string;

/**
 * The Idempotency-Key of the writes of one screen, each by what the write is (plan section 5.5).
 *
 * This module has no outbox: a person sends a write again by pressing again. When the first try's answer was lost on the resort
 * network, the next press within `REUSE_WINDOW_MS` sends the same key and the server answers with its first answer, so a save that
 * told every staff member about a new amount does not tell them twice. A write that went through, or that the server refused for
 * good, forgets its key at once: the next press is a new write. A write that went through also forgets the keys of every other
 * write whose answer was lost, because the month may have been changed since those tries.
 */
export interface RetryKeys {
  /**
   * The key of this write: the one of an earlier try made within `REUSE_WINDOW_MS` whose answer never arrived, else a new one.
   * `now` is the clock (milliseconds); a test may give it.
   */
  keyFor(identity: WriteIdentity, now?: number): string;
  /**
   * The write ended. It went through (`error` left out): every held key is forgotten, since the months have changed since those tries.
   * The server refused it for good: its key is forgotten.
   */
  settle(identity: WriteIdentity, error?: unknown): void;
}

export function createRetryKeys(): RetryKeys {
  const held = new Map<WriteIdentity, { key: string; triedAt: number }>();
  return {
    keyFor(identity, now = Date.now()) {
      const earlier = held.get(identity);
      if (earlier !== undefined && now - earlier.triedAt < REUSE_WINDOW_MS) {
        // Each try of the write counts from its own moment, so a row of retries stays one row.
        earlier.triedAt = now;
        return earlier.key;
      }
      const key = newIdempotencyKey();
      held.set(identity, { key, triedAt: now });
      return key;
    },
    settle(identity, error) {
      // A write that went through changed the months: a stored answer of any earlier try now describes a moment that is gone (a lost
      // save of X, a save of Y that went through, then X again must write X, not replay the first answer). Every held key is forgotten.
      if (error === undefined) held.clear();
      else if (isFinalAnswer(error)) held.delete(identity);
    },
  };
}

/** `createRetryKeys()` that lives as long as the screen that renders this hook. */
export function useRetryKeys(): RetryKeys {
  const [keys] = useState(createRetryKeys);
  return keys;
}
