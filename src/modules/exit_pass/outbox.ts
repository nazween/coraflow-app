/**
 * The four writes of the module (create, update, delete, on_behalf): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The write is saved in the outbox, which sends it with its own id as the Idempotency-Key, so a lost answer never makes a
 *      second pass. A write made without a connection waits on the phone.
 *   2. `update` and `delete` change the cached passes at once (the edit shows, the withdrawn pass leaves the lists). The cache as
 *      it was is kept by entry id. When the server refuses the write for good (a 409 `locked` or `stale`, a 403, a 404) the
 *      cache is put back, the lists are asked again and a toast says the server's sentence.
 *   3. `create` and `on_behalf` change nothing in the cache before the server answers. The hub shows the entry itself as a
 *      "Sending" row (from the outbox), and when the server refuses it the row becomes an error row that reopens the form with
 *      the values; this file records what the server said (rejections.ts) and shows it once as a toast.
 *   4. Whatever the answer, the module's queries are marked stale so every screen ends up with what the server holds.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindExitPassClient`). After a restart that has not mounted one yet, a refusal changes nothing on screen and the next read of
 * a list corrects it.
 *
 * Nothing here keeps or logs a name, a destination or a date: only ids, counts and the server's own sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { CREATE_KIND, DELETE_KIND, ON_BEHALF_KIND, UPDATE_KIND, createEntry, deleteEntry, onBehalfEntry, updateEntry } from './api';
import { capture, patchPass, prependMine, putPass, removePass, restore, type Captured } from './cache';
import { resultSentence } from './format';
import { afterWriteKeys, passDetailKey } from './keys';
import { recordRejection, rejectionFromError, type Rejection } from './rejections';
import { parseOnBehalf, parsePass } from './schemas';
import type { ExitPass, OnBehalfResult, PassFields } from './types';

export { CREATE_KIND, DELETE_KIND, ON_BEHALF_KIND, UPDATE_KIND };

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindExitPassClient`). */
export function bindExitPassClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindExitPassClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindExitPassClient(client);
  }, [client]);
  return client;
}

/** What each pending `update` and `delete` changed, by entry id: where a refusal puts it back. */
const snapshots = new Map<string, Captured>();

/** Who is waiting for the answer of an on-behalf entry (its screen), by entry id. */
export type OnBehalfOutcome = { kind: 'done'; result: OnBehalfResult } | { kind: 'refused'; rejection: Rejection };
const watchers = new Map<string, (outcome: OnBehalfOutcome) => void>();

/**
 * Asks to be told what the server says to an on-behalf entry, instead of the toast the handler shows when nobody is waiting.
 * Answers the function that stops waiting.
 */
export function watchOnBehalf(entryId: string, listener: (outcome: OnBehalfOutcome) => void): () => void {
  watchers.set(entryId, listener);
  return () => {
    if (watchers.get(entryId) === listener) watchers.delete(entryId);
  };
}

/** Forgets everything the handlers hold. For the tests, and for sign-out. */
export function resetOutboxState(): void {
  snapshots.clear();
  watchers.clear();
  boundClient = null;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('exit_pass.outbox', () => {
  snapshots.clear();
  watchers.clear();
});

function refresh(client: QueryClient): void {
  void invalidateForNotice(client, afterWriteKeys());
}

function putBack(entry: OutboxEntry): void {
  const client = boundClient;
  const snapshot = snapshots.get(entry.id);
  snapshots.delete(entry.id);
  if (!client) return;
  if (snapshot) restore(client, snapshot);
  refresh(client);
}

/** The entry asked for a pass for another person (`for_staff_id` in its body). */
function madeForSomeoneElse(entry: OutboxEntry): boolean {
  const body = entry.body as { for_staff_id?: unknown } | null | undefined;
  return typeof body === 'object' && body !== null && typeof body.for_staff_id === 'string' && body.for_staff_id !== '';
}

/** The pass id at the end of an entry's path (`/exit-passes/12`), or null. */
function passIdOfPath(path: string): number | null {
  const match = /\/(\d+)$/.exec(path);
  return match ? Number(match[1]) : null;
}

function say(rejection: Rejection): void {
  toast({ message: rejection.message, tone: 'danger' });
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

export const createHandler: OutboxHandler = {
  onDone(entry, data) {
    const client = boundClient;
    if (!client) return;
    const pass = parsePass(data);
    if (pass) {
      putPass(client, pass);
      // A pass made for somebody else (the "For" row) is theirs, not the maker's: it never goes to the top of "My passes".
      if (!madeForSomeoneElse(entry)) prependMine(client, pass);
    }
    refresh(client);
  },
  onRejected(entry: OutboxEntry, error: OutboxError) {
    const rejection = rejectionFromError(error);
    recordRejection(entry.id, rejection);
    say(rejection);
  },
};

export const updateHandler: OutboxHandler = {
  onDone(entry, data) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    const pass = parsePass(data);
    if (pass) putPass(client, pass);
    refresh(client);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(rejectionFromError(error));
  },
};

export const deleteHandler: OutboxHandler = {
  onDone(entry) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    // The withdrawn pass's detail leaves the cache (and so the disk), so a notification that opens it later shows it is gone.
    const id = passIdOfPath(entry.path);
    if (id !== null) client.removeQueries({ queryKey: passDetailKey(id), exact: true });
    refresh(client);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(rejectionFromError(error));
  },
};

