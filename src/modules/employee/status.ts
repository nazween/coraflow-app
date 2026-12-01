/**
 * Activate or deactivate a person: the one write of this module that goes through the outbox (plan section 9.5).
 *
 *   1. The change shows at once: the row leaves the list it no longer belongs to and the profile says the new status.
 *   2. The write waits five seconds in the outbox (`notBefore`) and a toast offers Undo for that time.
 *   3. Undo cancels the entry, so the server never hears of it, and puts the rows back.
 *   4. The server's answer comes back through the manifest's outbox handler: when it accepted, the lists and the detail
 *      are made stale; when it refused, the rows are put back and the server's own sentence is shown.
 *
 * The status is a target (`Active` or `Inactive`), never a toggle, so a retry after a lost answer cannot flip it twice
 * (decision D4). The handler knows no screen: it uses the query client of the screen that made the change (set by
 * `requestStatusChange`). After a restart there is no cache to put back, and the next list that opens loads fresh data.
 *
 * Both sides use it: HR here, and the head-of-department screens of task D-APP-02 with their own path.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { toast, UNDO_WINDOW_MS } from '@/ui';

import { statusPath } from './api';
import { EMPLOYEE_HOD_ROOT, employeeKeys } from './keys';
import type { EmployeeStatus } from './schemas';

/** The outbox kind of a status change, registered in the manifest. */
export const STATUS_KIND = 'employee.status';

export const ALREADY_SENT_MESSAGE = 'Already sent, so it can no longer be undone.';
export const NOT_SAVED_MESSAGE = "We couldn't save that. Try again.";
export const REJECTED_FALLBACK = "That change wasn't accepted.";

interface Saved {
  queryKey: QueryKey;
  data: unknown;
}

let boundClient: QueryClient | null = null;
const undoStates = new Map<string, Saved[]>();

/** Forgets the bound client and every saved state. Tests call it between cases. */
export function resetStatusStateForTests(): void {
  boundClient = null;
  undoStates.clear();
}

