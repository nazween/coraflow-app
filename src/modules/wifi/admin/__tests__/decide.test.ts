/**
 * Approving and rejecting without a screen (acceptance 3 and 8): what `decide()` puts into the outbox and shows in the toast, what
 * Undo does when it works and when it is too late, and what the two handlers of the manifest do with the server's answer.
 */
import { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry } from '@/lib/outbox';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { WIFI_UNDO_MS } from '../constants';
import { wifiAdminKeys } from '../keys';
import {
  bindWifiAdminClient,
  clearLeaving,
  decide,
  decisionMessage,
  firstNameOf,
  getLeaving,
  markLeaving,
  refusalSentence,
  resetDecisions,
  wifiAdminOutbox,
} from '../outbox';
import type { WifiRequest } from '../types';

const ALI: WifiRequest = {
  id: 11,
  person: { id: 101, staffId: 'TEST0101', name: 'Ali Testson', avatarUrl: null, department: 'Housekeeping' },
  currentLimit: 1,
  requestedLimit: 2,
  reason: 'A tablet for the checklist.',
  status: 'pending',
  createdAt: null,
  reviewedAt: null,
};

function fakeOutbox(overrides: { cancel?: () => Promise<boolean>; enqueue?: () => Promise<string> } = {}) {
  return {
    enqueue: jest.fn(overrides.enqueue ?? (async () => 'entry-1')),
    cancel: jest.fn(overrides.cancel ?? (async () => true)),
  };
}

const toastNow = () => toastStore.get().current;
const settle = async () => {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

/** A saved entry of the outbox, with the parts the handlers read. */
function entryOf(path: string, kind: string): OutboxEntry {
  return { id: 'entry-1', userId: 'u', module: 'wifi', kind, method: 'POST', path, body: null, files: null } as unknown as OutboxEntry;
}

beforeEach(() => {
  resetToasts();
  resetDecisions();
});

describe('the words', () => {
  it('names the first word of a name, and says "device" in the singular for one', () => {
    expect(firstNameOf('  Ali Testson ')).toBe('Ali');
    expect(firstNameOf('')).toBe('');
    expect(decisionMessage('approve', ALI)).toBe('Approved · Ali can use 2 devices');
    expect(decisionMessage('approve', { ...ALI, requestedLimit: 1 })).toBe('Approved · Ali can use 1 device');
    expect(decisionMessage('approve', { ...ALI, person: { ...ALI.person, name: '' } })).toBe('Approved · They can use 2 devices');
    expect(decisionMessage('reject', ALI)).toBe('Rejected');
  });

  it("takes the server's sentence for a refusal, else a plain one", () => {
    expect(refusalSentence('approve', { message: ' This request was already reviewed. ' })).toBe('This request was already reviewed.');
    expect(refusalSentence('approve', {})).toBe("That request couldn't be approved.");
    expect(refusalSentence('reject', { message: '' })).toBe("That request couldn't be rejected.");
  });
});

describe('decide', () => {
  it('saves the write with notBefore at the end of the Undo window, folds the request away and shows the toast with Undo', async () => {
    const outbox = fakeOutbox();
    const now = 1_000_000;

    const id = await decide({ request: ALI, kind: 'approve', outbox, now: () => now });

    expect(id).toBe('entry-1');
    expect(outbox.enqueue).toHaveBeenCalledWith({
      module: 'wifi',
      kind: 'request_approve',
      method: 'POST',
      path: '/wifi/device-requests/11/approve',
      notBefore: now + WIFI_UNDO_MS,
    });
    expect(WIFI_UNDO_MS).toBe(5_000);
    expect(getLeaving().get(11)).toBe('approve');
    expect(toastNow()).toMatchObject({ message: 'Approved · Ali can use 2 devices', tone: 'success', duration: WIFI_UNDO_MS });
    expect(toastNow()?.action?.label).toBe('Undo');
  });

  it('does the same for a rejection, in the negative tone', async () => {
    const outbox = fakeOutbox();

    await decide({ request: ALI, kind: 'reject', outbox, now: () => 5 });

    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'request_reject', path: '/wifi/device-requests/11/reject', notBefore: 5 + WIFI_UNDO_MS }),
    );
    expect(getLeaving().get(11)).toBe('reject');
    expect(toastNow()).toMatchObject({ message: 'Rejected', tone: 'danger' });
    expect(toastNow()?.action?.label).toBe('Undo');
  });

  it('cancels the entry on Undo and puts the request back', async () => {
    const outbox = fakeOutbox();
    await decide({ request: ALI, kind: 'approve', outbox });
    expect(getLeaving().get(11)).toBe('approve');

    toastNow()?.action?.onPress();
    await settle();

    expect(outbox.cancel).toHaveBeenCalledWith('entry-1');
    expect(getLeaving().has(11)).toBe(false);
  });

  it('says it is too late when the outbox could not cancel: the write is already on its way', async () => {
    const outbox = fakeOutbox({ cancel: async () => false });
    await decide({ request: ALI, kind: 'approve', outbox });

    toastNow()?.action?.onPress();
    await settle();

    expect(outbox.cancel).toHaveBeenCalledTimes(1);
    expect(toastNow()).toMatchObject({ message: 'Already sent, so it can no longer be undone.', tone: 'info' });
    // Nothing is put back: the write is on its way.
    expect(getLeaving().get(11)).toBe('approve');
  });

  it('says it is too late when cancelling itself fails', async () => {
    const outbox = fakeOutbox({
      cancel: async () => {
        throw new Error('storage');
      },
    });
    await decide({ request: ALI, kind: 'approve', outbox });

    toastNow()?.action?.onPress();
    await settle();

    expect(toastNow()?.message).toBe('Already sent, so it can no longer be undone.');
  });

  it('puts the request back and says so when the write could not even be saved', async () => {
    const outbox = fakeOutbox({
      enqueue: async () => {
        throw new Error('disk full');
      },
    });

    const id = await decide({ request: ALI, kind: 'approve', outbox });

    expect(id).toBeNull();
    expect(toastNow()).toMatchObject({ message: "We couldn't save that. Try again.", tone: 'danger' });
    expect(toastNow()?.action).toBeUndefined();
    expect(getLeaving().has(11)).toBe(false);
  });

  it('says so when the shell has no outbox yet, and changes nothing', async () => {
    const id = await decide({ request: ALI, kind: 'approve', outbox: null });

    expect(id).toBeNull();
    expect(toastNow()).toMatchObject({ message: "We couldn't save that. Try again.", tone: 'danger' });
    expect(getLeaving().has(11)).toBe(false);
  });
});

