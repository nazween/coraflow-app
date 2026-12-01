/**
 * The three writes of the module (create, cancel, update): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The write is saved in the outbox, which sends it with its own id as the Idempotency-Key, so a lost answer never makes a
 *      second request (and never a second WhatsApp message or e-mail to the maintenance team). A write made without a
 *      connection waits on the phone.
 *   2. `cancel` and `update` change the cached requests at once (the status shows, the Cancel row goes). The cache as it was is
 *      kept by entry id. When the server refuses the write for good (a 409 `in_progress`, `stale` or `active_request_exists`, a
 *      403, a 404) the cache is put back, the lists are asked again and a toast says the sentence.
 *   3. `create` changes nothing in the cache before the server answers. The list shows the entry itself as a "Sending" row (from
 *      the outbox), and when the server refuses it the row becomes an error row (hooks.ts, PendingRow).
 *   4. Whatever the answer, the module's queries are marked stale so every screen ends up with what the server holds.
 *
 * A 429 (the limit of three new requests an hour) is not a refusal: the outbox keeps the entry and tries again later with the
 * same key, and the "Sending" row says the sentence meanwhile.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindBuggyClient`). After a restart that has not mounted one yet, a refusal changes nothing on screen and the next read of a
 * list corrects it.
 *
 * Nothing here keeps or logs a name, a location or a reason: only ids and the sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';
import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { CANCEL_KIND, CREATE_KIND, UPDATE_KIND, cancelEntry, createEntry, updateEntry } from './api';
import { capture, patchRequest, putRequest, restore, type Captured } from './cache';
import {
  ACTIVE_REQUEST_SENTENCE,
  IN_PROGRESS_SENTENCE,
  OTHER_OPEN_SENTENCE,
  STALE_SENTENCE,
  STATUS_LOOK,
  sentenceFor,
} from './format';
import { afterWriteKeys } from './keys';
import { parseRequest } from './schemas';
import { OPEN_STATUSES, type BuggyRequest, type CreateBody, type RequestStatus, type UpdateBody } from './types';

export { CANCEL_KIND, CREATE_KIND, UPDATE_KIND };

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindBuggyClient`). */
export function bindBuggyClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindBuggyClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindBuggyClient(client);
  }, [client]);
  return client;
}

/** What each pending `cancel` and `update` changed, by entry id: where a refusal puts it back. */
const snapshots = new Map<string, Captured>();

/** Forgets everything the handlers hold. For the tests. */
export function resetOutboxState(): void {
  snapshots.clear();
  boundClient = null;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('buggy.outbox', () => {
  snapshots.clear();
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

function usable(message: unknown): string | null {
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/**
 * The sentence for a refused write. The three the plan names are fixed; anything else is the server's own sentence, or words made
 * from the status and code when it sent none.
 */
export function refusalSentence(kind: string, error: OutboxError): string {
  if (error.reason === 'active_request_exists') {
    // A new request: "Your department ..." is true for the person asking. A manager moving a request of another department
    // back to an open status is told the server's own sentence, which names the situation.
    return kind === CREATE_KIND ? ACTIVE_REQUEST_SENTENCE : (usable(error.message) ?? OTHER_OPEN_SENTENCE);
  }
  if (error.reason === 'in_progress') return IN_PROGRESS_SENTENCE;
  if (error.code === 'stale') return usable(error.message) ?? STALE_SENTENCE;
  // A 422 names what is wrong with a field: that sentence helps more than "check the form".
  if (error.status === 422) {
    const field = Object.values(error.fields ?? {}).flat().find((message) => usable(message) !== null);
    if (field) return field.trim();
  }
  return usable(error.message) ?? sentenceFor(error.status, error.code, error.reason);
}

function say(message: string): void {
  toast({ message, tone: 'danger' });
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

export const createHandler: OutboxHandler = {
  onDone(_entry, data) {
    const client = boundClient;
    if (!client) return;
    const request = parseRequest(data);
    if (request) putRequest(client, request);
    refresh(client);
  },
  onRejected(_entry, error) {
    say(refusalSentence(CREATE_KIND, error));
    // The department's open request may have changed (the 409 says there is one): look again so the banner shows.
    if (boundClient) refresh(boundClient);
  },
};

export const cancelHandler: OutboxHandler = {
  onDone(entry, data) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    const request = parseRequest(data);
    if (request) putRequest(client, request);
    refresh(client);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(refusalSentence(CANCEL_KIND, error));
  },
};

export const updateHandler: OutboxHandler = {
  onDone(entry, data) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    const request = parseRequest(data);
    if (request) putRequest(client, request);
    refresh(client);
  },
  onRejected(entry, error) {
    putBack(entry);
    say(refusalSentence(UPDATE_KIND, error));
  },
};

/** The manifest's `outbox` map. */
export const buggyOutbox: Record<string, OutboxHandler> = {
  [CREATE_KIND]: createHandler,
  [CANCEL_KIND]: cancelHandler,
  [UPDATE_KIND]: updateHandler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** Saves a new request on the phone for sending. Answers the entry id, or null when it could not be saved (a toast says so). */
export async function sendCreate(client: QueryClient, body: CreateBody): Promise<string | null> {
  bindBuggyClient(client);
  return enqueueOrToast(() => createEntry(body));
}

/** What a request looks like once it has the status. The server's own answer replaces this when it arrives. */
function changesForStatus(request: BuggyRequest, status: RequestStatus): Partial<BuggyRequest> {
  return {
    status,
    status_label: STATUS_LOOK[status].label,
    is_open: OPEN_STATUSES.includes(status),
    // A request can be cancelled only while it is pending or assigned.
    can: { ...request.can, cancel: status === 'pending' || status === 'assigned' },
  };
}

/** Cancels a request: the cached copy shows "Cancelled" now and the POST goes to the outbox. Answers false when nothing could be saved. */
export async function sendCancel(client: QueryClient, request: BuggyRequest): Promise<boolean> {
  bindBuggyClient(client);
  const snapshot = capture(client, request.id);
  patchRequest(client, request.id, changesForStatus(request, 'cancelled'));
  const id = await enqueueOrToast(() => cancelEntry(request.id));
  if (id === null) {
    restore(client, snapshot);
    return false;
  }
  snapshots.set(id, snapshot);
  return true;
}

/**
 * A manager's update: the cached copy shows the new status, assignee and notes now, and the PATCH (with only what changed) goes
 * to the outbox. Answers false when nothing could be saved.
 */
export async function sendUpdate(client: QueryClient, request: BuggyRequest, body: UpdateBody, assignee: Person | null): Promise<boolean> {
  bindBuggyClient(client);
  const snapshot = capture(client, request.id);
  const changes: Partial<BuggyRequest> = changesForStatus(request, body.status);
  if (body.assigned_to !== undefined && assignee) changes.assigned_to = assignee;
  if (body.notes !== undefined) changes.notes = body.notes;
  patchRequest(client, request.id, changes);
  const id = await enqueueOrToast(() => updateEntry(request.id, body));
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
