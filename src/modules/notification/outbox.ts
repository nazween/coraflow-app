/**
 * Mark read and Mark all read (NOTIF-02, NOTIF-03): the optimistic change, the outbox write and its two answers.
 *
 *   1. The row (or every row) turns read at once, in the cached list; the unread number of the list and of the Inbox counts
 *      goes down with it, so the section count, the Inbox badge and the app icon follow in the same moment. Reads that were
 *      already on their way are cancelled first, so an answer that was asked for before the tap cannot paint the old state
 *      back.
 *   2. The write is queued (`read`: POST /notifications/{id}/read, `read_all`: POST /notifications/read-all). The outbox keeps
 *      it while the phone is offline and sends it with its own id as the Idempotency-Key, so a lost answer never repeats it.
 *   3. When the server refuses for good (404, 403, 422, a conflict) the rows turn unread again and the numbers go back.
 *   4. Either way, once no other read of this person is waiting in the outbox, the list and the counts are asked again: that
 *      makes up for the reads step 1 cancelled, so a new notification that was on its way is not lost, and the screen ends up
 *      with what the server holds.
 *
 * The outbox handler (declared in the manifest) knows no screen: it uses the query client of the last screen or hook that
 * made a change (`bindNotificationClient`). After a restart that has not mounted one yet, a refusal changes nothing on screen
 * and the next read of the list corrects it.
 *
 * Nothing here keeps or logs a title or a message: only ids and numbers.
 */
import type { InfiniteData, QueryClient } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import { getOutbox, type OutboxEntry, type OutboxHandler, type OutboxState } from '@/lib/outbox';
import { invalidateForNotice, type ApiPage } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { READ_ALL_KIND, READ_ALL_PATH, READ_KIND, idOfReadPath, readPath } from './api';
import { INBOX_COUNTS_KEY, NOTIFICATION_LIST_ROOT, NOTIFICATION_MODULE, UNREAD_COUNT_KEY } from './keys';
import { parseInboxCounts, type NotificationItem, type NotificationPageMeta } from './schemas';

export const READ_FAILED_MESSAGE = "We couldn't mark that as read. It is unread again.";
export const READ_ALL_FAILED_MESSAGE = "We couldn't mark everything as read. They are unread again.";

type ListData = InfiniteData<ApiPage<NotificationItem[], NotificationPageMeta>, string | undefined>;

let boundClient: QueryClient | null = null;

/** What a `read_all` entry turned read, by outbox entry id: where a refusal puts it back. */
const readAllUndo = new Map<string, { ids: number[]; unread: number }>();

/** Remembers the query client the handler should put an answer into. Screens and hooks call it as they mount. */
export function bindNotificationClient(client: QueryClient): void {
  boundClient = client;
}

/** Forgets the bound client and every saved state. For the tests. */
export function resetNotificationOutboxState(): void {
  boundClient = null;
  readAllUndo.clear();
}

// What a refused Mark all read would put back belongs to the person who tapped it. The bound client stays: the hooks that bound
// it are still mounted after a sign-out, and they bind again only when the client changes. The module list is loaded when the app
// starts, so this exists before anybody signs in.
registerWipeHook('notification.outbox', () => {
  readAllUndo.clear();
});

// ---------------------------------------------------------------------------------------------------------
// Walking the cache
// ---------------------------------------------------------------------------------------------------------

function isListData(data: unknown): data is ListData {
  return typeof data === 'object' && data !== null && Array.isArray((data as ListData).pages);
}

function listQueries(client: QueryClient) {
  return client.getQueryCache().findAll({ queryKey: [...NOTIFICATION_LIST_ROOT] });
}

/** Every loaded row of every cached list, in order. */
export function cachedRows(client: QueryClient): NotificationItem[] {
  const rows: NotificationItem[] = [];
  for (const query of listQueries(client)) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    for (const page of data.pages) if (page && Array.isArray(page.data)) rows.push(...page.data);
  }
  return rows;
}

/**
 * Applies `change` to every cached row. `change` answers the same object for a row it leaves alone. A query is written only
 * when a row changed, and it keeps its age, so a tap does not make the list look freshly fetched. `unread` turns the page's
 * `unread_count` into its new value given the number of rows that changed. Answers how many rows changed.
 */
