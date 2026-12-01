import { createMemoryDb, createMemoryStore } from '../memoryDb';
import { createOutbox } from '../outbox';
import { createManualClock } from '../testing/clock';
import type {
  EnqueueInput,
  OutboxEntry,
  OutboxError,
  OutboxHandler,
  OutboxOptions,
  OutboxRow,
  SendContext,
  SendResult,
} from '../types';

const USER = 'TEST0001';
const OTHER = 'TEST0002';

/** Lets every pending promise step run (the outbox's database calls are all promises). */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setup(extra: Partial<OutboxOptions> = {}) {
  const clock = createManualClock();
  const store = createMemoryStore();
  const session = { user: USER as string | null, online: true };
  const handlers = new Map<string, OutboxHandler>();
  let counter = 0;
  const send = jest.fn<Promise<SendResult>, [OutboxEntry, SendContext?]>(async () => ({ status: 200, data: {} }));

  const build = (more: Partial<OutboxOptions> = {}) =>
    createOutbox({
      db: createMemoryDb(store),
      send,
      now: clock.now,
      isOnline: () => session.online,
      getHandler: (module, kind) => handlers.get(`${module}.${kind}`),
      getUserId: () => session.user,
      timers: clock.timers,
      newId: () => `e${++counter}`,
      autoFlush: false,
      ...extra,
      ...more,
    });

  const outbox = build();
  const rows = () => store.rows.map((row) => ({ ...row }));
  const row = (id: string) => rows().find((candidate) => candidate.id === id) as OutboxRow;
  const sentIds = () => send.mock.calls.map(([entry]) => entry.id);
  return { clock, store, session, handlers, send, outbox, build, rows, row, sentIds };
}

const approveInput = (extra: Partial<EnqueueInput> = {}): EnqueueInput => ({
  module: 'exit_pass',
  kind: 'approve',
  method: 'POST',
  path: '/exit-passes/1/approve',
  body: { note: 'ok' },
  ...extra,
});

const failure = (status: number, code?: string, extra: Partial<SendResult> = {}): SendResult => ({
  status,
  ...(code ? { error: { code, message: 'Plain sentence.' } } : {}),
  ...extra,
});

