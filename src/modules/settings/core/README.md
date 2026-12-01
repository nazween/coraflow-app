# Settings, core tabs (D-APP-10)

The Admin's company settings, part one: the top list and the tabs that are plain forms and switches. Notifications and Email
authentication are D-APP-11 (`../notifications/`, `../email/`), Permissions is D-APP-12 (`../permissions/`). This folder links to
their routes by string and does not import from them; they do not import from here.

Plan: `docs/plans/wave-D.md` section 5.8 (rows SET-01, SET-02, SET-20 to SET-25). Mockup: `design/mockups/a-lagoon-glass`,
phone 10, `ADDITIONS.md` section 4. Server reference: `docs/coraflow-native/api-v1/admin_settings.md` in the portal repo.

## Routes (thin files in `src/app/m/settings/`)

| Route | Screen | Needs |
|---|---|---|
| `/m/settings` | `SettingsHomeScreen`: four groups, live sub-lines | `settings.access` |
| `/m/settings/general` | `GeneralScreen`: Departments, My password | `settings.access` |
| `/m/settings/calendar` | `CalendarScreen`: five switches, Reset to defaults | `settings.access` |
| `/m/settings/security` | `SecurityScreen`: nine settings, Save in the bar | `settings.access` |
| `/m/settings/gate-pass` | `GatePassScreen`: two approver lists, Add approver sheet | `settings.access` |
| `/m/settings/branding` | `BrandingScreen`: ten settings, Save in the bar | `settings.access` |
| `/m/settings/mobile-menu` | `MobileMenuScreen`: 31 switches in three sections | `settings.access` |
| `/m/settings/scraper` | `ScraperScreen`: four source cards, last run, link to the website | `settings.access` |

`module.ts` (one level up): id `settings`, tile for `settings.menu` (role Admin), group `admin`. `onNotice` answers
`[['settings'], ['feed_settings']]`, so one `settings` notice refreshes every mounted query of both modules. Links:
`/company/settings/page`, `/admin/notification-settings`, `/admin/permission-management`.

## Files

| File | What it holds |
|---|---|
| `keys.ts` | every query key starts with `settings`; `['settings','whatsapp']` is shared with the Notifications screen |
| `schemas.ts` | zod shapes of every answer, the ranges of the two forms, the body builders (all five / all nine / all ten) |
| `api.ts` | the calls; every answer is parsed; writes get a new Idempotency-Key from the client |
| `hooks.ts` | the queries, the save queue, `useSaveStatus` (one tick for many switches), `useSaveGuard`, cache helpers |
| `subtitles.ts`, `whatsapp.ts` | the sub-lines of the top list and the WhatsApp capsule, as pure functions |
| `formErrors.ts` | puts a 422's `fields` under the inputs they name |
| `components/` | `SettingsRow`, `SwitchRow` (save on flip, or a form field), `SavedTick`, `NumberRow`, `NumberFormField`, `ApproverPicker`, `Frame` (access gate, offline note, query states) |
| `screens/` | the eight screens |
| `testing/` | `fakeSettings.ts` (a stateful portal) and `render.tsx` (`renderSettingsScreen`), for tests only |

## Decisions and rules this code keeps

- **Switches that save on flip** (Calendar, Mobile menu, Scraper switches): the switch moves at once, a spinner shows while the
  request is out, then "Saved". A failed save springs back with `haptic('error')` and the toast "Couldn't save. Check your
  connection." Calendar sends all five values every time, built from the newest cached block through a save queue; Mobile menu
  and Scraper send only the key that changed.
- **Mobile menu** updates the count line and the top list's sub-line before the server answers, and puts both back on failure.
  A server answer is written only when no other flip is waiting, so rows never jump back.
- **Forms** (Security, Branding, the Scraper's text fields): react-hook-form with zod. Numbers are text while they are typed and
  numbers on save. The server's ranges are enforced before anything is sent; a 422 is put under its field. The form follows the
  server until the person has typed something (`values` plus `keepDirtyValues`), so a change made elsewhere does not wipe the edit.
  A `reset()` after a save says `keepDirtyValues: false`, because `reset()` merges `resetOptions`.
- **Secrets** (decision D12): no answer holds one. The Google API key box is empty, says "Saved · type to replace", and an empty
  box sends nothing for the key. Branding has no Google Reviews token and no logo (D13, D18); the recipients field is required
  and the app never writes a name of its own.
- **No run button** (D19): the Scraper screen shows the last run and a link, "Run on the website", that opens the server's
  `run_url` in the system browser (only when it is a web address).
- **WhatsApp capsule** on the Notifications row: `GET /admin/notification-settings/whatsapp` without `fresh=1` (the server's
  30-second cache), `staleTime` 30 s, no refetch interval, no retries, never on disk. "Not checked" before the answer, "Gateway
  offline" when the request fails; it never holds up the list.
- **Offline**: every pushed screen shows "Offline · settings can't be changed"; every control is grey; values stay readable.
- **Capabilities**: every screen is mounted only with `settings.access`. Email authentication needs `settings.email_auth`, Guest ID
  devices `guest_id_devices.access`, the two logs `activity_log.access`. Without a key the row is not drawn.
- **Persistence**: the module is persisted like any list, except the approver lists and their search (names and staff IDs) and
  the WhatsApp state, which stay in memory (`meta.persist: false`).
- **Departments** and **My password** (General) are not gated by a capability of their own: the target screen shows its own
  "You don't have access" when the server refuses. My password is hidden when no module maps `/change/password`.

## Tests

`npx jest src/modules/settings/core --maxWorkers=2`. Pure tests: `schemas`, `subtitles`, `api`, `module`, `layout`,
`components`. One flow test per screen against `fakeSettings` through `renderSettingsScreen`; `route.test.tsx` goes through the
real route files and the Apps tab.
