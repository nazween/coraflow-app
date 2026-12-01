/**
 * Create, edit, delete and move (ACT-04 to ACT-07): the optimistic change, the outbox entry and its two answers.
 *
 *   1. The activity changes at once in every cached month, in today, in the List tab and in its detail: a new one appears (with
 *      a temporary negative id and no detail yet), an edit or a move shows its new times, a delete takes the row away. The
 *      activity as it was is kept by entry id.
 *   2. The write is saved in the outbox (`create`: POST /activities, `update`: PATCH /activities/{id}, `delete`: DELETE
 *      /activities/{id}, `move`: POST /activities/{id}/move). The outbox sends it with its own id as the Idempotency-Key, so a
 *      lost answer never creates or deletes twice; a write made without a connection waits on the phone.
 *   3. When the server accepted it, the activity it answered with is written into the cache (a created one replaces its
 *      temporary row). When it refused for good (a 403, a 404, a 422, a 409), the cache goes back to what it was and a toast
 *      says why, in the server's own sentence. Whatever the answer, the module's queries are then marked stale, so every screen
 *      ends up with what the server holds.
 *
 * The handlers (declared in the manifest) know no screen: they use the query client of the last screen that wrote
 * (`bindActivityClient`). After a restart that has not mounted an activity screen yet, a refusal changes nothing on screen and
 * the next read of a list corrects it (a temporary row is only ever in the cache, never on the server).
 *
 * Nothing here keeps or logs a name: only ids, counts and the server's own sentences.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import type { Person } from '@/features/workflow';
import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import {
  CREATE_KIND,
  DELETE_KIND,
  MOVE_KIND,
  UPDATE_KIND,
  createEntry,
  deleteEntry,
  enqueue,
  moveEntry,
  updateEntry,
} from './api';
import { findActivity, lowestCachedId, removeActivity, removeTemporary, syncActivity } from './cache';
import { afterWriteKeys } from './keys';
import { movedActivity } from './move';
import { applyBody, momentsOf, parseActivity } from './schemas';
import type { Activity, ActivityBody, MoveBody } from './types';

export { isWaiting } from './types';

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";
/** Said when the server refused for a reason the app has no words for and sent no sentence of its own. */
export const REFUSED_FALLBACK = "That didn't go through. Try again.";

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount (`useBindActivityClient`). */
export function bindActivityClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindActivityClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindActivityClient(client);
  }, [client]);
  return client;
}

interface Saved {
  kind: string;
  /** The id of the activity the write is about (the temporary one for a create). */
  id: number;
  /** The activity as it was before the change. Not kept for a create. */
  before?: Activity;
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
export function resetOutboxState(): void {
  saved.clear();
  boundClient = null;
  tempCounter = 0;
}

// What one person changed must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('activity.outbox', () => {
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
  const field = error.fields ? Object.values(error.fields).find((lines) => Array.isArray(lines) && typeof lines[0] === 'string' && lines[0].trim() !== '') : undefined;
  if (field) return field[0].trim();
  const own = error.message?.trim();
  return own ? own : REFUSED_FALLBACK;
}

/** The activity id an entry is about, from its path (`/activities/12` or `/activities/12/move`), or null for a create. */
export function activityIdOf(entry: Pick<OutboxEntry, 'path'>): number | null {
  const match = /^\/activities\/(\d+)(?:\/move)?$/.exec(entry.path);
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
    if (note) removeActivity(client, note.id);
    else removeTemporary(client);
  }
  if (entry.kind !== DELETE_KIND) {
    const activity = parseActivity(data);
    if (activity) syncActivity(client, activity, { detail: true });
  }
  refresh(client, activityIdOf(entry) ?? undefined);
}

function refused(entry: OutboxEntry, error: OutboxError): void {
  const note = saved.get(entry.id);
  saved.delete(entry.id);
  const client = boundClient;
  if (client) {
    if (entry.kind === CREATE_KIND) {
      if (note) removeActivity(client, note.id);
      else removeTemporary(client);
    } else if (note?.before && !(entry.kind === DELETE_KIND && error.status === 404)) {
      // A delete the server could not find is what the person wanted: the activity stays gone.
      syncActivity(client, note.before);
    }
    refresh(client, note && note.id > 0 ? note.id : (activityIdOf(entry) ?? undefined));
  }
  toast({ message: sentenceOf(error), tone: 'danger' });
  forget(entry);
}

