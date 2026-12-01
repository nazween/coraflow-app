# src/lib/query

The query layer (plan sections 7 and 9.4). It does not import `src/lib/api` or `src/lib/auth`: the signed-in
user, shared-device mode and the list of modules that must not be saved are passed in.

## Set-up (done once, by the shell in F-APP-18)

```tsx
const client = useMemo(() => createQueryClient(), []);
const persistence = useMemo(
  () =>
    createPersister({
      getUserId: () => session.userId, // users.id, or null when signed out
      isSharedDevice: () => session.sharedDevice,
      noPersistModules: modules.filter((m) => m.persist === false).map((m) => m.id),
    }),
  [],
);

<QueryProvider client={client} persistence={persistence}>{children}</QueryProvider>
```

Re-render `QueryProvider` when the user or the shared-device flag changes. A new user (a new buster) makes it
restore again without mounting the children again. Switching to shared-device mode while someone is signed in
deletes the saved blob at once; with nobody signed in it is deleted on the next save or sign-in (it is never
restored in shared mode, so nothing leaks meanwhile).

`isSharedDevice` must answer a real boolean, synchronously, from the first call. Anything else (`undefined` while
a flag loads, a Promise) blocks saving and restoring but does not delete the blob; the provider restores once the
flag is a boolean and it is re-rendered.

## What you get

| Export | Use |
|---|---|
| `createQueryClient()` | 30 s stale, 24 h gc, refetch on reconnect, focus follows `AppState`, online follows NetInfo. Retry: none for an `ApiError` that is not retryable, none for what the API client already retried or refused to wait for (no connection, 429, 503, any Retry-After over 10 s); one retry for a timeout, 502, 504 or a non-API error, after at least the Retry-After plus jitter |
| `createPersister({...})` | The persister, the `shouldDehydrateQuery` filter, the buster `<appVersion>:<userId>` and the 24 h max age |
| `QueryProvider` | Restores the blob first (queries wait), then saves when the cache changes |
| `keys('exit_pass')` | `list(filters?)`, `detail(id)`, `counts()`, `custom(...parts)`, `all()`; every key starts with the module id. `filters` may be any object, also one typed with an `interface` |
| `useApiQuery(key, fetcher, options?)` | One read. The fetcher returns `{data, meta}`; the cache holds that envelope |
| `useApiInfiniteQuery(key, fetcher, options?)` | Cursor paging from `meta.next_cursor`; `data.items` holds every loaded row |
| `invalidateForNotice(client, keyLists)` | Refetches only the mounted queries; calls in the same tick become one pass |
| `clearAll(client)` | Sign-out and "End shift": cancel, clear memory, delete the blob |

## Rules

- Never written to disk: any key whose first part is in `noPersistModules` or in `ALWAYS_NO_PERSIST` (`guest_id`),
  any query with `meta.persist === false` (pass `{ persist: false }` to the hooks), unfinished or failed queries,
  and all mutations. Nothing is written, and an old blob is deleted, while the phone is in shared-device mode.
- A key must start with a non-empty string (the module id), or it is not saved.
- Do not give an infinite query and a plain query the same key: they store different shapes.
- Use `useApiQuery` and `useApiInfiniteQuery` for reads. Writes go through the outbox, not through mutations.
- Do not call `client.invalidateQueries()` with an empty key: it matches everything.
- Detail ids: TanStack matches keys by type as well as value (`['m','detail',5]` is not `['m','detail','5']`).
  `detail(id)` therefore turns a canonical integer string (`'123'`, not `'007'`) into a number, so a route param
  and the numeric id of a change notice give the same key. Pass database ids as they come (number or route
  string); for an id that is a code or a UUID, pass the string the server sends.
- `clearAll(client)` must run on every sign-out, every 401 wipe and every "End shift", and finish before another
  user signs in. It is the only thing that empties the in-memory cache; the persister only guards the disk and a
  restore that a sign-out overtook.
