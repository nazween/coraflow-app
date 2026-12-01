import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';

import { getOutbox, type EnqueueInput, type Outbox } from '@/lib/outbox';
import { toast, UNDO_WINDOW_MS } from '@/ui';

/** The two outbox calls the Undo needs. A test passes a fake; the app passes its own outbox. */
export type UndoOutbox = Pick<Outbox, 'enqueue' | 'cancel'>;

const UndoOutboxContext = createContext<UndoOutbox | null>(null);

/** Gives the hooks below a different outbox than the app's (a test, a story). Not needed in the app. */
export function UndoOutboxProvider({ outbox, children }: { outbox: UndoOutbox; children?: ReactNode }) {
  return createElement(UndoOutboxContext.Provider, { value: outbox }, children);
}

export interface UndoableRunInput {
  /**
   * The write, as the outbox takes it, without `notBefore`: the hook adds that (now plus the 5 s Undo window). Its id
   * is the `Idempotency-Key`, so a retry after a lost answer never repeats the write.
   */
  enqueue: Omit<EnqueueInput, 'notBefore'>;
  /** Shows the result at once (the row leaves the list, the button says "Approved"). Runs before anything is sent. */
  optimistic: () => void;
  /** Puts the screen back. Runs when Undo cancelled the write, or when the write could not even be saved. */
  rollback: () => void;
  /** The toast's sentence: "Approved". The toast adds the Undo button. */
  message: string;
  /**
   * Waits this long before the toast shows (the mockup shows it 520 ms after the tap, so that the approve animation
   * is seen first). The 5 s window then starts when the toast does, so Undo is on screen for all of it. Default 0.
   */
  toastDelayMs?: number;
}

export interface UndoableActionOptions {
  /** Default: the one from `UndoOutboxProvider`, else the app's outbox (`getOutbox()`). */
  outbox?: UndoOutbox;
  /** Epoch milliseconds. Default `Date.now`. */
  now?: () => number;
}

export interface UndoableAction {
  /** Runs one undoable write. Answers the outbox entry's id, or null when nothing could be saved. Never rejects. */
  run(input: UndoableRunInput): Promise<string | null>;
}

/** Said when Undo came too late: the outbox had started to send the write. */
export const ALREADY_SENT_MESSAGE = 'Already sent, so it can no longer be undone.';
/** Said when the write could not be saved on the phone at all. */
export const NOT_SAVED_MESSAGE = "We couldn't save that. Try again.";

/**
 * The 5-second Undo of the mockup (plan section 9.5), as a plain function. `useUndoableAction` calls it.
 *
 *  1. `optimistic()` runs at once.
 *  2. The write goes into the outbox with `notBefore = now + 5000`: nothing reaches the server in that time.
 *  3. A toast "<message>" with an Undo button shows for 5 s.
 *  4. Undo asks the outbox to cancel the entry. When that works, `rollback()` runs and the server never hears of it.
 *     When it does not (the write is already being sent), the toast says so and nothing is rolled back.
 */
export async function runUndoable(
  outbox: UndoOutbox | null | undefined,
  input: UndoableRunInput,
  now: () => number = Date.now,
): Promise<string | null> {
  if (!outbox) {
    // The shell has not set the outbox up yet: nothing was changed, so there is nothing to roll back.
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  const delay = Math.max(0, input.toastDelayMs ?? 0);
  input.optimistic();

  let id: string;
  try {
    id = await outbox.enqueue({ ...input.enqueue, notBefore: now() + delay + UNDO_WINDOW_MS });
  } catch {
    input.rollback();
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }

  const undo = async () => {
    let cancelled = false;
    try {
      cancelled = await outbox.cancel(id);
    } catch {
      cancelled = false;
    }
    if (cancelled) input.rollback();
    else toast({ message: ALREADY_SENT_MESSAGE, tone: 'info' });
  };
  const show = () => toast.undo(input.message, () => void undo());
  if (delay > 0) setTimeout(show, delay);
  else show();
  return id;
}

/**
 * `useUndoableAction().run({ enqueue, optimistic, rollback, message })`: the Undo of every approve, reject, join and
 * delete in the app. See `runUndoable` for the steps. The outbox comes from the options, from `UndoOutboxProvider`, or
 * is the app's (`getOutbox()`, looked up when `run` is called, so the shell may set it up after the screen mounted).
 * The toast belongs to the app, not to the screen: closing the screen does not cancel the Undo.
 */
export function useUndoableAction(options: UndoableActionOptions = {}): UndoableAction {
  const provided = useContext(UndoOutboxContext);
  const latest = useRef({ options, provided });
  useEffect(() => {
    latest.current = { options, provided };
  });

  const run = useCallback((input: UndoableRunInput) => {
    const { options: current, provided: fromContext } = latest.current;
    return runUndoable(current.outbox ?? fromContext ?? getOutbox(), input, current.now);
  }, []);

  return useMemo(() => ({ run }), [run]);
}
