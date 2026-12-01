/**
 * The one way a batch is saved on this phone: a new one (TA-02) or an edit of one (TA-07). Both are online only, so
 * they go straight to the server and never through the outbox.
 *
 *   - one save at a time: a second press while one is on its way is ignored;
 *   - the Idempotency-Key follows the request: a save whose answer never arrived (no connection, a timeout, a busy server,
 *     or an answer this module could not read) is sent again under the same key when the person presses Save again without
 *     changing anything, so one batch and one feed post are made. A changed form, or any answer the server gave, means the
 *     next save is a new request with a new key;
 *   - a refusal is kept as one `Refusal` for the form: its messages go under their inputs, or into a banner above Save.
 *     A failure the app handles elsewhere (an ended session, a forced step, a cancelled call) shows nothing here;
 *   - after the server saved, the module's caches, the Home summary and the Feed list are refreshed even when the person
 *     has already left the form (`refreshTaMentions`); only the screen's own `onSaved` (toast, navigation) needs it open.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { isApiError, newIdempotencyKey } from '@/lib/api';

import { refreshTaMentions } from './hooks';
import { describeRefusal, type Refusal } from './refusal';
import { batchBody, isBadAnswer, type BatchBody, type BatchDetail, type BatchFormOutput } from './schemas';

/** Failures the app handles by itself somewhere else: an ended session, a forced step, a call that was cancelled. */
export function handledElsewhere(error: unknown): boolean {
  if (!isApiError(error)) return false;
  return error.isAuth() || error.isForced() || error.code === 'aborted';
}

/** True when nothing says whether the server saved it: then the same request is sent again under the same key. */
export function answerLost(error: unknown): boolean {
  return isBadAnswer(error) || (isApiError(error) && error.isRetryable());
}

export interface SaveBatchOptions {
  /** The sentence of a 403. The edit has its own ("You can only change mentions you posted"). */
  forbidden?: string;
  /**
   * Runs after the server saved the batch, with the batch as it holds it now, while the screen is still open. The caches
   * are already refreshed by then.
   */
  onSaved: (batch: BatchDetail) => void;
}

export interface SaveBatchResult {
  /** Sends the values through `write`. Answers the batch, or undefined when nothing was saved. */
  save: (write: (body: BatchBody, idempotencyKey: string) => Promise<BatchDetail>, values: BatchFormOutput) => Promise<BatchDetail | undefined>;
  /** A save is on its way. */
  busy: boolean;
  /** What the server said about the last save, or null. */
  refusal: Refusal | null;
  /** Forgets the refusal: the form calls it when the person changes something. */
  clearRefusal: () => void;
}

export function useSaveBatch({ forbidden, onSaved }: SaveBatchOptions): SaveBatchResult {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  /** The last request that was sent and whose answer did not arrive: its body and its key. */
  const pending = useRef<{ body: string; key: string } | null>(null);
  const latest = useRef({ forbidden, onSaved });
  useEffect(() => {
    latest.current = { forbidden, onSaved };
  }, [forbidden, onSaved]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const clearRefusal = useCallback(() => setRefusal(null), []);

  const save = useCallback(async (
    write: (body: BatchBody, idempotencyKey: string) => Promise<BatchDetail>,
    values: BatchFormOutput,
  ): Promise<BatchDetail | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      const body = batchBody(values);
      const fingerprint = JSON.stringify(body);
      const key = pending.current?.body === fingerprint ? pending.current.key : newIdempotencyKey();
      pending.current = { body: fingerprint, key };
      const batch = await write(body, key);
      pending.current = null;
      refreshTaMentions(client, batch);
      if (mounted.current) latest.current.onSaved(batch);
      return batch;
    } catch (caught) {
      if (!mounted.current) return undefined;
      // The server answered this request, so the next save is a new one. A lost answer keeps the key.
      if (!answerLost(caught)) pending.current = null;
      if (!handledElsewhere(caught)) setRefusal(describeRefusal(caught, { forbidden: latest.current.forbidden }));
      return undefined;
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [client]);

  return { save, busy, refusal, clearRefusal };
}

/** Whether an error is the server's 403. */
export function isForbidden(error: unknown): boolean {
  return statusOf(error) === 403;
}

/** The HTTP status of an error the API client threw, or undefined for anything else (a plain Error, a parser's refusal). */
export function statusOf(error: unknown): number | undefined {
  return isApiError(error) ? error.status : undefined;
}
