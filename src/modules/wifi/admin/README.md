# WiFi approver views (task A-APP-51)

The approver side of WiFi access, built on top of the staff view of A-APP-50. Only the account that holds the capability
`wifi.admin` sees any of it; the server enforces the same rule and answers 403 to everybody else.

## Screens and routes

| Route | Screen | What it does |
|---|---|---|
| `/m/wifi` | `WifiScreen` (A-APP-50) | With `wifi.admin` it shows a "My WiFi" / "Requests (n)" control. Without it nothing changes. |
| `/m/wifi/requests` | `WifiRequestsScreen` | The same screen opened on the Requests pane. The push for a new device request lands here. A person without `wifi.admin` gets the ordinary staff view here, not the no-access state (acceptance 1: without it nothing changes). |
| `/m/wifi/admin` | `CodesSearchScreen` | Staff WiFi codes: search field (300 ms debounce), rows with name, staff ID, department, devices online and a MAC-lock pill. |
| `/m/wifi/admin/user/[staffId]` | `UserCodeScreen` | One person's code under their name: the same card as below with a title. The route carries only the staff ID; see "Whose code" below. |
| (embed) | `WifiAdminUserCard({ staffId })` | The code card for a later employee profile. Draws nothing for a person without `wifi.admin`. |

Route files under `src/app/m/wifi/` are thin and only render these screens. `WifiScreen` gets the control and the pane through the
props A-APP-50 left on it (`headerControl`, `pane`, `paneContent`), supplied by `useApproverPane`.

## Whose code

GET /wifi/admin/users/{staffId} answers no name, and a link's query could say anyone's, so the code screen never takes a name or a
department from its route. A row of the codes list remembers its person in `people.ts` (memory only, at most 50, emptied by every
wipe) and opens the route with the staff ID alone. The screen titles itself from that map; opened from a link or a push for a staff ID
the list has not shown, it is titled "WiFi code" and Reset asks "Reset this WiFi code?".

## Refresh of the Requests pane

Pull to refresh and the screen's 60-second refresh read GET /wifi again; the Requests pane reads its list again whenever that read
answers or fails, joining a list read already on its way. The refresh spinner follows GET /wifi only, so it can stop a moment before
the list has come back.

## Approve and reject with Undo

`decide()` in `outbox.ts` does the work. The press folds the card away and drops the count, then saves an outbox entry
(`wifi` / `request_approve` or `request_reject`, `POST /wifi/device-requests/{id}/approve|reject`) with `notBefore = now + WIFI_UNDO_MS`
and shows the toast "Approved · Ali can use 2 devices · Undo" (or "Rejected · Undo"). Undo cancels the entry, so the server never hears
of it, and the card unfolds. The gateway can raise a device limit but not lower it, so a sent approval cannot be taken back; if the
entry is already on its way the toast says so.

`WIFI_UNDO_MS` (in `constants.ts`) is the one place for the wait. Set it to 0 and both writes go out at once with no Undo on the toast.

The handlers `wifiAdminOutbox` are registered in the module manifest. On done the request leaves the cached list and the counts are
read again. On a refusal by the server (already reviewed, 403, 404) the card comes back with the server's own sentence.

## Other people's codes are secret

- The codes list is parsed without its `code` key, so a code never reaches the app's picture of the list.
- The one code of the person the approver opens is read into `['wifi', 'admin', 'user', STAFFID]` with `persist: false` and `gcTime: 0`:
  memory only, gone when the screen closes. The codes list is kept the same way.
- The code starts hidden (dots, no code in the view tree) every time the card opens and hides again when the code changes.
- Nothing logs a code. A parse failure throws a plain sentence that holds none of the answer.
- Reset, the MAC lock and Create code need a connection and are never queued.

## Files

`api.ts` calls and mapping, `schemas.ts` zod, `keys.ts` query keys (all start with `wifi`), `outbox.ts` decide and handlers,
`useRequests.ts`, `useUserCode.ts`, `useApproverPane.tsx`, `RequestsControl.tsx`, `RequestsPane.tsx`, `RequestCard.tsx`,
`CodesSearchScreen.tsx`, `UserCodeScreen.tsx`, `WifiAdminUserCard.tsx`, `format.ts` (sentences), `constants.ts`, `navigation.ts`, `people.ts`.
Tests are in `__tests__/`; the fake portal and open helpers for them are in `testing/`.
