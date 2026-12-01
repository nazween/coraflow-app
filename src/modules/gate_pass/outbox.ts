/**
 * The three writes of the Gate pass module and their answers (plan section 9.5): create, approve and reject.
 *
 *   create   POST /gate-passes                 queued from the new-pass form. The form waits a few seconds for the server's
 *                                              answer, so a refusal (422) lands under the inputs; when there is no answer
 *                                              in time (offline, a slow network) the pass stays queued and the draft is
 *                                              kept until it is sent.
 *   approve  POST /gate-passes/{id}/approve    {remarks?}  through `useUndoableAction`: the row leaves the To approve list
 *   reject   POST /gate-passes/{id}/reject     {reason}    at once, and the write waits 5 s for the Undo.
 *
 * What the handlers (declared in the manifest) do with the server's answer:
 *   - accepted: the full pass is written into the detail cache, and the lists, the counts, the Inbox counts and Home's
 *     numbers are made stale;
 *   - refused for good (403, 404, 409 `not_your_step` or `stale`, 422): the optimistic change is put back, the server's own
 *     sentence is shown in a toast, and what the screen shows is read again. A refused create writes what was typed back as
 *     the draft, with the server's messages.
 *
 * The handlers know no screen: they use the query client of the last screen that bound one (`bindGatePassClient`). After a
 * restart there is no cache to put back, so a refusal only shows the sentence and reads the lists again.
 * Nothing here logs a supplier, an item or a link.
 */
import type { InfiniteData, QueryClient, QueryKey } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice, type ApiPage } from '@/lib/query';
import { isSharedDevice } from '@/lib/auth';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { CREATE_PATH } from './api';
import { clearDraftOfEntry, saveDraft } from './draft';
import { GATE_PASS_MODULE, gatePassDetailRoot, gatePassKeys, gatePassListRoot, gatePassQrKey } from './keys';
import { mapServerFields, parseGatePass, valuesFromCreateBody, type CreateBody, type GatePass } from './schemas';

export const CREATE_KIND = 'create';
export const APPROVE_KIND = 'approve';
export const REJECT_KIND = 'reject';

export const NOT_SAVED_MESSAGE = "We couldn't save that. Try again.";
export const REJECTED_FALLBACK = "That change wasn't accepted.";
/** How long the new-pass form waits for the server before it lets the pass travel in the background. */
export const CREATE_WAIT_MS = 8000;

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount; the same client twice changes nothing. */
export function bindGatePassClient(client: QueryClient): void {
  boundClient = client;
}

// ---------------------------------------------------------------------------------------------------------
// Walking the cache
// ---------------------------------------------------------------------------------------------------------

/** What an approval or a rejection changes about a pass. */
export type Decision = { kind: 'approve' } | { kind: 'reject'; reason: string };

interface Saved {
  queryKey: QueryKey;
  data: unknown;
  updatedAt: number;
}

type Pages = InfiniteData<ApiPage<unknown[]>, string | undefined>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPages(value: unknown): value is Pages {
  return isRecord(value) && Array.isArray((value as { pages?: unknown }).pages);
}

function sameId(a: unknown, b: number | string): boolean {
  return String(a) === String(b);
}

const NO_RIGHTS = { approve: false, reject: false } as const;

/** One row or one pass as it looks once the decision is made (the server's answer replaces it later). */
function after(row: Record<string, unknown>, decision: Decision): Record<string, unknown> {
  if (decision.kind === 'approve') return { ...row, can: { ...NO_RIGHTS } };
  return { ...row, can: { ...NO_RIGHTS }, status: 'Rejected', stage: 'rejected', rejection_reason: decision.reason };
}

/** The scope a cached list was fetched for: `all`, `mine`, `approvals`. */
function scopeOf(queryKey: QueryKey): string | undefined {
  const filters = queryKey[2];
  return isRecord(filters) && typeof filters.scope === 'string' ? filters.scope : undefined;
}

/**
 * Shows a decision at once in every cached copy of the pass: the row leaves the To approve list, stays in the other lists with
 * its buttons gone (a rejected one reads "Rejected"), and the detail loses its buttons. The To approve count goes down by one.
 * Answers what it changed, so that Undo or a refusal can put it back. Reads that are already on their way are cancelled first,
 * so that an older answer cannot paint the row back.
 */
