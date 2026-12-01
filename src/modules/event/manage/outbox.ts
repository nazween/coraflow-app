/**
 * Create, change, delete and "Add places" (EVT-10 to EVT-13): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The events change at once: a new one shows in the manage list (a row with a temporary negative id and "Waiting to send"),
 *      a change or a new number of places shows in every cached list and in the detail, a delete takes the row away. The event as
 *      it was is kept by entry id.
 *   2. The write is saved in the outbox (`create`: POST /events, `update`: PATCH /events/{id}, `delete`: DELETE /events/{id},
 *      `capacity`: PATCH /events/{id}/capacity). The outbox sends it with its own id as the Idempotency-Key, so a lost answer
 *      never makes a second event or announces it twice; a write made without a connection waits on the phone.
 *   3. When the server accepted it, the event it answered with is written into the cache (a created one replaces its temporary
 *      row). When it refused for good (a 403, a 404, a 422, a 409), the cache goes back to what it was and a toast says why, in
 *      the server's own sentence. Whatever the answer, the module's queries are then marked stale.
 *
 * The broadcast is not here: it is never queued (see `api.ts`).
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindManageClient`). After a restart that has not mounted an event screen yet, a refusal changes nothing on screen and the
 * next read of a list corrects it. Nothing here keeps or logs a name: only ids, counts and the server's own sentences.
 */
