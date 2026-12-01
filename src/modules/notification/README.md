# Notification module (A-APP-30)

The Inbox tab and the notifications list (parity rows NOTIF-01 to NOTIF-04). Plan: `docs/plans/wave-A.md` section 3.3.

The module has the **Inbox tab** and no launcher tile: `menuCap` is its own `notification.menu`, which the server never grants.
It is also the **host of the Inbox sections**: Wave B's modules add Approvals, Tasks and so on through `manifest.inbox`, and this
module's `InboxScreen` draws them.

## What is where

| File | What it does |
| --- | --- |
| `module.ts` | The manifest: tab slot `inbox`, the `inbox` section "Notifications" (`notification.access`, counts `counts["notification.unread"]`), link `/notifications` to `/(tabs)/inbox`, `onNotice` (list and counts), outbox kinds `read` and `read_all`. Group `admin` and order 900 only make its section sort **last**. |
| `index.ts` | What the shell and Home may import without loading a screen: `useInboxCounts`, `INBOX_COUNTS_KEY`, `UNREAD_COUNT_KEY`, `parseInboxCounts`. |
| `keys.ts`, `schemas.ts`, `api.ts` | Query keys, the zod schemas and parsers, the calls. |
| `outbox.ts` | Mark read and Mark all read: the optimistic change, the outbox write, the rollback, and the outbox handlers. |
| `badge.ts` | The number on the app icon, and the wipe hook that clears it. |
| `hooks/useInboxCounts.ts` | `['notification', 'counts']` over `GET /inbox/counts`; stale after 30 s; refetch on tab focus; writes the icon badge. |
| `hooks/useNotifications.ts` | The infinite list over `GET /notifications` (cursor, 25 a page). |
| `hooks/useNotificationActions.ts` | `markRead`, `markAllRead`, `open` (mark read, then `resolveLink`). |
| `screens/InboxScreen.tsx` | The tab: large title, "Mark all read", every section in registry order under its title and count, pull to refresh. |
| `screens/InboxHost.ts` | What the screen offers a section: the highlighted id, "scroll this into view", "tell me when the end is near". |
| `components/NotificationsSection.tsx` | The list: Today / Yesterday / Earlier, the states, paging, the row a push pointed at. |
| `components/NotificationRow.tsx`, `SwipeRow.tsx`, `typeIcon.ts` | One row, the swipe container, the icon by type prefix. |
| `testing/server.ts` | A stateful fake of the four routes for tests. |

## Rules a dependent task must know

- **Counts.** One cache entry, `['notification', 'counts']`, holds the server's answer **untouched** (`{counts, badge, rows}`). Every
  reader parses it (`parseInboxCounts`); the shell, Home and the Inbox share it, so there is one request. Optimistic reads change
  the unread number and `badge` inside that answer and keep every other field.
- **The host draws the title and the count of a section; the section component draws only its rows.** A section is rendered with
  no props. The count next to the title is the plain number (not shown at 0).
- **The icon badge** is written by `useInboxCounts()` whenever the unread number changes and with every new counts answer (a push
  may have set the icon behind the app's back), wherever the hook runs. The shell's tab
  bar is the one always-mounted place: when A-APP-90 points the shell's badge at `useInboxCounts()`, the icon stays right on every
  tab. Until then it is set once the Inbox tab (or any consumer) has mounted. Sign-out clears it (the push library, and a wipe hook
  here for a session that ended without a clean sign-out).
- **The Inbox tab badge** (`counts.badge`) is the shell's (A-APP-90, contract notes item 1). This module keeps `badge` right inside
  the cached answer when a notification is read.
- **A push with a notification id and no route** lands on `/(tabs)/inbox?highlight=<id>` (A-APP-90 changes the shell to send it;
  contract notes F3). `InboxScreen` reads `highlight`, asks the list again if it does not hold the row, pages on (at most 8
  pages), scrolls the row into view and highlights it once for 2.4 s.
- **Reads go through the outbox** with the entry id as the `Idempotency-Key`. A refusal (404, 403, 422, a conflict) turns the
  rows unread again, puts the numbers back and says so in a toast. A tap cancels the list and counts reads on their way; when the
  last waiting read of the queue is answered (done or refused) the list and the counts are asked again, once.
- **Swipe.** Left marks read (only an unread row), right or a tap opens. At the commit point (84 pt) the whole icon and word are
  inside the revealed strip (review H6). Under Reduce Motion the row does not travel (it dims) and the accessible actions
  (`markRead`, `open`) remain. A full swipe plays a light haptic; Mark all read plays the success haptic.

## Tests

`__tests__/`: `module.test.ts` (manifest, icons, Maldives day groups, parsing), `SwipeRow.test.tsx`, `NotificationsSection.test.tsx`
(list, states, opening), `InboxScreen.test.tsx` (host, sections in order, counts), `ReadFlow.test.tsx` (optimistic read and
rollback, read-all, counts, icon badge), `Freshness.test.tsx` (foreground, tab focus, notices, a fake pulse),
`Paging.test.tsx` (near the end, the highlighted row). Run: `npx jest src/modules/notification --maxWorkers=2`.
