# Launch hand-off (parity AUTH-12)

On launch day staff must stay signed in. The old store app is a Capacitor wrapper with the **same bundle id**, so
this app, installed over it, inherits the wrapper's web view data, including the portal session cookie. The
hand-off turns that cookie into an app token, once, without showing anything.

## How it works

1. The shell calls `run()` (see "Wiring" below) after the auth core booted **without** a token.
2. `runHandoff` (pure, `runHandoff.ts`) checks the rules, then makes a PKCE pair (`pkce.ts`): a random 43-character
   verifier that never leaves the app, and its 43-character base64url SHA-256 challenge.
3. It asks the hidden web view for
   `https://portal.coracoraresorts.com/auth/app/migrate?challenge=<challenge>`. The view (`HandoffWebView.tsx`) uses
   the default data store (`sharedCookiesEnabled`, not incognito) and a user agent that ends with
   `CoraFlow/<version> (<ios|android>; build <n>) CoraFlowSignin/3` (the portal only answers an agent that carries
   `CoraFlowSignin/`). Injected JavaScript posts `document.body.innerText` to the app.
4. The portal answers JSON `{"code": "<64 hex>"}` for a valid, active session (single use, 60 seconds), otherwise
   `{"code": null}` (status 200, never a redirect).
5. With a code the app calls `POST /api/v1/auth/social/redeem {code, verifier, device}` (no bearer, no events) and
   hands the answer to `acceptLogin(payload, 'migrate')` of `@/lib/auth`. Everything else ends quietly: no code,
   another portal page (for example the login page after a redirect), a timeout, a load error, a failed redeem.
   The normal sign-in screen then shows. Nothing is ever shown to the person, and nothing is logged.
6. A page at the migrate URL itself that is not the answer (a bot check on mobile data, an HTTP error page such
   as a throttle) does **not** end the run: the web view stays mounted and a later clean load of the same URL still
   counts, until the 8-second limit. This is how the probe (`src/features/probe/HandoffProbe.tsx`) treats HTTP
   errors too, so a probe success is not lost to a first challenge page. A load that fails outright (no network)
   still ends at once.

## Rules (each one is pinned by a test)

| Rule | Where |
|---|---|
| Runs at most once per install. The flag `handoffDone` (device-scoped storage, `markHandoffRun()`) is written **before** the page is loaded, so a kill, a crash, a timeout or a failure never leads to a second try. If the flag cannot be written, nothing runs. | `runHandoff.ts` |
| Runs only when no token exists. A phone that already holds a token (for example a session the Keychain kept across a reinstall) does not run it, and records the flag anyway, so that a later sign-out cannot bring the old web session back. If the token store cannot be read, nothing runs and nothing is recorded. | `runHandoff.ts` |
| 8 seconds from the moment the page is asked for. Then the web view is unmounted and the run ends with `'none'`. | `runHandoff.ts` |
| Only the portal's origin is believed: a message from another origin is ignored, a navigation to another origin is refused and ends the run. Origins are compared without the `URL` class (not complete in React Native). | `HandoffWebView.tsx`, `page.ts` |
| The web view is unmounted as soon as the page is read, fails or times out. | `bridge.ts`, `HandoffWebView.tsx` |
| A challenge or HTTP error page at the migrate URL does not end the one chance; only the answer (`{"code": ...}`), another portal page, a load failure, a navigation off the portal or the time limit does. | `HandoffWebView.tsx`, `page.ts` |
| One run per process: `run()` called twice gives the same promise; called after it ended it answers the same result and loads nothing. `run` takes no argument, so it is safe to pass as a callback. | `useHandoff.ts` |
| The code, the verifier and the challenge are never logged. Nothing in this folder calls `console`. | tests in `runHandoff.test.ts`, `useHandoff.test.tsx` |

Why once, and never in a retry loop: the portal's throttle for this route (`throttle:120,1,signin`) shares one
per-IP budget with web Google, Apple and passkey sign-in, and every phone on the resort Wi-Fi leaves through the same
public IP. And a signed-out or shared phone must never be signed in again by an old web session.

A first launch **without a connection** uses up the one chance (nothing can load, the run is recorded, the person
signs in by hand). If the shell can tell that the phone is offline at launch, it may wait for a connection before it
calls `run()`; `run()` itself does not wait.

## Files

| File | What |
|---|---|
| `runHandoff.ts` | `runHandoff(deps)`: the orchestration, with every outside thing injected. `HANDOFF_TIMEOUT_MS = 8000`. |
| `useHandoff.ts` | `useHandoff(): {status: 'idle' \| 'running' \| 'done', run(): Promise<'signed_in' \| 'none'>}`, `runHandoffOnce()` (the same for code outside React), and the real wiring (storage flag, token check, redeem call, `acceptLogin`). |
| `HandoffWebView.tsx` | `HandoffWebView` (the hidden web view) and `HandoffHost` (mounts it only while a page is asked for). |
| `bridge.ts` | The small shared state between the runner and the host. |
| `page.ts`, `pkce.ts`, `userAgent.ts`, `cookies.ts` | Pure helpers: URL and answer parsing, PKCE, the user agent, cookie clearing. |
| `../../app/handoff.tsx` | Thin route `/handoff`: spinner, hidden web view, runs the hand-off, then `router.replace('/')`. |

## Wiring (for the shell task, F-APP-18)

