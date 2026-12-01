# National League (`league`)

The staff football league on one screen: the table, the fixtures, the results and the knockout, with flags, the trophy and a
shareable poster. Wave D, tasks D-APP-06 (this viewer) and D-APP-07 (the editor screens, in `admin/`). Parity rows NL-01 to
NL-04; NL-05 to NL-13 belong to D-APP-07.

```
src/modules/league/            this folder (everything except admin/)
src/app/m/league/              _layout.tsx, index.tsx, poster/[type].tsx (thin route files; admin/ is D-APP-07's)
```

## One read feeds everything

`GET /league?since=<revision>` answers `{unchanged: true, revision}` or the whole state (`schemas.ts`). The state is one query,
`['league', 'state']`, read through `useLeagueState()` (`hooks.ts`).

- The first read sends no `since`. Every later read sends the revision of the state already in the cache.
- `{unchanged: true}` keeps the cached object itself (`fetchLeagueState` in `api.ts`), so nothing on screen is redrawn. If the
  answer says "unchanged" about a revision the phone does not hold, the state is asked for again once, without `since`.
- There is **no timer**. A read happens when a screen mounts after the data went stale (30 s), on pull to refresh, on
  reconnect, and when a `league` change notice arrives while a screen is mounted: `module.ts` `onNotice` returns
  `[['league', 'state']]`, and only mounted queries refetch, so a phone with the screen closed does nothing.
- The league is public data, so the query is saved to disk like any other module's (`persist` is not turned off).
- The schemas are loose (`z.looseObject`): the state comes from a server service, a missing key gets a default, an unknown key
  is kept. Only `revision` and `tournament` are required.

## The screens

| Route | Screen | What it shows |
|---|---|---|
| `/m/league` | `screens/LeagueScreen.tsx` | header card (tournament, stage pill, progress, leader or champion, trophy), the Segmented control Table / Fixtures / Results / Knockout, the "Manage league" row when `state.can_edit` |
| `/m/league/poster/<fixtures\|knockout>` | `screens/PosterScreen.tsx` | a scaled preview of the poster and a Share button |

Tabs (`components/Tabs.tsx`): **Table** keeps the team column fixed and scrolls the numbers sideways (`StandingsTable`);
**Fixtures** are the matches not finished (and knockout matches whose teams are known), **Results** the finished ones, both
grouped by day (`state.ts` `groupByDay`); **Knockout** has a card per knockout match and the three qualification places.

Every state of a list screen exists: skeleton, error with "Try again", offline with nothing saved, the saved state with the
offline banner, a failed refresh (banner, saved table kept), empty league, and the no access card.

## Flags, logos, the trophy

- A flag is a v1 URL. `FlagHeadersProvider` resolves `authHeaders()` (from `@/lib/api`) **once per screen**, and `TeamBadge` loads
  the flag with expo-image as `source={{uri, headers}}`. Until the headers are known it shows the team code.
- The bearer goes only to the portal's own origin (`components/portalUrl.ts`); a flag on another host loads with no header.
- A logo (`logo_url`) and the trophy (`trophy_url`) are public files: `{uri}` and no header.
- A missing image, or one that fails to load, falls back to the team code in a circle (the trophy icon for the trophy).
- A sheet is drawn by the SheetHost at the app root, so the provider's context does not reach into it: pass `headers` to
  `TeamBadge` there.

## The poster (NL-02, decision D11)

There is no poster endpoint. `posterModel.ts` builds what to draw from the state; `components/Poster.tsx` draws it as an
ordinary view **1080 points wide** (always the light colours: it is an illustration, not a screen). `PosterScreen` draws it
twice: off screen at 1080 for the capture, and scaled down as the preview.

1. `imageKeys` lists every picture the poster loads (one per flag place, plus the trophy). The Share button stays off until
   each has loaded or failed (a failure shows the team code), or 10 s have passed (`IMAGE_WAIT_MS`).
2. `posterShare.ts`: `makeImageFromView(ref)` (Skia) -> drawn down to 1080 px wide on a Skia surface -> `encodeToBase64(PNG)`
   -> a file in `<cache>/league-posters/` -> `expo-sharing`. On iOS the file is deleted when the sheet closes; on Android the
   next poster clears the folder.
3. The snapshot is 1080 points times the phone's pixel ratio wide (3240 px on a 3x phone); the shared PNG is 1080 px wide.
4. The poster is wrapped in a light `ThemeProvider`, so the team badges and the trophy icon inside it draw light on every phone.
5. **Known Android risk (check before any Android release).** Skia's Android snapshot draws each view on a software canvas,
   and expo-image (Glide) may decode flags and the trophy as hardware bitmaps, which a software canvas refuses ("Software
   rendering doesn't support hardware bitmaps"). Run the share on an Android 9+ phone with flags loaded. If it throws, draw
   the pictures of the capture copy only with React Native's own `Image` (`source={{uri, headers}}`, software bitmaps), or
   compose the poster on a Skia canvas. iOS and the TestFlight build are not affected.

## What D-APP-07 reuses (`shared.ts`)

`useLeagueState`, `TeamBadge`, `FlagHeadersProvider` / `useFlagHeaders`, `TrophyImage`, `StatusPill`, the keys, the parsers and
types (`LeagueState`, `LeagueMatch`, `LeagueTeam`, `StandingRow`), and the pure helpers of `state.ts`. A write answers with the new
state: put it in `['league', 'state']` with `setQueryData` so the viewer follows. The state already carries `countries`,
`raw_ties`, `tiebreak_order`, the team lock and each match's `version` for the editor.

## Decisions and deviations

- **One semifinal.** The plan says "two semi-final Cards and a final Card"; the state holds one semifinal (2nd v 3rd) and one
  final (1st v the semifinal winner), as the website does. The Knockout tab draws a card for every semifinal the state holds,
  so it shows one today, then the Grand Final card, then the qualification places.
- **Points first.** The scrolling numbers run Pts, P, W, D, L, GF, GA, GD, then the last five results. The usual order puts
  Pts last, which is off screen on a phone until the table is scrolled.
- **Statuses.** Scheduled, Live, Full time, Postponed and Cancelled, each an icon and a word (`STATUS_LOOK`).
- **Places are coloured only once a match has been played** (before that the order is the alphabet), with a legend in words.
- **No separate champion card.** The champion shows in the header card, with the trophy.
- The Share buttons are on the Fixtures and Knockout tabs; the poster is also reachable by route.

## Tests (`__tests__/`)

`schemas`, `api` (the cached-state rule), `state` (every wording rule), `posterModel`, `posterShare` (the Skia call is replaced),
`components` (TeamBadge, FlagHeadersProvider, TrophyImage), `LeagueScreen.flow`, `PosterScreen.flow`, `module` (manifest, the
old links through `resolveLink`, route files) and `routes` (through the real app). Flow tests run with `persist: false` on the
manifest, because the app's saved cache would otherwise carry one test's state into the next. `testing/fixtures.ts` builds a
made-up tournament (Team A to Team F) and `installLeagueRoutes` answers `GET /league` with `since` like the portal.

## Not checked on a device yet

The off-screen capture (`makeImageFromView` on a view that is off the screen) on iOS and Android, the shared PNG in a real share
sheet, the flags with the real bearer, and the look of the table at the largest text size.
