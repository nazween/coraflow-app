# WiFi access (`wifi`)

Task A-APP-50 · parity rows WIFI-01 to WIFI-04 · wave A plan 3.5 · mockup phone 11 (`tpl-wifi`), staff view.

The person's own staff WiFi code (two words and two digits), the devices using it, and the four things they can do:
sign a device out, ask IT for another device, reset the code, and create a code if they have none. The approver's parts
(requests, other people's codes) are task A-APP-51 and live in `admin/` later.

## Files

| File | What it holds |
|---|---|
| `module.ts` | The manifest: id `wifi`, group `everyday`, entry `/m/wifi`, `menuCap` `wifi.menu`, `persist: false`, link `/wifi` to `/m/wifi`, and `onNotice` returning `['wifi','detail']`, `['wifi','requests']`, `['notification','counts']`, `['home','summary']`. It imports `codeStore.ts` so that the wipe hook exists from app start. |
| `keys.ts` | `wifiKeys`, `wifiDetailKey()`, `wifiRequestsKey()`, `wifiNoticeKeys()`. |
| `schemas.ts` | zod schemas of `GET /wifi` and the two POST answers, the request form (5 to 500 characters), the saved-code record. |
| `api.ts` | `fetchWifi`, `resetCode`, `signOutDevice`, `requestDevice`, `toWifiState`, `isSignableMac`. |
| `useWifi.ts` | The query plus the secure-store mirror, `pollInterval()` (the refresh rule). |
| `codeStore.ts` | Secure store read, write, clear, and the sign-out wipe hook. |
| `format.ts` | Every sentence worked out from numbers and dates (Maldives time). |
| `copy.ts` | The one place the code is handed to the clipboard (see below). |
| `constants.ts` | `WIFI_CODE_STARTS_HIDDEN` and the other fixed numbers. |
| `screens/WifiScreen.tsx` | The screen; `screens/useWifiActions.ts` its reset, sign-out and request logic. |
| `components/` | `CodeCard`, `CodeLine`, `DevicePips`, `DeviceRow`, `DevicesCard`, `ActionsCard`, `RequestSheet`, `UpdatingNote`, `NeedsConnection`, `useLeavingRows`. |
| `index.ts` | What other modules may import: `useWifi`, the keys, `WIFI_CODE_STARTS_HIDDEN`, `MASKED_CODE`, `copyText`, `spokenCode`, the types. |
| `testing/` | A stand-in portal (`portal.ts`) and `openWifi()` for tests only. |

The route `src/app/m/wifi/index.tsx` only renders `WifiScreen`.

## The code is secret

- It starts **hidden** each time the screen opens, as ten dots (the length is not given away). Copy works while it is hidden.
  The choice is one constant, `WIFI_CODE_STARTS_HIDDEN`, in `constants.ts`. After a reset or "Create my code" the new code is
  shown, because the person just asked for it, and its parts rise one after another.
- While hidden, the code is **not in the view tree at all** (the dots are a plain string), so it is not in an accessibility
  tree or a snapshot.
- It never enters the persisted query cache: the manifest says `persist: false` and the query says `persist: false` too.
- On a **personal phone** the last code is kept in the secure store under `wifi.code.<STAFFID>` (one item for each person) so the
  screen can show it offline ("your code as saved at 09:12"). A small index item, `wifi.codes`, lists the names written, because
  the secure store cannot list its keys and the token is gone by the time a wipe hook runs.
- In **shared-device mode** nothing is written, nothing is read, and anything found for the person is removed.
- Every sign-out, 401 wipe and End shift runs the hook `wifi.code`, which deletes every kept item and the index.
- Nothing logs the code. A schema failure throws a plain error with none of the answer in it.

## Refresh

- Every 60 s while the screen is focused and the app is in the foreground.
- Every 5 s for at most 2 minutes while `status` is `pending_sync` (a reset is being applied on site). After that the screen says it
  is taking longer and goes back to 60 s.
- Any `wifi` notice refetches `['wifi','detail']` at once (so it also ends the wait).
- Pull to refresh and the small "Just now" button of the Devices heading.
- Never in the background. `useWifi()` polls only when asked (`{ poll: true }`); Home's sheet does not.

## States (ADDITIONS.md 5.4)

Loading (skeleton with the real footprint), error with "Try again", forbidden (no `wifi.access`, or the server answers 403 or 404),
offline (saved code, banner "Offline · your code as saved at HH:MM", every action answers "Needs a connection"), no devices, no
code yet ("Create my code"), updating after a reset (old code dimmed, actions disabled), reset failed (danger banner with
"Try again"), no resets left, request pending (Pending pill), at the maximum devices (not a button).

"This phone" is never claimed on a device row: the app cannot know which device it is.

## The clipboard

`expo-clipboard` is **not installed** (master plan 9.1 lists no clipboard package; wave A contract notes section 2 asks the
orchestrator to add it). Until then `copy.ts` hands the code to the system share sheet (it has a "Copy" action) and answers
`'shared'`, so the screen does not claim a copy. When the package is added only `copyText` changes (the new body is in the file's
comment) and the "Copied" label, the success haptic and the "Code copied" toast switch on by themselves.

## For the approver task (A-APP-51)

`WifiScreen` takes two optional props: `headerControl` (a node under the title) and `pane` (`'mine'`, the default, or
`'requests'`) with `paneContent` (what a pane other than `'mine'` shows instead of the staff view). Without them the screen is the
staff view. `useWifi()` gives `state.isApprover` and `state.pendingRequests` for the count.

## Tests

`npx jest src/modules/wifi --maxWorkers=2`. The screen tests run against the stand-in portal in `testing/portal.ts`; the polling
tests run on fake time and mock the spinner, which turns for ever and would cost a frame every 16 ms of fake time.
