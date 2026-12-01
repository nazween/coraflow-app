# National League editor (`league/admin`)

The editor screens of the National League: results, teams and logos, the trophy photo, the order of the tie-breakers, tied
teams, the reseed of the knockout, and the change log with Revert. Wave D, task D-APP-07; parity rows NL-05 to NL-13 of
`docs/plans/wave-D.md` section 5.5. The viewer (rows NL-01 to NL-04) is the parent folder, task D-APP-06.

Only the few accounts on the league's allowlist may write. The server decides: the state carries `can_edit`, and every write by
anyone else is a 403. The app only hides what the person may not do.

```
src/modules/league/admin/      this folder
src/app/m/league/admin/        index, matches, teams, settings, log (thin route files; the stack layout is D-APP-06's)
```

## Routes and screens

| Route | Screen | What it does |
|---|---|---|
| `/m/league/admin` | `screens/MenuScreen.tsx` | the league's name and progress, and four rows: Matches, Teams and trophy, Tie-breaks and reseed, Change log |
| `/m/league/admin/matches` | `screens/MatchesScreen.tsx` | every match by day (knockout last); a row opens the match editor |
| `/m/league/admin/teams` | `screens/TeamsScreen.tsx` | the six teams (a row opens the team editor) and the trophy photo |
| `/m/league/admin/settings` | `screens/SettingsScreen.tsx` | tie-breaker order, "Resolve a tie", "Reseed the knockout" |
| `/m/league/admin/log` | `screens/LogScreen.tsx` | the newest changes, with Revert |

Each screen is an `AdminFrame` (`components/AdminFrame.tsx`): the state of the league through `useLeagueState()` of the viewer,
and these states around the content: **no access** (`state.can_edit` is false, or the read answered 403: no control and no other
request), skeleton, error with "Try again", offline with nothing saved (in words, not an endless skeleton), the saved state with an
offline note, and a failed refresh with a note. Pull to refresh reads the league again.

## Writes

| Row | Call (`api.ts`) | Where |
|---|---|---|
| NL-05 | `PATCH /league/matches/{id}` `{status, home_score, away_score, extra_time, home_penalties, away_penalties, kickoff_at, venue, version, confirm_overwrite?, override_reason?}` | `components/MatchEditor.tsx` |
| NL-06 | `PATCH /league/teams/{id}` `{name, country_code}` | `components/TeamSheet.tsx` |
| NL-07 | `POST` and `DELETE /league/teams/{id}/logo` (multipart `image`, 4 MB) | `TeamSheet`, `usePictureFlow` |
| NL-08 | `POST` and `DELETE /league/trophy` (multipart `image`, 8 MB) | `screens/TeamsScreen.tsx` |
| NL-09 | `PATCH /league/settings` `{tiebreak_order[], override_reason?}` | `components/TieBreakSection.tsx` |
| NL-10 | `POST /league/ties` `{order[], override_reason?}` | `components/TiesSection.tsx` |
| NL-11 | `POST /league/reseed` `{confirm: true, reason}` | `components/ReseedSection.tsx` |
| NL-12 | `GET /league/audit` (newest 300) | `screens/LogScreen.tsx` |
| NL-13 | `POST /league/audit/{id}/revert` `{override_reason?}` | `LogScreen`, `useOverrideFlow` |

Rules every write follows:

- **A connection is needed, and nothing is queued.** The version check needs the server's answer, so there is no outbox kind. A
  control is greyed while offline and a press asks `requireOnline` (a toast "needs a connection" otherwise). One request at a
  time per control (`useSingleFlight`).
- **The answer's state replaces the cache.** Every write answers `{changed, message, log_id?, state}`. `applyWriteAnswer` puts
  `state` in `['league', 'state']` with `setQueryData`, so the viewer and every editor screen follow at once and the league is not
  read a second time. The change log's query is marked stale (and read again if the Log screen is on screen). A toast says what
  was done: the server's own sentence, or "No changes to save." for `changed: false`.
- **A new Idempotency-Key on every call** (the client makes it), so the repeat after a confirm is a new request.
- **A failure is a sentence.** 422: the server's messages next to the fields (kick-off, venue, country ...); no connection:
  "Couldn't save. Check your connection."; 403: "Only the approved league editors can change the league." and the league is read
  again, which turns the screen into the "no access" state.

