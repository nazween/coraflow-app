# Offline outbox (`src/lib/outbox`)

The outbox keeps every write the app could not send yet, and every write that is waiting out its 5-second Undo
window, in a SQLite table. It sends them one at a time, in the order they were made, and it never sends the same
change twice: the id of an entry is also the `Idempotency-Key` of its request, and the server answers a repeat with
the stored result (master plan sections 5.5 and 9.5).

It does not import the API client. The shell wires `send` to the client.

## Using it from a module

```ts
import { requireOutbox } from '@/lib/outbox';

const id = await requireOutbox().enqueue({
  module: 'exit_pass',
  kind: 'approve',          // picks the handler in the module manifest: outbox: { approve: { onDone, onRejected } }
  method: 'POST',
  path: '/exit-passes/12/approve',
  body: { note: 'ok' },     // JSON; with `files` it is the text fields of a multipart request
  notBefore: Date.now() + 5000, // optional: the Undo window
  dependsOn: earlierId,         // optional: wait for that entry, and die with it
});

await requireOutbox().cancel(id); // Undo: true only while the entry has not been tried
```

A screen reads `const { pending, entries } = useOutbox('exit_pass')` (pass no module for everything). The global
offline banner uses the pending count.

## Wiring (shell task)

```ts
const monitor = createNetInfoMonitor();
const outbox = createOutbox({
  db: createExpoDb(),
  send: async (entry, { signal }) => { /* api client; Idempotency-Key = entry.id; multipart when entry.files.length */ },
  now: Date.now,
  isOnline: monitor.isOnline,
  subscribeOnline: monitor.subscribe,
  getHandler: outboxHandler,          // from the module registry
  getUserId: () => auth.userId,
});
setOutbox(outbox);
await outbox.start();                 // opens the database, recovers, listens for connectivity, sends
```

`send` must return `{status, data?, error?, retryAfter?}` (`retryAfter` in seconds) instead of throwing for HTTP
errors. A thrown error or `status: 0` means "no answer" and is retried for ever. Only real transport failures may
throw or answer `status: 0`. A local failure that will never go away (the upload file is gone from the cache, the
body cannot be built) must be answered as a refusal, for example
`{ status: 400, error: { code: 'unsendable', message: '...' } }`, so the entry dies and `onRejected` runs;
otherwise it holds the person's whole queue, which only `clear(userId)` could then empty. Call `outbox.flush()` when the app comes
to the foreground. After a sign-in call `outbox.resume(userId)`; at sign-out or End shift call
`outbox.clear(userId)` (after asking when `pendingCount` is above zero).

## Rules

| Answer | What happens |
|---|---|
| 2xx | `done`; `onDone(entry, data)`. The stored body is dropped. |
| 400, 403, 404, 405, 413, 422, other 4xx, 409 `conflict` / `stale` / any other 409 | `dead`; `onRejected(entry, error)`; never sent again. |
| 401 | The person's queue pauses until `resume(userId)` for that person. The entry keeps its place and its try count. |
| 409 `first_login`, 409 `new_pin`, 426 | Same as 401: the entry is kept, nothing is lost (extension; the plan does not list them). |
| 409 `idempotency_in_progress`, 429, 408, 502, 503, 504, 520 to 530, no answer, timeout | Retry with the same key after 2 s, 5 s, 15 s, 60 s, then every 5 minutes. A longer `Retry-After` wins (cut at 1 hour). Never given up. |
| 500 and answers the app does not understand | Retried like the above, but dead after 5 tries, so one broken write cannot block the queue for ever. |

- **Order.** The oldest pending entry of the signed-in person is the head of the queue. Nothing behind it is sent
  until it is done, dead, or the person cancels it, so two writes to one record cannot arrive in the wrong order. An
  entry waiting for a retry or for its Undo window therefore holds the entries behind it.
- **`dependsOn`.** The dependent entry is marked dead (`onRejected` with code `dependency_failed`) as soon as the
  entry it waits for dies, together with the entries that depend on it in turn, even when other entries wait in
  between. `dismiss` and the clean-up keep a dead entry while a waiting entry still depends on it. `cancel(id)` also
  removes the entries that depend on it. A `dependsOn` id that is no longer stored counts as finished.
- **`cancel(id)`** removes an entry only while it has never been tried (`attempts` is 0). Once a request went out
  the server may have applied it, so Undo would be a lie.
- **People.** Entries carry the user id. Only the signed-in person's entries are sent. A 401 pauses that person
  only; somebody else can sign in on the same phone and send their own entries.
- **Offline.** While `isOnline()` is false nothing is sent and no try is counted. The NetInfo adapter looks only at
  "is there a connection"; it ignores NetInfo's "internet reachable" guess, which a resort network can get wrong.
- **Crash safety.** An entry is saved as `sending` before its request goes out. On start, `sending` rows go back to
  `pending` and are sent again with the same key.
- **Timeouts.** A request that does not answer within `sendTimeoutMs` (default 120 s) counts as a timeout, is
  aborted through `context.signal`, and its late answer is ignored.
- **Wake-ups.** A waiting entry arms one timer for its due time. When a pass fails (for example a storage
  error), the outbox arms a timer of its own, 2 s, 5 s, 15 s, 60 s, then every 5 minutes, so the queue never
  stalls until somebody calls `flush`.
- **Clean-up.** Finished entries are kept 24 hours (so a later entry can depend on them), dead ones 7 days, then
  pruned when the database opens and after sends.
- **Order in storage** is the insert order of the table (`rowid`), not `created_at`, so a phone clock that jumps
  back cannot reorder the queue.

## Files

- `types.ts`: `OutboxEntry`, `OutboxHandler`, `SendFn`, `Db`, options, the `Outbox` interface.
- `outbox.ts`: `createOutbox`. `classify.ts`: answer to outcome. `backoff.ts`: the waits.
- `db.ts`: `createExpoDb` (expo-sqlite) and `createSqlDb` (the same SQL over any driver).
  `memoryDb.ts`: `createMemoryDb` for tests of modules.
- `netinfo.ts`: `createNetInfoMonitor`. `instance.ts`: `setOutbox` / `getOutbox` / `requireOutbox`.
  `useOutbox.ts`: the React hook.
- `testing/clock.ts`: `createManualClock` (fake now and timers). `testing/nodeSqlite.ts`: runs the real SQL under
  Jest with Node's SQLite. Not exported from `index.ts`; import them from tests only.
