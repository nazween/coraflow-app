/**
 * Types of the offline outbox (master plan section 9.5).
 *
 * The outbox keeps every write the app could not send yet (or that must wait for the Undo window) in a small
 * SQLite table, and sends them one at a time, in the order they were made. The id of an entry is also the
 * `Idempotency-Key` header of its request, so a retry after a lost answer never repeats the write.
 */

/** Only writes are queued. Reads never go through the outbox. */
export type OutboxMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * - `pending`: waiting for its turn, for `notBefore`, or for a retry.
 * - `sending`: a request is in flight (or was, when the app stopped).
 * - `done`: the server accepted it. The row stays for a day so that a later entry can still depend on it.
 * - `dead`: refused for good. The module has been told through `onRejected`.
 */
export type OutboxState = 'pending' | 'sending' | 'done' | 'dead';

/** One file of a multipart upload. The send function turns `files` plus `body` into the request. */
export interface OutboxFile {
  /** Name of the multipart field. */
  field: string;
  /** Local file URI. */
  uri: string;
  name: string;
  /** MIME type. */
  type: string;
}

/** What the server (or the send function) said when a request failed. Mirrors the API client's `ApiError`. */
export interface OutboxError {
  /** HTTP status, or 0 when no answer came back (network failure, timeout). */
  status?: number;
  /** The envelope's `error.code`, for example `validation_failed`, `conflict`, `stale`. */
  code?: string;
  /** Plain sentence meant for the person. */
  message?: string;
  /** Field errors of a 422. */
  fields?: Record<string, string[]>;
  reason?: string;
}

/** An entry as modules and the send function see it. */
export interface OutboxEntry {
  /** Random uuid. Also sent as the `Idempotency-Key` header on every try of this entry. */
  id: string;
  /** The person the change belongs to. Entries of another person are never sent. */
  userId: string;
  module: string;
  /** The module's name for this kind of change; picks the handler. */
  kind: string;
  method: OutboxMethod;
  /** Path below the API base, starting with a slash, for example `/exit-passes`. */
  path: string;
  /** JSON body (or the text fields of a multipart request). `null` when there is none. */
  body: unknown;
  files: OutboxFile[];
  /** Id of the entry that must finish first, or `null`. */
  dependsOn: string | null;
  /** Epoch milliseconds before which the first send must not happen, or `null`. */
  notBefore: number | null;
  /** Epoch milliseconds. */
  createdAt: number;
  /** How many sends were started, including the one in flight. */
  attempts: number;
  /** Epoch milliseconds before which the next retry must not happen, or `null`. */
  nextAt: number | null;
  state: OutboxState;
  /** Short text about the last failure, for diagnostics. Never contains the body. */
  lastError: string | null;
}

/** What the send function reports. `status` 0 (or a thrown error) means that no answer came back. */
export interface SendResult {
  status: number;
  /** The `data` of a success envelope. */
  data?: unknown;
  error?: OutboxError;
  /** Seconds from the `Retry-After` header, when the server sent one. */
  retryAfter?: number;
}

export interface SendContext {
  /** Aborted when the outbox gives up waiting (timeout) or the entry was cleared. */
  signal: AbortSignal;
}

/**
 * Sends one entry and reports the answer. Must use `entry.id` as the `Idempotency-Key`, `entry.files` plus
 * `entry.body` as a multipart request when there are files, and the current token of the signed-in person.
 * It should resolve with the status instead of throwing for HTTP errors; a thrown error counts as a network
 * failure and is retried for ever. So a local failure that will never go away (an upload file that is gone from
 * the cache, a body it cannot build) must be answered as a refusal, for example
 * `{ status: 400, error: { code: 'unsendable', message } }`: the entry then dies and `onRejected` runs. Otherwise
 * it would hold the person's whole queue. The shell task wires it to the API client. The outbox always passes
 * `context`; a function that takes only the entry is fine too.
 */
export type SendFn = (entry: OutboxEntry, context: SendContext) => Promise<SendResult>;

/** Callbacks of one kind of change, declared in the module manifest (`outbox: {kind: handler}`). */
export interface OutboxHandler {
  /** The server accepted the entry. `data` is the `data` of its answer. */
  onDone?(entry: OutboxEntry, data: unknown): void | Promise<void>;
  /**
   * The entry will never be sent again (422, 403, 404, a conflict, or a dependency that died). The module shows
   * the message and rolls its optimistic change back.
   */
  onRejected?(entry: OutboxEntry, error: OutboxError): void | Promise<void>;
}

