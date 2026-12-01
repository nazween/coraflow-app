/**
 * Reordering the quick-action tiles (HOME-03): the optimistic change, the outbox write and its two answers, and the writing of
 * the order into the cached summaries.
 *
 *   1. The new order shows at once, in every cached `['home', 'summary', ...]` entry (the saved order is the person's own, so
 *      every layout shows it).
 *   2. The write is queued (kind `reorder`, PUT /me/quick-actions {order}). A newer reorder replaces an older one that has not
 *      been tried yet: the older entry is cancelled and the new one queued. The server takes the whole list, so a retry and a
 *      lost answer are harmless.
 *   3. When the server accepts it, the order it answered with (its normalised list: the saved ids, then every missing default)
 *      is written into every cached entry. When it refuses for good, the order goes back to what it was before the first unsent
 *      change (when that is still known and no newer reorder waits) and a toast says so; Home is then asked for again, so the
 *      server's saved order comes back also when there was nothing to put back (after a restart, or behind a newer reorder).
 *      The order is never read from `/me`.
 *
 * A read of GET /home can race the save: one that read the person's row before the save would paint the old order back. So
 *   - while a reorder of this session is still queued, a summary that lands gets the queued order written over it at once, and
 *   - when the save is accepted, Home reads that began before it are stopped and Home is asked for again.
 *
 * The handler knows no screen: it writes into the query client that the Home tab bound when it mounted (`bindHomeClient`). After
 * a restart with a reorder still waiting in the outbox, the answer is written as soon as Home has been shown. Nothing here keeps
 * or logs anything but tile ids and outbox entry ids.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { ApiMeta } from '@/lib/api';
import { getOutbox, type OutboxEntry, type OutboxHandler } from '@/lib/outbox';
import type { ApiPage } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { HOME_MODULE, HOME_SUMMARY_ROOT } from '../keys';
import type { HomeData } from '../types';
import { QUICK_ACTIONS_PATH, REORDER_KIND, parseOrderAnswer } from './api';

export const NOT_SAVED_MESSAGE = "We couldn't save that. Try again.";
export const REJECTED_MESSAGE = "Couldn't save your quick actions. They're back as they were.";
/** A refusal when there was no order to put back here: the saved order comes back with the next Home read. */
export const REJECTED_UNRESTORED_MESSAGE = "Couldn't save your quick actions.";

type Summary = ApiPage<HomeData, ApiMeta>;

let boundClient: QueryClient | null = null;
/** The outbox entry of the newest reorder that has not finished. An older entry's answer must not undo it. */
let newest: string | null = null;
/** The order each queued entry replaced, by entry id: where a refusal puts the tiles back. */
const baselines = new Map<string, string[]>();
/** The order each queued entry asks for, by entry id: what a summary that lands while it waits must still show. */
const queued = new Map<string, string[]>();
/** Stops listening to the bound client's cache. */
let unwatch: (() => void) | null = null;
/** The async part of a reorder runs one after the other, so a second one always finds the first one's entry to replace. */
let tail: Promise<unknown> = Promise.resolve();

/** Forgets the client and everything waiting to be confirmed. At sign-out and End shift (the outbox drops the writes then) and between tests. */
export function forgetQuickActionState(): void {
  unwatch?.();
  unwatch = null;
  boundClient = null;
  newest = null;
  baselines.clear();
  queued.clear();
  tail = Promise.resolve();
}

registerWipeHook('home.reorder', () => forgetQuickActionState());

/** Gives the outbox handler the client to write into. The Home tab calls it when it mounts. The same client twice changes nothing. */
export function bindHomeClient(client: QueryClient): void {
  if (boundClient === client && unwatch) return;
  unwatch?.();
  boundClient = client;
  unwatch = client.getQueryCache().subscribe((event) => {
    // Only a summary that came from the server (not one of our own writes) can carry an order from before the save.
    if (event.type !== 'updated' || event.action.type !== 'success' || event.action.manual) return;
    if (!isHomeSummaryKey(event.query.queryKey)) return;
    const order = newest === null ? undefined : queued.get(newest);
    if (order) writeOrderEverywhere(client, order);
  });
}

function isHomeSummaryKey(key: readonly unknown[]): boolean {
  return HOME_SUMMARY_ROOT.every((part, index) => key[index] === part);
}

/**
 * Home reads that began before the save (or the refusal) carry an order that is no longer right: stop them, then ask the layouts on
 * screen again.
 */
function refreshFromServer(client: QueryClient): void {
  void client
    .cancelQueries({ queryKey: [...HOME_SUMMARY_ROOT] })
    .then(() => client.invalidateQueries({ queryKey: [...HOME_SUMMARY_ROOT], refetchType: 'active' }))
    .catch(() => undefined);
}

// ---------------------------------------------------------------------------------------------------------
// The cache
// ---------------------------------------------------------------------------------------------------------

function isSummary(data: unknown): data is Summary {
  const page = data as Summary | undefined;
  return typeof page === 'object' && page !== null && typeof page.data === 'object' && page.data !== null && typeof page.data.quick_actions === 'object';
}

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** The order the cache shows for the layout on screen (`profile`), else any cached layout. Undefined when Home is not cached at all. */
export function readOrder(client: QueryClient, profile?: string): string[] | undefined {
  const entries = client.getQueryCache().findAll({ queryKey: [...HOME_SUMMARY_ROOT] });
  const wanted = entries.find((query) => (query.queryKey[2] ?? undefined) === profile);
  for (const query of wanted ? [wanted, ...entries] : entries) {
    const data = query.state.data;
    if (isSummary(data)) return [...data.data.quick_actions.order];
  }
  return undefined;
}

