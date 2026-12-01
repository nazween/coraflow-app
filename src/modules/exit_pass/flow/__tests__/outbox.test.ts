/**
 * The handlers of the four writes of part 2 and the store of decided passes, without a screen: what an answer or a refusal leaves
 * in the cache, the toast, and what "End shift" forgets.
 */
import { QueryClient } from '@tanstack/react-query';

import { wipeUserData } from '@/lib/storage';
import type { OutboxEntry } from '@/lib/outbox';
import { toastStore, resetToasts } from '@/ui/overlays/toast';

import { parsePass } from '../../schemas';
import { rawPass } from '../../testing/portal';
import { departuresKey, gateKey, approvalsKey } from '../keys';
import { clearDecided, decidedCount, isDecided, markDecided, resetDecisions } from '../decisions';
import { approveHandler, bindFlowClient, rejectHandler, resetFlowOutboxState, securityApproveHandler, securityRejectHandler } from '../outbox';
import { applyGate, captureGate, dropFromApprovals, restoreGate } from '../cache';
import { passDetailKey, passListKey } from '../../keys';
import { pendingPass, readyPass } from '../testing/portal';

function entry(path: string, kind: string): OutboxEntry {
  return { id: `e-${kind}`, userId: '9002', module: 'exit_pass', kind, method: 'POST', path, body: null, files: [], dependsOn: null, notBefore: null, createdAt: 1, attempts: 1, nextAt: null, state: 'sending', lastError: null };
}

function pagesOf(rows: object[], meta: Record<string, unknown>) {
  return { pages: [{ data: rows, meta }], pageParams: [undefined] };
}

function idsIn(client: QueryClient, key: readonly unknown[]): number[] {
  const data = client.getQueryData<{ pages: { data: { id: number }[] }[] }>(key);
  return (data?.pages ?? []).flatMap((page) => page.data.map((row) => row.id));
}

let client: QueryClient;

beforeEach(() => {
  resetToasts();
  resetDecisions();
  resetFlowOutboxState();
  client = new QueryClient();
  bindFlowClient(client);
});
afterEach(() => client.clear());

function seedApprovals() {
  const rows = [pendingPass(101), pendingPass(102)].map((row) => parsePass(row)!);
  client.setQueryData(approvalsKey({ status: 'pending' }), pagesOf(rows, { next_cursor: null, counts: { pending: 2 }, filters: { departments: [] } }));
  client.setQueryData(approvalsKey({ status: 'approved' }), pagesOf([], { next_cursor: null, counts: { pending: 2 }, filters: { departments: [] } }));
}

describe('an approver\'s decision, answered', () => {
  it('takes the pass out of the pending lists, lowers the count in every list, ends the decision and keeps the server\'s pass', () => {
    seedApprovals();
    markDecided(101, 'approve');
    const answer = rawPass({ id: 101, stage: 'hr_pending', can: {} });

    approveHandler.onDone?.(entry('/exit-passes/101/approve', 'approve'), answer);

    expect(idsIn(client, approvalsKey({ status: 'pending' }))).toEqual([102]);
    const approved = client.getQueryData<{ pages: { meta: { counts: { pending: number } } }[] }>(approvalsKey({ status: 'approved' }));
    expect(approved?.pages[0].meta.counts.pending).toBe(1);
    expect(isDecided(101)).toBe(false);
    expect(client.getQueryData<{ data: { stage: string } }>(passDetailKey(101))?.data.stage).toBe('hr_pending');
  });

  it('never lets the count below 0, and leaves a list with no count alone', () => {
    client.setQueryData(approvalsKey({ status: 'pending' }), pagesOf([], { next_cursor: null, counts: { pending: 0 } }));
    client.setQueryData(approvalsKey({ status: 'rejected' }), pagesOf([], { next_cursor: null }));
    dropFromApprovals(client, 5);
    const pending = client.getQueryData<{ pages: { meta: { counts: { pending: number } } }[] }>(approvalsKey({ status: 'pending' }));
    expect(pending?.pages[0].meta.counts.pending).toBe(0);
    expect(client.getQueryData<{ pages: { meta: object }[] }>(approvalsKey({ status: 'rejected' }))?.pages[0].meta).toEqual({ next_cursor: null });
  });
});

describe("an approver's decision, refused", () => {
  it("ends the decision (the row comes back) and shows the server's own sentence", () => {
    markDecided(101, 'reject');
    rejectHandler.onRejected?.(entry('/exit-passes/101/reject', 'reject'), { status: 409, code: 'stale', message: 'This pass is no longer waiting for you.' });
    expect(isDecided(101)).toBe(false);
    expect(toastStore.get().current?.message).toBe('This pass is no longer waiting for you.');
    expect(toastStore.get().current?.tone).toBe('danger');
  });

  it('words a refusal that came without a sentence from its status and code', () => {
    markDecided(101, 'approve');
    approveHandler.onRejected?.(entry('/exit-passes/101/approve', 'approve'), { status: 403, code: 'forbidden' });
    expect(toastStore.get().current?.message).toBe("You can't do that with this pass.");
    markDecided(102, 'approve');
    approveHandler.onRejected?.(entry('/exit-passes/102/approve', 'approve'), { status: 409, code: 'stale' });
    expect(toastStore.get().current?.message).toMatch(/changed while you were working/);
  });
});

