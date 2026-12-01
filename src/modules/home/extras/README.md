# Home extras (Admin Home)

Task A-APP-11 · parity row HOME-03 · wave A plan 3.1 and decisions D11 to D14 · mockup `tpl-adminhome` and the WiFi sheet of `tpl-home`.

`HomeScreen` (task A-APP-10) has optional props for four pieces. This folder builds them, and `HomeTab` passes them in. The
screen itself is not changed; `module.ts` points `tab.component` at `HomeTab` and declares the one outbox kind, `reorder`.

## Files

| File | What it holds |
|---|---|
| `HomeTab.tsx` | The tab component: `HomeScreen` with the extras passed into its props, plus the two sheets. One stable function. |
| `viewAs.ts`, `useViewAs.ts` | The "Viewing as" choice: a small zustand store (memory only, reset by the wipe hook `home.view_as`) and the hook that applies it. |
| `ViewAsControl.tsx` | The `Segmented` control and the preview banner, drawn under the greeting. |
| `ProposedGroup.tsx` | The proposed count cards: their own group, dashed `Widget` variant, two columns. |
| `cardRetry.ts` | Card retry: `GET /home/cards/{id}` written into the cached summary. |
| `quickActions.ts` | Reorder: the optimistic write, the outbox write (kind `reorder`), the outbox handler. |
| `ReorderList.tsx`, `reorderMath.ts` | The drag-to-reorder list of the Edit sheet, and its pure arithmetic. |
| `EditQuickActionsSheet.tsx` | The large "Edit quick actions" sheet. |
| `WifiCodeSheet.tsx` | The WiFi code sheet (code in parts, hidden by default, Show / Hide, Copy, link to WiFi access). |
| `api.ts` | `getHomeCard(id)`, `REORDER_KIND`, `QUICK_ACTIONS_PATH`, `parseOrderAnswer`. |
| `testing/helpers.tsx` | `openHomeTab()` for the tests: Home, the Inbox counts and the WiFi stand-in on the fake server. |

## Viewing as

- Shown only with the capability `home.view_as` and when the server lists at least two layouts in `profile_options`. Without the
  capability nothing renders (the server also refuses `?as=` with a 403).
- It is a layout preview, not impersonation: every number is still the signed-in person's own. The banner says so while a preview
  is on: "Preview: Home as a Head of Department sees it. Numbers are yours."
- Picking a layout that has never been loaded fetches it first (`GET /home?as=<profile>`) and switches when it arrives, so the
  screen and this control never drop to a skeleton or an error with no way back. A layout that is already cached is shown at
  once, and Home refetches it when it is stale. When the fetch fails the choice is undone with a toast.
- Picking the person's own layout ends the preview: Home goes back to the bare `['home', 'summary']` key and sends no `?as=`.
- The choice is in memory only. Sign-out, a 401 wipe and End shift reset it, and so does losing the capability.

## Proposed cards

The server's `proposed.items` appear in their own group under the server's title, with a one-line note. Each card is a `Widget` in
the dashed `proposed` variant, whose accessibility label starts "Proposed, not on the web today." The group is absent when the list
(after hiding cards whose module is not installed) is empty. A failed card is retried like a card of the main grid.

## Card retry

Pressing a card in state `error` asks `GET /home/cards/{id}`. While the call runs the card shows its loading look (written into
the cached summary with no route, so the grids draw it busy and not pressable, and taken back on failure). The server never sends
`loading`, so a cached `loading` card with no call on its way (the app was closed mid-retry) is turned back into an `error` card
by `settleInterruptedRetries` once the saved cache is restored. The answer replaces the card where it is (the cards grid or the proposed group),
in the cache entry of the layout on screen; the rest of the entry and its age are untouched. A second failure keeps the error
state and shows a toast. A 200 answer that is itself `state: "error"` counts as a failure. Offline: "Needs a connection".

## Reorder (HOME-03)

1. The new order is written at once into every cached `['home', 'summary', ...]` entry (the saved order is the person's own, so
   every layout shows it). Reads of Home that were on their way are stopped so that none paints the old order back.
2. It is saved with `PUT /me/quick-actions {order}` through the outbox, kind `reorder`. A newer pending reorder replaces an older
   one (the older entry is cancelled, then the new one queued). Entries that are already being sent cannot be cancelled: the new
   one is queued behind them, and the older one's answer does not undo the newer order.
3. On success the server's normalised order (the saved ids, then every missing default) is written into every cached entry. On
   refusal the order before the first unsent change returns, with a toast ("They're back as they were" only when an order was
   put back), and Home is asked for again so the server's saved order shows.
4. The order is never read from `/me`.

Two ways in, both end in `requestReorder`: dragging a tile on Home (hold 380 ms, selection haptic for each swap: that is
`QuickActionGrid`, wired by `HomeScreen`'s `onReorder`), and the Edit sheet. The sheet lists every tile (not only the eight Home
draws; a row past them says "Not shown on Home"), with a grip on each row and "Move up" / "Move down" actions for a screen
reader. The ids of tiles that cannot be shown (their module is not installed) are kept at the end of what is sent, so nothing the
server listed is lost.

## WiFi code sheet

Opened by the `wifi` tile. The code is read through the WiFi module's own hook, `useWifi()`, so it is fetched, kept for the offline
case and wiped by that module's rules; this folder copies it nowhere (not into a store, a cache or a log). It starts hidden as
ten dots each time the sheet opens (`WIFI_CODE_STARTS_HIDDEN`); the dots are a plain string, so the code is not in the view tree
while hidden. Copy works while hidden. Without a code it says "No personal code yet" and links to `/m/wifi`.

Copy uses the WiFi module's `copyText`, which falls back to the share sheet until `expo-clipboard` is installed: the "Copied"
label and the "Code copied" toast then switch on by themselves.

## Tests

`npx jest src/modules/home --maxWorkers=2`. The extras' tests are in `__tests__/`: `viewAs`, `proposed`, `cardRetry`, `reorder`,
`editSheet`, `wifiSheet` and `reorderMath`. They run through the harness against the fake server (`testing/helpers.tsx`).
