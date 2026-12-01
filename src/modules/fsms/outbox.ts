/**
 * The one write of food safety that may happen offline: a saved line (`entry.save`, POST /fsms/write/save_entry).
 *
 *   1. The line is saved in the outbox, which sends it with its own id as the Idempotency-Key, so a lost answer never adds a
 *      second line (a kitchen with patchy signal sends the same line again and again until the answer comes). A line saved with
 *      no connection waits on the phone, and its tile says "Waiting to send".
 *   2. Nothing is changed in the query cache before the server answers: the tile shows the waiting line itself, from the outbox
 *      (`queuedLines`), so there is nothing to roll back. When the server refuses the line for good (a 422 with the website's
 *      own sentence, a 403) the entry is `dead`, the sentence is kept here (`refusalFor`) and in the store (the outbox itself keeps
 *      only the status and the code, so the tile would lose the sentence at a restart), the tile shows it, and the line stays
 *      editable: "Fix and send again" opens the form with the values that were sent. Throwing a refused line away asks first
 *      (`dismissRefused`): what was typed is lost for good.
 *   3. Whatever the answer, the boards, records, day logs, sheets and reports are marked stale so every screen ends up with what
 *      the server holds.
 *
 * Verify, reject, reopen, delete, submit, settings and access are online-only: they are plain calls from the screens, behind
 * confirm(), and the server's refusal sentence is shown as it comes.
 *
 * The handler (declared in the manifest) knows no screen: it uses the query client of the last screen that wrote
 * (`bindFsmsClient`). Nothing here keeps or logs a name or a value: only ids and the server's sentences.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { kv, registerWipeHook } from '@/lib/storage';
import { confirm, toast } from '@/ui';

import { ENTRY_SAVE_KIND, FSMS_MODULE, saveEntryEntry, type SaveEntryBody } from './api';
import { periodStart } from './board/dates';
import { afterWriteKeys } from './keys';
import { parseSaveResult, type FsmsTile } from './schemas';

export { ENTRY_SAVE_KIND };

export const NOT_SAVED_MESSAGE = "We couldn't save that on this phone. Try again.";
export const SAVED_MESSAGE = 'Saved';
export const SAVED_DEVIATION_MESSAGE = 'Saved as a deviation with its corrective action';
export const UNCHANGED_MESSAGE = 'Nothing changed';
export const REFUSED_FALLBACK = 'The server did not accept this entry.';

let boundClient: QueryClient | null = null;

/** Remembers the query client the handler should refresh. Screens call it as they mount (`useBindFsmsClient`). */
export function bindFsmsClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to this module for as long as the screen is mounted. */
export function useBindFsmsClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindFsmsClient(client);
  }, [client]);
  return client;
}

// ---------------------------------------------------------------------------------------------------------
// The sentences of refused lines
// ---------------------------------------------------------------------------------------------------------

/**
 * The server's sentence for each refused entry, by entry id. A copy of each is in the store under `fsms.refusal.<entry id>` (the
 * store is the person's own and is cleared when they sign out), so the sentence is still there after a restart.
 */
const refusals = new Map<string, string>();
/** The refused entries whose stored sentence was read in this session, or is being read: each is read once, until its sentence is forgotten. */
const readBack = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

const refusalKey = (entryId: string) => `fsms.refusal.${entryId}`;

function changed(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The sentence the server gave for a refused entry, or null while it is not known (none was given, or it has not been read back yet). */
export function refusalFor(entryId: string): string | null {
  return refusals.get(entryId) ?? null;
}

/**
 * Reads a refused line's sentence back from the store when it is not in memory, which is the case after a restart. The screen is
 * drawn again once the sentence is in.
 */
function readSentenceBack(entryId: string): void {
  if (refusals.has(entryId) || readBack.has(entryId)) return;
  readBack.add(entryId);
  kv.get<string>(refusalKey(entryId)).then(
    (stored) => {
      // Forgotten, or the person signed out, while the store was being read: nothing comes back.
      if (!readBack.has(entryId) || typeof stored !== 'string' || stored === '') return;
      refusals.set(entryId, stored);
      changed();
    },
    () => undefined,
  );
}

/**
 * Keeps a screen in step with the sentences of the refused lines it shows (`refusalFor`): it is drawn again when one arrives or is
 * forgotten, and the sentences of refused lines that are not in memory are read back from the store.
 */
export function useRefusals(lines: readonly Pick<QueuedLine, 'entry' | 'refused'>[]): void {
  useSyncExternalStore(subscribe, () => version, () => version);
  const refused = lines.filter((line) => line.refused).map((line) => line.entry.id).join('\n');
  useEffect(() => {
    if (refused !== '') for (const entryId of refused.split('\n')) readSentenceBack(entryId);
  }, [refused]);
}

/** Forgets everything the handler holds. For the tests. */
export function resetOutboxState(): void {
  refusals.clear();
  readBack.clear();
  boundClient = null;
  changed();
}

// What one person's kitchen saved must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('fsms.outbox', () => {
  refusals.clear();
  readBack.clear();
  changed();
});

/** Forgets a refused line's sentence, in memory and in the store. */
function forget(entryId: string): void {
  refusals.delete(entryId);
  readBack.delete(entryId);
  changed();
  kv.remove(refusalKey(entryId)).catch(() => undefined);
}