describe('enqueue and storage (acceptance 1)', () => {
  it('saves a row and answers a uuid that is used as the Idempotency-Key', async () => {
    const { store, session } = setup();
    const outbox = createOutbox({
      db: createMemoryDb(store),
      send: jest.fn(async () => ({ status: 200 })),
      now: () => 1000,
      isOnline: () => true,
      getHandler: () => undefined,
      getUserId: () => session.user,
      autoFlush: false,
    });
    const id = await outbox.enqueue(approveInput());
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({
      id,
      user_id: USER,
      module: 'exit_pass',
      kind: 'approve',
      method: 'POST',
      path: '/exit-passes/1/approve',
      body: '{"note":"ok"}',
      files: null,
      depends_on: null,
      not_before: null,
      created_at: 1000,
      attempts: 0,
      next_at: null,
      state: 'pending',
      last_error: null,
    });
  });

  it('keeps files, notBefore and dependsOn', async () => {
    const { outbox, row } = setup();
    const first = await outbox.enqueue(approveInput());
    const file = { field: 'photo', uri: 'file:///cache/p1.jpg', name: 'p1.jpg', type: 'image/jpeg' };
    const id = await outbox.enqueue(
      approveInput({ files: [file], notBefore: 1_700_000_005_000, dependsOn: first, body: undefined }),
    );
    expect(row(id)).toMatchObject({
      files: JSON.stringify([file]),
      not_before: 1_700_000_005_000,
      depends_on: first,
      body: null,
    });
    const [entry] = await outbox.list({ kind: 'approve' }).then((all) => all.filter((e) => e.id === id));
    expect(entry).toMatchObject({ files: [file], dependsOn: first, notBefore: 1_700_000_005_000, body: null });
  });

  it('survives a restart of the app: the entry is still there and is sent with the same id', async () => {
    const { outbox, build, send, sentIds } = setup();
    const a = await outbox.enqueue(approveInput());
    const b = await outbox.enqueue(approveInput({ path: '/exit-passes/2/approve' }));

    const reopened = build(); // new outbox on a new connection to the same store
    const entries = await reopened.list();
    expect(entries.map((e) => e.id)).toEqual([a, b]);
    expect(entries[0]).toMatchObject({ body: { note: 'ok' }, state: 'pending', userId: USER });

    await reopened.flush();
    expect(sentIds()).toEqual([a, b]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('puts an entry that was "sending" when the app died back to pending and sends it with the same key', async () => {
    const { outbox, build, send, sentIds, row, clock } = setup();
    const id = await outbox.enqueue(approveInput());
    send.mockImplementationOnce(() => new Promise<SendResult>(() => undefined)); // never answers: the app "dies"
    void outbox.flush();
    await settle();
    expect(row(id)).toMatchObject({ state: 'sending', attempts: 1 });

    const reopened = build(); // restart
    await reopened.list(); // opens the database and recovers
    expect(row(id).state).toBe('pending');

    send.mockResolvedValueOnce({ status: 200 });
    clock.advance(0);
    await reopened.flush();
    expect(sentIds()).toEqual([id, id]); // the server deduplicates by this key
    expect(row(id)).toMatchObject({ state: 'done', attempts: 2 });
  });

  it('refuses input that cannot be sent', async () => {
    const { outbox, session, store } = setup();
    await expect(outbox.enqueue(approveInput({ method: 'GET' as never }))).rejects.toThrow(/method/);
    await expect(outbox.enqueue(approveInput({ path: 'exit-passes' }))).rejects.toThrow(/slash/);
    await expect(outbox.enqueue(approveInput({ module: '' }))).rejects.toThrow(/module/);
    await expect(outbox.enqueue(approveInput({ notBefore: Number.NaN }))).rejects.toThrow(/notBefore/);
    await expect(
      outbox.enqueue(approveInput({ files: [{ field: 'photo', uri: '', name: 'a.jpg', type: 'image/jpeg' }] })),
    ).rejects.toThrow(/file/);
    session.user = null;
    await expect(outbox.enqueue(approveInput())).rejects.toThrow(/signed in/);
    expect(store.rows).toHaveLength(0);
  });

  it('starts sending in the background by default', async () => {
    const { build, send, row } = setup();
    const outbox = build({ autoFlush: true });
    const id = await outbox.enqueue(approveInput());
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(row(id).state).toBe('done');
  });
});

describe('order and dependencies (acceptance 2)', () => {
  it('sends one entry at a time, in creation order', async () => {
    const { outbox, send, sentIds } = setup();
    let active = 0;
    let most = 0;
    send.mockImplementation(async () => {
      active += 1;
      most = Math.max(most, active);
      await settle(); // a slow answer; nothing else may start meanwhile
      active -= 1;
      return { status: 200 };
    });
    const ids = [];
    for (let i = 1; i <= 4; i += 1) ids.push(await outbox.enqueue(approveInput({ path: `/exit-passes/${i}/approve` })));

    await outbox.flush();

    expect(sentIds()).toEqual(ids);
    expect(most).toBe(1);
  });

  it('does not start the next entry before the current answer has been recorded', async () => {
    const { outbox, send, row } = setup();
    const first = deferred<SendResult>();
    send.mockImplementationOnce(() => first.promise);
    const a = await outbox.enqueue(approveInput());
    const b = await outbox.enqueue(approveInput());

    const flushing = outbox.flush();
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(row(a).state).toBe('sending');
    expect(row(b).state).toBe('pending');

    first.resolve({ status: 200 });
    await flushing;
    expect(send).toHaveBeenCalledTimes(2);
    expect(row(b).state).toBe('done');
  });

  it('keeps later entries behind an entry that is waiting for a retry', async () => {
    const { outbox, send, sentIds, clock } = setup();
    send.mockResolvedValueOnce(failure(503, 'busy'));
    const a = await outbox.enqueue(approveInput());
    const b = await outbox.enqueue(approveInput());

    await outbox.flush();
    expect(sentIds()).toEqual([a]); // b did not overtake a

    clock.advance(2000);
    await outbox.flush();
    expect(sentIds()).toEqual([a, a, b]);
  });

  it('is not held up by the entries of another person', async () => {
    const { outbox, session, sentIds } = setup();
    const mine = await outbox.enqueue(approveInput());
    session.user = OTHER;
    await outbox.flush(); // nothing of OTHER yet, and USER's entry is not sent
    expect(sentIds()).toEqual([]);
    const theirs = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(sentIds()).toEqual([theirs]);
    session.user = USER;
    await outbox.flush();
    expect(sentIds()).toEqual([theirs, mine]);
  });

  it('sends an entry that depends on another one after that one is done', async () => {
    const { outbox, sentIds } = setup();
    const a = await outbox.enqueue(approveInput({ kind: 'create' }));
    const b = await outbox.enqueue(approveInput({ kind: 'update', dependsOn: a }));
    await outbox.flush();
    expect(sentIds()).toEqual([a, b]);
  });

  it('waits for the entry it depends on while that one is retrying', async () => {
    const { outbox, send, sentIds, clock } = setup();
    send.mockResolvedValueOnce(failure(503, 'busy'));
    const a = await outbox.enqueue(approveInput({ kind: 'create' }));
    const b = await outbox.enqueue(approveInput({ kind: 'update', dependsOn: a }));
    await outbox.flush();
    expect(sentIds()).toEqual([a]);
    clock.advance(2000);
    await outbox.flush();
    expect(sentIds()).toEqual([a, a, b]);
  });

  it('marks an entry dead without sending it when the entry it depends on died', async () => {
    const { outbox, send, handlers, row, sentIds } = setup();
    const rejected: [string, OutboxError][] = [];
    handlers.set('exit_pass.update', { onRejected: (entry, error) => void rejected.push([entry.id, error]) });
    send.mockResolvedValueOnce(failure(422, 'validation_failed'));
    const a = await outbox.enqueue(approveInput({ kind: 'create' }));
    const b = await outbox.enqueue(approveInput({ kind: 'update', dependsOn: a }));
    const c = await outbox.enqueue(approveInput({ kind: 'update', dependsOn: b }));
    const d = await outbox.enqueue(approveInput({ kind: 'approve' })); // independent: still goes out

    await outbox.flush();

    expect(sentIds()).toEqual([a, d]);
    expect(row(a).state).toBe('dead');
    expect(row(b)).toMatchObject({ state: 'dead', last_error: `dependency_failed ${a}` });
    expect(row(c).state).toBe('dead');
    expect(row(d).state).toBe('done');
    expect(rejected.map(([id]) => id)).toEqual([b, c]);
    expect(rejected[0][1]).toMatchObject({ code: 'dependency_failed', reason: a });
  });

  it('marks a new entry dead when it depends on an entry that is already dead', async () => {
    const { outbox, send, row, sentIds } = setup();
    send.mockResolvedValueOnce(failure(404, 'not_found'));
    const a = await outbox.enqueue(approveInput());
    await outbox.flush();
    const b = await outbox.enqueue(approveInput({ dependsOn: a }));
    await outbox.flush();
    expect(sentIds()).toEqual([a]);
    expect(row(b).state).toBe('dead');
  });

  it('treats a dependency that is no longer stored as finished, and refuses one of another person', async () => {
    const { outbox, session, sentIds } = setup();
    const b = await outbox.enqueue(approveInput({ dependsOn: 'long-gone' }));
    await outbox.flush();
    expect(sentIds()).toEqual([b]);

    const mine = await outbox.enqueue(approveInput());
    session.user = OTHER;
    await expect(outbox.enqueue(approveInput({ dependsOn: mine }))).rejects.toThrow(/another person/);
  });

  it('marks a dependent dead at once, even behind a waiting entry, so dismissing the dead one cannot let it out', async () => {
    const { outbox, send, clock, handlers, row, sentIds } = setup();
    const onRejected = jest.fn();
    handlers.set('exit_pass.update', { onRejected });
    send.mockResolvedValueOnce(failure(422, 'validation_failed'));
    const d = await outbox.enqueue(approveInput({ kind: 'create' }));
    const x = await outbox.enqueue(approveInput({ notBefore: clock.now() + 5000 })); // waits in between
    const e = await outbox.enqueue(approveInput({ kind: 'update', dependsOn: d }));

    await outbox.flush();
    expect(row(d).state).toBe('dead');
    expect(row(x).state).toBe('pending');
    expect(row(e)).toMatchObject({ state: 'dead', last_error: `dependency_failed ${d}` });
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected.mock.calls[0][1]).toMatchObject({ code: 'dependency_failed', reason: d });

    expect(await outbox.dismiss(d)).toBe(true);
    clock.advance(5000); // the wake-up timer starts a pass by itself
    await settle();
    await outbox.flush();
    expect(sentIds()).toEqual([d, x]);
    expect(row(x).state).toBe('done');
    expect(row(e).state).toBe('dead');
    expect(onRejected).toHaveBeenCalledTimes(1);
  });

  it('keeps a dead entry that a waiting entry still depends on until that one is marked dead', async () => {
    const { outbox, send, session, row, sentIds } = setup();
    send.mockResolvedValueOnce(failure(404, 'not_found'));
    const a = await outbox.enqueue(approveInput());
    await outbox.flush();

    session.online = false; // no pass can run, so the new entry stays pending
    const b = await outbox.enqueue(approveInput({ dependsOn: a }));
    expect(await outbox.dismiss(a)).toBe(false);
    expect(row(a).state).toBe('dead');

    session.online = true;
    await outbox.flush();
    expect(row(b)).toMatchObject({ state: 'dead', last_error: `dependency_failed ${a}` });
    expect(await outbox.dismiss(a)).toBe(true);
    expect(sentIds()).toEqual([a]);
  });
});

describe('answers (acceptance 3)', () => {
  it.each([200, 201, 204])('%i finishes the entry and calls onDone with the data', async (status) => {
    const { outbox, send, handlers, row } = setup();
    const done: [OutboxEntry, unknown][] = [];
    handlers.set('exit_pass.approve', { onDone: (entry, data) => void done.push([entry, data]) });
    send.mockResolvedValueOnce({ status, data: { id: 7 } });

    const id = await outbox.enqueue(approveInput());
    await outbox.flush();

    expect(done).toHaveLength(1);
    expect(done[0][0]).toMatchObject({ id, state: 'done', body: { note: 'ok' }, attempts: 1 });
    expect(done[0][1]).toEqual({ id: 7 });
    // The row is kept for dependants but holds no request data any more.
    expect(row(id)).toMatchObject({ state: 'done', body: null, files: null, last_error: null });
  });

  it.each([
    [422, 'validation_failed'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [409, 'stale'],
  ])('%i %s kills the entry and calls onRejected with the error', async (status, code) => {
    const { outbox, send, handlers, row, clock } = setup();
    const rejected: [OutboxEntry, OutboxError][] = [];
    const onDone = jest.fn();
    handlers.set('exit_pass.approve', { onDone, onRejected: (entry, error) => void rejected.push([entry, error]) });
    send.mockResolvedValueOnce({
      status,
      error: { code, message: 'Not allowed.', fields: { note: ['Required.'] }, reason: 'why' },
    });

    const id = await outbox.enqueue(approveInput());
    await outbox.flush();

    expect(onDone).not.toHaveBeenCalled();
    expect(rejected).toHaveLength(1);
    expect(rejected[0][0]).toMatchObject({ id, state: 'dead', body: { note: 'ok' } });
    expect(rejected[0][1]).toEqual({
      status,
      code,
      message: 'Not allowed.',
      fields: { note: ['Required.'] },
      reason: 'why',
    });
    expect(row(id)).toMatchObject({ state: 'dead', last_error: `${status} ${code} why` });

    clock.advance(10 * 60 * 1000);
    await outbox.flush();
    expect(send).toHaveBeenCalledTimes(1); // never sent again
  });

  it('pauses the queue on 401 until resume(userId) for the same person', async () => {
    const { outbox, send, row, sentIds, session } = setup();
    send.mockResolvedValueOnce(failure(401, 'unauthenticated'));
    const a = await outbox.enqueue(approveInput());
    const b = await outbox.enqueue(approveInput());

    await outbox.flush();
    expect(sentIds()).toEqual([a]);
    expect(row(a)).toMatchObject({ state: 'pending', attempts: 0 }); // not judged, not counted

    await outbox.flush();
    await outbox.flush();
    expect(sentIds()).toEqual([a]); // still paused

    // Somebody else signing in does not release it, and does not get the first person's entries sent.
    session.user = OTHER;
    await outbox.resume(OTHER);
    expect(sentIds()).toEqual([a]);

    session.user = USER;
    await outbox.resume(USER);
    expect(sentIds()).toEqual([a, a, b]);
    expect(row(a).state).toBe('done');
    expect(row(b).state).toBe('done');
  });

  it('lets the next person send while the first person is paused', async () => {
    const { outbox, send, sentIds, session } = setup();
    send.mockResolvedValueOnce(failure(401, 'token_idle'));
    const mine = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(sentIds()).toEqual([mine]);

    session.user = OTHER;
    const theirs = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(sentIds()).toEqual([mine, theirs]);

    session.user = USER;
    await outbox.flush();
    expect(sentIds()).toEqual([mine, theirs]); // USER is still paused
  });

  it('also waits for resume when a forced first-login or new-PIN screen is in the way', async () => {
    const { outbox, send, sentIds } = setup();
    send.mockResolvedValueOnce(failure(409, 'first_login'));
    const a = await outbox.enqueue(approveInput());
    await outbox.flush();
    await outbox.flush();
    expect(sentIds()).toEqual([a]);
    await outbox.resume(USER);
    expect(sentIds()).toEqual([a, a]);
  });

  describe('retries', () => {
    it.each<[string, () => SendResult | Error]>([
      ['409 idempotency_in_progress', () => failure(409, 'idempotency_in_progress')],
      ['429', () => failure(429, 'rate_limited')],
      ['503', () => failure(503, 'busy')],
      ['a thrown network error', () => new Error('Network request failed')],
      ['status 0', () => ({ status: 0 })],
    ])('%s is retried after 2 s with the same Idempotency-Key', async (_name, make) => {
      const { outbox, send, sentIds, clock, row } = setup();
      const next = make();
      if (next instanceof Error) send.mockRejectedValueOnce(next);
      else send.mockResolvedValueOnce(next);

      const id = await outbox.enqueue(approveInput());
      await outbox.flush();
      expect(send).toHaveBeenCalledTimes(1);
      expect(row(id)).toMatchObject({ state: 'pending', attempts: 1, next_at: clock.now() + 2000 });

      clock.advance(1999);
      await outbox.flush();
      expect(send).toHaveBeenCalledTimes(1);

      clock.advance(1);
      await outbox.flush();
      expect(sentIds()).toEqual([id, id]);
      expect(row(id).state).toBe('done');
    });

    it('backs off 2 s, 5 s, 15 s, 60 s and then every 5 minutes', async () => {
      const { outbox, send, clock, row } = setup();
      send.mockResolvedValue(failure(503, 'busy'));
      const id = await outbox.enqueue(approveInput());

      const waits = [2_000, 5_000, 15_000, 60_000, 300_000, 300_000, 300_000];
      await outbox.flush();
      for (let index = 0; index < waits.length; index += 1) {
        expect(send).toHaveBeenCalledTimes(index + 1);
        expect(row(id).next_at).toBe(clock.now() + waits[index]);
        clock.advance(waits[index] - 1);
        await outbox.flush();
        expect(send).toHaveBeenCalledTimes(index + 1);
        clock.advance(1);
        await outbox.flush();
      }
      expect(send).toHaveBeenCalledTimes(waits.length + 1);
    });

    it('wakes itself up when the wait is over, without anybody calling flush', async () => {
      const { outbox, send, clock, row } = setup();
      send.mockResolvedValueOnce(failure(503, 'busy'));
      const id = await outbox.enqueue(approveInput());
      await outbox.flush();
      expect(clock.waiting()).toBe(1);

      clock.advance(2000); // the timer fires and starts a flush by itself
      await settle();
      expect(send).toHaveBeenCalledTimes(2);
      expect(row(id).state).toBe('done');
      expect(clock.waiting()).toBe(0);
    });

    it('arms a new wake-up when a pass started by the timer fails, and still sends without a flush call', async () => {
      const { store, clock, send, build, row } = setup();
      const inner = createMemoryDb(store);
      let failNext = false;
      const outbox = build({
        db: {
          ...inner,
          all: async () => {
            if (failNext) {
              failNext = false;
              throw new Error('disk busy');
            }
            return inner.all();
          },
        },
      });
      send.mockResolvedValueOnce(failure(503, 'busy'));
      const id = await outbox.enqueue(approveInput());
      await outbox.flush();
      expect(clock.waiting()).toBe(1);

      failNext = true;
      clock.advance(2000); // the timer's pass fails on storage
      await settle();
      expect(send).toHaveBeenCalledTimes(1);
      expect(clock.waiting()).toBe(1);

      clock.advance(2000); // first step of the backoff
      await settle();
      expect(send).toHaveBeenCalledTimes(2);
      expect(row(id).state).toBe('done');
      expect(clock.waiting()).toBe(0);
    });

    it('does not arm a wake-up after a failed pass once the outbox is stopped', async () => {
      const { store, clock, build } = setup();
      const inner = createMemoryDb(store);
      const outbox = build({
        db: {
          ...inner,
          all: async () => {
            throw new Error('disk busy');
          },
        },
      });
      outbox.stop();
      await expect(outbox.flush()).rejects.toThrow('disk busy');
      expect(clock.waiting()).toBe(0);
    });

    it('lets Retry-After win when it is longer than the backoff', async () => {
      const { outbox, send, clock } = setup();
      send.mockResolvedValueOnce(failure(429, 'rate_limited', { retryAfter: 120 }));
      await outbox.enqueue(approveInput());
      await outbox.flush();

      clock.advance(119_999);
      await outbox.flush();
      expect(send).toHaveBeenCalledTimes(1);
      clock.advance(1);
      await outbox.flush();
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('keeps the backoff when Retry-After is shorter', async () => {
      const { outbox, send, clock } = setup();
      send.mockResolvedValueOnce(failure(409, 'idempotency_in_progress', { retryAfter: 1 }));
      await outbox.enqueue(approveInput());
      await outbox.flush();
      clock.advance(1999);
      await outbox.flush();
      expect(send).toHaveBeenCalledTimes(1);
      clock.advance(1);
      await outbox.flush();
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('treats a request that never answers as a timeout and retries it', async () => {
      const { outbox, send, clock, row, sentIds } = setup({ sendTimeoutMs: 30_000 });
      let signal: AbortSignal | undefined;
      const late = deferred<SendResult>();
      send.mockImplementationOnce((_entry, context) => {
        signal = context?.signal;
        return late.promise;
      });
      const id = await outbox.enqueue(approveInput());

      const flushing = outbox.flush();
      await settle();
      expect(send).toHaveBeenCalledTimes(1);
      clock.advance(29_999);
      await settle();
      expect(row(id).state).toBe('sending');

      clock.advance(1);
      await flushing;
      expect(signal?.aborted).toBe(true);
      expect(row(id)).toMatchObject({ state: 'pending', attempts: 1, last_error: 'no answer timeout' });

      // The first request answers after all; the outbox has moved on and ignores it.
      late.resolve({ status: 200 });
      await settle();
      expect(row(id).state).toBe('pending');

      clock.advance(2000);
      await outbox.flush();
      expect(sentIds()).toEqual([id, id]);
      expect(row(id).state).toBe('done');
    });

    it('retries a 500 a few times and then gives up, but never gives up on a gateway error', async () => {
      const { outbox, send, clock, row, handlers } = setup();
      const onRejected = jest.fn();
      handlers.set('exit_pass.approve', { onRejected });
      send.mockResolvedValue(failure(500, 'server_error'));
      const bad = await outbox.enqueue(approveInput());
      for (let i = 0; i < 10; i += 1) {
        await outbox.flush();
        clock.advance(300_000);
      }
      expect(send).toHaveBeenCalledTimes(5);
      expect(row(bad).state).toBe('dead');
      expect(onRejected).toHaveBeenCalledTimes(1);

      send.mockClear();
      send.mockResolvedValue(failure(502));
      const slow = await outbox.enqueue(approveInput());
      for (let i = 0; i < 12; i += 1) {
        await outbox.flush();
        clock.advance(300_000);
      }
      expect(send).toHaveBeenCalledTimes(12);
      expect(row(slow).state).toBe('pending');
    });
  });

  it('keeps the entry and stops sending when the app is too old (426)', async () => {
    const { outbox, send, row } = setup();
    send.mockResolvedValue(failure(426, 'upgrade_required'));
    const id = await outbox.enqueue(approveInput());
    await outbox.flush();
    await outbox.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(row(id).state).toBe('pending');
  });

  it('survives handlers that throw or reject', async () => {
    const { outbox, send, handlers, sentIds, row } = setup();
    handlers.set('exit_pass.approve', {
      onDone: () => {
        throw new Error('handler bug');
      },
    });
    handlers.set('exit_pass.reject', {
      onRejected: () => Promise.reject(new Error('async handler bug')),
    });
    send.mockResolvedValueOnce({ status: 200 }).mockResolvedValueOnce(failure(422, 'validation_failed'));
    const a = await outbox.enqueue(approveInput());
    const b = await outbox.enqueue(approveInput({ kind: 'reject' }));
    const c = await outbox.enqueue(approveInput({ kind: 'no_handler' }));
    await outbox.flush();
    await settle();
    expect(sentIds()).toEqual([a, b, c]);
    expect([row(a).state, row(b).state, row(c).state]).toEqual(['done', 'dead', 'done']);
  });
});

describe('cancel and notBefore (acceptance 4)', () => {
  it('removes an entry that has not started, and it is never sent', async () => {
    const { outbox, send, rows } = setup();
    const keep = await outbox.enqueue(approveInput());
    const undo = await outbox.enqueue(approveInput());
    expect(await outbox.cancel(undo)).toBe(true);
    expect(rows().map((r) => r.id)).toEqual([keep]);
    await outbox.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(await outbox.pendingCount()).toBe(0);
  });

  it('answers false for an entry that is not there', async () => {
    const { outbox } = setup();
    expect(await outbox.cancel('nope')).toBe(false);
  });

  it('answers false once the entry is sending, and lets the send finish', async () => {
    const { outbox, send, row } = setup();
    const answer = deferred<SendResult>();
    send.mockImplementationOnce(() => answer.promise);
    const id = await outbox.enqueue(approveInput());
    const flushing = outbox.flush();
    await settle();
    expect(row(id).state).toBe('sending');

    expect(await outbox.cancel(id)).toBe(false);
    answer.resolve({ status: 200 });
    await flushing;
    expect(row(id).state).toBe('done');
  });

  it('answers false for an entry that was tried, finished or refused', async () => {
    const { outbox, send, clock } = setup();
    send
      .mockResolvedValueOnce(failure(503, 'busy')) // a: retrying
      .mockResolvedValueOnce({ status: 200 }) // b: done
      .mockResolvedValueOnce(failure(422, 'validation_failed')); // c: dead
    const a = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(await outbox.cancel(a)).toBe(false); // the server may have applied it already

    clock.advance(2000);
    send.mockResolvedValueOnce({ status: 200 });
    await outbox.flush();
    const b = await outbox.enqueue(approveInput());
    const c = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(await outbox.cancel(a)).toBe(false);
    expect(await outbox.cancel(b)).toBe(false);
    expect(await outbox.cancel(c)).toBe(false);
  });

  it('takes the entries that depend on a cancelled entry with it', async () => {
    const { outbox, send, rows } = setup();
    const a = await outbox.enqueue(approveInput({ kind: 'create' }));
    const b = await outbox.enqueue(approveInput({ kind: 'update', dependsOn: a }));
    await outbox.enqueue(approveInput({ kind: 'update', dependsOn: b }));
    const other = await outbox.enqueue(approveInput());
    expect(await outbox.cancel(a)).toBe(true);
    expect(rows().map((r) => r.id)).toEqual([other]);
    await outbox.flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not send before notBefore, and sends at that moment', async () => {
    const { outbox, send, clock, row } = setup();
    const id = await outbox.enqueue(approveInput({ notBefore: clock.now() + 5000 }));
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();
    expect(row(id)).toMatchObject({ state: 'pending', attempts: 0 });

    clock.advance(4999);
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();

    clock.advance(1); // the wake-up timer fires at exactly notBefore
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(row(id).state).toBe('done');
  });

  it('supports the 5-second Undo: cancel inside the window and the server never sees it', async () => {
    const { outbox, send, clock, rows } = setup();
    const id = await outbox.enqueue(approveInput({ notBefore: clock.now() + 5000 }));
    await outbox.flush();
    clock.advance(3000);
    expect(await outbox.cancel(id)).toBe(true);
    clock.advance(10_000);
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();
    expect(rows()).toEqual([]);
  });

  it('sends an entry whose Undo window ended while the app was closed', async () => {
    const { outbox, build, send, clock, sentIds } = setup();
    const id = await outbox.enqueue(approveInput({ notBefore: clock.now() + 5000 }));
    clock.advance(60_000);
    await build().flush();
    expect(sentIds()).toEqual([id]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not send an entry behind one that is still inside its Undo window', async () => {
    const { outbox, sentIds, clock } = setup();
    const a = await outbox.enqueue(approveInput({ notBefore: clock.now() + 5000 }));
    const b = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(sentIds()).toEqual([]);
    clock.advance(5000);
    await outbox.flush();
    expect(sentIds()).toEqual([a, b]);
  });
});

describe('Idempotency-Key (acceptance 5)', () => {
  it('uses the entry id as the key on every try', async () => {
    const { outbox, send, clock } = setup();
    send
      .mockResolvedValueOnce(failure(503, 'busy'))
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce(failure(429, 'rate_limited'))
      .mockResolvedValueOnce({ status: 201, data: { id: 1 } });

    const id = await outbox.enqueue(approveInput());
    for (const wait of [0, 2000, 5000, 15000]) {
      clock.advance(wait);
      await outbox.flush();
    }

    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls.map(([entry]) => entry.id)).toEqual([id, id, id, id]);
    expect(send.mock.calls.map(([entry]) => entry.attempts)).toEqual([1, 2, 3, 4]);
    // The request itself is identical every time.
    for (const [entry] of send.mock.calls) {
      expect(entry).toMatchObject({ method: 'POST', path: '/exit-passes/1/approve', body: { note: 'ok' } });
    }
  });

  it('keeps the same key across a restart, and gives different entries different keys', async () => {
    const { outbox, build, send, clock } = setup();
    send.mockResolvedValueOnce(failure(0)).mockResolvedValue({ status: 200 });
    const a = await outbox.enqueue(approveInput());
    const b = await outbox.enqueue(approveInput());
    await outbox.flush(); // a fails
    clock.advance(2000);
    const restarted = build();
    await restarted.resume();
    expect(send.mock.calls.map(([entry]) => entry.id).slice(0, 2)).toEqual([a, a]);
    expect(new Set([a, b]).size).toBe(2);
  });
});

describe('people (acceptance 6)', () => {
  it('carries the user id and counts pending entries per person', async () => {
    const { outbox, session, send } = setup();
    await outbox.enqueue(approveInput());
    await outbox.enqueue(approveInput());
    session.user = OTHER;
    await outbox.enqueue(approveInput());
    send.mockResolvedValueOnce(failure(422, 'validation_failed'));

    expect(await outbox.pendingCount(USER)).toBe(2);
    expect(await outbox.pendingCount(OTHER)).toBe(1);
    expect(await outbox.pendingCount()).toBe(1); // the signed-in person
    expect(await outbox.pendingCount('TEST0099')).toBe(0);
    session.user = null;
    expect(await outbox.pendingCount()).toBe(0);
    expect((await outbox.list({ allUsers: true })).map((e) => e.userId)).toEqual([USER, USER, OTHER]);
  });

  it('counts sending entries but not finished or dead ones', async () => {
    const { outbox, send } = setup();
    const answer = deferred<SendResult>();
    send
      .mockResolvedValueOnce({ status: 200 })
      .mockResolvedValueOnce(failure(422, 'validation_failed'))
      .mockImplementationOnce(() => answer.promise);
    await outbox.enqueue(approveInput());
    await outbox.enqueue(approveInput());
    await outbox.enqueue(approveInput());
    const flushing = outbox.flush();
    await settle();
    expect(await outbox.pendingCount(USER)).toBe(1); // the one in flight
    answer.resolve({ status: 200 });
    await flushing;
    expect(await outbox.pendingCount(USER)).toBe(0);
  });

  it('never sends the entries of another person', async () => {
    const { outbox, session, sentIds } = setup();
    const mine = await outbox.enqueue(approveInput());
    session.user = OTHER;
    await outbox.flush();
    expect(sentIds()).toEqual([]);

    session.user = null; // signed out
    await outbox.flush();
    expect(sentIds()).toEqual([]);

    session.user = USER;
    await outbox.flush();
    expect(sentIds()).toEqual([mine]);
  });

  it('clear(userId) deletes that person\'s entries in every state and leaves others alone', async () => {
    const { outbox, session, send, rows } = setup();
    send.mockResolvedValueOnce({ status: 200 }).mockResolvedValueOnce(failure(422, 'validation_failed'));
    await outbox.enqueue(approveInput()); // done
    await outbox.enqueue(approveInput()); // dead
    await outbox.flush();
    await outbox.enqueue(approveInput()); // pending
    session.user = OTHER;
    const theirs = await outbox.enqueue(approveInput());

    expect(await outbox.clear(USER)).toBe(3);
    expect(rows().map((r) => r.id)).toEqual([theirs]);
    expect(await outbox.pendingCount(USER)).toBe(0);
    expect(await outbox.clear(USER)).toBe(0);
  });

  it('clear(userId) also drops a request that is in flight and ignores its answer', async () => {
    const { outbox, send, handlers, rows } = setup();
    const onDone = jest.fn();
    handlers.set('exit_pass.approve', { onDone });
    const answer = deferred<SendResult>();
    let signal: AbortSignal | undefined;
    send.mockImplementationOnce((_entry, context) => {
      signal = context?.signal;
      return answer.promise;
    });
    await outbox.enqueue(approveInput());
    const flushing = outbox.flush();
    await settle();

    expect(await outbox.clear(USER)).toBe(1);
    expect(signal?.aborted).toBe(true);
    answer.resolve({ status: 200 });
    await flushing;
    expect(onDone).not.toHaveBeenCalled();
    expect(rows()).toEqual([]);
  });

  it('clear(userId) lifts a 401 pause for that person', async () => {
    const { outbox, send, sentIds } = setup();
    send.mockResolvedValueOnce(failure(401, 'unauthenticated'));
    await outbox.enqueue(approveInput());
    await outbox.flush();
    await outbox.clear(USER);
    const fresh = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(sentIds().at(-1)).toBe(fresh);
  });

  it('tells subscribers about every change, until they unsubscribe', async () => {
    const { outbox, send } = setup();
    const heard = jest.fn();
    const stop = outbox.subscribe(heard);
    const id = await outbox.enqueue(approveInput());
    expect(heard).toHaveBeenCalledTimes(1);

    heard.mockClear();
    await outbox.flush(); // sending, then done
    expect(heard.mock.calls.length).toBeGreaterThanOrEqual(2);

    heard.mockClear();
    await outbox.clear(USER);
    expect(heard).toHaveBeenCalledTimes(1);

    stop();
    heard.mockClear();
    await outbox.enqueue(approveInput());
    expect(heard).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(id).toBeTruthy();
  });

  it('keeps working when a subscriber throws', async () => {
    const { outbox, sentIds } = setup();
    outbox.subscribe(() => {
      throw new Error('listener bug');
    });
    const id = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(sentIds()).toEqual([id]);
  });

  it('lists entries by module, kind and state, for the signed-in person by default', async () => {
    const { outbox, send, session } = setup();
    send.mockResolvedValueOnce({ status: 200 }).mockResolvedValueOnce(failure(404, 'not_found'));
    await outbox.enqueue(approveInput({ module: 'feed', kind: 'reaction' })); // done
    const dead = await outbox.enqueue(approveInput({ module: 'feed', kind: 'post_delete' }));
    await outbox.flush();
    const pending = await outbox.enqueue(approveInput({ module: 'wifi', kind: 'request_approve' }));
    session.user = OTHER;
    await outbox.enqueue(approveInput({ module: 'feed', kind: 'reaction' }));
    session.user = USER;

    expect((await outbox.list()).map((e) => e.id)).toEqual([dead, pending]); // done entries are hidden
    expect((await outbox.list({ module: 'feed' })).map((e) => e.id)).toEqual([dead]);
    expect((await outbox.list({ kind: 'request_approve' })).map((e) => e.id)).toEqual([pending]);
    expect((await outbox.list({ states: ['done'] })).map((e) => e.state)).toEqual(['done']);
    expect(await outbox.list({ userId: OTHER })).toHaveLength(1);
    expect(await outbox.list({ allUsers: true })).toHaveLength(3); // done entries stay hidden
    expect(await outbox.list({ allUsers: true, states: ['done', 'pending', 'dead'] })).toHaveLength(4);
    session.user = null;
    expect(await outbox.list()).toEqual([]);
  });

  it('dismiss forgets a finished or dead entry but not a pending one', async () => {
    const { outbox, send, rows } = setup();
    send.mockResolvedValueOnce(failure(422, 'validation_failed'));
    const dead = await outbox.enqueue(approveInput());
    await outbox.flush();
    const pending = await outbox.enqueue(approveInput());
    expect(await outbox.dismiss(pending)).toBe(false);
    expect(await outbox.dismiss(dead)).toBe(true);
    expect(await outbox.dismiss(dead)).toBe(false);
    expect(rows().map((r) => r.id)).toEqual([pending]);
  });
});

describe('injected clock, connectivity and send (acceptance 7)', () => {
  it('sends nothing while offline and counts no attempt', async () => {
    const { outbox, session, send, row, clock } = setup();
    session.online = false;
    const id = await outbox.enqueue(approveInput());
    await outbox.flush();
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();
    expect(row(id)).toMatchObject({ state: 'pending', attempts: 0, next_at: null });
    expect(clock.waiting()).toBe(0); // nothing to wake up for; the connectivity listener does that

    session.online = true;
    await outbox.flush();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('starts sending when the phone comes back online', async () => {
    const { build, session, send } = setup();
    let notifyOnline: (online: boolean) => void = () => undefined;
    const unsubscribe = jest.fn();
    const outbox = build({
      subscribeOnline: (listener) => {
        notifyOnline = listener;
        return unsubscribe;
      },
    });
    session.online = false;
    await outbox.enqueue(approveInput());
    await outbox.start();
    await settle();
    expect(send).not.toHaveBeenCalled();

    notifyOnline(false);
    await settle();
    expect(send).not.toHaveBeenCalled();

    session.online = true;
    notifyOnline(true);
    await settle();
    expect(send).toHaveBeenCalledTimes(1);

    outbox.stop();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('start() sends what was left over from the last run', async () => {
    const { outbox, build, send, row } = setup();
    const id = await outbox.enqueue(approveInput());
    const restarted = build();
    await restarted.start();
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(row(id).state).toBe('done');
    restarted.stop();
  });

  it('stop() cancels the wake-up timer', async () => {
    const { outbox, send, clock } = setup();
    send.mockResolvedValueOnce(failure(503, 'busy'));
    await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(clock.waiting()).toBe(1);
    outbox.stop();
    expect(clock.waiting()).toBe(0);
    clock.advance(10_000);
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('pause() stops everything until resume()', async () => {
    const { outbox, send, sentIds } = setup();
    outbox.pause();
    const id = await outbox.enqueue(approveInput());
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();
    await outbox.resume();
    expect(sentIds()).toEqual([id]);
  });

  it('works through the real clock and timers when none are injected', async () => {
    const { store, session } = setup();
    const send = jest.fn(async () => ({ status: 200 }));
    const outbox = createOutbox({
      db: createMemoryDb(store),
      send,
      now: Date.now,
      isOnline: () => true,
      getHandler: () => undefined,
      getUserId: () => session.user,
    });
    await outbox.enqueue(approveInput());
    await settle();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('runs concurrent flush calls as one pass', async () => {
    const { outbox, send, sentIds } = setup();
    const ids = [];
    for (let i = 0; i < 3; i += 1) ids.push(await outbox.enqueue(approveInput()));
    await Promise.all([outbox.flush(), outbox.flush(), outbox.flush()]);
    expect(sentIds()).toEqual(ids);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('picks up an entry that is enqueued while a pass is running', async () => {
    const { outbox, send, sentIds } = setup();
    const first = deferred<SendResult>();
    send.mockImplementationOnce(() => first.promise);
    const a = await outbox.enqueue(approveInput());
    const flushing = outbox.flush();
    await settle();
    const b = await outbox.enqueue(approveInput());
    first.resolve({ status: 200 });
    await flushing;
    expect(sentIds()).toEqual([a, b]);
  });
});

describe('housekeeping', () => {
  const stale = (id: string, extra: Partial<OutboxRow>): OutboxRow => ({
    id,
    user_id: USER,
    module: 'exit_pass',
    kind: 'approve',
    method: 'POST',
    path: '/x',
    body: null,
    files: null,
    depends_on: null,
    not_before: null,
    created_at: 0,
    attempts: 1,
    next_at: null,
    state: 'done',
    last_error: null,
    ...extra,
  });

  it('forgets old finished and dead entries when it opens, and keeps recent ones', async () => {
    const { store, clock, build, rows } = setup();
    const day = 24 * 60 * 60 * 1000;
    store.rows.push(
      stale('old-done', { created_at: clock.now() - 2 * day }),
      stale('new-done', { created_at: clock.now() - day / 2 }),
      stale('old-dead', { state: 'dead', created_at: clock.now() - 8 * day }),
      stale('mid-dead', { state: 'dead', created_at: clock.now() - 6 * day }),
      stale('old-pending', { state: 'pending', created_at: clock.now() - 30 * day }),
    );
    await build().list();
    expect(rows().map((r) => r.id)).toEqual(['new-done', 'mid-dead', 'old-pending']);
  });

  it('keeps an old dead entry while a waiting entry still depends on it', async () => {
    const { store, clock, build, session, rows, row, send } = setup();
    const day = 24 * 60 * 60 * 1000;
    store.rows.push(
      stale('old-dead', { state: 'dead', created_at: clock.now() - 8 * day }),
      stale('child', { state: 'pending', attempts: 0, depends_on: 'old-dead', created_at: clock.now() - 8 * day }),
    );
    session.online = false;
    const outbox = build();
    await outbox.list();
    expect(rows().map((r) => r.id)).toEqual(['old-dead', 'child']);

    session.online = true;
    await outbox.flush();
    expect(send).not.toHaveBeenCalled();
    expect(row('child').state).toBe('dead');
  });

  it('does not send an entry whose stored data is damaged', async () => {
    const { store, build, handlers, send, row } = setup();
    const onRejected = jest.fn();
    handlers.set('exit_pass.approve', { onRejected });
    store.rows.push(stale('broken', { state: 'pending', attempts: 0, body: '{not json' }));
    await build().flush();
    expect(send).not.toHaveBeenCalled();
    expect(row('broken')).toMatchObject({ state: 'dead', last_error: 'unreadable_entry' });
    expect(onRejected).toHaveBeenCalledTimes(1);
  });

  it('retries a stale "sending" row that never reported back', async () => {
    const { outbox, store, send } = setup();
    const id = await outbox.enqueue(approveInput());
    store.rows[0].state = 'sending'; // as if a save failed after the request went out
    store.rows[0].attempts = 1;
    await outbox.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({ id, attempts: 2 });
  });

  it('recovers when opening the database fails once', async () => {
    const { store } = setup();
    const inner = createMemoryDb(store);
    let fail = true;
    const outbox = createOutbox({
      db: {
        ...inner,
        init: async () => {
          if (fail) {
            fail = false;
            throw new Error('disk full');
          }
        },
      },
      send: jest.fn(async () => ({ status: 200 })),
      now: Date.now,
      isOnline: () => true,
      getHandler: () => undefined,
      getUserId: () => USER,
      autoFlush: false,
    });
    await expect(outbox.list()).rejects.toThrow('disk full');
    await expect(outbox.list()).resolves.toEqual([]);
  });
});
