# App shell (`src/features/shell`)

The shell joins the foundation libraries into one app (task F-APP-18). It owns the root layout, the boot gate, the tab
navigator, the Apps launcher, the lock screen, the update and web-mode screens, "End shift" and the wiring of the API
client, the outbox, realtime, push and links. Route files in `src/app` stay thin (`_layout.tsx`, `index.tsx`,
`(tabs)/*`, `lock.tsx`, `update-required.tsx`, `web.tsx`, `+not-found.tsx`, `+native-intent.tsx`); the logic is here.

Module tasks never edit any of it. A module adds `src/modules/<id>/module.ts` and its screens under `src/app/m/<id>`;
everything module-specific reaches the shell through the registry (`getRegistry()` from `@/lib/modules/installed`).

## Providers (`providers.tsx`)

```
GestureHandlerRootView
  ThemeProvider                   fonts load here; the splash screen is held until they have and the gate is in place
    QueryProvider                 persistence rules come from the session (re-rendered when the user or the shared flag changes)
      AuthProvider                boots the session, mounts CapsProvider from me.capabilities
        SheetHost > ToastHost
          ShellEffects            renders nothing: outbox, push, realtime, settings, wipe hooks
          BootGateProvider        works out where the app belongs
            RootNavigator         Stack + NavigationGate + the hand-off's hidden web view
```

`configureShell()` runs before the first child renders: `configureApi({baseUrl, appVersion, buildNumber, platform,
getToken: getSessionToken, getDeviceId})`, `configureFiles({onUnauthorized, headers})`, the downloads wipe hook and
`setSigninMethodsComponent(SigninMethods)`. `AppProviders` takes optional `client` and `outboxDb` for tests and for the
integration harness; a test that passes its own `fetch` to `configureApi` before mounting keeps it (the shell does not set
`fetch`).

## Where the app belongs (`useBootGate.ts`, `NavigationGate.tsx`)

| Session / settings | Destination |
|---|---|
| `booting`, or `signedOut` while the launch hand-off runs, or settings not read yet (2.5 s at most) | splash |
| a 426 (`app:upgrade`) or installed version below `min_supported` | `/update-required` (no way past it) |
| `settings.mode` is `web` | `/web` |
| `signedOut` | `/` (the index shows `AuthEntryScreen`: PIN screen or password screen) |
| `forced:first_login` / `forced:new_pin` | `/(auth)/forced-password` / `/(auth)/forced-pin` |
| `locked` | `/lock` (pushed over the screen the person was on) |
| `signedIn` | `/(tabs)/home` |

`decideDestination` is the pure rule; `isAllowedHere` says whether the current screen already belongs to the destination.
`NavigationGate` resets the stack (`dismissAll` + `replace`) when it does not, so a 401 in the middle of a module screen
leaves nothing of the old session under the sign-in screen. The first time the gate settles on a real screen it also calls
`playAppOpenChimeOnce()` from `@/features/sound` (the app-open chime: at most once per cold start, off when the person switched
it off in Me > Notifications & sounds, fire and forget, never throws). The hand-off (`useHandoff().run()`) is awaited once, only when
the first state after the boot is `signedOut`, after waiting up to 3 s for a connection. In web mode it still runs (it is
best effort and ends within about 8 s).

A link that arrives before sign-in or unlock (push tap, universal link, `coraflow://`) is kept in the pending slot of
`@/lib/links` and opened after unlock, once `me` is known. `+native-intent.tsx` sends every incoming URL through
`resolveLink`; the Google sign-in callback is ignored and its code is never kept.

In web mode and while an update is required (`canOpenAppScreens()` in `linkGate.ts` is false) a push tap or an incoming
link opens nothing and is not kept: the gate would only bounce it back, and in web mode the bounce would make a new
(incognito) web view and sign the person out of the website. In a development build (`__DEV__`) a `/dev/...` link
(`coraflow://dev/gallery`) is opened as it is, so the component gallery can still be reached from the dev client; a release
build treats it like any other link.

## Tabs

`(tabs)/_layout.tsx` -> `TabsLayout`: `Tabs` from `expo-router/js-tabs` with the glass `TabBar`. Home, Feed, Inbox and Me
render `registry.tabComponent(slot)` or "Coming in this build soon" (`TabRoute`, `TabPlaceholder`). Apps is built here
(`AppsScreen`: search, "Showing apps for <role>", the last four opened, four groups from `registry.visibleModules(caps)`,
empty-search state; a tile opens `manifest.entry`). Each tile wears the brand accent of its app (`resolveAccent` from
`@/ui/signature/accents`: teal for passes, gold for money, coral for people, sky for trips and events, pink for the feed and the
league, lagoon for the working core); the Recent row and the search results use the same tile. A new module needs a line in
`ACCENT_MEMBERS` there, or `__tests__/moduleAccents.test.ts` fails.

