# feed_settings

Feed and review settings for Admins (parity rows FSET-01 to FSET-12, wave-D.md section 5.6). Opened from Settings > Feed by
route: `/m/feed_settings`. The module has no launcher tile: `menuCap` is `feed_settings.menu`, which the server never grants.
Every screen needs `feed_settings.access` (role `Admin` or `Super Admin` on the server); without it nothing is mounted and no
request is made.

## Routes (`src/app/m/feed_settings/`)

| Route | Screen | What it does |
|---|---|---|
| `/m/feed_settings` | `FeedSettingsScreen` | Four groups: REVIEW SOURCES (TripAdvisor, Plyx, Booking.com, Google Places open a screen; Agoda and HolidayCheck are switches), FEED (Review cards, Reactions, Sync interval stepper), MEDIA (Instagram, imgbb), IMPORT (Google Reviews scraper). Every row shows its state as capsules with an icon and a word: On/Off, Key saved/No key |
| `/m/feed_settings/<source>` | `SourceScreen` | One screen driven by `sources.ts`: `tripadvisor`, `plyx`, `booking`, `google-places`, `imgbb`. Enabled switch, secure key field, plain fields, "Test connection", and Save in the NavBar (a key and its id belong together). `cards` opens `CardsScreen`; any other name is "not found" |
| `/m/feed_settings/reactions` | `ReactionsScreen` | A master switch and six more; every flip saves all seven booleans |
| `/m/feed_settings/instagram` | `InstagramScreen` | Token state, expiry, last update, last sync, stats ("Couldn't load" when that request failed; pull down refreshes both); paste a new token; "Test token" |
| `/m/feed_settings/google-reviews` | `GoogleReviewsScreen` | Enabled switch; "New import token" asks first, then shows the token once |

## Rules the code keeps

- **No stored secret on screen (D12).** The server sends `*_configured` booleans. A key field is a secure `Field` that is
  empty on every open; its placeholder is "Saved · type to replace" when a key is stored. Saving with it empty sends no
  `api_key` (the server keeps the stored one). The schemas have no field that could carry a secret, so even a careless
  answer cannot reach a screen (`__tests__/secrets.test.tsx`).
- **All switches of a set, every time.** `reactionsBody`, `cardsBody` and `externalBody` take the whole stored block and the
  one change, so a body can never be partial (the server answers 422 to a partial body). Saves run one at a time
  (`useSaveQueue(part)`), each building its body from the newest cached block, so two quick flips both stay. The queue of a
  part is shared by every screen (it is kept per query client, not per component), so the scraped Booking.com switch on its
  own screen waits for an Agoda or HolidayCheck save started on the overview.
- **Switch rows save as they are flipped** (`AutoSaveSwitchRow`): spinner, then "Saved"; on failure the switch springs back,
  `haptic('error')`, toast "Couldn't save. Check your connection." The fields of a source save together with Save.
- **Maldives ranking and total** are sent as `null` when emptied (the server clears them only for an explicit null).
- **Sync interval**: a Stepper from 5 minutes, in steps of 5, saved a moment after the last tap (or when the screen is left).
- **The import token** lives in `GoogleReviewsScreen`'s state while `TokenOnceSheet` shows it, and nowhere else: not in the
  query cache, not in a log, not kept by the sheet. Closing the sheet drops it. The idempotent replay answers `data: null`; the
  screen says the token was already shown and shows no sheet.
- **Never persisted.** The three queries (`['feed_settings','block']`, `['feed_settings','instagram','stats']`,
  `['feed_settings','google_reviews']`) set `meta.persist: false`.
- **Offline.** Admin writes call the API directly; every control is disabled while the phone is offline and the screen shows
  "Offline · settings can't be changed". Nothing here uses the outbox.
- **Nothing is logged.** There is no `console` call in the module, and no request body is kept.

## Files

`module.ts` (manifest) · `keys.ts` · `schemas.ts` (zod schemas and the request body builders) · `sources.ts` (per-source
config, form rules, body builder) · `api.ts` · `hooks.ts` (queries, cache patching, save queue, failure sentences) ·
`instagram.ts` (expiry maths) · `copy.ts` (the one place text goes to the phone's clipboard path) · `formErrors.ts` (422 onto
inputs) · `components/` · `screens/` · `testing/` (a stateful fake of the endpoints, tests only) · `__tests__/`.

## Notes for whoever changes it

- **Copy.** `expo-clipboard` is not installed, so "Copy" opens the system share sheet (it has a Copy action on both platforms)
  and the token text is also selectable. When the package is added, change only `copy.ts`.
- **"Review cards".** The row and screen use the name the plan gives them. The two switches are the activity cards ("Show
  activity cards in the feed" and "in Quick Actions"), as the website's "Card Visibility Settings".
- **Booking.com.** The list row is the API source (key and hotel ID). The scraped Booking.com switch (one of the three of
  FSET-06) is on that screen, under SCRAPED REVIEWS; Agoda and HolidayCheck are switches on the overview. All three always go
  in one body.
- **Test connection checks the saved key**, not what is typed: save first.

## Checked on a phone? Not yet

Layout with the largest text size (capsules wrap under the words; the Stepper row), VoiceOver and TalkBack reading order of the
rows and the announcement of a test result, the share sheet's Copy action for the token on iOS and Android, and the keyboard
over the key field on Android.
