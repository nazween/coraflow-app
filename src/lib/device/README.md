# src/lib/device

Who this phone is, for the server's device list. Import from `@/lib/device`.

## getDeviceId()

A random uuid created the first time it is asked for and kept in the key-value store under `deviceId`. That key is
device-scoped (see `src/lib/storage/README.md`), so signing out and every wipe keep it.

- **It is a label, never a credential.** Nothing is authorised by knowing it; the server only uses it to tell one phone's
  sessions from another's and to find the push row of a device. Do not treat it as a secret and do not use it to prove
  anything.
- It matches what the server accepts for `device.id`: letters, digits, `-` and `_`, at most 64 characters.
- Calls that start at the same moment share one answer, and the id is written once.
- A stored value that is empty, not text, or not an accepted id is replaced.
- If the key-value store cannot be written, the id handed out stays the same for the rest of the run and is the one that
  is written when storage works again.

## getDeviceInfo()

Returns `{id, name, platform, app_version, os_version}`, the `device` object of the sign-in calls (the caller adds
`shared: boolean` where the API wants it).

| Field | Source | Limit |
|---|---|---|
| `id` | `getDeviceId()` | 64 |
| `name` | the model (`expo-device` `modelName`), else the maker, else `Phone` | 80 |
| `platform` | `env.platform` from `src/env.ts` (`ios` or `android`) | |
| `app_version` | the installed binary's version (`expo-application`), else the Expo config's (`env.appVersion`) | 20 |
| `os_version` | `expo-device` `osVersion`, or `null` when unknown | 20 |

The name the owner gave the phone ("Someone's iPhone") is deliberately not sent: it is personal and not needed. The
limits are the ones the portal's `DeviceInfo` rules enforce. `buildDeviceInfo(facts)` is the pure part, for tests.