import { useEffect } from 'react';
import { type QueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';
import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { NOT_SAVED_MESSAGE, REFUSED_FALLBACK, bindEventClient, useBindEventClient } from '../outbox';
import { parseEvent, parseEventDetail } from '../schemas';
import type { EventItem } from '../types';
import {
  CAPACITY_KIND,
  CREATE_KIND,
  DELETE_KIND,
  UPDATE_KIND,
  capacityEntry,
  createEntry,
  deleteEntry,
  enqueue,
  updateEntry,
} from './api';
import {
  eventWithBody,
  eventWithPlaces,
  findEvent,
  insertTemporary,
  lowestCachedId,
  removeEvent,
  removeTemporary,
  removeTemporaryLike,
  replaceEvent,
  replaceTemporary,
  restoreRows,
  seedDetail,
  temporaryEvent,
  type RemovedRow,
} from './cache';
import { afterWriteKeys } from './keys';
import type { CreateEventBody, UpdateEventBody } from './types';

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindManageClient`). */
export function bindManageClient(client: QueryClient): void {
  boundClient = client;
  bindEventClient(client);
}

/** Binds the client of the app to this module (part 1's handlers too) for as long as the screen is mounted. */
export function useBindManageClient(): QueryClient {
  const client = useBindEventClient();
  useEffect(() => {
    bindManageClient(client);
  }, [client]);
  return client;
}

interface Saved {
  kind: string;
  /** The id of the event the write is about (the temporary one for a create). */
  id: number;
  /** The event as it was before the change. Not kept for a create. */
  before?: EventItem;
  /** The rows a delete took out of the lists. */
  removed?: RemovedRow[];
}

/** What each pending write changed, by entry id: where a refusal puts it back. */
const saved = new Map<string, Saved>();

let tempCounter = 0;
/**
 * A negative id nobody else has: a row the server has not heard of yet. The counter starts again with the app, but the cache
 * (and the temporary rows in it) is kept on the phone, so the id also goes below every temporary id still cached.
 */
function nextTempId(client: QueryClient): number {
  const id = Math.min(-(tempCounter + 1), lowestCachedId(client) - 1);
  tempCounter = -id;
  return id;
}

/** Forgets everything the handlers hold. For the tests. */
export function resetManageState(): void {
  saved.clear();
  boundClient = null;
  tempCounter = 0;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('event.manage.outbox', () => {
  saved.clear();
});

function refresh(client: QueryClient, id?: number): void {
  void invalidateForNotice(client, afterWriteKeys(id));
}

/** A dead entry is not kept: the toast told the person, and nothing is left to retry. */
function forget(entry: OutboxEntry): void {
  void getOutbox()
    ?.dismiss(entry.id)
    .catch(() => undefined);
}

/**
 * The server's own sentence: the first message of a 422's fields (it names what is wrong: "New capacity (4) cannot be less than
 * current participants (6)."), else its message, else a plain fallback.
 */
export function sentenceOf(error: Pick<OutboxError, 'message' | 'fields'>): string {
  const field = error.fields
    ? Object.values(error.fields).find((lines) => Array.isArray(lines) && typeof lines[0] === 'string' && lines[0].trim() !== '')
    : undefined;
  if (field) return field[0].trim();
  const own = error.message?.trim();
  return own ? own : REFUSED_FALLBACK;
}

/** The event id an entry is about, from its path (`/events/12`, `/events/12/capacity`), or null for a create. */
export function manageEventIdOf(entry: Pick<OutboxEntry, 'path'>): number | null {
  const match = /^\/events\/(\d+)(?:\/capacity)?$/.exec(entry.path);
  return match ? Number(match[1]) : null;
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

function accepted(entry: OutboxEntry, data: unknown): void {
  const note = saved.get(entry.id);
  saved.delete(entry.id);
  const client = boundClient;
  if (!client) return;
  if (entry.kind === CREATE_KIND) {
    const created = parseEventDetail(data);
    if (created) {
      if (note) replaceTemporary(client, note.id, created);
      else removeTemporaryLike(client, entry.body as CreateEventBody);
      seedDetail(client, created);
    } else if (note) {
      removeTemporary(client, note.id);
    }
  } else if (entry.kind === UPDATE_KIND) {
    const changed = parseEventDetail(data);
    if (changed) replaceEvent(client, changed);
  } else if (entry.kind === CAPACITY_KIND) {
    const changed = parseEvent(data);
    if (changed) replaceEvent(client, changed);
  }
  refresh(client, manageEventIdOf(entry) ?? undefined);
}

function refused(entry: OutboxEntry, error: OutboxError): void {
  const note = saved.get(entry.id);
  saved.delete(entry.id);
  const client = boundClient;
  // A delete the server could not find is what the person wanted: the event stays gone.
  const alreadyGone = entry.kind === DELETE_KIND && error.status === 404;
  if (client) {
    if (entry.kind === CREATE_KIND) {
      if (note) removeTemporary(client, note.id);
      else removeTemporaryLike(client, entry.body as CreateEventBody);
    } else if (entry.kind === DELETE_KIND) {
      if (note?.removed && !alreadyGone) restoreRows(client, note.removed);
    } else if (note?.before) {
      replaceEvent(client, note.before);
    }
    refresh(client, note && note.id > 0 ? note.id : (manageEventIdOf(entry) ?? undefined));
  }
  toast({ message: sentenceOf(error), tone: alreadyGone ? 'info' : 'danger' });
  forget(entry);
}

const handler: OutboxHandler = {
  onDone: (entry, data) => accepted(entry, data),
  onRejected: (entry, error) => refused(entry, error),
};

/** The manifest's `outbox` map for this part: the four writes, to be spread next to part 1's. */
export const manageOutbox: Record<string, OutboxHandler> = {
  [CREATE_KIND]: handler,
  [UPDATE_KIND]: handler,
  [DELETE_KIND]: handler,
  [CAPACITY_KIND]: handler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** Puts the screen's events back and says so when the phone could not save the write. */
function notSaved(undo: () => void): null {
  undo();
  toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
  return null;
}

export interface CreateRequest {
  /** The screen's query client. It is kept for the outbox handlers. */
  client: QueryClient;
  body: CreateEventBody;
  /** The signed-in person: the temporary row says they made it. */
  person: Person | null;
}

/**
 * Makes an event. It shows in the manage list before this returns (a row with a temporary id); the write follows through the
 * outbox. Answers the outbox entry's id, or null when nothing could be saved (the row is taken away and a toast says so). Never
 * rejects.
 */
export async function requestCreate({ client, body, person }: CreateRequest): Promise<string | null> {
  bindManageClient(client);
  const temporary = temporaryEvent(nextTempId(client), body, person);
  insertTemporary(client, temporary);
  try {
    const entryId = await enqueue(createEntry(body));
    saved.set(entryId, { kind: CREATE_KIND, id: temporary.id });
    return entryId;
  } catch {
    return notSaved(() => removeTemporary(client, temporary.id));
  }
}

export interface ChangeRequest {
  client: QueryClient;
  /** The event the person acted on. The cache's own copy, when it has one, is what a refusal puts back. */
  event: EventItem;
}

/** Saves a change (only the fields that differ). The event shows its new values at once. Same promise as `requestCreate`. */
export async function requestUpdate({ client, event, body }: ChangeRequest & { body: UpdateEventBody }): Promise<string | null> {
  bindManageClient(client);
  const before = findEvent(client, event.id) ?? event;
  replaceEvent(client, eventWithBody(before, body));
  try {
    const entryId = await enqueue(updateEntry(event.id, body));
    saved.set(entryId, { kind: UPDATE_KIND, id: event.id, before });
    return entryId;
  } catch {
    return notSaved(() => replaceEvent(client, before));
  }
}

/** Deletes an event. It leaves every list at once; a refusal brings it back. Same promise as `requestCreate`. */
export async function requestDelete({ client, event }: ChangeRequest): Promise<string | null> {
  bindManageClient(client);
  const before = findEvent(client, event.id) ?? event;
  const removed = removeEvent(client, event.id);
  try {
    const entryId = await enqueue(deleteEntry(event.id));
    saved.set(entryId, { kind: DELETE_KIND, id: event.id, before, removed });
    return entryId;
  } catch {
    return notSaved(() => restoreRows(client, removed));
  }
}

/** Gives the event a new number of places. It shows at once. Same promise as `requestCreate`. */
export async function requestCapacity({ client, event, places }: ChangeRequest & { places: number }): Promise<string | null> {
  bindManageClient(client);
  const before = findEvent(client, event.id) ?? event;
  replaceEvent(client, eventWithPlaces(before, places));
  try {
    const entryId = await enqueue(capacityEntry(event.id, places));
    saved.set(entryId, { kind: CAPACITY_KIND, id: event.id, before });
    return entryId;
  } catch {
    return notSaved(() => replaceEvent(client, before));
  }
}
