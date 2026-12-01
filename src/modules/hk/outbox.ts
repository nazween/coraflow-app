/**
 * The outbox handlers of the housekeeping module: what happens when a write that waited on the phone is answered, and the same for a
 * live write that was answered at once (`live.ts`).
 *
 *   - An answer (`onDone`) puts the visit (or the notes) the server returned into the cached My rooms answers, so the screen has the
 *     server's id, times and labels without another read. (The Admin Home's housekeeping card is moved by the change notice the server
 *     sends to the admins, not by this phone.) A repeat the server acknowledged (`duplicate: true`) is an answer like any other; a visit that is `null` was reset
 *     since, so the service opens again.
 *   - A refusal (`onRejected`: 403, 404, 409, 422 including `stale_action`) is recorded in `rejections.ts` with the server's sentence,
 *     the change is rolled back by reading My rooms again (the cache never held the change: the screen laid it over the answer, and a
 *     refused entry leaves that list), and a toast says so for the case that the screen is not open. The dead entry is then dismissed:
 *     the store has what the person needs. A write that died because the write before it was refused (`dependency_failed`, see live.ts)
 *     is rolled back the same way but not recorded again: the first refusal already says why, once.
 *
 * The handlers know no screen. They use the query client of the last screen that bound one (`bindHkClient`, as the exit pass module
 * does). After a restart that has not mounted a screen yet, an answer changes nothing on screen and the next read corrects it.
 *
 * The Minibar's two kinds are declared here, because the manifest is the core task's, but their screens are the Minibar task's: the
 * handlers only record a refusal and read the Minibar again, which is also what "a 409 on a minibar card reloads the card" needs.
 */
import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { toast } from '@/ui';

import {
  KIND_AUTOSAVE,
  KIND_IN,
  KIND_MINIBAR_SAVE,
  KIND_MINIBAR_SECOND,
  KIND_NOTE,
  KIND_OUT,
  KIND_SAVE,
  type AttendantKind,
} from './api';
import { MINIBAR_ROOT } from './keys';
import { DEPENDENCY_FAILED, recordRejection, rejectionFromError, type ErrorLike, type RejectionContext } from './rejections';
import { forgetEntry, subjectOfEntry } from './live';
import { clearVisit, invalidateRooms, mergeNotes, mergeVisit, roomOfVisit } from './rooms/cache';
import { endInflight } from './rooms/pending';
import { parseNoteAnswer, parseVisitAnswer, type Slot } from './schemas';

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers write into. Screens call it as they mount (`useBindHkClient`). */
export function bindHkClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindHkClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindHkClient(client);
  }, [client]);
  return client;
}

/** Forgets the bound client. For the tests. */
export function resetHkOutbox(): void {
  boundClient = null;
}

function bodyOf(entry: Pick<OutboxEntry, 'body'>): Record<string, unknown> {
  return typeof entry.body === 'object' && entry.body !== null ? (entry.body as Record<string, unknown>) : {};
}

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : value === undefined || value === null ? null : String(value));

function isSlot(value: unknown): value is Slot {
  return value === 'morning' || value === 'evening';
}

const isVisitKind = (kind: string) => kind === KIND_IN || kind === KIND_OUT || kind === KIND_AUTOSAVE || kind === KIND_SAVE;

/**
 * The room an entry is about. Its body names it, unless it names its visit by `visit_id` only (every write after a Room in that went
 * through): then the room this phone remembered when it saved the entry (`live.ts`), else the room of that visit in the cached rooms
 * answer (after a restart). The person must hear WHICH room was rolled back.
 */
function roomOf(kind: string, entryId: string | undefined, body: Record<string, unknown>): string | null {
  const named = text(body.room_no);
  if (named || !isVisitKind(kind)) return named;
  const remembered = entryId ? subjectOfEntry(entryId) : null;
  if (remembered) return remembered.room_no;
  return typeof body.visit_id === 'number' && boundClient ? roomOfVisit(boundClient, body.visit_id) : null;
}

/** Where a refusal is about: the room (and Minibar card) an entry names. */
function contextOf(kind: string, body: Record<string, unknown>, path?: string, entryId?: string): RejectionContext {
  const card = kind === KIND_MINIBAR_SAVE || kind === KIND_MINIBAR_SECOND ? (/\/minibar\/([^/]+)/.exec(path ?? '')?.[1] ?? text(body.entry)) : null;
  return {
    room_no: roomOf(kind, entryId, body),
    card,
    text: kind === KIND_NOTE && typeof body.body === 'string' ? body.body : null,
  };
}

