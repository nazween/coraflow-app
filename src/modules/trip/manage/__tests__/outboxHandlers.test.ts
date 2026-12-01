/**
 * Two details of the handlers of part 2 that no screen test reaches:
 *   - a refused new trip keeps its picked people file while a form waits for the answer (the form still shows the file and sends
 *     it again after a fix), and drops it when nobody waits;
 *   - the answer to a roll call is written only into a roll call a screen has read, so the handler never makes a query without
 *     the screen's `persist: false`.
 */
import { QueryClient } from '@tanstack/react-query';

import { discardPicked } from '@/lib/files';
import type { OutboxEntry, OutboxError } from '@/lib/outbox';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { CREATE_KIND, ROLL_CALL_KIND } from '../api';
import { rollCallKey } from '../keys';
import { bindManageClient, createHandler, resetManageOutboxState, rollCallHandler, waitForEntry } from '../outbox';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), discardPicked: jest.fn() }));
const mockDiscard = discardPicked as jest.MockedFunction<typeof discardPicked>;

const FILE_URI = 'file:///cache/DocumentPicker/people.csv';

function entry(overrides: Partial<OutboxEntry>): OutboxEntry {
  return {
    id: 'entry-1',
    userId: 'TEST0001',
    module: 'trip',
    kind: CREATE_KIND,
    method: 'POST',
    path: '/trips',
    body: {},
    files: [],
    dependsOn: null,
    notBefore: null,
    createdAt: 0,
    attempts: 1,
    nextAt: null,
    state: 'sending',
    lastError: null,
    ...overrides,
  };
}

const withFile = () =>
  entry({ files: [{ field: 'participants_csv', uri: FILE_URI, name: 'people.csv', type: 'text/csv' }] });

const refusal: OutboxError = { status: 422, code: 'validation_failed', message: 'Check the fields.', fields: { location: ['That place is not allowed.'] } };

beforeEach(() => {
  resetManageOutboxState();
  resetToasts();
  mockDiscard.mockReset();
});

describe('a refused new trip with a people file', () => {
  it('keeps the file while a form waits for the answer, and hands the refusal to the form', async () => {
    const waiting = waitForEntry('entry-1', 5_000);
    createHandler.onRejected?.(withFile(), refusal);
    const outcome = await waiting;
    expect(outcome).toMatchObject({ kind: 'refused' });
    expect(mockDiscard).not.toHaveBeenCalled();
    expect(toastStore.get().current).toBeNull();
  });

  it('drops the file and says the sentence when nobody waits', () => {
    createHandler.onRejected?.(withFile(), refusal);
    expect(mockDiscard).toHaveBeenCalledWith(FILE_URI);
    expect(toastStore.get().current?.tone).toBe('danger');
  });

  it('drops the file once the trip is made', () => {
    createHandler.onDone?.(withFile(), { trip: null, import: null, existed: false });
    expect(mockDiscard).toHaveBeenCalledWith(FILE_URI);
  });
});

describe('the answer to a roll call', () => {
  const answer = { staff: [], third_party: [] };
  const rollCall = () =>
    entry({ id: 'entry-2', kind: ROLL_CALL_KIND, path: '/trips/7/roll-call', body: { mode: 'depart', staff: [], third_party: [] } });

  it('makes no roll call query of its own when no screen has read one (it would have no persist: false)', () => {
    const client = new QueryClient();
    bindManageClient(client);
    rollCallHandler.onDone?.(rollCall(), answer);
    expect(client.getQueryCache().find({ queryKey: rollCallKey(7), exact: true })).toBeUndefined();
    client.clear();
  });

  it('replaces the roll call a screen has read, and its persist: false stays', () => {
    const client = new QueryClient();
    bindManageClient(client);
    client.getQueryCache().build(client, { queryKey: rollCallKey(7), meta: { persist: false } });
    rollCallHandler.onDone?.(rollCall(), answer);
    const query = client.getQueryCache().find({ queryKey: rollCallKey(7), exact: true });
    expect(query?.state.data).toEqual({ data: { staff: [], third_party: [] }, meta: {} });
    expect(query?.meta).toEqual({ persist: false });
    client.clear();
  });
});
