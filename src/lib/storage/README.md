# src/lib/storage

Where the app keeps things between launches, and how it forgets them again. Import from `@/lib/storage`.

| Export | What it is |
|---|---|
| `secure.get / set / delete` | Secrets in the Keychain (iOS) or Keystore (Android) through `expo-secure-store`. |
| `kv.get / set / remove / clearUser` | Small JSON values in AsyncStorage. Not for secrets. |
| `stored.*` | Typed accessors on top of both (table below). |
| `registerWipeHook(name, fn)` | Adds a place that must be cleared when a person leaves. |
| `wipeUserData({keepDeviceSecrets})` | Clears everything that belongs to the person who used the app. |
| `StorageError` | The only error this folder throws. |

## secure

- Every name becomes the key `coraflow.<name>`. A name may use letters, digits, `.`, `-` and `_` (the store's own rule);
  anything else is refused before the native store is touched.
- Every call passes `keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`: readable after the first unlock since boot
  (so a background push can still log a session out) and never copied to another phone by a backup or restore.
- **Values never appear in errors or logs.** A native error is not kept: no `cause`, no copied message. A `StorageError`
  carries only fixed words, the `area`, the `operation`, the first part of the key name (`deviceSecret`, never
  `deviceSecret.<staff id>`) and the native error's code when it is a plain identifier. This folder writes nothing to the
  console except the name of a wipe hook that failed.
- `get` gives `null` for a name that was never written. Reads and writes reject with a `StorageError` when the native
  store fails; the caller (the auth core) decides what that means.

## kv

- Every key becomes `coraflow:<name>`; values are JSON. Other AsyncStorage keys (for example the query cache's) are not
  ours and are never touched.
- `kv.get(name)` gives `null`, and `kv.get(name, fallback)` gives the fallback, when the key is missing, unreadable or not
  valid JSON. Reads never throw. `kv.set(name, undefined)` removes the key.
- **Device-scoped keys survive `kv.clearUser()`; every other key is user-scoped and is removed.** Device-scoped are the
  names `deviceId`, `handoffDone`, `theme`, `haptics`, and any name starting with `device.`, `theme.` or `haptics.`. A feature
  that stores a setting of the phone (not of the person) should name it `device.<thing>`. The safe default for a new key is
  user-scoped: it disappears on sign-out.

## stored

| Accessor | Holds | Store | Normal sign-out | Shared-device wipe |
|---|---|---|---|---|
| `token` (`get/set/clear`) | the session's bearer | secure | removed | removed |
| `deviceSecret` (`get/set/clear(staffId)`, `clearAll()`) | the PIN secret of each staff id, key `deviceSecret.<STAFFID>` | secure | kept | removed |
| `lastStaffId`, `lastUserName` | who signed in last, for the PIN screen | secure | kept | removed |
| `biometricEnabled` (`get/set(boolean)`) | the biometric lock is on | secure | kept | kept |
| `sharedMode` (`get/set(boolean)`) | the phone is in shared-device mode | secure | kept | kept |
| `handoffDone` (`get/set(boolean)`) | the launch hand-off was tried on this install | kv, device-scoped | kept | kept |
| `pendingLogouts` (`get/add/remove/replace`) | sessions that ended offline | secure | **kept** | **kept** |

- Setting a text slot to `''` clears it. Booleans are written as `1` and removed for `false`.
- Staff ids are matched ignoring case and spaces (`sysadmin` and `SYSADMIN` are one id) and may use letters, digits, `.`,
  `-` and `_`. The secure store cannot list its keys, so the staff ids that have a device secret are listed in one more
  item (`deviceSecretIds`); that list is what lets a shared-device wipe delete every secret. It is written before the
  secret, so a crash can leave a listed id without a secret but never a secret that cannot be wiped.
- `pendingLogouts` is a device-scoped list of at most `MAX_PENDING_LOGOUTS` (5) entries
  `{token, deviceId, userId, endedAt}`, oldest first. Adding a sixth drops the oldest; adding an entry with a token that
  is already listed replaces it. `userId` is a string or number and `endedAt` is epoch milliseconds or an ISO text; this
  folder keeps them as given. Changes to the list run one after the other, so two callers cannot lose each other's
  entries. **No wipe clears it:** an entry is removed only by the auth core (`remove(token)`, or `replace(list)` with what
  it kept), after the server confirmed that logout or the entry grew too old (the 60-day limit is the auth core's rule).

## wipe

`wipeUserData({keepDeviceSecrets})`, in this order:

1. delete the token;
2. if `keepDeviceSecrets` is `false` (shared-device mode, "End shift"): delete every device secret, the last staff id and
   the last user name;
3. `kv.clearUser()`;
4. call the registered hooks, one after the other in registration order, each with the same options.

Rules:

- It resolves even if a hook throws, rejects, or never finishes (a hook gets `WIPE_HOOK_TIMEOUT_MS`, 10 s). The failure is
  logged as the hook's name only; what the hook threw is not logged, because it may hold user data.
- If steps 1 to 3 themselves fail (the Keychain refuses a delete), the remaining steps and all hooks still run, and then it
  rejects with a `StorageError` (`area: 'wipe'`) that names the steps and holds no value. A token that could not be removed
  must not be reported as signed out.
- Overlapping calls (a 401 during "End shift") run one after the other.
- It never touches `pendingLogouts`, `sharedMode`, `biometricEnabled`, `deviceId`, `handoffDone`, or any other
  device-scoped key.
- `keepDeviceSecrets` defaults to `true` when the argument is left out.

`registerWipeHook(name, fn)` returns a function that removes the registration. Registering a name again replaces the
earlier function and keeps its place in the order, so a reload never registers a hook twice. `fn` receives
`{keepDeviceSecrets}` and may be async. Typical hooks: the query cache and its persisted copy, the outbox, the downloaded
files folder, a module's own secure keys (`secure.delete`).

## Known gap for later tasks

On iOS the Keychain normally survives deleting and reinstalling an app, while AsyncStorage does not. After a reinstall the
token, device secrets, `sharedMode` and `pendingLogouts` can still be there while `deviceId` and `handoffDone` are fresh.
This folder does not clear the Keychain on first launch. If the owner wants "delete the app means signed out", the auth
core can compare a first-launch marker kept in `kv` and call `wipeUserData` when the Keychain has a token but the marker is
missing.
