/**
 * The Idempotency-Key of the writes of the admin screens of food safety, each by what the write is (plan section 5.5).
 *
 * Settings and access have no outbox: a person sends a write again by pressing Save again. When the first try's answer was lost on
 * the resort network, the next press within `REUSE_WINDOW_MS` on the very same write sends the same key, and the server answers
 * with its first answer, so a new outlet or a new piece of equipment is not added twice. A write that went through, or that the
 * server refused for good, forgets its key at once: the next press is a new write. The keys outlive the form that sent the write
 * (`sharedRetryKeys`).
 */

import { isApiError, newIdempotencyKey } from '@/lib/api';

/**
 * True when the server gave a final answer to a write: a 4xx it stores against the key and would replay for the same key and the
 * same request (plan section 5.5), for example a 422. Sending the same key again would only bring that refusal back, so the key
 * is forgotten. Not final: no answer (network, timeout, status 0), an answer the app could not read, 408, 429, every 5xx and a
 * 409 `idempotency_in_progress`; then the write may have gone through and only its answer was lost.
 */
export function isFinalAnswer(error: unknown): boolean {
  if (!isApiError(error)) return false;
  const { status, code } = error;
  if (status < 400 || status >= 500) return false;
  if (status === 408 || status === 429) return false;
  return !(status === 409 && code === 'idempotency_in_progress');
}

/** How long the key of a try whose answer was lost is sent again: a press on the same write within this time is that try again. */
export const REUSE_WINDOW_MS = 5 * 60_000;

/** What names a write: the same text is always the same request (method, path and body), so one key fits every try of it. */
export type WriteIdentity = string;

export interface RetryKeys {
  /** The key of this write: the one of an earlier try made within `REUSE_WINDOW_MS` whose answer never arrived, else a new one. */
  keyFor(identity: WriteIdentity, now?: number): string;
  /** The write ended. It went through (`error` left out) or the server refused it for good: its key is forgotten. */
  settle(identity: WriteIdentity, error?: unknown): void;
}

export function createRetryKeys(): RetryKeys {
  const held = new Map<WriteIdentity, { key: string; triedAt: number }>();
  return {
    keyFor(identity, now = Date.now()) {
      // A key whose window closed is let go, so only the writes still waiting are held.
      for (const [waiting, entry] of held) {
        if (now - entry.triedAt >= REUSE_WINDOW_MS) held.delete(waiting);
      }
      const earlier = held.get(identity);
      if (earlier !== undefined) {
        earlier.triedAt = now;
        return earlier.key;
      }
      const key = newIdempotencyKey();
      held.set(identity, { key, triedAt: now });
      return key;
    },
    settle(identity, error) {
      if (error === undefined || isFinalAnswer(error)) held.delete(identity);
    },
  };
}

/** What names a write to the shared keys: the action, who sends it, and the body. */
export interface SharedWrite {
  action: string;
  /** `users.id` of the person who sends the write, as the session knows it. */
  userId: number | null;
  body: unknown;
}

const identityOf = ({ action, userId, body }: SharedWrite): WriteIdentity => `${action} for ${userId ?? 'nobody'}: ${JSON.stringify(body)}`;

/**
 * The keys of every write of these screens, kept for as long as the app runs. A form that closes takes nothing with it: the key
 * of a write whose answer was lost is still there when "Add outlet" is opened again, so the same write pressed again within
 * `REUSE_WINDOW_MS` sends that key and the server answers with its first answer instead of adding a second outlet. A write is
 * named by who sends it, so the next person on a shared phone never sends a key that was given to the one before.
 */
let sharedKeys = createRetryKeys();

export const sharedRetryKeys = {
  keyFor(write: SharedWrite): string {
    return sharedKeys.keyFor(identityOf(write));
  },
  /** The write ended: it went through (`error` left out) or the server refused it for good. */
  settle(write: SharedWrite, error?: unknown): void {
    sharedKeys.settle(identityOf(write), error);
  },
};

/** For tests: forgets every key the shared keys hold, as a new launch would. */
export function resetSharedRetryKeys(): void {
  sharedKeys = createRetryKeys();
}