export function applyDecision(client: QueryClient, id: number | string, decision: Decision): Saved[] {
  void client.cancelQueries({ queryKey: [...gatePassKeys.all()] });
  const saved: Saved[] = [];
  let leftApprovals = false;

  for (const query of client.getQueryCache().findAll({ queryKey: [...gatePassListRoot()] })) {
    const data = query.state.data;
    if (!isPages(data)) continue;
    const approvals = scopeOf(query.queryKey) === 'approvals';
    let changed = false;
    const pages = data.pages.map((page) => {
      if (!isRecord(page) || !Array.isArray(page.data)) return page;
      let touched = false;
      const rows: unknown[] = [];
      for (const row of page.data) {
        if (!isRecord(row) || !sameId(row.id, id)) {
          rows.push(row);
          continue;
        }
        touched = true;
        if (approvals) leftApprovals = true;
        else rows.push(after(row, decision));
      }
      if (!touched) return page;
      changed = true;
      return { ...page, data: rows };
    });
    if (!changed) continue;
    saved.push({ queryKey: query.queryKey, data, updatedAt: query.state.dataUpdatedAt });
    client.setQueryData(query.queryKey, { ...data, pages }, { updatedAt: query.state.dataUpdatedAt });
  }

  const detailKey = gatePassKeys.detail(id);
  const detail = client.getQueryState(detailKey);
  const detailData = detail?.data;
  if (isRecord(detailData) && isRecord(detailData.data)) {
    if (isRecord(detailData.data.can) && detailData.data.can.approve === true) leftApprovals = true;
    saved.push({ queryKey: detailKey, data: detailData, updatedAt: detail?.dataUpdatedAt ?? 0 });
    client.setQueryData(detailKey, { ...detailData, data: after(detailData.data, decision) }, { updatedAt: detail?.dataUpdatedAt });
  }

  if (leftApprovals) {
    const countsKey = gatePassKeys.counts();
    const counts = client.getQueryState(countsKey);
    const countsData = counts?.data;
    if (isRecord(countsData) && typeof countsData.data === 'number') {
      saved.push({ queryKey: countsKey, data: countsData, updatedAt: counts?.dataUpdatedAt ?? 0 });
      client.setQueryData(countsKey, { ...countsData, data: Math.max(0, countsData.data - 1) }, { updatedAt: counts?.dataUpdatedAt });
    }
  }
  return saved;
}

/** Puts back what `applyDecision` changed. */
export function restore(client: QueryClient, saved: readonly Saved[]): void {
  for (const { queryKey, data, updatedAt } of saved) client.setQueryData(queryKey, data, { updatedAt });
}

/** Makes what a decision or a new pass touches stale; the mounted screens read it again. */
function refresh(client: QueryClient, id: number | string | null, options: { detail?: boolean } = {}): void {
  const keys: QueryKey[] = [gatePassListRoot(), gatePassKeys.counts(), ['notification', 'counts'], ['home', 'summary']];
  if (id !== null) keys.push(gatePassQrKey(id));
  if (id !== null && options.detail) keys.push(gatePassKeys.detail(id));
  if (id === null && options.detail) keys.push(gatePassDetailRoot());
  void invalidateForNotice(client, keys);
}

/** Writes the server's answer (the pass in full) into the detail cache. */
function storePass(client: QueryClient, pass: GatePass): void {
  client.setQueryData(gatePassKeys.detail(pass.id), (old: unknown) => ({
    data: pass,
    meta: isRecord(old) && isRecord(old.meta) ? old.meta : {},
  }));
}

/** The pass id in `/gate-passes/<id>/approve` or `/reject`. */
function idOfPath(path: string): string | null {
  const match = /^\/gate-passes\/([^/]+)\/(?:approve|reject)$/.exec(path);
  return match ? decodeURIComponent(match[1]) : null;
}

// ---------------------------------------------------------------------------------------------------------
// Approve and reject
// ---------------------------------------------------------------------------------------------------------

/** What each decision still on its way would put back, by outbox entry id. */
const pending = new Map<string, Saved[]>();

/** Keeps what a decision changed, so that a refusal can put it back. Call it with the id `useUndoableAction().run` answers. */
export function rememberDecision(entryId: string, saved: Saved[]): void {
  pending.set(entryId, saved);
}

const decisionHandler: OutboxHandler = {
  onDone(entry: OutboxEntry, data: unknown) {
    pending.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    const id = idOfPath(entry.path);
    try {
      storePass(client, parseGatePass(data));
    } catch {
      // An answer that cannot be read is not shown; the lists are read again below.
    }
    refresh(client, id);
  },
  onRejected(entry: OutboxEntry, error: OutboxError) {
    const kept = pending.get(entry.id);
    pending.delete(entry.id);
    const client = boundClient;
    if (client) {
      if (kept) restore(client, kept);
      refresh(client, idOfPath(entry.path), { detail: true });
    }
    toast({ message: error.message?.trim() || REJECTED_FALLBACK, tone: 'danger' });
  },
};

export const approveHandler: OutboxHandler = decisionHandler;
export const rejectHandler: OutboxHandler = decisionHandler;

// ---------------------------------------------------------------------------------------------------------
// Create
// ---------------------------------------------------------------------------------------------------------

/** How a create ended, as far as the form that sent it is concerned. */
export type CreateOutcome =
  | { kind: 'done'; pass: GatePass | null }
  | { kind: 'rejected'; error: OutboxError }
  | { kind: 'timeout' };

