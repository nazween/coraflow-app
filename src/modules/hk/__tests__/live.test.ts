/**
 * The live-first rule (acceptance 5): the decision table, the classification of a failed live post, and `sendLiveFirst` against a fake
 * API client, outbox and network.
 */
import { api, ApiError } from '@/lib/api';
import { getNetMonitor } from '@/lib/net';
import { getOutbox, type Outbox, type OutboxEntry } from '@/lib/outbox';

import { KIND_AUTOSAVE, KIND_IN, KIND_NOTE, KIND_OUT, KIND_PATH, KIND_SAVE } from '../api';
import { chooseRoute, classifyFailure, forgetEntry, newClientUid, resetLive, sendLiveFirst, subjectOfEntry, toIsoWithOffset } from '../live';

jest.mock('@/lib/net', () => ({ getNetMonitor: jest.fn() }));
jest.mock('@/lib/outbox', () => ({ ...jest.requireActual('@/lib/outbox'), getOutbox: jest.fn() }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { post: jest.fn() } };
});

const post = api.post as unknown as jest.Mock;
const monitor = getNetMonitor as unknown as jest.Mock;
const outboxOf = getOutbox as unknown as jest.Mock;

function entry(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    id: 'entry-0',
    userId: '1',
    module: 'hk',
    kind: KIND_IN,
    method: 'POST',
    path: KIND_PATH[KIND_IN],
    body: { room_no: '101', slot: 'morning' },
    files: [],
    dependsOn: null,
    notBefore: null,
    createdAt: 0,
    attempts: 0,
    nextAt: null,
    state: 'pending',
    lastError: null,
    ...overrides,
  };
}

function fakeOutbox(waiting: OutboxEntry[] = []) {
  const outbox = {
    list: jest.fn(async (_filter?: unknown) => waiting),
    enqueue: jest.fn(async (_input: { body: Record<string, unknown> }) => 'entry-new'),
    cancel: jest.fn(async (_id: string) => true),
  };
  outboxOf.mockReturnValue(outbox as unknown as Outbox);
  return outbox;
}

function network(online: boolean) {
  monitor.mockReturnValue({ isOnline: () => online, subscribe: () => () => undefined });
}

const IN = { kind: KIND_IN, path: KIND_PATH[KIND_IN], body: { room_no: '101', slot: 'morning' } } as const;
const apiError = (status: number, code: string, extra: Record<string, unknown> = {}) => new ApiError({ status, code, message: 'No.', ...extra });

beforeEach(() => {
  resetLive();
  network(true);
  post.mockReset();
  post.mockResolvedValue({ data: { visit: { id: 1 } }, meta: {} });
});

describe('the decision table', () => {
  it('posts at once only when the phone is online and nothing of the module is waiting', () => {
    expect(chooseRoute({ online: true, pending: 0 })).toBe('live');
    expect(chooseRoute({ online: false, pending: 0 })).toBe('queue');
    expect(chooseRoute({ online: true, pending: 1 })).toBe('queue');
    expect(chooseRoute({ online: false, pending: 3 })).toBe('queue');
  });

  it('keeps a write on the phone after a network error, a timeout, a 429, a 5xx, a 401 or a forced screen', () => {
    for (const error of [
      apiError(0, 'network'),
      apiError(0, 'timeout'),
      apiError(429, 'rate_limited'),
      apiError(500, 'server_error'),
      apiError(502, 'server_error'),
      apiError(503, 'busy'),
      apiError(401, 'unauthenticated'),
      apiError(409, 'idempotency_in_progress'),
      apiError(409, 'first_login'),
      apiError(426, 'upgrade_required'),
      new Error('something else'),
    ]) {
      expect(classifyFailure(error)).toBe('queue');
    }
  });

  it('refuses for good a 400, 403, 404, 409 conflict and 422, which sending later could not change', () => {
    for (const error of [
      apiError(400, 'bad_request'),
      apiError(403, 'forbidden', { reason: 'not_allocated' }),
      apiError(404, 'not_found'),
      apiError(409, 'conflict'),
      apiError(422, 'validation_failed', { reason: 'stale_action' }),
    ]) {
      expect(classifyFailure(error)).toBe('reject');
    }
  });
});