function usable(message: unknown): string | null {
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/** The sentence for a refused line: the website's own (a 422 or 403 carries it as `message`), or words made from the status. */
export function refusalSentence(error: OutboxError): string {
  const message = usable(error.message);
  if (message) return message;
  const field = Object.values(error.fields ?? {})
    .flat()
    .find((item) => usable(item) !== null);
  if (field) return field.trim();
  if (error.status === 403) return "You can't save this entry.";
  return REFUSED_FALLBACK;
}

function refresh(client: QueryClient | null): void {
  if (client) void invalidateForNotice(client, afterWriteKeys());
}

// ---------------------------------------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------------------------------------

export const entrySaveHandler: OutboxHandler = {
  onDone(entry, data) {
    forget(entry.id);
    const result = parseSaveResult(data);
    if (result?.unchanged) toast({ message: UNCHANGED_MESSAGE, tone: 'info' });
    else if (result?.flag === 'deviation') toast({ message: SAVED_DEVIATION_MESSAGE, tone: 'info', icon: 'alert' });
    else toast({ message: SAVED_MESSAGE, tone: 'success' });
    refresh(boundClient);
  },
  onRejected(entry, error) {
    const sentence = refusalSentence(error);
    refusals.set(entry.id, sentence);
    readBack.add(entry.id);
    // Kept for after a restart. When the store cannot take it, the sentence lasts for this visit.
    kv.set(refusalKey(entry.id), sentence).catch(() => undefined);
    changed();
    toast({ message: sentence, tone: 'danger' });
    // The board may have moved on (a record locked, a day closed): look again so the tile shows the truth next to the sentence.
    refresh(boundClient);
  },
};

/** The manifest's `outbox` map. */
export const fsmsOutbox: Record<string, OutboxHandler> = {
  [ENTRY_SAVE_KIND]: entrySaveHandler,
};

// ---------------------------------------------------------------------------------------------------------
// What the screens call
// ---------------------------------------------------------------------------------------------------------

/**
 * Saves a line on the phone for sending. Answers the entry id, or null when it could not be saved (a toast says so). The line is
 * sent in the background: at once with a connection, as soon as the phone is back online without one.
 */
export async function sendSaveEntry(client: QueryClient, body: SaveEntryBody): Promise<string | null> {
  bindFsmsClient(client);
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  try {
    return await outbox.enqueue(saveEntryEntry(body));
  } catch {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** Forgets a refused entry (after its Dismiss, or after its values were sent again), and its sentence with it. */
export async function dismissEntry(entryId: string): Promise<void> {
  try {
    await getOutbox()?.dismiss(entryId);
  } catch {
    // The row stays; nothing was lost.
  }
  forget(entryId);
}

/**
 * Throws away a line the server refused, after asking first: what was typed is lost for good. Answers whether it was thrown away.
 * The two places that show a refused line (a tile of the board, the record under its lines) both go through here.
 */
export async function dismissRefused(entryId: string): Promise<boolean> {
  const yes = await confirm({ title: 'Throw this line away?', message: 'What you typed will be lost.', confirmLabel: 'Throw away', destructive: true });
  if (!yes) return false;
  await dismissEntry(entryId);
  return true;
}

// ---------------------------------------------------------------------------------------------------------
// Entries of this module, read back for the tiles
// ---------------------------------------------------------------------------------------------------------

/** A saved line of the outbox: its entry and the body that was queued. */
export interface QueuedLine {
  entry: OutboxEntry;
  body: SaveEntryBody;
  /** Sent or about to be: "Waiting to send". */
  waiting: boolean;
  /** Refused for good: the sentence is on the tile and the line can be fixed. */
  refused: boolean;
}

/** What of a tile decides which lines are its own. */
type TileIdentity = Pick<FsmsTile, 'form' | 'unit_id' | 'service' | 'cadence' | 'date'>;

/** Whether a line was saved for a tile: the same outlet, form, unit and service, on a day of the tile's period. */
function isOfTile(line: QueuedLine, tile: TileIdentity, outletId: number): boolean {
  return (
    line.body.outlet_id === outletId &&
    line.body.form === tile.form &&
    (line.body.unit_id ?? null) === tile.unit_id &&
    (line.body.service ?? null) === tile.service &&
    periodStart(tile.cadence, line.body.date) === tile.date
  );
}

/**
 * The queued lines of one tile, oldest first: what the board shows on its card, and what the record of that tile shows under its
 * lines. A line the board was not open on the day of (a day that has passed, a service that is over) belongs to the tile of that day.
 */
export function linesOfTile(lines: readonly QueuedLine[], tile: TileIdentity, outletId: number | null): QueuedLine[] {
  return outletId === null ? [] : lines.filter((line) => isOfTile(line, tile, outletId));
}

function bodyOf(value: unknown): SaveEntryBody | null {
  if (typeof value !== 'object' || value === null) return null;
  const body = value as Partial<SaveEntryBody>;
  if (typeof body.form !== 'string' || typeof body.outlet_id !== 'number' || typeof body.date !== 'string') return null;
  if (typeof body.data !== 'object' || body.data === null) return null;
  return body as SaveEntryBody;
}

/** The lines among the outbox's entries that are `entry.save` of this module and have a body this module made. Oldest first. */
export function queuedLines(entries: readonly OutboxEntry[]): QueuedLine[] {
  const lines: QueuedLine[] = [];
  for (const entry of entries) {
    if (entry.module !== FSMS_MODULE || entry.kind !== ENTRY_SAVE_KIND) continue;
    const body = bodyOf(entry.body);
    if (!body) continue;
    if (entry.state === 'pending' || entry.state === 'sending') lines.push({ entry, body, waiting: true, refused: false });
    else if (entry.state === 'dead') lines.push({ entry, body, waiting: false, refused: true });
  }
  return lines;
}