function patchRows(
  client: QueryClient,
  change: (row: NotificationItem) => NotificationItem,
  unread: (current: number, changed: number) => number,
  /** Writes the page's `unread_count` even when no loaded row changed (Mark all read with unread rows beyond the loaded pages). */
  touchMeta = false,
): number {
  let total = 0;
  for (const query of listQueries(client)) {
    const data = query.state.data;
    if (!isListData(data)) continue;
    let changed = 0;
    const pages = data.pages.map((page) => {
      if (!page || !Array.isArray(page.data)) return page;
      const rows = page.data.map((row) => {
        const next = change(row);
        if (next !== row) changed += 1;
        return next;
      });
      return { ...page, data: rows };
    });
    if (changed === 0 && !touchMeta) continue;
    const withMeta = pages.map((page) => {
      const current = page?.meta?.unread_count;
      return typeof current === 'number' ? { ...page, meta: { ...page.meta, unread_count: unread(current, changed) } } : page;
    });
    client.setQueryData(query.queryKey, { ...data, pages: withMeta }, { updatedAt: query.state.dataUpdatedAt });
    total += changed;
  }
  return total;
}

const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** Moves the unread number and the badge of the cached Inbox counts by `delta`. Nothing happens while no counts are cached. */
function moveCounts(client: QueryClient, delta: number): void {
  if (delta === 0) return;
  const key = [...INBOX_COUNTS_KEY];
  const current = client.getQueryData<ApiPage<unknown, ApiMeta>>(key);
  if (typeof current !== 'object' || current === null) return;
  // The answer is changed where it is, not rebuilt: the other readers of this cache entry keep every field the server sent.
  const raw = typeof current.data === 'object' && current.data !== null ? (current.data as Record<string, unknown>) : {};
  const old = typeof raw.counts === 'object' && raw.counts !== null ? (raw.counts as Record<string, unknown>) : {};
  const next = {
    ...raw,
    counts: { ...old, [UNREAD_COUNT_KEY]: Math.max(0, number(old[UNREAD_COUNT_KEY]) + delta) },
    badge: Math.max(0, number(raw.badge) + delta),
  };
  client.setQueryData(key, { ...current, data: next }, { updatedAt: client.getQueryState(key)?.dataUpdatedAt });
}

/** The unread number the cache knows: the counts first, else the list's own, else undefined. */
export function cachedUnread(client: QueryClient): number | undefined {
  const counts = client.getQueryData<ApiPage<unknown, ApiMeta>>([...INBOX_COUNTS_KEY]);
  if (typeof counts === 'object' && counts !== null) {
    const known = parseInboxCounts(counts.data).counts[UNREAD_COUNT_KEY];
    if (typeof known === 'number') return known;
  }
  for (const query of listQueries(client)) {
    const data = query.state.data;
    const first = isListData(data) ? data.pages[0]?.meta?.unread_count : undefined;
    if (typeof first === 'number') return first;
  }
  return undefined;
}

function stopReads(client: QueryClient): void {
  void client.cancelQueries({ queryKey: [...NOTIFICATION_LIST_ROOT] });
  void client.cancelQueries({ queryKey: [...INBOX_COUNTS_KEY] });
}

/** Turns the given rows read in the cache and lowers the numbers by the rows that really changed. Answers that number. */
function applyRead(client: QueryClient, ids: ReadonlySet<number>): number {
  const readAt = new Date().toISOString();
  const changed = patchRows(
    client,
    (row) => (ids.has(row.id) && row.readAt === null ? { ...row, readAt } : row),
    (current, n) => Math.max(0, current - n),
  );
  moveCounts(client, -changed);
  return changed;
}

/** Puts the given rows back to unread and raises the numbers by `delta` (the amount that was taken off). */
function restoreUnread(client: QueryClient, ids: ReadonlySet<number>, delta: number): void {
  patchRows(
    client,
    (row) => (ids.has(row.id) && row.readAt !== null ? { ...row, readAt: null } : row),
    (current) => current + delta,
    // A refused Mark all read puts the unread number back even when none of the loaded rows was unread.
    delta > 0 && ids.size === 0,
  );
  moveCounts(client, delta);
}

function askAgain(client: QueryClient): void {
  void invalidateForNotice(client, [[...NOTIFICATION_LIST_ROOT], [...INBOX_COUNTS_KEY]]);
}

const WAITING_STATES: OutboxState[] = ['pending', 'sending'];

/**
 * Asks the server again for the list and the counts once no Mark read or Mark all read of this person is still waiting in
 * the outbox. Each write cancelled the reads that were on their way when it was made (`stopReads`), so the answer of a write
 * (done or refused) is where those reads are made up for. A queue of reads refetches once, after its last write: an answer
 * asked for earlier would show rows the server has not been told about yet as unread again.
 */
async function askAgainWhenSettled(client: QueryClient): Promise<void> {
  const outbox = getOutbox();
  if (outbox) {
    try {
      const waiting = await outbox.list({ module: NOTIFICATION_MODULE, states: WAITING_STATES });
      if (waiting.some((entry) => entry.kind === READ_KIND || entry.kind === READ_ALL_KIND)) return;
    } catch {
      // The queue could not be read: ask now rather than never.
    }
  }
  askAgain(client);
}

