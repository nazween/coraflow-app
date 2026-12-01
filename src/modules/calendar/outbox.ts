/**
 * Add, edit and delete (CAL-03 to CAL-05): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The entry changes at once in every cached month: a new one appears (with a temporary negative id, "Waiting to send"), an
 *      edit shows its new words and times, a delete takes the row away. The entry as it was is kept by outbox entry id.
 *   2. The write is saved in the outbox (`create`: POST /calendar, `update`: PATCH /calendar/{id}, `delete`: DELETE
 *      /calendar/{id}). The outbox sends it with its own id as the Idempotency-Key, so a lost answer never adds or deletes
 *      twice; a write made without a connection waits on the phone.
 *   3. When the server accepted it, the entry it answered with is written into the cache (an added one replaces its temporary
 *      row). When it refused for good (a 403, a 404, a 422, a 409), the cache goes back to what it was and a toast says why, in
 *      the server's own sentence. Whatever the answer, the module's queries are then marked stale, so every screen ends up with
 *      what the server holds.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindCalendarClient`). After a restart that has not mounted a calendar screen yet, a refusal changes nothing on screen and the
 * next read of a month corrects it (a temporary row is only ever in the cache, never on the server).
 *
 * Nothing here keeps or logs a name beyond the cache: only ids, counts and the server's own sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { CREATE_KIND, DELETE_KIND, UPDATE_KIND, createEntry, deleteEntry, enqueue, updateEntry } from './api';
import { findEntry, lowestCachedId, removeEntry, removeTemporary, syncEntry } from './cache';
import { afterWriteKeys } from './keys';
import { applyBody, parseEntry } from './schemas';
import type { CalendarEntry, EntryBody, EntryPatch } from './types';

export { isWaiting } from './types';

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";
/** Said when the server refused for a reason the app has no words for and sent no sentence of its own. */
export const REFUSED_FALLBACK = "That didn't go through. Try again.";

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindCalendarClient`). */
export function bindCalendarClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindCalendarClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindCalendarClient(client);
  }, [client]);
  return client;
}

interface Saved {
  kind: string;
  /** The id of the entry the write is about (the temporary one for a create). */
  id: number;
  /** The entry as it was before the change. Not kept for a create. */
  before?: CalendarEntry;
}

/** What each pending write changed, by outbox entry id: where a refusal puts it back. */
const saved = new Map<string, Saved>();

let tempCounter = 0;
/**
 * A negative id nobody else has: a row the server has not heard of yet. The counter starts again with the app, but the cached
 * months (and the temporary rows in them) are kept on the phone, so the id also goes below every temporary id still cached.
 */
function nextTempId(client: QueryClient): number {
  const id = Math.min(-(tempCounter + 1), lowestCachedId(client) - 1);
  tempCounter = -id;
  return id;
}

/** Forgets everything the handlers hold. For the tests. */
export function resetOutboxState(): void {
  saved.clear();
  boundClient = null;
  tempCounter = 0;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('calendar.outbox', () => {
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

/** The server's own sentence when it sent one (the first field message of a 422, else its message), else a plain fallback. */
export function sentenceOf(error: Pick<OutboxError, 'message' | 'fields'>): string {
  const field = error.fields
    ? Object.values(error.fields).find((lines) => Array.isArray(lines) && typeof lines[0] === 'string' && lines[0].trim() !== '')
    : undefined;
  if (field) return field[0].trim();
  const own = error.message?.trim();
  return own ? own : REFUSED_FALLBACK;
}

/** The entry id an outbox entry is about, from its path (`/calendar/12`), or null for an add. */
export function entryIdOf(entry: Pick<OutboxEntry, 'path'>): number | null {
  const match = /^\/calendar\/(\d+)$/.exec(entry.path);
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
    if (note) removeEntry(client, note.id);
    else removeTemporary(client);
  }
  if (entry.kind !== DELETE_KIND) {
    const answered = parseEntry(data);
    if (answered) syncEntry(client, answered);
  }
  refresh(client, entryIdOf(entry) ?? undefined);
}

function refused(entry: OutboxEntry, error: OutboxError): void {
  const note = saved.get(entry.id);
  saved.delete(entry.id);
  const client = boundClient;
  if (client) {
    if (entry.kind === CREATE_KIND) {
      if (note) removeEntry(client, note.id);
      else removeTemporary(client);
    } else if (note?.before && !(entry.kind === DELETE_KIND && error.status === 404)) {
      // A delete the server could not find is what the person wanted: the entry stays gone.
      syncEntry(client, note.before);
    }
    refresh(client, note && note.id > 0 ? note.id : (entryIdOf(entry) ?? undefined));
  }
  toast({ message: sentenceOf(error), tone: 'danger' });
  forget(entry);
}

const handler: OutboxHandler = {
  onDone: (entry, data) => accepted(entry, data),
  onRejected: (entry, error) => refused(entry, error),
};

/** The manifest's `outbox` map. */
export const calendarOutbox: Record<string, OutboxHandler> = {
  [CREATE_KIND]: handler,
  [UPDATE_KIND]: handler,
  [DELETE_KIND]: handler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** Puts the screen's entry back and says so when the phone could not save the write. */
function notSaved(undo: () => void): null {
  undo();
  toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
  return null;
}

export interface CreateRequest {
  /** The screen's query client. It is kept for the outbox handlers. */
  client: QueryClient;
  body: EntryBody;
  /** The signed-in person's name: the temporary row says who made it. */
  creatorName?: string | null;
}

/**
 * Adds an entry. It shows on screen before this returns (a row with a temporary id); the write follows through the outbox.
 * Answers the outbox entry's id, or null when nothing could be saved (the row is taken away and a toast says so). Never
 * rejects.
 */
export async function requestCreate({ client, body, creatorName = null }: CreateRequest): Promise<string | null> {
  bindCalendarClient(client);
  const temporary: CalendarEntry = {
    id: nextTempId(client),
    ...body,
    can: { manage: true },
    created_by_name: creatorName,
    status: 'active',
  };
  syncEntry(client, temporary);
  try {
    const entryId = await enqueue(createEntry(body));
    saved.set(entryId, { kind: CREATE_KIND, id: temporary.id });
    return entryId;
  } catch {
    return notSaved(() => removeEntry(client, temporary.id));
  }
}

export interface ChangeRequest {
  client: QueryClient;
  /** The entry the person acted on. The cache's own copy, when it has one, is what a refusal puts back. */
  entry: CalendarEntry;
}

/** Saves the fields of an entry that were changed. Same promise as `requestCreate`. */
export async function requestUpdate({ client, entry, body }: ChangeRequest & { body: EntryPatch }): Promise<string | null> {
  bindCalendarClient(client);
  const before = findEntry(client, entry.id) ?? entry;
  syncEntry(client, applyBody(before, body));
  try {
    const entryId = await enqueue(updateEntry(entry.id, body));
    saved.set(entryId, { kind: UPDATE_KIND, id: entry.id, before });
    return entryId;
  } catch {
    return notSaved(() => syncEntry(client, before));
  }
}

/** Deletes an entry. It leaves every month at once; a refusal brings it back. Same promise as `requestCreate`. */
export async function requestDelete({ client, entry }: ChangeRequest): Promise<string | null> {
  bindCalendarClient(client);
  const before = findEntry(client, entry.id) ?? entry;
  removeEntry(client, entry.id);
  try {
    const entryId = await enqueue(deleteEntry(entry.id));
    saved.set(entryId, { kind: DELETE_KIND, id: entry.id, before });
    return entryId;
  } catch {
    return notSaved(() => syncEntry(client, before));
  }
}
