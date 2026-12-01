import { useCallback, useRef } from 'react';

import { isApiError, newIdempotencyKey } from '@/lib/api';

/**
 * True when the server gave a final answer to a write: a 4xx it stores against the key and would replay for the same key and
 * body for 7 days (plan section 5.5), for example a 422 or a 409 `already_published`. Sending the same key again would only
 * bring that refusal back, so the key must be forgotten. Not final: no answer (network, timeout, aborted, status 0), 408, 429,
 * every 5xx and a 409 `idempotency_in_progress`; then the answer may still come, and the same key keeps the server from doing
 * the work twice.
 */
export function isFinalAnswer(error: unknown): boolean {
  if (!isApiError(error)) return false;
  const { status, code } = error;
  if (status < 400 || status >= 500) return false;
  if (status === 408 || status === 429) return false;
  return !(status === 409 && code === 'idempotency_in_progress');
}

/**
 * The `Idempotency-Key` of a write that is sent once and may have to be sent again (plan section 5.5). The same body gets the
 * same key, so when the answer was lost on the resort network and the person presses the button again, the server replays its
 * first answer instead of publishing twice or adding a second job. A changed body is a new request and gets a new key.
 * `done()` forgets the key after a success; `settle(error)` forgets it after a final refusal (see isFinalAnswer) and keeps it
 * when the answer was lost.
 */
export function useRetryKey() {
  const last = useRef<{ body: string; key: string } | null>(null);

  const keyFor = useCallback((body: unknown): string => {
    const text = JSON.stringify(body);
    if (last.current !== null && last.current.body === text) return last.current.key;
    last.current = { body: text, key: newIdempotencyKey() };
    return last.current.key;
  }, []);

  const done = useCallback(() => {
    last.current = null;
  }, []);

  const settle = useCallback((error: unknown) => {
    if (isFinalAnswer(error)) last.current = null;
  }, []);

  return { keyFor, done, settle };
}
