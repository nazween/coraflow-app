import { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry } from '@/lib/outbox';
import { createQueryClient } from '@/lib/query';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { gatePassKeys, gatePassListKey } from '../keys';
import {
  applyDecision,
  approveHandler,
  createHandler,
  rejectHandler,
  rememberDecision,
  resetGatePassOutboxState,
  restore,
  bindGatePassClient,
  watchCreate,
} from '../outbox';
import { buildCreateBody, emptyItem, type CreateBody } from '../schemas';
import { pass, pending, wireRow } from '../testing/fixtures';

jest.mock('@/lib/auth', () => ({ ...jest.requireActual('@/lib/auth'), isSharedDevice: jest.fn(() => false) }));

function page(rows: unknown[]) {
  return { pages: [{ data: rows, meta: { next_cursor: null, has_more: false } }], pageParams: [undefined] };
}

function rowsOf(client: QueryClient, scope: 'all' | 'mine' | 'approvals') {
  const data = client.getQueryData<{ pages: { data: Record<string, unknown>[] }[] }>(gatePassListKey(scope));
  return data?.pages.flatMap((entry) => entry.data) ?? [];
}

function seed(client: QueryClient) {
  const a = pending(1);
  const b = pending(2);
  client.setQueryData(gatePassListKey('approvals'), page([wireRow(a), wireRow(b)]));
  client.setQueryData(gatePassListKey('all'), page([wireRow(a), wireRow(b), wireRow(pass(3))]));
  client.setQueryData(gatePassListKey('mine'), page([wireRow(a)]));
  client.setQueryData(gatePassKeys.detail(11), { data: a, meta: {} });
  client.setQueryData(gatePassKeys.counts(), { data: 2, meta: {} });
}

function entryOf(kind: string, path: string, body: unknown = null): OutboxEntry {
  return {
    id: `entry-${kind}`,
    userId: '9001',
    module: 'gate_pass',
    kind,
    method: 'POST',
    path,
    body,
    files: [],
    dependsOn: null,
    notBefore: null,
    createdAt: 0,
    attempts: 1,
    nextAt: null,
    state: 'sending',
    lastError: null,
  };
}

let client: QueryClient;

beforeEach(() => {
  resetToasts();
  resetGatePassOutboxState();
  client = createQueryClient();
  bindGatePassClient(client);
});

afterEach(() => {
  client.clear();
});

describe('the optimistic change of a decision', () => {
  it('takes the pass out of the To approve list, keeps it in the others without buttons, and lowers the count', () => {
    seed(client);
    applyDecision(client, 11, { kind: 'approve' });

    expect(rowsOf(client, 'approvals').map((row) => row.id)).toEqual([12]);
    expect(rowsOf(client, 'all').map((row) => row.id)).toEqual([11, 12, 13]);
    expect(rowsOf(client, 'all')[0].can).toEqual({ approve: false, reject: false });
    expect(rowsOf(client, 'all')[1].can).toEqual({ approve: true, reject: true });
    expect(client.getQueryData<{ data: { can: unknown } }>(gatePassKeys.detail(11))?.data.can).toEqual({ approve: false, reject: false });
    expect(client.getQueryData<{ data: number }>(gatePassKeys.counts())?.data).toBe(1);
  });

  it('marks a rejection as rejected, with the reason, in every copy', () => {
    seed(client);
    applyDecision(client, 11, { kind: 'reject', reason: 'Wrong items: wrong box' });

    expect(rowsOf(client, 'mine')[0]).toMatchObject({ status: 'Rejected', stage: 'rejected', rejection_reason: 'Wrong items: wrong box' });
    expect(client.getQueryData<{ data: Record<string, unknown> }>(gatePassKeys.detail(11))?.data).toMatchObject({
      status: 'Rejected',
      stage: 'rejected',
      rejection_reason: 'Wrong items: wrong box',
    });
  });

  it('puts everything back exactly, counts and ages included', () => {
    seed(client);
    const before = JSON.stringify(client.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]));
    const saved = applyDecision(client, 11, { kind: 'approve' });
    restore(client, saved);
    const after = JSON.stringify(client.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]));
    expect(after).toBe(before);
  });

  it('leaves a pass that is not in the cache alone, and does not touch the count for one that was not waiting', () => {
    seed(client);
    applyDecision(client, 13, { kind: 'approve' });
    expect(rowsOf(client, 'approvals').map((row) => row.id)).toEqual([11, 12]);
    expect(client.getQueryData<{ data: number }>(gatePassKeys.counts())?.data).toBe(2);
  });

  it('never takes the count under zero', () => {
    client.setQueryData(gatePassKeys.counts(), { data: 0, meta: {} });
    client.setQueryData(gatePassKeys.detail(11), { data: pending(1), meta: {} });
    applyDecision(client, 11, { kind: 'approve' });
    expect(client.getQueryData<{ data: number }>(gatePassKeys.counts())?.data).toBe(0);
  });
});