export const onBehalfHandler: OutboxHandler = {
  onDone(entry, data) {
    const result = parseOnBehalf(data);
    if (boundClient) refresh(boundClient);
    const watcher = watchers.get(entry.id);
    if (watcher) {
      watchers.delete(entry.id);
      watcher({ kind: 'done', result });
      return;
    }
    toast({ message: resultSentence(result), tone: result.created.length > 0 ? 'success' : 'info' });
  },
  onRejected(entry, error) {
    const rejection = rejectionFromError(error);
    recordRejection(entry.id, rejection);
    const watcher = watchers.get(entry.id);
    if (watcher) {
      watchers.delete(entry.id);
      watcher({ kind: 'refused', rejection });
      return;
    }
    say(rejection);
  },
};

/** The manifest's `outbox` map. */
export const exitPassOutbox: Record<string, OutboxHandler> = {
  [CREATE_KIND]: createHandler,
  [UPDATE_KIND]: updateHandler,
  [DELETE_KIND]: deleteHandler,
  [ON_BEHALF_KIND]: onBehalfHandler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** Saves a new pass on the phone for sending. Answers the entry id, or null when it could not be saved (a toast says so). */
export async function sendCreate(client: QueryClient, values: PassFields, forStaffId?: string | null): Promise<string | null> {
  bindExitPassClient(client);
  return enqueueOrToast(() => createEntry(values, forStaffId));
}

/** Saves an on-behalf request for sending. Answers the entry id, or null. */
export async function sendOnBehalf(client: QueryClient, staffIds: readonly string[], values: PassFields): Promise<string | null> {
  bindExitPassClient(client);
  return enqueueOrToast(() => onBehalfEntry(staffIds, values));
}

/**
 * Edits a pass: the cached copy shows the change now and the PATCH goes to the outbox with the fields that changed. Answers
 * false when nothing could be saved (the cache is then as it was).
 */
export async function sendUpdate(client: QueryClient, pass: ExitPass, changes: Partial<PassFields>): Promise<boolean> {
  bindExitPassClient(client);
  const snapshot = capture(client, pass.id);
  patchPass(client, pass.id, changes);
  const id = await enqueueOrToast(() => updateEntry(pass.id, changes));
  if (id === null) {
    restore(client, snapshot);
    return false;
  }
  snapshots.set(id, snapshot);
  return true;
}

/** Withdraws (or, for an approver, deletes) a pass: it leaves the lists now and the DELETE goes to the outbox. */
export async function sendDelete(client: QueryClient, pass: ExitPass): Promise<boolean> {
  bindExitPassClient(client);
  const snapshot = capture(client, pass.id);
  removePass(client, pass.id);
  const id = await enqueueOrToast(() => deleteEntry(pass.id));
  if (id === null) {
    restore(client, snapshot);
    return false;
  }
  snapshots.set(id, snapshot);
  return true;
}

async function enqueueOrToast(make: () => Parameters<NonNullable<ReturnType<typeof getOutbox>>['enqueue']>[0]): Promise<string | null> {
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  try {
    return await outbox.enqueue(make());
  } catch {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** Forgets a refused entry (the error row's Dismiss, or after its values were sent again). */
export async function dismissEntry(entryId: string): Promise<void> {
  try {
    await getOutbox()?.dismiss(entryId);
  } catch {
    // The row stays; nothing was lost.
  }
}
