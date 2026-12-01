import { randomUUID } from 'expo-crypto';

import { backoffDelayMs, retryDelayMs } from './backoff';
import { classifyResult, describeFailure } from './classify';
import type {
  EnqueueInput,
  ListFilter,
  Outbox,
  OutboxEntry,
  OutboxError,
  OutboxFile,
  OutboxMethod,
  OutboxOptions,
  OutboxRow,
  OutboxState,
  SendResult,
  Timers,
} from './types';

/** Finished entries stay this long so that a later entry can still depend on them. */
export const DONE_RETENTION_MS = 24 * 60 * 60 * 1000;
/** Dead entries stay this long (the same window as the server's idempotency rows). */
export const DEAD_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_SEND_TIMEOUT_MS = 120_000;

const METHODS: ReadonlySet<string> = new Set<OutboxMethod>(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_TIMER_MS = 2_147_483_647;
const DEFAULT_LIST_STATES: readonly OutboxState[] = ['pending', 'sending', 'dead'];

const systemTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

type ParsedJson = { ok: true; value: unknown } | { ok: false };

function parseJson(text: string | null): ParsedJson {
  if (text === null || text === '') return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Turns a row into an entry. `readable` is false when its JSON is damaged; such a row is never sent. */
function decode(row: OutboxRow): { entry: OutboxEntry; readable: boolean } {
  const body = parseJson(row.body);
  const files = parseJson(row.files);
  const readable = body.ok && files.ok && (files.value === null || Array.isArray(files.value));
  return {
    readable,
    entry: {
      id: row.id,
      userId: row.user_id,
      module: row.module,
      kind: row.kind,
      method: row.method as OutboxMethod,
      path: row.path,
      body: body.ok ? body.value : null,
      files: files.ok && Array.isArray(files.value) ? (files.value as OutboxFile[]) : [],
      dependsOn: row.depends_on,
      notBefore: row.not_before,
      createdAt: row.created_at,
      attempts: row.attempts,
      nextAt: row.next_at,
      state: row.state,
      lastError: row.last_error,
    },
  };
}

function validate(input: EnqueueInput): void {
  if (!input.module || !input.kind) throw new Error('outbox: module and kind are required');
  if (!METHODS.has(input.method)) throw new Error(`outbox: unsupported method ${String(input.method)}`);
  if (typeof input.path !== 'string' || !input.path.startsWith('/')) {
    throw new Error('outbox: path must start with a slash');
  }
  if (input.notBefore !== undefined && !Number.isFinite(input.notBefore)) {
    throw new Error('outbox: notBefore must be a number of milliseconds');
  }
  for (const file of input.files ?? []) {
    if (!file || !file.field || !file.uri || !file.name || !file.type) {
      throw new Error('outbox: every file needs field, uri, name and type');
    }
  }
}

type Step = {
  /** Entries that were found dead (a dependency died); their modules are told after the lock is released. */
  rejected: { entry: OutboxEntry; error: OutboxError }[];
  action: { type: 'send'; entry: OutboxEntry } | { type: 'wait'; at: number } | { type: 'idle' };
};

type Applied =
  | { type: 'done'; entry: OutboxEntry; data: unknown }
  | { type: 'dead'; entry: OutboxEntry; error: OutboxError; cascaded: Step['rejected'] }
  | { type: 'other' };

/** Rows that point at a dead row through `depends_on` and still wait to be sent. Such a dead row must be kept. */
function isNeededDependency(row: OutboxRow, rows: readonly OutboxRow[]): boolean {
  return (
    row.state === 'dead' &&
    rows.some((other) => other.depends_on === row.id && (other.state === 'pending' || other.state === 'sending'))
  );
}

export function createOutbox(options: OutboxOptions): Outbox {
  const { db, send, now, isOnline, getHandler, getUserId } = options;
  const timers = options.timers ?? systemTimers;
  const newId = options.newId ?? (() => randomUUID());
  const sendTimeoutMs = options.sendTimeoutMs ?? DEFAULT_SEND_TIMEOUT_MS;
  const autoFlush = options.autoFlush ?? true;

  const listeners = new Set<() => void>();
  const pausedUsers = new Set<string>();
  let pausedAll = false;
  let inflight: { id: string; userId: string; controller: AbortController } | null = null;
  let wakeHandle: unknown = null;
  let stopped = false;
  let unsubscribeOnline: (() => void) | null = null;

  // ---- plumbing -----------------------------------------------------------------------------------------------

  /** Runs one database transaction-like section at a time, so cancel, clear and the sender never interleave. */
  let chain: Promise<unknown> = Promise.resolve();
  function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = chain.then(task, task);
    chain = run.catch(() => undefined);
    return run;
  }

  function notify(): void {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
        // A broken listener must not stop the queue.
      }
    }
  }

  function swallow(result: unknown): void {
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      (result as Promise<unknown>).then(undefined, () => undefined);
    }
  }

  function fireDone(entry: OutboxEntry, data: unknown): void {
    try {
      swallow(getHandler(entry.module, entry.kind)?.onDone?.(entry, data));
    } catch {
      // The module's handler failed; the entry is finished either way.
    }
  }

  function fireRejected(entry: OutboxEntry, error: OutboxError): void {
    try {
      swallow(getHandler(entry.module, entry.kind)?.onRejected?.(entry, error));
    } catch {
      // As above.
    }
  }

  let readyPromise: Promise<void> | null = null;
  function ready(): Promise<void> {
    if (!readyPromise) {
      readyPromise = (async () => {
        await db.init();
        // A crash while "sending" must neither lose nor repeat the write: it goes back to pending and the
        // server answers the repeat with the stored result (same Idempotency-Key).
        const rows = await db.all();
        for (const row of rows) {
          if (row.state === 'sending') await db.update(row.id, { state: 'pending', next_at: null });
        }
        await pruneRows(rows);
      })();
      readyPromise.catch(() => {
        readyPromise = null;
      });
    }
    return readyPromise;
  }

  async function pruneRows(rows: OutboxRow[]): Promise<void> {
    const t = now();
    const old = rows
      .filter(
        (row) =>
          (row.state === 'done' && row.created_at < t - DONE_RETENTION_MS) ||
          // A dead row that a waiting entry still depends on stays, or that entry would count it as finished.
          (row.state === 'dead' && row.created_at < t - DEAD_RETENTION_MS && !isNeededDependency(row, rows)),
      )
      .map((row) => row.id);
    if (old.length > 0) await db.remove(old);
  }

  /** Waiting to be sent: pending, or a stale `sending` row whose request is not out any more. */
  function isWaiting(row: OutboxRow): boolean {
    return row.state === 'pending' || (row.state === 'sending' && inflight?.id !== row.id);
  }

  /**
   * Marks dead, at once, every waiting entry of the person that depends on `deadId`, directly or through other
   * entries. Runs under the lock. `rows` is changed in place so the caller sees the new states.
   */
  async function cascadeDead(rows: OutboxRow[], deadId: string, userId: string): Promise<Step['rejected']> {
    const rejected: Step['rejected'] = [];
    const dead = new Set<string>([deadId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const row of rows) {
        if (row.user_id !== userId || !row.depends_on || !dead.has(row.depends_on) || dead.has(row.id)) continue;
        if (!isWaiting(row)) continue;
        const error: OutboxError = {
          code: 'dependency_failed',
          message: 'An earlier change this one depends on was refused.',
          reason: row.depends_on,
        };
        const lastError = describeFailure(error);
        await db.update(row.id, { state: 'dead', next_at: null, last_error: lastError });
        row.state = 'dead';
        dead.add(row.id);
        grew = true;
        rejected.push({ entry: { ...decode(row).entry, state: 'dead', lastError }, error });
      }
    }
    return rejected;
  }

  // ---- waking up ------------------------------------------------------------------------------------------------

  let wakeAt: number | null = null;

  function clearWake(): void {
    if (wakeHandle !== null) {
      timers.clear(wakeHandle);
      wakeHandle = null;
      wakeAt = null;
    }
  }

  function scheduleWake(at: number): void {
    clearWake();
    if (stopped) return;
    const delay = Math.min(Math.max(0, at - now()), MAX_TIMER_MS);
    wakeAt = at;
    wakeHandle = timers.set(() => {
      wakeHandle = null;
      wakeAt = null;
      trigger();
    }, delay);
  }

  /** After a pass failed (for example a storage error), try again later, unless an earlier wake-up is armed. */
  let failedPasses = 0;
  function scheduleRetryAfterFailure(): void {
    failedPasses += 1;
    const at = now() + backoffDelayMs(failedPasses);
    if (wakeHandle !== null && wakeAt !== null && wakeAt <= at) return;
    scheduleWake(at);
  }

  function trigger(): void {
    flush().catch(() => undefined);
  }

  // ---- the sender -----------------------------------------------------------------------------------------------

  /** Chooses what to do next. Runs under the lock. */
  async function pickNext(): Promise<Step> {
    const idle: Step = { rejected: [], action: { type: 'idle' } };
    if (pausedAll) return idle;
    const userId = getUserId();
    if (!userId || pausedUsers.has(userId)) return idle;
    if (!isOnline()) return idle;

    const rows = await db.all();
    const byId = new Map(rows.map((row) => [row.id, row]));
    const rejected: Step['rejected'] = [];

    // First, every waiting entry whose dependency already died dies too, even when it is not near the head of
    // the queue (for example an entry enqueued on top of a dead one). Nothing below can then send it.
    for (const row of rows) {
      if (row.user_id === userId && row.state === 'dead') {
        rejected.push(...(await cascadeDead(rows, row.id, userId)));
      }
    }

    for (const row of rows) {
      if (row.user_id !== userId) continue; // another person's entries are never sent
      if (row.state === 'sending') {
        if (inflight?.id === row.id) return { rejected, action: { type: 'idle' } }; // its request is still out
        row.state = 'pending'; // stale: an attempt that never reported back (for example a failed save)
      }
      if (row.state !== 'pending') continue;

      const { entry, readable } = decode(row);
      if (!readable) {
        const error: OutboxError = { code: 'unreadable_entry', message: 'This change could not be read.' };
        await db.update(row.id, { state: 'dead', next_at: null, last_error: describeFailure(error) });
        row.state = 'dead';
        rejected.push({ entry: { ...entry, state: 'dead', lastError: describeFailure(error) }, error });
        rejected.push(...(await cascadeDead(rows, row.id, userId)));
        continue;
      }

      const dependency = row.depends_on ? byId.get(row.depends_on) : undefined;
      // A dead dependency was handled above. A dependency that is still pending can only be an earlier head of
      // the queue, which returns below.
      if (dependency && (dependency.state === 'pending' || dependency.state === 'sending')) {
        return { rejected, action: { type: 'idle' } };
      }

      // The oldest pending entry is the head of the queue: nothing behind it goes first, so two writes to
      // one record can never arrive in the wrong order.
      const dueAt = Math.max(row.not_before ?? 0, row.next_at ?? 0);
      if (dueAt > now()) return { rejected, action: { type: 'wait', at: dueAt } };

      const attempts = row.attempts + 1;
      await db.update(row.id, { state: 'sending', attempts, next_at: null });
      return {
        rejected,
        action: { type: 'send', entry: { ...entry, state: 'sending', attempts, nextAt: null } },
      };
    }
    return { rejected, action: { type: 'idle' } };
  }

  /** One request, with a watchdog. A thrown error and a timeout both count as "no answer". */
  function sendOnce(entry: OutboxEntry): Promise<SendResult> {
    const controller = new AbortController();
    inflight = { id: entry.id, userId: entry.userId, controller };
    return new Promise<SendResult>((resolve) => {
      let settled = false;
      let handle: unknown = null;
      const finish = (result: SendResult) => {
        if (settled) return;
        settled = true;
        if (handle !== null) timers.clear(handle);
        if (inflight?.id === entry.id) inflight = null;
        resolve(result);
      };
      handle = timers.set(() => {
        controller.abort();
        finish({ status: 0, error: { status: 0, code: 'timeout', message: 'The request took too long.' } });
      }, sendTimeoutMs);
      Promise.resolve()
        .then(() => send(entry, { signal: controller.signal }))
        .then(
          (result) => finish(result && typeof result.status === 'number' ? result : { status: 0 }),
          () => finish({ status: 0 }),
        );
    });
  }

  /** Records what happened to a sent entry. Runs under the lock. */
  async function applyResult(entry: OutboxEntry, result: SendResult): Promise<Applied> {
    const row = await db.get(entry.id);
    // Gone (cleared while the request was out) or reset: the answer no longer matters.
    if (!row || row.state !== 'sending') return { type: 'other' };

    const outcome = classifyResult(result, entry.attempts);
    switch (outcome.type) {
      case 'done':
        // The body is not needed any more; do not keep personal data around.
        await db.update(entry.id, { state: 'done', body: null, files: null, next_at: null, last_error: null });
        return { type: 'done', entry: { ...entry, state: 'done', lastError: null }, data: outcome.data };
      case 'dead': {
        const lastError = describeFailure(outcome.error);
        await db.update(entry.id, { state: 'dead', next_at: null, last_error: lastError });
        // Entries that depend on this one die now, not when the queue reaches them, so that removing this row
        // later (dismiss, clean-up) can never let them through.
        const cascaded = await cascadeDead(await db.all(), entry.id, entry.userId);
        return { type: 'dead', entry: { ...entry, state: 'dead', lastError }, error: outcome.error, cascaded };
      }
      case 'pause':
        // This try did not count: the write was not judged. The person's queue waits for resume(userId).
        await db.update(entry.id, {
          state: 'pending',
          attempts: Math.max(0, entry.attempts - 1),
          next_at: null,
          last_error: describeFailure(outcome.error),
        });
        pausedUsers.add(entry.userId);
        return { type: 'other' };
      case 'retry':
        await db.update(entry.id, {
          state: 'pending',
          next_at: now() + retryDelayMs(entry.attempts, outcome.retryAfter),
          last_error: describeFailure(outcome.error),
        });
        return { type: 'other' };
    }
  }

  async function drain(): Promise<void> {
    await ready();
    let finished = false;
    for (;;) {
      const step = await exclusive(pickNext);
      if (step.rejected.length > 0) {
        notify();
        for (const { entry, error } of step.rejected) fireRejected(entry, error);
      }
      if (step.action.type === 'wait') {
        scheduleWake(step.action.at);
        break;
      }
      if (step.action.type === 'idle') {
        clearWake();
        break;
      }

      const entry = step.action.entry;
      notify(); // the entry is now "sending"
      const result = await sendOnce(entry);
      const applied = await exclusive(() => applyResult(entry, result));
      notify();
      if (applied.type === 'done') {
        finished = true;
        fireDone(applied.entry, applied.data);
      } else if (applied.type === 'dead') {
        finished = true;
        fireRejected(applied.entry, applied.error);
        for (const { entry: dependent, error } of applied.cascaded) fireRejected(dependent, error);
      }
    }
    if (finished) await exclusive(async () => pruneRows(await db.all()));
  }

  let running: Promise<void> | null = null;
  let again = false;

  function flush(): Promise<void> {
    if (running) {
      again = true; // the running pass looks once more before it ends
      return running;
    }
    const run = Promise.resolve().then(async () => {
      try {
        do {
          again = false;
          await drain();
        } while (again);
        failedPasses = 0;
      } catch (error) {
        // A failed pass (for example a storage error) must not leave the queue without a wake-up: nobody else
        // may call flush for a long time.
        scheduleRetryAfterFailure();
        throw error;
      } finally {
        running = null;
      }
    });
    running = run;
    return run;
  }

  // ---- public API -----------------------------------------------------------------------------------------------

  async function enqueue(input: EnqueueInput): Promise<string> {
    validate(input);
    await ready();
    const userId = getUserId();
    if (!userId) throw new Error('outbox: nobody is signed in');

    const id = await exclusive(async () => {
      if (input.dependsOn) {
        const dependency = await db.get(input.dependsOn);
        if (dependency && dependency.user_id !== userId) {
          throw new Error('outbox: dependsOn belongs to another person');
        }
      }
      const row: OutboxRow = {
        id: newId(),
        user_id: userId,
        module: input.module,
        kind: input.kind,
        method: input.method,
        path: input.path,
        body: input.body === undefined || input.body === null ? null : JSON.stringify(input.body),
        files: input.files && input.files.length > 0 ? JSON.stringify(input.files) : null,
        depends_on: input.dependsOn ?? null,
        not_before: input.notBefore ?? null,
        created_at: now(),
        attempts: 0,
        next_at: null,
        state: 'pending',
        last_error: null,
      };
      await db.insert(row);
      return row.id;
    });
    notify();
    if (autoFlush) trigger();
    return id;
  }

  async function cancel(id: string): Promise<boolean> {
    await ready();
    const removed = await exclusive(async () => {
      const rows = await db.all();
      const target = rows.find((row) => row.id === id);
      // Only an entry that was never tried: once a request has gone out, the server may have applied it.
      if (!target || target.state !== 'pending' || target.attempts > 0) return false;

      // Entries that depend on a cancelled entry can never run; they go with it.
      const doomed = new Set<string>([id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const row of rows) {
          if (row.state === 'pending' && row.depends_on && doomed.has(row.depends_on) && !doomed.has(row.id)) {
            doomed.add(row.id);
            grew = true;
          }
        }
      }
      await db.remove([...doomed]);
      return true;
    });
    if (removed) {
      notify();
      if (autoFlush) trigger(); // the head of the queue may have changed; this also re-arms the wake-up timer
    }
    return removed;
  }

  async function pendingCount(userId?: string): Promise<number> {
    await ready();
    const who = userId ?? getUserId();
    if (!who) return 0;
    const rows = await db.all();
    return rows.filter((row) => row.user_id === who && (row.state === 'pending' || row.state === 'sending')).length;
  }

  async function list(filter: ListFilter = {}): Promise<OutboxEntry[]> {
    await ready();
    const who = filter.allUsers ? null : (filter.userId ?? getUserId());
    if (!filter.allUsers && !who) return [];
    const states = new Set<OutboxState>(filter.states ?? DEFAULT_LIST_STATES);
    const rows = await db.all();
    return rows
      .filter(
        (row) =>
          (who === null || row.user_id === who) &&
          states.has(row.state) &&
          (filter.module === undefined || row.module === filter.module) &&
          (filter.kind === undefined || row.kind === filter.kind),
      )
      .map((row) => decode(row).entry);
  }

  async function clear(userId: string): Promise<number> {
    await ready();
    const removed = await exclusive(async () => {
      const rows = await db.all();
      const ids = rows.filter((row) => row.user_id === userId).map((row) => row.id);
      // A request that is out cannot be recalled, but its answer is dropped when it arrives.
      if (inflight && inflight.userId === userId) inflight.controller.abort();
      const count = ids.length > 0 ? await db.remove(ids) : 0;
      pausedUsers.delete(userId);
      return count;
    });
    notify();
    return removed;
  }

  async function dismiss(id: string): Promise<boolean> {
    await ready();
    const removed = await exclusive(async () => {
      const rows = await db.all();
      const row = rows.find((candidate) => candidate.id === id);
      if (!row || row.state === 'pending' || row.state === 'sending') return false;
      // A dead entry that a waiting entry still depends on stays until that one has been marked dead too.
      if (isNeededDependency(row, rows)) return false;
      await db.remove([id]);
      return true;
    });
    if (removed) notify();
    return removed;
  }

  function pause(): void {
    pausedAll = true;
    notify();
  }

  function resume(userId?: string): Promise<void> {
    pausedAll = false;
    if (userId === undefined) pausedUsers.clear();
    else pausedUsers.delete(userId);
    notify();
    return flush();
  }

  async function start(): Promise<void> {
    stopped = false;
    await ready();
    if (options.subscribeOnline && !unsubscribeOnline) {
      unsubscribeOnline = options.subscribeOnline((online) => {
        if (online) trigger();
      });
    }
    trigger();
  }

  function stop(): void {
    stopped = true;
    clearWake();
    unsubscribeOnline?.();
    unsubscribeOnline = null;
  }

  return {
    enqueue,
    cancel,
    flush,
    pause,
    resume,
    pendingCount,
    list,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear,
    dismiss,
    currentUserId: () => getUserId(),
    start,
    stop,
  };
}