const handler: OutboxHandler = {
  onDone: (entry, data) => accepted(entry, data),
  onRejected: (entry, error) => refused(entry, error),
};

/** The manifest's `outbox` map for this part. Part 2 adds the kinds of its own writes. */
export const activityOutbox: Record<string, OutboxHandler> = {
  [CREATE_KIND]: handler,
  [UPDATE_KIND]: handler,
  [DELETE_KIND]: handler,
  [MOVE_KIND]: handler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/** Puts the screen's activity back and says so when the phone could not save the write. */
function notSaved(undo: () => void): null {
  undo();
  toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
  return null;
}

export interface CreateRequest {
  /** The screen's query client. It is kept for the outbox handlers. */
  client: QueryClient;
  body: ActivityBody;
  /** The signed-in person: the temporary row says they made it. */
  person: Person | null;
}

/**
 * Adds an activity. It shows on screen before this returns (a row with a temporary id); the write follows through the outbox.
 * Answers the outbox entry's id, or null when nothing could be saved (the row is taken away and a toast says so). Never
 * rejects.
 */
export async function requestCreate({ client, body, person }: CreateRequest): Promise<string | null> {
  bindActivityClient(client);
  const { start_at, end_at } = momentsOf(body);
  const temporary: Activity = {
    id: nextTempId(client),
    title: body.title,
    description: body.description ?? null,
    location: body.location ?? null,
    is_all_day: body.is_all_day,
    start_at,
    end_at,
    track_attendance: body.track_attendance,
    created_by: person,
    can: { manage: true, mark_attendance: false },
  };
  if (start_at !== '') syncActivity(client, temporary);
  try {
    const entryId = await enqueue(createEntry(body));
    saved.set(entryId, { kind: CREATE_KIND, id: temporary.id });
    return entryId;
  } catch {
    return notSaved(() => removeActivity(client, temporary.id));
  }
}

export interface ChangeRequest {
  client: QueryClient;
  /** The activity the person acted on. The cache's own copy, when it has one, is what a refusal puts back. */
  activity: Activity;
}

/** Saves the whole form of an activity. Same promise as `requestCreate`. */
export async function requestUpdate({ client, activity, body }: ChangeRequest & { body: ActivityBody }): Promise<string | null> {
  bindActivityClient(client);
  const before = findActivity(client, activity.id) ?? activity;
  syncActivity(client, applyBody(before, body));
  try {
    const entryId = await enqueue(updateEntry(activity.id, body));
    saved.set(entryId, { kind: UPDATE_KIND, id: activity.id, before });
    return entryId;
  } catch {
    return notSaved(() => syncActivity(client, before));
  }
}

/** Deletes an activity. It leaves every list at once; a refusal brings it back. Same promise as `requestCreate`. */
export async function requestDelete({ client, activity }: ChangeRequest): Promise<string | null> {
  bindActivityClient(client);
  const before = findActivity(client, activity.id) ?? activity;
  removeActivity(client, activity.id);
  try {
    const entryId = await enqueue(deleteEntry(activity.id));
    saved.set(entryId, { kind: DELETE_KIND, id: activity.id, before });
    return entryId;
  } catch {
    return notSaved(() => syncActivity(client, before));
  }
}

/** Moves an activity (a drop on a day, or the "Move to..." sheet). It shows in its new place at once. Same promise as `requestCreate`. */
export async function requestMove({ client, activity, body }: ChangeRequest & { body: MoveBody }): Promise<string | null> {
  bindActivityClient(client);
  const before = findActivity(client, activity.id) ?? activity;
  syncActivity(client, movedActivity(before, body));
  try {
    const entryId = await enqueue(moveEntry(activity.id, body));
    saved.set(entryId, { kind: MOVE_KIND, id: activity.id, before });
    return entryId;
  } catch {
    return notSaved(() => syncActivity(client, before));
  }
}