// ---------------------------------------------------------------------------------------------------------
// An answer
// ---------------------------------------------------------------------------------------------------------

/**
 * Takes the answer of a write into the cache. `body` is what was sent (it names the room, service or visit a `visit: null` answer is
 * about). Used for entries answered by the outbox and for live writes answered at once.
 */
export function applyAnswer(client: QueryClient, kind: string, body: Record<string, unknown>, data: unknown): void {
  if (kind === KIND_NOTE) {
    const answer = parseNoteAnswer(data);
    const roomNo = text(body.room_no);
    if (roomNo && answer.notes) mergeNotes(client, roomNo, answer.notes, answer.date);
    else invalidateRooms(client);
  } else if (kind === KIND_IN || kind === KIND_OUT || kind === KIND_AUTOSAVE || kind === KIND_SAVE) {
    const answer = parseVisitAnswer(data);
    if (answer.visit) {
      mergeVisit(client, answer.visit);
    } else if (answer.hasVisit) {
      // Sent before and reset since: the service is open again.
      clearVisit(client, {
        roomNo: text(body.room_no) ?? undefined,
        slot: isSlot(body.slot) ? body.slot : undefined,
        visitId: typeof body.visit_id === 'number' ? body.visit_id : undefined,
      });
    } else {
      invalidateRooms(client);
    }
  } else if (kind === KIND_MINIBAR_SAVE || kind === KIND_MINIBAR_SECOND) {
    void client.invalidateQueries({ queryKey: MINIBAR_ROOT, refetchType: 'active' });
  }
}

// ---------------------------------------------------------------------------------------------------------
// A refusal
// ---------------------------------------------------------------------------------------------------------

/**
 * Records a refusal and rolls the change back. `announce` adds a toast, for a refusal that arrives later (from the outbox) when the
 * person may be looking at something else.
 *
 * A write that died because the write it depends on was refused (`dependency_failed`, master plan section 9.5) is rolled back like any
 * other, but it is not a refusal of its own: that first write was already recorded, with the server's sentence, for the same room. One
 * cause, one banner.
 */
export function refuse(
  client: QueryClient | null,
  kind: string,
  error: ErrorLike,
  context: RejectionContext,
  options: { announce?: boolean } = {},
): void {
  if (error.code !== DEPENDENCY_FAILED) {
    const rejection = recordRejection(rejectionFromError(kind, error, context));
    if (options.announce) {
      const room = rejection.room_no ? `Room ${rejection.room_no}: ` : '';
      toast({ message: `${room}${rejection.message}`, tone: 'danger' });
    }
  }
  if (client) {
    if (kind === KIND_MINIBAR_SAVE || kind === KIND_MINIBAR_SECOND) {
      void client.invalidateQueries({ queryKey: MINIBAR_ROOT, refetchType: 'active' });
    } else {
      invalidateRooms(client);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// The handlers
// ---------------------------------------------------------------------------------------------------------

function handlerFor(kind: string): OutboxHandler {
  return {
    onDone(entry: OutboxEntry, data: unknown) {
      const body = bodyOf(entry);
      const uid = text(body.client_uid);
      if (uid) endInflight(uid);
      forgetEntry(entry.id);
      if (boundClient) applyAnswer(boundClient, kind, body, data);
    },
    onRejected(entry: OutboxEntry, error: OutboxError) {
      const body = bodyOf(entry);
      const uid = text(body.client_uid);
      if (uid) endInflight(uid);
      refuse(boundClient, kind, error, contextOf(kind, body, entry.path, entry.id), { announce: true });
      forgetEntry(entry.id);
      // Everything the person needs is in the rejection store now; the dead entry is of no further use.
      void getOutbox()
        ?.dismiss(entry.id)
        .catch(() => undefined);
    },
  };
}

/** The manifest's `outbox` map: one handler per kind of change of the module. */
export const hkOutbox: Record<string, OutboxHandler> = {
  [KIND_IN]: handlerFor(KIND_IN),
  [KIND_OUT]: handlerFor(KIND_OUT),
  [KIND_AUTOSAVE]: handlerFor(KIND_AUTOSAVE),
  [KIND_SAVE]: handlerFor(KIND_SAVE),
  [KIND_NOTE]: handlerFor(KIND_NOTE),
  [KIND_MINIBAR_SAVE]: handlerFor(KIND_MINIBAR_SAVE),
  [KIND_MINIBAR_SECOND]: handlerFor(KIND_MINIBAR_SECOND),
};

/** The kinds the My rooms screen writes (for the types of callers). */
export type { AttendantKind };
