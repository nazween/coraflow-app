# Activity log (`activity_log`)

Parity rows LOG-01 to LOG-03. Read only, for Admins. Wave D plan section 5.10; API reference
`api-v1/activity_log.md` in the portal repo.

| Route | Screen | Needs | What it shows |
|---|---|---|---|
| `/m/activity_log` | `LogsHomeScreen` | `activity_log.access` | The two logs, one row each. |
| `/m/activity_log/users` | `UserLogScreen` | `activity_log.access` | Who was updated or deleted: search, infinite list, newest first, a Pill for Update or Delete. |
| `/m/activity_log/signins` | `SigninLogScreen` | `activity_log.access` | Sign-ins and sign-outs: search by name or staff ID, infinite list, newest first. |
| `/m/activity_log/trail/<type>/<id>` | `TrailScreen` | `activity_log.trail` | The timeline of one `trip`, `event` or `attendance_sheet`. |

## How it is wired

- **No launcher tile.** `activity_log.menu` is a key the server never grants. The screens are opened by route: from
  Settings, or by the website links `/activity/log` (to `users`) and `/activity/login/logout` (to `signins`).
- **The trail is reached by route only** (decision D22). Waves B and C show the trail inside their own trip, event and
  sheet screens today and do not link here. A screen that wants to link to it does
  `router.push('/m/activity_log/trail/trip/12')`; nothing else is needed.
- **Who may see what.** `activity_log.access` is the Admin and Super Admin roles; `activity_log.trail` is the exact role
  Admin, so a Super Admin reads the logs but gets the "no access" card on a trail. The server checks the permission before
  it looks at the subject, and the screen does the same, so a refused person never learns whether a trail exists.
- **Private data.** The logs hold names, email addresses and phone numbers. The manifest has `persist: false`, every query
  passes `persist: false`, and every screen calls `useBlockScreenCapture()` (a key of its own for each mounted screen, so
  that closing one screen never re-allows capture while another is still shown).
- **No writes, no outbox, no notices, no push.** `onNotice` returns nothing. A new row shows after pull to refresh or when
  the screen is opened again.

## Files

- `api.ts` three GETs; `schemas.ts` the zod mappers; `keys.ts` the query keys; `trail.ts` subjects, id check and the order of
  the entries; `hooks.ts` debounce, navigation and the screenshot block.
- `components/LogScreen.tsx` is the frame both logs share (search, `FlashList`, paging, every state). `LogRow.tsx` and
  `TrailRow.tsx` draw one row.
- `testing/fixtures.ts` made-up rows and `installActivityLogRoutes(server, ...)` for the fake server (tests only).

## Rules worth knowing

- **Dates.** The two logs send the website's own text (for example `Mon, Nov 23, 2026 9:15 AM`), in no fixed order and
  without an offset. The app shows it as it comes and never parses or sorts by it; the order is the server's (newest id
  first). The trail sends `at_label` (shown) and `at` (ISO 8601, or null). `at` is used only to put the entries newest
  first; a line with no usable `at` keeps its own place.
- **Search.** `q` is trimmed, cut at 100 characters (the server answers 422 above that) and sent 300 ms after the last key.
  The rows already on screen stay until the answer arrives.
- **Cursors.** The next page is whatever `meta.next_cursor` says. The app never builds one.
- **Trail size.** The server sends at most 300 entries, newest first. A full list says "Showing the latest 300 entries."