describe('the answers to approve and reject', () => {
  it('writes the server\'s pass into the detail cache when it was accepted', () => {
    seed(client);
    approveHandler.onDone?.(entryOf('approve', '/gate-passes/11/approve'), pass(1, { stage: 'finance' }));
    expect(client.getQueryData<{ data: { stage: string } }>(gatePassKeys.detail(11))?.data.stage).toBe('finance');
  });

  it('ignores an answer it cannot read', () => {
    seed(client);
    expect(() => approveHandler.onDone?.(entryOf('approve', '/gate-passes/11/approve'), { nothing: true })).not.toThrow();
    expect(client.getQueryData<{ data: { stage: string } }>(gatePassKeys.detail(11))?.data.stage).toBe('purchasing');
  });

  it('puts the change back and shows the server\'s sentence when it was refused', () => {
    seed(client);
    const saved = applyDecision(client, 11, { kind: 'reject', reason: 'Other' });
    rememberDecision('entry-reject', saved);
    rejectHandler.onRejected?.(entryOf('reject', '/gate-passes/11/reject'), { status: 409, code: 'conflict', message: 'This gate pass is not waiting for your approval.' });

    expect(rowsOf(client, 'approvals').map((row) => row.id)).toEqual([11, 12]);
    expect(client.getQueryData<{ data: { stage: string } }>(gatePassKeys.detail(11))?.data.stage).toBe('purchasing');
    expect(toastStore.get().current?.message).toBe('This gate pass is not waiting for your approval.');
  });

  it('says so in plain words when the server gave no sentence, and does not need a cache', () => {
    resetGatePassOutboxState();
    expect(() => approveHandler.onRejected?.(entryOf('approve', '/gate-passes/11/approve'), { status: 409 })).not.toThrow();
    expect(toastStore.get().current?.message).toBe("That change wasn't accepted.");
  });
});

describe('the answers to create', () => {
  const body: CreateBody = buildCreateBody({
    referenceType: 'PO Number',
    referenceValue: 'PO-1',
    supplierBusinessName: 'Test Supplier',
    supplierContact: 'test@example.test',
    supplierContactPerson: 'Test Contact',
    totalPackages: 1,
    items: [{ ...emptyItem(), description: 'Cable drum', reason: 'Needs repair' }],
  });

  it('hands the answer to the form that is waiting for it, and shows nothing itself', async () => {
    const watch = watchCreate(body, 5000);
    await createHandler.onDone?.(entryOf('create', '/gate-passes', body), pass(5));
    await expect(watch.result).resolves.toMatchObject({ kind: 'done', pass: { id: 15, number: 'GP-0005' } });
    expect(toastStore.get().current).toBeNull();
  });

  it('hands a refusal to the waiting form too', async () => {
    const watch = watchCreate(body, 5000);
    await createHandler.onRejected?.(entryOf('create', '/gate-passes', body), { status: 422, code: 'validation_failed', fields: { reference_value: ['Used.'] } });
    await expect(watch.result).resolves.toMatchObject({ kind: 'rejected', error: { fields: { reference_value: ['Used.'] } } });
    expect(toastStore.get().current).toBeNull();
  });

  it('settles as a timeout when nothing came in time, and then looks after the answer itself', async () => {
    const watch = watchCreate(body, 20);
    await expect(watch.result).resolves.toEqual({ kind: 'timeout' });
    await createHandler.onDone?.(entryOf('create', '/gate-passes', body), pass(5));
    expect(toastStore.get().current?.message).toBe('Gate pass GP-0005 sent for approval');
  });

  it('is not taken by a form that is waiting for another body', async () => {
    const watch = watchCreate({ ...body, reference_value: 'PO-OTHER' }, 5000);
    await createHandler.onDone?.(entryOf('create', '/gate-passes', body), pass(5));
    expect(toastStore.get().current?.message).toBe('Gate pass GP-0005 sent for approval');
    watch.cancel();
    await expect(watch.result).resolves.toEqual({ kind: 'timeout' });
  });

  it('can be cancelled', async () => {
    const watch = watchCreate(body, 5000);
    watch.cancel();
    await expect(watch.result).resolves.toEqual({ kind: 'timeout' });
  });
});