describe('the gate', () => {
  function seedGate() {
    client.setQueryData(gateKey(), pagesOf([parsePass(readyPass(201))!, parsePass(readyPass(202))!], { next_cursor: null }));
    client.setQueryData(
      departuresKey(),
      pagesOf([parsePass(readyPass(201))!, parsePass(readyPass(202))!], { next_cursor: null, summary: { ready: 2, cleared: 0, stopped: 0, waiting: 0 } }),
    );
    client.setQueryData(passListKey({ scope: 'mine' }), pagesOf([parsePass(readyPass(201))!], { next_cursor: null }));
    client.setQueryData(passDetailKey(201), { data: parsePass(readyPass(201)), meta: {} });
  }

  it('shows a let-through pass in every list at once, and a stopped one with its reason, and puts it all back', () => {
    seedGate();
    const pass = parsePass(readyPass(201))!;
    const snapshot = captureGate(client, 201);

    applyGate(client, pass, 'cleared');
    expect(idsIn(client, gateKey())).toEqual([202]);
    const today = client.getQueryData<{ pages: { data: { id: number; stage: string; can: object }[]; meta: { summary: object } }[] }>(departuresKey());
    expect(today?.pages[0].data[0]).toMatchObject({ id: 201, stage: 'cleared' });
    expect(today?.pages[0].meta.summary).toEqual({ ready: 1, cleared: 1, stopped: 0, waiting: 0 });
    expect(client.getQueryData<{ data: { stage: string; can: { security_approve: boolean } } }>(passDetailKey(201))?.data).toMatchObject({ stage: 'cleared', can: { security_approve: false } });

    restoreGate(client, snapshot);
    expect(idsIn(client, gateKey())).toEqual([201, 202]);
    const back = client.getQueryData<{ pages: { data: { stage: string }[]; meta: { summary: object } }[] }>(departuresKey());
    expect(back?.pages[0].data[0].stage).toBe('approved');
    expect(back?.pages[0].meta.summary).toEqual({ ready: 2, cleared: 0, stopped: 0, waiting: 0 });

    applyGate(client, pass, 'gate_rejected', 'Other: no');
    expect(client.getQueryData<{ data: { stage: string; reject_reason: string; rejected_at_step: string } }>(passDetailKey(201))?.data).toMatchObject({
      stage: 'gate_rejected',
      reject_reason: 'Other: no',
      rejected_at_step: 'security',
    });
    const stopped = client.getQueryData<{ pages: { meta: { summary: object } }[] }>(departuresKey());
    expect(stopped?.pages[0].meta.summary).toEqual({ ready: 1, cleared: 0, stopped: 1, waiting: 0 });
  });

  it("shows the server's sentence for a long time when it refuses an entry the handler holds no snapshot for (after a restart)", () => {
    seedGate();
    // (A refusal of an entry whose snapshot is held puts the lists back: GateScan.flow.test.tsx, through `sendGate`.)
    securityApproveHandler.onRejected?.(entry('/exit-passes/201/security/approve', 'security_approve'), {
      status: 409,
      code: 'conflict',
      message: 'This pass has already been checked.',
    });
    expect(toastStore.get().current?.message).toBe('This pass has already been checked.');
    expect(toastStore.get().current?.duration).toBeGreaterThanOrEqual(8000);
    // Nothing was changed on screen, so nothing is put back: the lists are as they were.
    expect(idsIn(client, gateKey())).toEqual([201, 202]);
  });

  it('writes the server\'s pass into the cache when it accepts', () => {
    seedGate();
    securityRejectHandler.onDone?.(entry('/exit-passes/201/security/reject', 'security_reject'), rawPass({ id: 201, stage: 'gate_rejected', can: {} }));
    expect(client.getQueryData<{ data: { stage: string } }>(passDetailKey(201))?.data.stage).toBe('gate_rejected');
  });
});

describe('the store of decided passes', () => {
  it('counts the passes that wait, and forgets one that is cleared', () => {
    markDecided(1, 'approve');
    markDecided(2, 'reject');
    expect(decidedCount()).toBe(2);
    clearDecided(1);
    clearDecided(99);
    expect(decidedCount()).toBe(1);
    expect(isDecided(2)).toBe(true);
  });

  it('is empty after "End shift" or a sign-out: the next person on a shared phone sees none of it', async () => {
    markDecided(1, 'approve');
    markDecided(2, 'reject');
    await wipeUserData({ keepDeviceSecrets: false });
    expect(decidedCount()).toBe(0);
  });
});