// ---------------------------------------------------------------------------------------------------------
// Mark read
// ---------------------------------------------------------------------------------------------------------

/**
 * Marks one notification read. The row turns read before this returns; the write follows through the outbox. Answers true
 * when a write was queued, false when there was nothing to do (the row is read already) or it could not be saved (the row is
 * put back and a toast says so). Never rejects.
 */
export async function markNotificationRead(client: QueryClient, item: Pick<NotificationItem, 'id' | 'readAt'>): Promise<boolean> {
  boundClient = client;
  if (item.readAt !== null) return false;
  // An earlier tap (or a notice) may have made it read since the screen drew the row.
  const cached = cachedRows(client).find((row) => row.id === item.id);
  if (cached && cached.readAt !== null) return false;

  stopReads(client);
  const changed = applyRead(client, new Set([item.id]));
  const outbox = getOutbox();
  if (!outbox) {
    restoreUnread(client, new Set([item.id]), changed);
    toast({ message: READ_FAILED_MESSAGE, tone: 'danger' });
    return false;
  }
  try {
    await outbox.enqueue({ module: NOTIFICATION_MODULE, kind: READ_KIND, method: 'POST', path: readPath(item.id) });
    return true;
  } catch {
    restoreUnread(client, new Set([item.id]), changed);
    toast({ message: READ_FAILED_MESSAGE, tone: 'danger' });
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Mark all read
// ---------------------------------------------------------------------------------------------------------

/**
 * Marks every notification read. Every loaded row turns read and the unread numbers go to 0 before this returns. The server
 * may hold more unread rows than the pages loaded; the one write covers them all. Same answers as `markNotificationRead`.
 */
export async function markAllNotificationsRead(client: QueryClient): Promise<boolean> {
  boundClient = client;
  const unreadIds = cachedRows(client)
    .filter((row) => row.readAt === null)
    .map((row) => row.id);
  const known = cachedUnread(client);
  if (unreadIds.length === 0 && (known ?? 0) === 0) return false;
  // What this tap takes off the numbers: all of them, as the cache knows them.
  const unread = Math.max(known ?? 0, unreadIds.length);

  stopReads(client);
  const readAt = new Date().toISOString();
  patchRows(
    client,
    (row) => (row.readAt === null ? { ...row, readAt } : row),
    () => 0,
    true,
  );
  moveCounts(client, -unread);

  const undo = () => restoreUnread(client, new Set(unreadIds), unread);
  const outbox = getOutbox();
  if (!outbox) {
    undo();
    toast({ message: READ_ALL_FAILED_MESSAGE, tone: 'danger' });
    return false;
  }
  try {
    const entryId = await outbox.enqueue({ module: NOTIFICATION_MODULE, kind: READ_ALL_KIND, method: 'POST', path: READ_ALL_PATH });
    readAllUndo.set(entryId, { ids: unreadIds, unread });
    return true;
  } catch {
    undo();
    toast({ message: READ_ALL_FAILED_MESSAGE, tone: 'danger' });
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------
// The outbox handlers (declared in the manifest)
// ---------------------------------------------------------------------------------------------------------

function rejectedRead(entry: OutboxEntry): void {
  const client = boundClient;
  const id = idOfReadPath(entry.path);
  if (client && id !== null) {
    // The row is read in the cache only if nothing else has changed it since: restore exactly that.
    const row = cachedRows(client).find((candidate) => candidate.id === id);
    if (row && row.readAt !== null) restoreUnread(client, new Set([id]), 1);
    void askAgainWhenSettled(client);
  }
  toast({ message: READ_FAILED_MESSAGE, tone: 'danger' });
}

function rejectedReadAll(entry: OutboxEntry): void {
  const client = boundClient;
  const undo = readAllUndo.get(entry.id);
  readAllUndo.delete(entry.id);
  if (client) {
    if (undo) restoreUnread(client, new Set(undo.ids), undo.unread);
    void askAgainWhenSettled(client);
  }
  toast({ message: READ_ALL_FAILED_MESSAGE, tone: 'danger' });
}

/** A write the server took: the cache already shows it; the reads it cancelled are asked again (see `askAgainWhenSettled`). */
function doneRead(): Promise<void> | void {
  const client = boundClient;
  if (client) return askAgainWhenSettled(client);
}

export const notificationOutbox: Record<string, OutboxHandler> = {
  [READ_KIND]: {
    onDone: () => doneRead(),
    onRejected: (entry) => rejectedRead(entry),
  },
  [READ_ALL_KIND]: {
    onDone: (entry) => {
      readAllUndo.delete(entry.id);
      return doneRead();
    },
    onRejected: (entry) => rejectedReadAll(entry),
  },
};