describe('the handlers of the manifest', () => {
  const pages = (ids: number[]) => ({
    pages: [{ data: ids.map((id) => ({ ...ALI, id })), meta: { next_cursor: null, has_more: false } }],
    pageParams: [undefined],
  });

  it('on done: take the request out of the cached list, and ask for the list and the counts again', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    client.setQueryData(wifiAdminKeys.requests(), pages([11, 12, 13]));
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    bindWifiAdminClient(client);
    markLeaving(11, 'approve');

    await wifiAdminOutbox.request_approve.onDone?.(entryOf('/wifi/device-requests/11/approve', 'request_approve'), {
      id: 11,
      status: 'approved',
    });

    const left = client.getQueryData<ReturnType<typeof pages>>(wifiAdminKeys.requests());
    expect(left?.pages[0].data.map((row) => row.id)).toEqual([12, 13]);
    expect(getLeaving().has(11)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(invalidate).toHaveBeenCalled();
  });

  it("on refused: show the server's sentence, and clear the marker so that the card is back", async () => {
    const client = new QueryClient();
    bindWifiAdminClient(client);
    markLeaving(11, 'reject');

    await wifiAdminOutbox.request_reject.onRejected?.(entryOf('/wifi/device-requests/11/reject', 'request_reject'), {
      status: 422,
      message: 'This request was already reviewed.',
    });

    expect(toastNow()).toMatchObject({ message: 'This request was already reviewed.', tone: 'danger' });
    expect(getLeaving().has(11)).toBe(false);
    // A second clear is harmless: it was cleared already.
    expect(() => clearLeaving(11)).not.toThrow();
  });

  it('on refused with no sentence: a plain one', async () => {
    await wifiAdminOutbox.request_approve.onRejected?.(entryOf('/wifi/device-requests/11/approve', 'request_approve'), { status: 403 });

    expect(toastNow()?.message).toBe("That request couldn't be approved.");
  });

  it('works without a screen that bound a client (after a restart): it shows the sentence and nothing else breaks', async () => {
    resetDecisions();

    await expect(
      Promise.resolve(wifiAdminOutbox.request_approve.onDone?.(entryOf('/wifi/device-requests/11/approve', 'request_approve'), {})),
    ).resolves.toBeUndefined();
    await wifiAdminOutbox.request_reject.onRejected?.(entryOf('/wifi/device-requests/11/reject', 'request_reject'), { message: 'No.' });

    expect(toastNow()?.message).toBe('No.');
  });
});