describe('the offline fields', () => {
  it('makes a uuid for the client_uid (8 to 64 letters, digits, - or _)', () => {
    const uid = newClientUid();
    expect(uid).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(newClientUid()).not.toBe(uid);
  });

  it('writes the tap time as ISO 8601 with an offset, not Z', () => {
    expect(toIsoWithOffset(new Date(2026, 10, 24, 9, 5, 3))).toMatch(/^2026-11-24T09:05:03[+-]\d{2}:\d{2}$/);
  });
});

describe('sendLiveFirst', () => {
  it('posts at once when online with nothing waiting: queued false, and the client_uid is the Idempotency-Key', async () => {
    const outbox = fakeOutbox();
    const result = await sendLiveFirst(IN);

    expect(result).toMatchObject({ status: 'sent' });
    expect(post).toHaveBeenCalledTimes(1);
    const [path, body, options] = post.mock.calls[0];
    expect(path).toBe('/housekeeping/visits/in');
    expect(body).toMatchObject({ room_no: '101', slot: 'morning', queued: false });
    expect(body.client_uid).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(body.client_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
    expect(options).toEqual({ idempotencyKey: body.client_uid });
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('keeps the write on the phone when offline, with the same client_uid, the tap time and queued true', async () => {
    network(false);
    const outbox = fakeOutbox();
    const seen: { uid?: string; at?: string } = {};
    const result = await sendLiveFirst(IN, {
      onBegin(prepared) {
        seen.uid = prepared.clientUid;
        seen.at = prepared.clientAt;
      },
    });

    expect(result).toMatchObject({ status: 'queued', clientUid: seen.uid, entryId: 'entry-new', reason: 'offline' });
    expect(post).not.toHaveBeenCalled();
    expect(outbox.enqueue).toHaveBeenCalledWith({
      module: 'hk',
      kind: KIND_IN,
      method: 'POST',
      path: '/housekeeping/visits/in',
      body: { room_no: '101', slot: 'morning', client_uid: seen.uid, client_at: seen.at, queued: true },
    });
  });

  it('remembers the room and service of a kept write that names its visit by id only, until it is forgotten', async () => {
    network(false);
    fakeOutbox();
    await sendLiveFirst({ kind: KIND_OUT, path: KIND_PATH[KIND_OUT], body: { visit_id: 9 }, subject: { room_no: '101', slot: 'morning' } });
    expect(subjectOfEntry('entry-new')).toEqual({ room_no: '101', slot: 'morning' });
    forgetEntry('entry-new');
    expect(subjectOfEntry('entry-new')).toBeNull();
  });

  it('keeps the write behind the ones already waiting, so the order is the order of the taps', async () => {
    const outbox = fakeOutbox([entry()]);
    const result = await sendLiveFirst({ kind: KIND_OUT, path: KIND_PATH[KIND_OUT], body: { room_no: '101', slot: 'morning', date: '2026-11-24' } });

    expect(result).toMatchObject({ status: 'queued', reason: 'pending' });
    expect(post).not.toHaveBeenCalled();
    expect(outbox.list).toHaveBeenCalledWith({ module: 'hk', states: ['pending', 'sending'] });
    expect(outbox.enqueue.mock.calls[0][0].body.queued).toBe(true);
  });

  it.each([
    ['a network error', apiError(0, 'network')],
    ['a 429', apiError(429, 'rate_limited')],
    ['a 503', apiError(503, 'busy')],
    ['a 500', apiError(500, 'server_error')],
  ])('keeps the write with the SAME client_uid after %s', async (_name, error) => {
    const outbox = fakeOutbox();
    post.mockRejectedValue(error);
    const result = await sendLiveFirst(IN);

    expect(result).toMatchObject({ status: 'queued', reason: 'failed' });
    const liveBody = post.mock.calls[0][1];
    const keptBody = outbox.enqueue.mock.calls[0][0].body;
    expect(keptBody.client_uid).toBe(liveBody.client_uid);
    expect(keptBody.client_at).toBe(liveBody.client_at);
    expect(liveBody.queued).toBe(false);
    expect(keptBody.queued).toBe(true);
  });

  it('refuses a 422 without keeping it: the person is told, nothing is sent again', async () => {
    const outbox = fakeOutbox();
    post.mockRejectedValue(apiError(422, 'validation_failed', { reason: 'stale_action' }));
    const result = await sendLiveFirst(IN);

    expect(result).toMatchObject({ status: 'rejected' });
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('cancels a still-waiting autosave of the same visit before it keeps a newer one', async () => {
    const older = entry({ id: 'autosave-old', kind: KIND_AUTOSAVE, body: { room_no: '101', slot: 'morning', date: '2026-11-24', bath_towel: 1 } });
    const other = entry({ id: 'autosave-other-room', kind: KIND_AUTOSAVE, body: { room_no: '102', slot: 'morning', date: '2026-11-24' } });
    const inEntry = entry({ id: 'in' });
    const outbox = fakeOutbox([inEntry, older, other]);

    const result = await sendLiveFirst({
      kind: KIND_AUTOSAVE,
      path: KIND_PATH[KIND_AUTOSAVE],
      body: { room_no: '101', slot: 'morning', date: '2026-11-24', bath_towel: 2 },
      subject: { room_no: '101', slot: 'morning' },
    });

    expect(result.status).toBe('queued');
    expect(outbox.cancel).toHaveBeenCalledTimes(1);
    expect(outbox.cancel).toHaveBeenCalledWith('autosave-old');
    // The cancel comes first, then the new entry is saved: the second autosave replaces the first.
    expect(outbox.cancel.mock.invocationCallOrder[0]).toBeLessThan(outbox.enqueue.mock.invocationCallOrder[0]);
  });

  it('never cancels anything for a write that is not an autosave', async () => {
    const outbox = fakeOutbox([entry({ id: 'autosave-old', kind: KIND_AUTOSAVE, body: { room_no: '101', slot: 'morning' } })]);
    await sendLiveFirst({ kind: KIND_SAVE, path: KIND_PATH[KIND_SAVE], body: { room_no: '101', slot: 'morning' }, subject: { room_no: '101', slot: 'morning' } });
    expect(outbox.cancel).not.toHaveBeenCalled();
  });

  describe('the writes waiting behind another one', () => {
    const ADDRESS = { room_no: '101', slot: 'morning', date: '2026-11-24' };
    const SUBJECT = { room_no: '101', slot: 'morning' as const };

    it('makes a kept write depend on the waiting write of the same visit, so that it dies with it', async () => {
      const outbox = fakeOutbox([entry({ id: 'other-room', body: { room_no: '102', slot: 'morning' } }), entry()]);
      await sendLiveFirst({ kind: KIND_OUT, path: KIND_PATH[KIND_OUT], body: ADDRESS, subject: SUBJECT });

      expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: KIND_OUT, dependsOn: 'entry-0' }));
    });

    it('knows a waiting write by the visit id it names', async () => {
      const outbox = fakeOutbox([entry({ id: 'by-id', kind: KIND_AUTOSAVE, body: { visit_id: 7, bath_towel: 1 } })]);
      await sendLiveFirst({ kind: KIND_SAVE, path: KIND_PATH[KIND_SAVE], body: { visit_id: 7, bath_towel: 2 }, subject: SUBJECT });

      expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: KIND_SAVE, dependsOn: 'by-id' }));
    });

    it('follows the last of them, when more than one waits', async () => {
      const outbox = fakeOutbox([entry(), entry({ id: 'autosave-1', kind: KIND_AUTOSAVE, body: ADDRESS })]);
      await sendLiveFirst({ kind: KIND_OUT, path: KIND_PATH[KIND_OUT], body: ADDRESS, subject: SUBJECT });

      expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ dependsOn: 'autosave-1' }));
    });

    it('adds no dependency when nothing of that visit waits, and never for a note', async () => {
      network(false);
      const outbox = fakeOutbox();
      await sendLiveFirst({ kind: KIND_OUT, path: KIND_PATH[KIND_OUT], body: ADDRESS, subject: SUBJECT });
      expect(outbox.enqueue.mock.calls[0][0]).not.toHaveProperty('dependsOn');

      // A note is about the room, not about its visits: it does not wait for them and does not die with them.
      const withWaiting = fakeOutbox([entry()]);
      await sendLiveFirst({ kind: KIND_NOTE, path: KIND_PATH[KIND_NOTE], body: { room_no: '101', body: 'Extra towels asked for' }, subject: SUBJECT });
      expect(withWaiting.enqueue.mock.calls[0][0]).not.toHaveProperty('dependsOn');
    });

    it('makes the newer autosave depend on what is left once the one it replaces was taken back', async () => {
      const older = entry({ id: 'autosave-old', kind: KIND_AUTOSAVE, body: { ...ADDRESS, bath_towel: 1 } });
      const outbox = fakeOutbox([entry(), older]);
      await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: { ...ADDRESS, bath_towel: 2 }, subject: SUBJECT });

      expect(outbox.cancel).toHaveBeenCalledWith('autosave-old');
      expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: KIND_AUTOSAVE, dependsOn: 'entry-0' }));
    });

    it('leaves an autosave that another waiting write depends on, so taking it back cannot take that write too', async () => {
      const older = entry({ id: 'autosave-old', kind: KIND_AUTOSAVE, body: { ...ADDRESS, bath_towel: 1 } });
      const out = entry({ id: 'out', kind: KIND_OUT, body: ADDRESS, dependsOn: 'autosave-old' });
      const outbox = fakeOutbox([older, out]);
      await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: { ...ADDRESS, bath_towel: 2 }, subject: SUBJECT });

      expect(outbox.cancel).not.toHaveBeenCalled();
      expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ dependsOn: 'out' }));
    });

    describe('a Refused sheet (the portal zeroes the counters of the sheet that turns Refused on)', () => {
      const refusedSheet = { ...ADDRESS, refused_items: true, bath_towel: 0 };
      const counters = { ...ADDRESS, refused_items: true, bath_towel: 2 };

      it('keeps the waiting sheet that turns Refused on when a newer Refused sheet is kept', async () => {
        const turnOn = entry({ id: 'refused-on', kind: KIND_AUTOSAVE, body: refusedSheet });
        const outbox = fakeOutbox([entry(), turnOn]);
        await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: counters, subject: SUBJECT });

        expect(outbox.cancel).not.toHaveBeenCalled();
        expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: KIND_AUTOSAVE, dependsOn: 'refused-on' }));
      });

      it('still replaces the counters sheet that follows it, so one counters sheet waits however many taps follow', async () => {
        const turnOn = entry({ id: 'refused-on', kind: KIND_AUTOSAVE, body: refusedSheet });
        const older = entry({ id: 'counters-1', kind: KIND_AUTOSAVE, body: { ...counters, bath_towel: 1 }, dependsOn: 'refused-on' });
        const outbox = fakeOutbox([turnOn, older]);
        await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: counters, subject: SUBJECT });

        expect(outbox.cancel).toHaveBeenCalledTimes(1);
        expect(outbox.cancel).toHaveBeenCalledWith('counters-1');
        expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ dependsOn: 'refused-on' }));
      });

      it('takes everything back when the newer sheet takes Refused off: there is nothing left to turn on', async () => {
        const turnOn = entry({ id: 'refused-on', kind: KIND_AUTOSAVE, body: refusedSheet });
        const outbox = fakeOutbox([turnOn]);
        await sendLiveFirst({
          kind: KIND_AUTOSAVE,
          path: KIND_PATH[KIND_AUTOSAVE],
          body: { ...ADDRESS, refused_items: false, bath_towel: 1 },
          subject: SUBJECT,
        });

        expect(outbox.cancel).toHaveBeenCalledWith('refused-on');
      });

      it('replaces a plain counters sheet as before: only a Refused sheet is kept', async () => {
        const plain = entry({ id: 'plain', kind: KIND_AUTOSAVE, body: { ...ADDRESS, refused_items: false, bath_towel: 1 } });
        const outbox = fakeOutbox([plain]);
        await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: refusedSheet, subject: SUBJECT });

        expect(outbox.cancel).toHaveBeenCalledWith('plain');
      });

      it('keeps the sheet at which Refused last turns on, not an older one a later write still depends on', async () => {
        // Refused on, one more towel (taken back by Refused off), Refused off (kept: Room out depends on it), Room out, Refused on again.
        const firstOn = entry({ id: 'refused-on-1', kind: KIND_AUTOSAVE, body: refusedSheet });
        const off = entry({ id: 'refused-off', kind: KIND_AUTOSAVE, body: { ...ADDRESS, refused_items: false, bath_towel: 1 }, dependsOn: 'refused-on-1' });
        const out = entry({ id: 'out', kind: KIND_OUT, body: ADDRESS, dependsOn: 'refused-off' });
        const secondOn = entry({ id: 'refused-on-2', kind: KIND_AUTOSAVE, body: refusedSheet, dependsOn: 'out' });
        const outbox = fakeOutbox([firstOn, off, out, secondOn]);
        await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: counters, subject: SUBJECT });

        expect(outbox.cancel).not.toHaveBeenCalled();
        expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ kind: KIND_AUTOSAVE, dependsOn: 'refused-on-2' }));
      });

      it('takes back a waiting Refused sheet that does not turn Refused on, because the one before it is Refused already', async () => {
        const turnOn = entry({ id: 'refused-on', kind: KIND_AUTOSAVE, body: refusedSheet });
        const save = entry({ id: 'save-refused', kind: KIND_SAVE, body: { ...refusedSheet }, dependsOn: 'refused-on' });
        const later = entry({ id: 'counters-1', kind: KIND_AUTOSAVE, body: { ...counters, bath_towel: 1 }, dependsOn: 'save-refused' });
        const outbox = fakeOutbox([turnOn, save, later]);
        await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: counters, subject: SUBJECT });

        expect(outbox.cancel).toHaveBeenCalledTimes(1);
        expect(outbox.cancel).toHaveBeenCalledWith('counters-1');
        expect(outbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ dependsOn: 'save-refused' }));
      });

      it('never touches the Refused sheet of another room', async () => {
        const otherRoom = entry({ id: 'other-room', kind: KIND_AUTOSAVE, body: { room_no: '102', slot: 'morning', date: '2026-11-24', refused_items: true } });
        const outbox = fakeOutbox([otherRoom]);
        await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: counters, subject: SUBJECT });

        expect(outbox.cancel).not.toHaveBeenCalled();
      });
    });

    it('still takes back the one it replaces once nothing depends on it any more (that write was sent)', async () => {
      const older = entry({ id: 'autosave-old', kind: KIND_AUTOSAVE, body: { ...ADDRESS, bath_towel: 1 } });
      const outbox = fakeOutbox([older]);
      await sendLiveFirst({ kind: KIND_AUTOSAVE, path: KIND_PATH[KIND_AUTOSAVE], body: { ...ADDRESS, bath_towel: 2 }, subject: SUBJECT });

      expect(outbox.cancel).toHaveBeenCalledWith('autosave-old');
      expect(outbox.enqueue.mock.calls[0][0]).not.toHaveProperty('dependsOn');
    });
  });

  it('sends the writes one after the other in the order they were called, even while the first is still in flight', async () => {
    fakeOutbox();
    const order: string[] = [];
    let release: () => void = () => undefined;
    post.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => {
            order.push('in done');
            resolve({ data: {}, meta: {} });
          };
        }),
    );
    post.mockImplementationOnce(async () => {
      order.push('out sent');
      return { data: {}, meta: {} };
    });

    const first = sendLiveFirst(IN);
    const second = sendLiveFirst({ kind: KIND_OUT, path: KIND_PATH[KIND_OUT], body: { room_no: '101', slot: 'morning' } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // The first post is out and has not answered; the second has not started.
    expect(post).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['in done', 'out sent']);
  });

  it('tells the caller the client_uid and the tap time before anything is sent, so the screen can show the change at once', async () => {
    fakeOutbox();
    let began = false;
    const pending = sendLiveFirst(
      { kind: KIND_NOTE, path: KIND_PATH[KIND_NOTE], body: { room_no: '101', body: 'Extra towels asked for', note_date: '2026-11-24' } },
      {
        onBegin(prepared) {
          began = true;
          expect(prepared.body).toMatchObject({ room_no: '101', queued: false });
          expect(post).not.toHaveBeenCalled();
        },
      },
    );
    expect(began).toBe(true);
    await pending;
  });

  it('says "failed" when the write can neither be sent nor kept', async () => {
    network(false);
    outboxOf.mockReturnValue(null);
    expect(await sendLiveFirst(IN)).toMatchObject({ status: 'failed' });
  });
});
