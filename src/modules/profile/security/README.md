# Sign-in and security (`/m/profile/security`)

One screen where a person manages how they sign in: the PIN, passkeys, and the Google and Apple connections (parity PROF-08 to
PROF-13, wave A plan 3.4). It belongs to the Profile module and is reached by route: the Me tab's "How you sign in" rows open it,
and so does the Home "Sign in faster" card (`?setup=pin` or `?setup=passkey`). The route file is
`src/app/m/profile/security/index.tsx`; it only reads the parameters and renders `SecurityScreen`.

## Files

| File | What it is |
|---|---|
| `SecurityScreen.tsx` | The screen: which sections show, loading, error, offline and forbidden states, the sheets, `?setup=` and the Google return link. |
| `useSecurity.ts` | `GET /me/security` through the query layer (`['profile', 'security']`, `persist: false`). `read()` asks again and answers what the server says. |
| `useSecurityActions.ts` | Every write: set, change and remove the PIN, add and remove passkeys, connect and disconnect Apple and Google. |
| `withRecentAuth.ts` | Wraps one write: on 403 `recent_auth_required` it asks for the password once and repeats the same call with it. |
| `PasswordConfirmSheet.tsx` | The password sheet and `usePasswordPrompt()`, its promise side. |
| `PinSheet.tsx`, `PinSection.tsx` | The PIN pad sheet (entered twice) and the PIN rows. |
| `PasskeySheet.tsx`, `PasskeySection.tsx` | The "Add a passkey" sheet (introduction, the phone's own step, done) and the list with Remove. |
| `SocialRow.tsx` | One Google or Apple row: state in words, Connect or Disconnect. |
| `googleConnect.ts` | The system browser round trip, reading the return link, and what to say about it. |
| `api.ts`, `schemas.ts`, `keys.ts`, `copy.ts` | The calls and their parsing, the query key, and the sentences. |
| `testing/` | A stand-in for the portal's security endpoints and `openSecurity()` for tests. |

## What shows

A section shows only when the person may use it (`me.pin`, `me.passkey`, `me.social`) **and** the server says it is available
(`pin.state` is not `unavailable`, `passkeys.available`, `google.available`, `apple.available`). The shared accounts have none of the
capabilities and see one sentence instead of empty sections (and the screen reads nothing for them). On a phone in shared mode the
methods that live on the phone itself (PIN, passkeys, Apple) are not offered; Google, which is a link to the account made in the
system browser, stays. Apple is iPhone only. On a phone that cannot create a passkey the list and Remove still work and the add card
says so.

## The password check

Every write is sensitive. Within 15 minutes of a full sign-in the server asks for nothing; past that it answers 403 with the reason
`recent_auth_required`. `withRecentAuth` then opens the password sheet **once** and repeats the **same** call with `current_password`
in the body (also for DELETE). The retry gets a new Idempotency-Key, because the first answer was a final 403. The sheet stays open
while the retry runs: a wrong password shows the server's sentence in the sheet, a lockout shows the wait, any other error closes the
sheet and reaches the screen, and closing the sheet is not a failure. The password lives in the sheet's field and in the one retry in
flight, nothing else. Only one sheet shows at a time, so a PIN or passkey sheet steps aside while the password sheet is up and comes
back with what was typed.

## The device secret

`PUT /me/pin` sends the secret this phone already holds (`currentDeviceSecret`) so the server replaces its trust row, and answers a new
one. It is stored with `stored.deviceSecret.set(staffId, secret)` from `@/lib/storage` (the auth core exports only the reader; see the
wave A contract notes, item 5), never on a shared phone. An answer without a secret (a replay: the portal does not keep an answer that
holds one) is a success, and the next password sign-in brings one. Removing the PIN deletes the secret with
`stored.deviceSecret.clear(staffId)`.

## Google

`POST /me/social/google/connect` answers the page that starts the round trip; it is opened with
`WebBrowser.openAuthSessionAsync(url, "coraflow://m/profile/security")`. The portal ends on `coraflow://m/profile/security?social=google&status=connected|taken|failed|expired`.
That status is a hint: the screen always reads `GET /me/security` again and says what the **server** says; the hint only chooses the
failure sentence. The result of the browser session and the deep link are the same trip (on Android they come from the same link
event): one that arrives while the other is being reported joins it (one read, one toast; its status is used when the first had
none), and one within five seconds of a report is dropped. Until the server's `google.connect_in_app` switch is on, the row says "Connect Google on the website".

## Tests

`__tests__/` drives the screen through `renderWithApp` against the stand-in portal in `testing/portal.ts`, with the native modules
(`react-native-passkeys`, `expo-apple-authentication`, `expo-web-browser`) mocked: the visibility matrix, PIN set, mismatch, rule error,
remove and the secret stored and deleted, passkey add, cancel, duplicate and remove, Apple connect and taken, Google return handling for
each status, the password retry for a PUT, a DELETE and a POST, and `?setup=`. `route.test.tsx` goes through the real route file.
