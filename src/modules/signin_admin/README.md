# Sign-in methods module (`signin_admin`)

The sysadmin account's view of one employee's sign-in methods: PIN, passkeys, Google and Apple, with Reset PIN, Remove PIN,
Remove one or all passkeys and Disconnect. Parity rows SIGN-01 to SIGN-06 (wave D plan section 5.9). Routes:

| Route | What it shows |
|---|---|
| `/m/signin_admin/<users.id>` | The three cards for that person. Opened from the "Sign-in methods" row of the employee profile (Employees module, by route string). |
| `/m/signin_admin` | One sentence that says the screen is opened from an employee profile, and a "Go to employees" button for a person who may open Employees. |

There is no launcher tile. `signin_admin.menu` is a key the server never grants, so the Apps tab never shows the module.
Only the shared `sysadmin` account holds `signin_admin.access`; an ordinary Admin sees the "You don't have access" card,
and the screen asks the server for nothing.

## Files

| File | What it holds |
|---|---|
| `module.ts` | The manifest: group `admin`, `menuCap` `signin_admin.menu`, `persist: false`, `onNotice` (the person's state) |
| `keys.ts` | `signinAdminKeys` (`keys('signin_admin')`) and `signinAdminNoticeKeys(id)` |
| `schemas.ts` | zod schema of the state (`SigninState`). Keys it does not name are dropped. `PERSON_ID_PATTERN` for the route parameter |
| `api.ts` | `fetchSigninState`, `resetPin`, `removePin`, `removeAllPasskeys`, `removePasskey`, `disconnectSocial`; `refusalReason`, `isStateConflict` for reading an error |
| `actions.ts` | The six actions, their confirmation words and toasts (`copyFor`), and `actionKey` (which button is busy) |
| `components/PinCard.tsx` | Status Pill (Off, On, Locked, Reset), set date, "N trusted phones", Reset PIN and Remove PIN |
| `components/PasskeysCard.tsx` | A Pill, one row per passkey (label, added, last used) with Remove, and Remove all passkeys |
| `components/SocialCard.tsx` | Google and Apple: Pill, connected address, Disconnect |
| `components/parts.tsx` | `ActionButton` (44 pt, busy while its action runs), `ActionBar`, `Reason` (the one-line reason a card has no controls) |
| `screens/SigninMethodsScreen.tsx` | The screen: states, confirmations, writes, 409 handling |
| `screens/SigninAdminIndexScreen.tsx` | The index page |

## Behaviour worth knowing

- **Every action asks first.** `confirm({ destructive: true })` with the sentence that says what the person does next:
  Reset PIN "They will choose a new PIN at their next password sign-in."; Remove PIN "They will sign in with their password
  until they set a PIN again."; Remove one passkey "They can add a passkey again from their profile."; Remove all passkeys
  "They will be asked to add a passkey again."; Disconnect "They can connect again from their profile."
- **The answer is the new state.** Every write answers the state; it replaces the cached query data (nothing is read again)
  and a toast says what was done. One exception: the state has a key named `pin`, which the idempotency middleware treats as
  possibly secret, so a *replay* of a success answers `{data: null, meta: {replayed, refetch}}`. The api function then
  returns `null` and the screen reads the state again. The same happens when a success answer is not the state's shape.
- **Controls that cannot apply are hidden, with a one-line reason.** No PIN buttons when `can_use_pin` is false ("This shared
  account cannot use a PIN") or the status is Off ("This person has no PIN to reset or remove"); no passkey buttons when
  `can_use_passkey` is false ("This shared account cannot use a passkey"); Disconnect only while connected.
- **A 409 (`no_pin`, `cannot_use_pin`, `cannot_use_passkey`, `not_connected`) or a 404 on a write** reads the state again
  and shows the server's own sentence. A lost answer (no connection, a timeout) says "Couldn't save. Check your connection."
  and also reads the state again, because the change may have been made.
- **Offline.** A banner says changes need a connection, every button is grey, and what was loaded stays readable.
- **One at a time.** While an action runs every control waits, and the one that runs shows its spinner.
- **HR data.** The screen calls `usePreventScreenCapture()`, the module is `persist: false` (and the query says so too),
  and the payload holds no PIN, hash, passkey credential or provider id. Nothing is logged.
- Each write carries a new `Idempotency-Key` (the client makes it). The server writes one `activity_logs` row per action,
  and tells the person (`me` notice), so their own sign-in screen refreshes.

## Tests

`__tests__/` has the schema (including that unknown keys are stripped), the api calls (with `@/lib/api` mocked), the manifest,
one flow test of the screen against a fake portal that keeps one person's methods (`SigninMethodsScreen.flow.test.tsx`: the
cards, each action and its confirmation, hidden controls for shared accounts, each 409 reason, a lost answer, offline, the
forbidden, loading, error and not-found states), and the two routes through the real app (`route.test.tsx`).