```tsx
// once, in the root layout, inside the providers; renders nothing until the hand-off asks for a page
<HandoffHost />

// in the boot code, after bootSession() resolved and the status is 'signedOut'
const { run } = useHandoff();
await run();            // 'signed_in': the session is open (status signedIn or forced:*); 'none': show sign-in
```

`run()` never rejects, is safe to call from several places, and does nothing on the second call. While it runs the
shell should keep its splash screen. It is a stand-alone alternative to navigate to `/handoff` during boot instead
(the route mounts the host itself and returns to `/` when the hand-off ends).

`acceptLogin(payload, 'migrate')` makes the session exactly like any other sign-in: the token goes to the secure
store, `/me` is read, the PIN device secret (when the portal carried the old browser's trust over) is kept.

## Cookies of the hidden web view

The plan asks the app to clear the portal cookies of the hidden web view after the hand-off, whatever its result.
`react-native-webview` has no cookie API and the plan installs no cookie package (section 9.1), so `cookies.ts`
does what the app already has: it calls React Native's own `Networking.clearCookies` (a no-op when the app does not
have it). By reading the React Native source this should clear the shared cookie jar on Android and
`NSHTTPCookieStorage` on iOS. It does **not** reach the iOS web view's own store, where the old session cookie lives.
**Not yet confirmed on a phone.**

So on iOS the task file's "MUST clear the cookies" is **not met** today (`RCTNetworking.mm` only empties
`NSHTTPCookieStorage`; `react-native-webview` 13.16.1's `clearCache` removes caches, not cookies). This is an open
item for the orchestrator, because each way to close it lies outside this folder:

1. Add a cookie package through F-APP-00 and plan section 9.1 (for example `@react-native-cookies/cookies`), then in
   `cookies.ts` also call `clearAll(true)` (or remove the portal host's cookies with `useWebKit`), keeping the
   `Networking.clearCookies` call, with a test. Only `cookies.ts` and its test change.
2. Have the portal's hand-off route (new v1 code only) send `Clear-Site-Data: "cookies"` when the user agent carries
   `CoraFlowSignin/`; no package, but it needs a WebKit version that honours the header.
3. Waive the requirement in the task file and bind the `/web` rollback screen (F-APP-18) to an incognito or
   non-persistent web view, so that it never reuses the default store's old session.

What still holds without it: the hand-off never runs again (the flag is written first), the API client sends no
cookies (`credentials: 'omit'`), and no other screen loads the portal. The one exposed place is the `mode: web`
rollback screen: on a phone where person A was handed over and person B later signed in natively, a web view on
the default store would open A's old web session. That screen must not use the default store until one of the
options above is in.

## Android

The code is platform-neutral. `sharedCookiesEnabled` is an iOS prop; Android's web view uses the app-wide cookie
manager, which the old wrapper shared if its package id is the same as the new app's. Check this with the Android
build (the new id is `com.coracoramaldives.coraflow`; whether the old Android wrapper used it is not known here).

## How to test on a phone

You need an iPhone that has the **store** wrapper installed and signed in, and a TestFlight build of this app (build
number higher than the store app's).

1. Install the current store app from the App Store and sign in with a test account. Tick "Remember me" (the web
   login form does by default). Open it once and leave it.
2. Install the TestFlight build **over it** (open TestFlight, tap Update or Install; do not delete the store app first:
   deleting the app removes its web data, and then there is nothing to hand off).
3. Open the new app. Expected: no sign-in screen. After a second or two the app opens as the same person (the
   hand-off ran for about 8 seconds at most).
4. Force-quit and reopen: still signed in (the token is stored). Sign out, force-quit and reopen: the **sign-in
   screen shows** and the person is not signed in again (the flag is set).
5. Negative checks (each on a phone that still has the store app signed in, so repeat step 1 and 2 each time):
   - a wrapper that is signed out: the new app shows the sign-in screen;
   - Airplane mode on the first launch: the sign-in screen shows (and the one chance is used up);
   - a test account whose status is not Active: the sign-in screen shows.
6. The probe build (`EXPO_PUBLIC_HANDOFF_PROBE=1`, route `/probe`) shows where the saved session lands
   (`/home` or `/login`) without signing anyone in. It answers the same question as steps 1 to 3.

To run the hand-off again on the same phone you must start from step 1: deleting the TestFlight build removes the
flag and the web data together, so install the store app again, sign in, and install the build over it. A phone that
was switched to shared mode still works: the redeem then tells the portal `shared: true`.

## What was observed on iOS

No result from a phone is recorded yet: `docs/research/handoff-probe.md` (written by task F-CI-02 from the probe
build) does not exist at the time of writing. What is known without a phone:

- The web session lifetime is 120 minutes, but the login form ticks "remember" by default, and 256 of 283 active
  users have a remember token (`docs/research/live-probe.md`, question 15). So the saved web session normally
  comes back by itself when the page is loaded, which is what the hand-off relies on.
- Same bundle id means the same app container on iOS, so the web view data of the old wrapper is still there after
  the install-over. That is the assumption the probe tests.

The hand-off is best effort by design: if the probe says `/login` or "timed out", or the file stays "pending", the
code still works and a failed hand-off ends at the normal sign-in screen. Update this section with the probe result
and with what steps 3 to 5 showed.

## Not done here

- The shell wiring (F-APP-18): mount `<HandoffHost />`, await `run()` during boot, show the splash screen until it ends.
- Clearing the iOS web view's own cookie store (needs an orchestrator decision, see "Cookies of the hidden web
  view").
- The Android check, and anything that needs a phone.