/**
 * Writes `order` into every cached summary, whichever layout it was asked for. An entry is written only when its order differs, and
 * keeps its age, so a reorder does not make the screen look freshly fetched.
 */
export function writeOrderEverywhere(client: QueryClient, order: readonly string[]): void {
  for (const query of client.getQueryCache().findAll({ queryKey: [...HOME_SUMMARY_ROOT] })) {
    const data = query.state.data;
    if (!isSummary(data) || same(data.data.quick_actions.order, order)) continue;
    const next: Summary = { ...data, data: { ...data.data, quick_actions: { ...data.data.quick_actions, order: [...order] } } };
    client.setQueryData(query.queryKey, next, { updatedAt: query.state.dataUpdatedAt });
  }
}

// ---------------------------------------------------------------------------------------------------------
// The change
// ---------------------------------------------------------------------------------------------------------

export interface ReorderRequest {
  /** The screen's query client. It is kept for the outbox handler. */
  client: QueryClient;
  /** The layout on screen (undefined: the person's own), to read the order that is shown now. */
  profile?: string;
  /** The whole new order: every id the server listed, in the new order. */
  order: readonly string[];
}

/**
 * Applies a new order and queues its write. The tiles change on screen before this returns. Answers the outbox entry's id, or null
 * when there was nothing to do (the same order) or nothing could be saved (the order is put back and a toast says so). Never rejects.
 */
export function requestReorder({ client, profile, order }: ReorderRequest): Promise<string | null> {
  bindHomeClient(client);
  const before = readOrder(client, profile);
  if (before === undefined || same(before, order)) return Promise.resolve(null);

  // At once: the new order, in every cached layout.
  writeOrderEverywhere(client, order);
  // A read that was already on its way carries the order from before the write: it must not paint it back.
  void client.cancelQueries({ queryKey: [...HOME_SUMMARY_ROOT] });

  const run = async (): Promise<string | null> => {
    const outbox = getOutbox();
    if (!outbox) return fail(client, before);
    let baseline = before;
    try {
      // A reorder that has not been tried yet is replaced by this one; the order the screen goes back to on a refusal is then the
      // one before that older reorder.
      let settled = false;
      for (const entry of await outbox.list({ module: HOME_MODULE, kind: REORDER_KIND, states: ['pending'] })) {
        const kept = baselines.get(entry.id);
        if (await outbox.cancel(entry.id)) {
          baselines.delete(entry.id);
          queued.delete(entry.id);
          if (newest === entry.id) newest = null;
          if (kept && !settled) {
            baseline = kept;
            settled = true;
          }
        }
      }
      const id = await outbox.enqueue({ module: HOME_MODULE, kind: REORDER_KIND, method: 'PUT', path: QUICK_ACTIONS_PATH, body: { order: [...order] } });
      baselines.set(id, baseline);
      queued.set(id, [...order]);
      newest = id;
      return id;
    } catch {
      return fail(client, baseline);
    }
  };
  const result = tail.then(run, run);
  tail = result;
  return result;
}

/** The reorder could not be saved: the order goes back and a toast says so. */
function fail(client: QueryClient, back: readonly string[]): null {
  writeOrderEverywhere(client, back);
  toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
  return null;
}

// ---------------------------------------------------------------------------------------------------------
// The outbox handler
// ---------------------------------------------------------------------------------------------------------

/** Whether a newer reorder than this entry's is still on its way: then this entry's answer changes nothing on screen. */
function supersededBy(entry: OutboxEntry): boolean {
  return newest !== null && newest !== entry.id;
}

/** The manifest's handler for the kind `reorder`: the server accepted the order, or refused it for good. */
export const reorderHandler: OutboxHandler = {
  onDone(entry: OutboxEntry, data: unknown) {
    baselines.delete(entry.id);
    queued.delete(entry.id);
    const later = supersededBy(entry);
    if (newest === entry.id) newest = null;
    // A newer reorder still on its way does the refresh when it is saved; refreshing now would show this older order.
    if (!boundClient || later) return;
    const answer = parseOrderAnswer(data);
    if (answer) writeOrderEverywhere(boundClient, answer);
    refreshFromServer(boundClient);
  },

  onRejected(entry: OutboxEntry) {
    const baseline = baselines.get(entry.id);
    baselines.delete(entry.id);
    queued.delete(entry.id);
    const later = supersededBy(entry);
    if (newest === entry.id) newest = null;
    // Only the newest reorder puts the tiles back; an older one that died changes nothing the newer one still wants.
    const restored = boundClient !== null && baseline !== undefined && !later;
    if (restored && boundClient && baseline) writeOrderEverywhere(boundClient, baseline);
    // The server's own order comes back in any case: the baseline may be an order that was never saved, or there may be none
    // (after a restart). A newer reorder still queued is written over what lands (see bindHomeClient).
    if (boundClient) refreshFromServer(boundClient);
    toast({ message: restored ? REJECTED_MESSAGE : REJECTED_UNRESTORED_MESSAGE, tone: 'danger' });
  },
};