* **Inbox badge** (`useInboxBadge.ts`): `counts.badge` from `GET /inbox/counts`, the server's own total of what waits on the
  person (not the sum of the Inbox sections' counts). The counts come from the notification module's `useInboxCounts`
  (`@/modules/notification`, key `['notification','counts']`), which is mounted here, in the tab layout, so the app icon badge
  follows the unread number on every tab. With no module that declares an Inbox section nothing is fetched and the badge is 0.
* **Offline banner** (`ConnectionBanner.tsx`): one banner for connection state and the outbox pending count, floating under
  the status bar over every tab (a screen's own title bar sits under it while it shows).
* **End shift** (`EndShiftButton.tsx`): only on a shared phone; confirms, then `endShift()`. If that rejects (the wipe could
  not remove the token, so the person is still signed in) a danger toast says "We couldn't sign you out. Try again." and
  the button stays usable. Home and Me are filled by
  modules, so `TabRoute` floats an `EndShiftDock` over the bottom of those two tabs. A module that wants the button inside
  its own layout may render `EndShiftButton` too (from `@/features/shell`, whose barrel never reaches the registry).

## Wiring (`wiring.ts`, `ShellEffects.tsx`)

* Outbox: `createShellOutbox()`; `send` is the API client with `Idempotency-Key` = entry id (multipart for entries with
  files; a missing or unreadable file is a refusal `400 unsendable`); handlers come from the manifests. `start()` at launch,
  `flush()` on foreground, `resume(userId)` after sign-in.
* Realtime: `createPulseFetcher` wraps `GET /sync/pulse` so each answer also makes the Inbox counts stale (skipped when they were
  read less than 2 s ago or are being read; a failed pulse changes nothing). `createRealtimeController` keeps one manager per signed-in person (signed in or locked), built from
  `settings.realtime` (`poll_seconds` -> `pollSeconds`); `versions` on starts the pulse, the socket opens only when
  `socket` is on as well and host and key are known; a settings change from socket true to false closes the socket and
  leaves the pulse running. Notices go to `registry.noticeKeys` and `invalidateForNotice`; `me` and `settings` notices
  call `refreshMe()` (a `settings` notice also re-reads the app settings).
* Push: `installPushHandlers` once; a tap goes through `resolveLink` (`openLinkInput`; a push with a notification id and no screen
  that opens shows `/(tabs)/inbox?highlight=<id>`, and the Inbox scrolls to that row); `registerForPush` after sign-in and
  on foreground (no prompt on foreground). The auth core gets `resetPushToken`, `unregisterForPush({bearer})`, the NetInfo
  signal, the outbox count and `shared_idle_hours`.
* Wipe hooks (every sign-out, 401 and End shift): `shell.query` (`clearAll(client)`), `shell.outbox` (every person's
  entries, with one exception below), `shell.links` (pending link) and the downloads hook of `@/lib/files`.
  The exception follows plan 9.5 ("401 -> pause until the same user signs in again"; only a confirmed sign-out loses
  entries): when the wipe follows an `auth:expired` event (within 30 s, same person still in the session) on a personal
  phone (`keepDeviceSecrets` true), that person's own entries stay; their queue resumes when they sign in again. Every other
  person's entries go. On a shared phone, and for every other wipe, the outbox is emptied. Sign-out and End shift are therefore
  complete before the next sign-in; `src/features/shell/__tests__/endShift.test.tsx` pins it online and offline.
* Settings (`useSettings.ts`): read at launch and on each foreground, a copy under 5 minutes old is reused; a failed read
  keeps what was known.

## Web mode (`WebModeScreen.tsx`)

Opens `webBase + '/login'` full screen. The User-Agent is `WEB_MODE_USER_AGENT` = `CoraFlow/<version> (<ios|android>; build
<n>; web)`: it contains "CoraFlow" and never "CoraFlowSignin/", so the portal's `SocialFlow::isAppWrapper()` is true and the
web login behaves as it does for the old wrapper: the new-app Google, Apple and passkey buttons stay hidden (a test pins the
string). The view is `incognito` (no persistent store), so
the old wrapper's web session, which the hand-off cannot clear on iOS, is never reused. Links to other sites open outside
the app. "Sign out" ends a native session if there is one and loads `/logout` in a fresh view.

## Decisions and limits

* The lock screen shows "Use PIN or password" at all times (a broken sensor must not trap anybody) and blocks Android's
  back button. It signs out with reason `lock`; the PIN secret of the phone stays. A sign-out that rejects shows "We
  couldn't sign you out. Try again." under the title and the link stays usable.
* The hand-off waits up to 3 s for a connection before it uses its one chance.
* Not done here: the haptics preference (`setHapticsEnabled` at start-up) belongs to the settings feature. The app icon badge
  follows the unread count through the notification module's `useInboxCounts`, mounted by the tab layout.
* Not provable in Jest: the real expo-router stack under a phone, the Android back button, Face ID, the splash timing.
  `routes.test.ts` runs expo-router's own route builder over `src/app`.
