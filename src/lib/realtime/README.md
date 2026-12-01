# Realtime (`src/lib/realtime`)

Keeps the app in step with the website (master plan section 7). The portal sends small change notices
(`{module, entity, id, action}`, no personal data) through a Reverb relay that speaks the Pusher protocol. When
the socket is not available the app asks `GET /sync/pulse` instead. This library decides which of the two is
running and tells the shell which modules changed. It imports nothing from `src/lib/api` or the auth code: the
shell injects everything.

## Use (shell wiring, F-APP-18)

```ts
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { createRealtime } from '@/lib/realtime';

const realtime = createRealtime({
  config,                    // settings.realtime, with poll_seconds renamed pollSeconds
  userId,                    // the signed-in user's id (users.id), null when nobody is signed in
  authorize: (socketId, channelName) => postBroadcastingAuth(socketId, channelName), // -> {auth}
  fetchPulse: (signal) => getSyncPulse({ signal }),   // -> {versions, wide, poll_seconds} (the envelope's data)
  onNotices: (notices) => notices.forEach(invalidateForNotice),
  appState: AppState,
  netInfo: NetInfo,
  // random and timers default to Math.random and the global timers; tests inject their own.
});
realtime.start();
// Later: realtime.updateConfig(newConfig); realtime.stop() on sign-out or when the provider unmounts.
```

Build one manager per signed-in user and call `stop()` when the session ends. `stop()` also forgets the version
memory and any notice still waiting, so the next user starts clean. `status()` and `subscribeStatus()` give
`'off' | 'connecting' | 'live' | 'polling'`; the listener is called on a change only, never on subscribe.

## Behaviour

| Situation | What runs |
|---|---|
| `config.versions` false, not started, nobody signed in, or app in the background | Nothing: no timer, no listener, no socket (status `off`) |
| versions on, socket off | The pulse only (status `polling`) |
| versions and socket on, socket connecting or down | Socket attempts and the pulse |
| socket live (channel subscribed) | The socket only, no polling (status `live`) |

- The pulse runs once at once (start, each return to the foreground, network back), then every
  `pollSeconds` +/-20 %. The `poll_seconds` of the last answer replaces the config value until the settings name a
  different one. A call that does not answer in 20 s is aborted and counts as failed.
- The socket is `private-user.<userId>` and nothing else, over TLS (`forceTLS` is always true), with the options
  from section 7: `wsHost`, `wssPort`, `enabledTransports ['ws','wss']`, empty cluster, `activityTimeout` 30 s,
  `pongTimeout` 10 s. Signatures come from the injected `authorize`.
- Live means the channel is subscribed, not just that the transport is up.
- Reconnecting belongs to this library (it stops pusher-js's own retry loop): 1-2 s, 2-4 s, 4-8 s, 8-16 s, 16-32 s,
  then 30-60 s. After a connection that stayed live 30 s the counter starts again. A transport that came up and
  fell over before the channel was subscribed counts as a failed attempt (pusher-js would otherwise retry every
  second and ask for a new signature each time). A failed channel authorisation waits at least 30 s, however it
  is triggered: a `pusher:subscription_error`, a relay `pusher:error` with code 4009, or any relay error between
  "connected" and the subscription. An attempt that is not subscribed after 25 s is abandoned.
- Catch-up pulses that every phone would make at the same moment are spread over a random 0-30 s (the wide spread
  of section 7; the resort leaves through one public IP): the first pulse after a live socket is lost or switched
  off, and the one catch-up pulse after the socket goes live when the last answer was more than 5 s older than
  that moment (skipped if the socket is lost first or another answer arrives meanwhile). The pulse on start and on
  each foreground runs at once, because those are not in step between phones.
- A merge window that is already open still delivers its list after the app goes to the background or
  `versions` is switched off (nothing new is started then); `stop()` drops it.
- `inactive` (a system sheet over the app) changes nothing; only `background` closes the socket.
- The phone reporting "offline" holds back new socket attempts and never closes a live socket. A failed pulse is
  harmless, so the pulse is not held back (a wrong "offline" report must not freeze updates).

## Notices

- A socket event carries `{version, spread, notices}`; every notice takes the event's version and spread (spread
  clamped to 1-60 seconds, 3 when missing). A notice is dropped only when the very same notice (module, entity,
  id, action, version) was accepted in the last 200. Two different notices with one version both pass, and a
  version below the highest seen still passes, because a version orders events and does not identify them.
- `lastVersion[module]` is the highest version seen. A pulse value above it makes one synthetic notice
  `{module, entity: '*', id: null, action: 'changed', version}`, spread 30 for a `wide` module and 3 otherwise. A
  module never seen counts as 0, so the first pulse after start reports every module that has a version.
- An accepted notice waits `random(0, spread)` seconds. The first notice of a spread opens a window; later ones
  join it without restarting it; the window delivers one merged list (duplicates by module + entity + id removed,
  the highest version wins, a later arrival wins a tie). Different spreads use different windows, so a wide
  module's 30 s does not slow a quick one and a quick one does not pull a wide one forward.

## Tests

`__tests__/` holds pure tests (versions, batcher, events, schedule) and manager tests against a fake pusher-js
(`testing/fakes.ts`) with fake timers (`testing/harness.ts`).