export interface EnqueueInput {
  module: string;
  kind: string;
  method: OutboxMethod;
  path: string;
  body?: unknown;
  files?: OutboxFile[];
  /** Epoch milliseconds. For the 5-second Undo window pass `now + 5000`. */
  notBefore?: number;
  /** Id of an earlier entry of the same person. This entry is marked dead if that one dies. */
  dependsOn?: string;
}

export interface ListFilter {
  /** Defaults to the signed-in person. */
  userId?: string;
  /** List the entries of every person on this phone. */
  allUsers?: boolean;
  module?: string;
  kind?: string;
  /** Defaults to `pending`, `sending` and `dead`. */
  states?: OutboxState[];
}

/** A table row. Column names match the SQLite table `outbox`. `body` and `files` hold JSON text. */
export interface OutboxRow {
  id: string;
  user_id: string;
  module: string;
  kind: string;
  method: string;
  path: string;
  body: string | null;
  files: string | null;
  depends_on: string | null;
  not_before: number | null;
  created_at: number;
  attempts: number;
  next_at: number | null;
  state: OutboxState;
  last_error: string | null;
}

/**
 * The small storage interface under the outbox. `createExpoDb` implements it on expo-sqlite and
 * `createMemoryDb` in memory for tests. Rows come back from `all()` in the order they were inserted.
 */
export interface Db {
  /** Creates the table when needed. Safe to call again. */
  init(): Promise<void>;
  insert(row: OutboxRow): Promise<void>;
  /** Changes some columns of one row. Answers false when there is no such row. */
  update(id: string, patch: Partial<Omit<OutboxRow, 'id'>>): Promise<boolean>;
  get(id: string): Promise<OutboxRow | null>;
  /** Every row, oldest insert first. */
  all(): Promise<OutboxRow[]>;
  /** Deletes rows; answers how many existed. */
  remove(ids: string[]): Promise<number>;
  close?(): Promise<void>;
}

/** Timer functions, injectable so tests do not wait. */
export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface OutboxOptions {
  db: Db;
  send: SendFn;
  /** Epoch milliseconds. */
  now: () => number;
  /** False while the phone has no connection. Nothing is sent, and no attempt is counted, while it is false. */
  isOnline: () => boolean;
  /** Called after the outbox saw the phone come back online; wired to NetInfo by `createNetInfoMonitor`. */
  subscribeOnline?: (listener: (online: boolean) => void) => () => void;
  getHandler: (module: string, kind: string) => OutboxHandler | undefined;
  /** The signed-in person's id, or null when nobody is signed in. */
  getUserId: () => string | null;
  timers?: Timers;
  /** Defaults to a random uuid v4. */
  newId?: () => string;
  /** How long one request may take before it counts as a timeout. Default 120 s. */
  sendTimeoutMs?: number;
  /** Send in the background after `enqueue`. Default true. Tests switch it off to call `flush` themselves. */
  autoFlush?: boolean;
}

export interface Outbox {
  /** Saves the entry and answers its id (the `Idempotency-Key`). Sending starts in the background. */
  enqueue(input: EnqueueInput): Promise<string>;
  /**
   * Removes an entry that has not been tried yet (the Undo button), together with the entries that depend on
   * it. Answers false once it is sending, has been tried, or is finished.
   */
  cancel(id: string): Promise<boolean>;
  /** Sends everything that is due, one entry at a time. Resolves when nothing more can be sent right now. */
  flush(): Promise<void>;
  /** Stops sending for everyone until `resume()`. */
  pause(): void;
  /**
   * Lets the person's entries go again after a 401 (call it when that person signs in again) and clears a
   * manual `pause()`. Without an id it releases every paused person.
   */
  resume(userId?: string): Promise<void>;
  /** Entries still to send (pending or sending) of the person; defaults to the signed-in one. */
  pendingCount(userId?: string): Promise<number>;
  list(filter?: ListFilter): Promise<OutboxEntry[]>;
  /** Calls the listener after every change. Answers the function that stops it. */
  subscribe(listener: () => void): () => void;
  /** Deletes all entries of the person, whatever their state (sign-out, End shift). Answers how many. */
  clear(userId: string): Promise<number>;
  /**
   * Forgets a finished or dead entry. Answers false for an entry that is still pending or sending, and for a dead
   * entry that a waiting entry still depends on (that one is marked dead first, on the next pass).
   */
  dismiss(id: string): Promise<boolean>;
  /** The signed-in person's id, as the outbox sees it. */
  currentUserId(): string | null;
  /** Opens the database, listens for connectivity and starts sending. Does not wait for the sends. */
  start(): Promise<void>;
  /** Stops listening and cancels the wake-up timer. Entries stay saved. */
  stop(): void;
}