## Conflicts (`conflict.ts`)

`handleLeagueConflict(error, {onStale, onConfirmOverwrite, onOverrideRequired, onMessage})` is the one place that reads a 409 of
the league. It resolves `true` when the error was a league conflict and its handler is done, `false` (and calls nothing) for any
other error. A kind with no handler falls back to `onMessage`.

| `error.code` / `reason` | Kind | What the screens do |
|---|---|---|
| `stale` | `onStale` | the match sheet says "Someone else changed this match", reads the league again and shows the fresh values; the next save carries the new version |
| `confirm_overwrite` | `onConfirmOverwrite` | `confirm()` "Replace the confirmed result?"; a yes sends the same values with `confirm_overwrite: true` |
| `override_required` | `onOverrideRequired` | a reason sheet (5 to 500 characters); the same request is sent again with `override_reason` |
| `teams_locked`, `not_ready`, `already_reverted`, `not_revertible`, anything new | `onMessage` | the server's sentence: a toast, except `not_ready`, which is a note on the Reseed section; `already_reverted` and `not_revertible` also read the log again |

`useOverrideFlow` (settings, ties, revert) and `MatchEditor` both use it, so the reasons are treated the same way everywhere.

## The match editor

A large sheet. A Segmented control picks the status (a knockout match cannot be cancelled, so that segment is not offered); Steppers
(0 to 99) enter the scores for a live or finished match; the Switch "Went to extra time" exists for a knockout match with a score;
the **penalty counters appear only when extra time is on in a knockout match**. The kick-off is two masked fields, `DD-MM-YYYY` and
`HH:MM` (the UI kit has no date picker), sent as the portal writes it, `YYYY-MM-DDTHH:mm`, Maldives time, no offset. Two empty
fields clear the kick-off. `match.ts` holds the rules and the body of the request (`matchPatch`).

The form lives in the owner (`MatchEditor`), not inside the sheet, because only one sheet is open at a time: when a reason is
needed the form sheet steps aside for the reason sheet, and Cancel on it returns to the form with everything still typed.

## Pictures

`upload.ts`: `pickImage` shrinks the photo on the phone (longest edge 1600, JPEG) and refuses one above the limit with the sentence
"That picture is larger than 4 MB. Choose a smaller one." (8 MB for the trophy). The limit is also said before the person chooses
("JPG, PNG or WebP, up to 4 MB."). The picked copy is deleted afterwards.

## Decisions and deviations

- **Up and Down are text buttons**, not arrows: the icon set has no up or down arrow, and a drag cannot be done with a screen reader.
  Each says what it moves ("Move Goal difference up"); the first cannot go up and the last cannot go down.
- **Reseed asks twice**: a destructive `confirm()` that says what is lost, then a reason sheet (5 to 500 characters) with a red
  button. The Reseed button is always enabled; a line says when the league is probably not ready, and the server's 409 `not_ready` is
  the verdict.
- **Teams and the trophy share one screen** (`/m/league/admin/teams`). Names, countries and logos stop being editable when the picks
  are locked; the trophy does not.
- **The change log is not written to disk** (`persist: false` on its query): it names the editors.
- **A stale answer carries no state**, so the sheet reads the league again (`useReloadLeague`) instead of waiting for a notice.
- **"Revert"** is the word on the button (the website says "Undo"); the confirm before it says what goes back to what.
- **The log shows 40 entries** and "Show older changes" adds 40 more (the server sends up to 300).

## Tests (`__tests__/`)

Pure logic: `match`, `team`, `order`, `format`, `schemas`, `api`, `conflict` (one case per reason). Flows through the harness with
`testing/fakeLeague.ts`, a fake league that keeps the rules of the real one (version check, confirmed result, override after the
knockout began, locked picks, not ready, revert answers): `MatchesScreen.flow`, `TeamsScreen.flow` (the upload size message is
there), `SettingsScreen.flow` (tie-break reordering), `LogScreen.flow` (revert gating), `Access.flow` (the "no access" state on every
route, and the menu), and `routes` (through the real app). Flow tests run the league manifest with `persist: false`.

## Not checked on a device yet

The photo library picker and the upload of a real photo; the look of the five-segment status control at the largest text size; the
keyboard over the match sheet on Android; VoiceOver and TalkBack order inside the sheets and the focus returning to the row.
