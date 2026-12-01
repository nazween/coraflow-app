/**
 * The four writes of part 2 and their answers (plan section 9.5): approve and reject (an approver, with 5 seconds of Undo) and
 * security approve and security reject (the gate, which never waits).
 *
 *   approve   POST /exit-passes/{id}/approve            through `useUndoableAction`: the row folds away at once (`decisions.ts`)
 *   reject    POST /exit-passes/{id}/reject    {reason} and the write waits 5 s; Undo sends nothing.
 *   security_approve  POST /exit-passes/{id}/security/approve            queued with no delay; the cache shows the pass as let
 *   security_reject   POST /exit-passes/{id}/security/reject  {reason}   through (or stopped) at once, with or without a connection.
 *
 * What the handlers (declared in the manifest) do with the server's answer:
 *   - accepted: the pass the server sent is written into the cache, an approver's pass leaves the pending lists and the count goes
 *     down, and the module's queries, the Inbox counts and Home's summary are made stale;
 *   - refused for good (403, 404, a 409 `stale` or `not_pending`, ...): the decision is undone on screen (the row comes back, the
 *     gate's cache is put back), the server's own sentence is shown in a toast, and what the screens show is read again.
 *
 * The handlers know no screen: they use the query client of the last screen that bound one (`bindFlowClient`). After a restart that
 * has not mounted one yet, a refusal still shows its sentence, and the next read of a list corrects the rest.
 * Nothing here keeps or logs a name, a date or a reason: only ids and the server's own sentences.
 */
import { useEffect } from 'react';
import { notifyManager, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { getOutbox, type OutboxEntry, type OutboxError, type OutboxHandler } from '@/lib/outbox';
import { invalidateForNotice } from '@/lib/query';
import { registerWipeHook } from '@/lib/storage';
import { toast } from '@/ui';

import { afterWriteKeys } from '../keys';
import { putPass } from '../cache';
import { NOT_SAVED_MESSAGE } from '../outbox';
import { rejectionFromError } from '../rejections';
import { parsePass } from '../schemas';
import type { ExitPass } from '../types';
import {
  APPROVE_KIND,
  REJECT_KIND,
  SECURITY_APPROVE_KIND,
  SECURITY_REJECT_KIND,
  passIdOfEntryPath,
  securityApproveEntry,
  securityRejectEntry,
} from './api';
import { applyGate, captureGate, dropFromApprovals, restoreGate, type GateSnapshot } from './cache';
import { clearDecided } from './decisions';
import type { GateDecision } from './types';

export { APPROVE_KIND, REJECT_KIND, SECURITY_APPROVE_KIND, SECURITY_REJECT_KIND };

/** How long a refusal stays on screen at the gate: the guard has turned to the next person, and must still see it. */
export const GATE_REFUSAL_MS = 8000;

let boundClient: QueryClient | null = null;

/** Remembers the query client the handlers should write into. Screens call it as they mount; the same client twice changes nothing. */
export function bindFlowClient(client: QueryClient): void {
  boundClient = client;
}

/** Binds the client of the app to part 2 for as long as the screen is mounted. */
export function useBindFlowClient(): QueryClient {
  const client = useQueryClient();
  useEffect(() => {
    bindFlowClient(client);
  }, [client]);
  return client;
}

/** What each gate action still on its way changed, by entry id: where a refusal puts it back. */
const snapshots = new Map<string, GateSnapshot>();

/** Forgets everything the handlers hold. For the tests, and for sign-out. */
export function resetFlowOutboxState(): void {
  snapshots.clear();
  boundClient = null;
}

// What one person did must not reach the next person on a shared phone. The bound client stays: it is the app's own.
registerWipeHook('exit_pass.flow.outbox', () => {
  snapshots.clear();
});

function refresh(client: QueryClient): void {
  void invalidateForNotice(client, afterWriteKeys());
}

// ---------------------------------------------------------------------------------------------------------
// An approver's decision
// ---------------------------------------------------------------------------------------------------------

const approverHandler: OutboxHandler = {
  onDone(entry: OutboxEntry, data: unknown) {
    const id = passIdOfEntryPath(entry.path);
    const client = boundClient;
    // One batch: the row leaves the list and the decision ends in the same render, so the row never flashes back.
    notifyManager.batch(() => {
      if (client) {
        const pass = parsePass(data);
        if (pass) putPass(client, pass);
        if (id !== null) dropFromApprovals(client, id);
      }
      if (id !== null) clearDecided(id);
    });
    if (client) refresh(client);
  },
  onRejected(entry: OutboxEntry, error: OutboxError) {
    const id = passIdOfEntryPath(entry.path);
    if (id !== null) clearDecided(id);
    toast({ message: rejectionFromError(error).message, tone: 'danger' });
    if (boundClient) refresh(boundClient);
  },
};

export const approveHandler: OutboxHandler = approverHandler;
export const rejectHandler: OutboxHandler = approverHandler;

// ---------------------------------------------------------------------------------------------------------
// The gate
// ---------------------------------------------------------------------------------------------------------

const gateHandler: OutboxHandler = {
  onDone(entry: OutboxEntry, data: unknown) {
    snapshots.delete(entry.id);
    const client = boundClient;
    if (!client) return;
    const pass = parsePass(data);
    if (pass) putPass(client, pass);
    refresh(client);
  },
  onRejected(entry: OutboxEntry, error: OutboxError) {
    const snapshot = snapshots.get(entry.id);
    snapshots.delete(entry.id);
    const client = boundClient;
    if (client) {
      if (snapshot) restoreGate(client, snapshot);
      refresh(client);
    }
    toast({ message: rejectionFromError(error).message, tone: 'danger', duration: GATE_REFUSAL_MS });
  },
};

export const securityApproveHandler: OutboxHandler = gateHandler;
export const securityRejectHandler: OutboxHandler = gateHandler;

/** The manifest's `outbox` entries for part 2. */
export const flowOutbox: Record<string, OutboxHandler> = {
  [APPROVE_KIND]: approveHandler,
  [REJECT_KIND]: rejectHandler,
  [SECURITY_APPROVE_KIND]: securityApproveHandler,
  [SECURITY_REJECT_KIND]: securityRejectHandler,
};

/**
 * The gate lets a person through, or stops them. The cache shows it now (the pass leaves the ready list and says "Let through" in
 * today's list) and the write goes into the outbox with no delay, so with no connection it waits on the phone and goes by itself.
 * Answers false when nothing could be saved (the cache is then as it was and a toast says so).
 */
export async function sendGate(client: QueryClient, pass: ExitPass, decision: GateDecision, reason?: string): Promise<boolean> {
  bindFlowClient(client);
  const outbox = getOutbox();
  if (!outbox) {
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return false;
  }
  const snapshot = captureGate(client, pass.id);
  applyGate(client, pass, decision, reason ?? null);
  try {
    const entry = decision === 'cleared' ? securityApproveEntry(pass.id) : securityRejectEntry(pass.id, reason ?? '');
    const id = await outbox.enqueue(entry);
    snapshots.set(id, snapshot);
    return true;
  } catch {
    restoreGate(client, snapshot);
    toast({ message: NOT_SAVED_MESSAGE, tone: 'danger' });
    return false;
  }
}