/** The caches to refresh once the server has answered, whichever way. */
function refresh(client: QueryClient): void {
  void invalidateForNotice(client, [employeeKeys.list(), employeeKeys.custom('detail'), [...EMPLOYEE_HOD_ROOT]]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** A row of a list or the detail: has an id and (for a person) a status. */
function isPerson(value: unknown): value is { id: number | string; status?: unknown } {
  return isRecord(value) && 'id' in value;
}

/** Which people a list shows, judged from its key: the HR list by its `status` filter, every head-of-department list as Active only. */
function listShows(queryKey: QueryKey): EmployeeStatus | null {
  if (queryKey[1] === 'hod') return 'Active';
  if (queryKey[1] === 'list') {
    const filters = queryKey[2];
    if (isRecord(filters)) {
      if (filters.status === 'active') return 'Active';
      if (filters.status === 'inactive') return 'Inactive';
    }
  }
  return null;
}

function sameId(a: unknown, b: number | string): boolean {
  return String(a) === String(b);
}

/** The rows of one page after the change: the person leaves a list that does not show the new status. */
function patchRows(rows: unknown[], id: number | string, target: EmployeeStatus, shows: EmployeeStatus | null): unknown[] {
  if (shows !== null && shows !== target) return rows.filter((row) => !(isPerson(row) && sameId(row.id, id)));
  return rows.map((row) => (isPerson(row) && sameId(row.id, id) && 'status' in row ? { ...row, status: target } : row));
}

function patchPage(page: unknown, id: number | string, target: EmployeeStatus, shows: EmployeeStatus | null): unknown {
  if (!isRecord(page)) return page;
  if (Array.isArray(page.data)) {
    const rows = patchRows(page.data, id, target, shows);
    if (rows.length === page.data.length && rows.every((row, index) => row === (page.data as unknown[])[index])) return page;
    const meta = isRecord(page.meta) ? page.meta : undefined;
    const removed = (page.data as unknown[]).length - rows.length;
    const nextMeta = meta && typeof meta.total === 'number' && removed > 0 ? { ...meta, total: Math.max(0, meta.total - removed) } : meta;
    return { ...page, data: rows, ...(nextMeta ? { meta: nextMeta } : {}) };
  }
  if (isPerson(page.data) && sameId(page.data.id, id) && 'status' in page.data) {
    return { ...page, data: { ...page.data, status: target } };
  }
  return page;
}

/** The cached data of one query after the change, or the same object when it is not affected. */
function patchData(queryKey: QueryKey, data: unknown, id: number | string, target: EmployeeStatus): unknown {
  if (!isRecord(data)) return data;
  const shows = listShows(queryKey);
  if (Array.isArray(data.pages)) {
    let changed = false;
    const pages = data.pages.map((page) => {
      const next = patchPage(page, id, target, shows);
      if (next !== page) changed = true;
      return next;
    });
    return changed ? { ...data, pages } : data;
  }
  return patchPage(data, id, target, shows);
}

/**
 * Shows the new status in every cached employee query. Answers what it changed, so that Undo and a refusal can put it back.
 * Queries it does not recognise are left alone and are refreshed when the server has answered.
 */
export function applyOptimisticStatus(client: QueryClient, id: number | string, target: EmployeeStatus): Saved[] {
  const saved: Saved[] = [];
  for (const query of client.getQueryCache().findAll({ queryKey: employeeKeys.all() })) {
    const data = query.state.data;
    if (data === undefined) continue;
    const next = patchData(query.queryKey, data, id, target);
    if (next !== data) {
      saved.push({ queryKey: query.queryKey, data });
      client.setQueryData(query.queryKey, next);
    }
  }
  return saved;
}

function restore(client: QueryClient, saved: Saved[]): void {
  for (const { queryKey, data } of saved) client.setQueryData(queryKey, data);
}

export interface StatusChangeInput {
  /** The screen's query client. It is kept for the outbox handler. */
  client: QueryClient;
  id: number | string;
  target: EmployeeStatus;
  /** Default: the HR route. The head-of-department screens pass `/hod/employees/<id>/status`. */
  path?: string;
  now?: () => number;
}

/**
 * Starts a status change with its Undo. Answers the outbox entry's id, or null when nothing could be saved (the screen is
 * left as it was). Never rejects.
 */
export async function requestStatusChange({ client, id, target, path, now = Date.now }: StatusChangeInput): Promise<string | null> {
  boundClient = client;
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }

  const saved = applyOptimisticStatus(client, id, target);
  let entryId: string;
  try {
    entryId = await outbox.enqueue({
      module: 'employee',
      kind: STATUS_KIND,
      method: 'POST',
      path: path ?? statusPath(id),
      body: { status: target },
      notBefore: now() + UNDO_WINDOW_MS,
    });
  } catch {
    restore(client, saved);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  undoStates.set(entryId, saved);

  const undo = async () => {
    let cancelled = false;
    try {
      cancelled = await outbox.cancel(entryId);
    } catch {
      cancelled = false;
    }
    if (cancelled) {
      const state = undoStates.get(entryId);
      undoStates.delete(entryId);
      if (state) restore(client, state);
      refresh(client);
    } else {
      toast({ message: ALREADY_SENT_MESSAGE, tone: 'info' });
    }
  };
  toast.undo(target === 'Inactive' ? 'Deactivated' : 'Activated', () => void undo());
  return entryId;
}

/** The manifest's handler for the kind `employee.status`: the server accepted it, or refused it for good. */
export const statusOutboxHandler: OutboxHandler = {
  onDone(entry: OutboxEntry) {
    undoStates.delete(entry.id);
    if (boundClient) refresh(boundClient);
  },
  onRejected(entry: OutboxEntry, error: OutboxError) {
    const state = undoStates.get(entry.id);
    undoStates.delete(entry.id);
    if (boundClient) {
      if (state) restore(boundClient, state);
      refresh(boundClient);
    }
    toast({ message: error.message?.trim() || REJECTED_FALLBACK, tone: 'danger' });
  },
};