interface Watcher {
  bodyKey: string;
  settle: (outcome: CreateOutcome) => void;
}

/** The one form that is waiting for its create's answer. Only one new-pass form is open at a time. */
let watcher: Watcher | null = null;

/** The text two identical bodies share. The outbox stores the body as JSON, so the keys keep their order. */
function bodyKey(body: unknown): string {
  try {
    return JSON.stringify(body) ?? '';
  } catch {
    return '';
  }
}

export interface CreateWatch {
  /** Settles with the answer to the create whose body this was, or `timeout` when none came in time. Never rejects. */
  result: Promise<CreateOutcome>;
  /** Stops waiting (nothing was queued, or the form does not care any more). The write is not affected. */
  cancel(): void;
}

/**
 * Starts waiting for the answer to a create with this body. Call it BEFORE queueing the write, so that an answer that comes
 * back at once is not missed. While a form is waiting, its create's answer goes to the form and the handler shows nothing; the
 * form shows the toast or the messages itself. After `timeoutMs` (or `cancel`) the handler looks after the answer on its own.
 */
export function watchCreate(body: CreateBody, timeoutMs: number = CREATE_WAIT_MS): CreateWatch {
  let finish: (outcome: CreateOutcome) => void = () => {};
  const result = new Promise<CreateOutcome>((resolve) => {
    finish = resolve;
  });
  let timer: ReturnType<typeof setTimeout> | null = null;
  const mine: Watcher = {
    bodyKey: bodyKey(body),
    settle: (outcome) => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      if (watcher === mine) watcher = null;
      finish(outcome);
    },
  };
  watcher = mine;
  timer = setTimeout(() => mine.settle({ kind: 'timeout' }), timeoutMs);
  return { result, cancel: () => mine.settle({ kind: 'timeout' }) };
}

/** Queues the create. Answers the entry's id, or null when it could not be saved on the phone (a toast says so). */
export async function enqueueCreate(body: CreateBody): Promise<string | null> {
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
  try {
    return await outbox.enqueue({ module: GATE_PASS_MODULE, kind: CREATE_KIND, method: 'POST', path: CREATE_PATH, body });
  } catch {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return null;
  }
}

/** The sentence for a pass that was accepted while nobody was waiting for it. */
export function createdMessage(number: string): string {
  return number.trim() === '' ? 'Gate pass sent for approval' : `Gate pass ${number} sent for approval`;
}

export const createHandler: OutboxHandler = {
  async onDone(entry: OutboxEntry, data: unknown) {
    const client = boundClient;
    let pass: GatePass | null = null;
    try {
      pass = parseGatePass(data);
    } catch {
      pass = null;
    }
    if (client) {
      if (pass) storePass(client, pass);
      refresh(client, null);
    }
    await clearDraftOfEntry(entry.userId, entry.id);
    if (watcher !== null && watcher.bodyKey === bodyKey(entry.body)) {
      watcher.settle({ kind: 'done', pass });
      return;
    }
    toast({ message: createdMessage(pass?.number ?? ''), tone: 'success' });
  },
  async onRejected(entry: OutboxEntry, error: OutboxError) {
    const client = boundClient;
    if (client) refresh(client, null);
    if (watcher !== null && watcher.bodyKey === bodyKey(entry.body)) {
      watcher.settle({ kind: 'rejected', error });
      return;
    }
    // Nobody is waiting (the form was left, or the phone was offline): keep what was typed, with the server's messages.
    await keepRefusedCreate(entry.userId, entry.body, error);
  },
};

/**
 * A create the server refused for good while no form was there to show it: what was typed is written back as a draft with the
 * server's messages (never on a shared phone), and a toast says so. The handler uses it, and so does a form that was closed
 * while its answer was on the way.
 */
export async function keepRefusedCreate(userId: string | number, body: unknown, error: OutboxError): Promise<void> {
  const values = valuesFromCreateBody(body);
  const mapped = mapServerFields(error.fields);
  const kept = !isSharedDevice() && values !== null;
  if (kept && values) {
    await saveDraft(userId, {
      step: mapped.step ?? 3,
      values,
      queuedId: null,
      serverFields: Object.keys(mapped.fields).length > 0 ? mapped.fields : null,
    });
  }
  const sentence = error.message?.trim() || REJECTED_FALLBACK;
  toast({ message: kept ? `${sentence} Your draft is saved.` : sentence, tone: 'danger' });
}

/** Forgets the bound client and every saved state. It runs when the person signs out or ends a shift, and between two tests. */
export function resetGatePassOutboxState(): void {
  boundClient = null;
  pending.clear();
  if (watcher) watcher.settle({ kind: 'timeout' });
  watcher = null;
}

registerWipeHook('gate_pass.outbox', () => resetGatePassOutboxState());
