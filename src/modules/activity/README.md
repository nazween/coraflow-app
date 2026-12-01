# Activities (part 1)

The resort's activities (a cleaning day, a movie night, yoga): the calendar month, the list, today, one activity, and for a
manager adding, editing, deleting and moving. Parity rows ACT-01 to ACT-07; the API is `docs/plans/wave-B.md` section 3.5 and
`docs/coraflow-native/api-v1/activity.md` in the portal repo. Part 2 (task B-APP-10: file import and attendance) goes in
`extras/` and adds its own routes, links and outbox kinds to `module.ts`; it plugs into this part through `slots.ts`.

## Screens and routes

| Route | Screen | What it is |
|---|---|---|
| `/m/activity` | `ActivitiesScreen` | Segmented Calendar / List / Today. `?tab=list` and `?tab=today` pick a tab. |
| `/m/activity/[id]` | `ActivityDetailScreen` | Title, when (Maldives time), where, notes, who added it, "Attendance is tracked". Edit, "Move to...", Delete for a manager. |
| `/m/activity/new` | `ActivityFormScreen` | `?date=YYYY-MM-DD` is the day it starts on. |
| `/m/activity/[id]/edit` | `ActivityFormScreen` | The same form, from the activity as the server holds it now. |

The route files in `src/app/m/activity/` only read the route parameters and render these screens.

- **Calendar:** a `MonthGrid` with up to three dots a day, fetched with `GET /activities?from=&to=` for the 42 days of the visible
  grid and cached per month (`['activity','list',{view:'month',month}]`); the chosen day's activities in an `AgendaList` under it;
  "Today" jumps back; a manager gets "Add" in the bar, prefilled with the chosen day.
- **List:** `GET /activities?scope=upcoming` by cursor, with a "Past activities" switch (`scope=past`).
- **Today:** `GET /activities/today`, all-day first, the rest by time. "Nothing is planned for today." when empty. Cached under
  `['activity','list',{view:'today',day}]`, so a phone offline the next morning never shows yesterday's list as today's.

## Moving (ACT-07)

- **Drag:** hold a row for 380 ms (it lifts, light haptic), drag over the grid (the day under the finger gets a dashed ring and a
  selection haptic each time it changes), let go (medium haptic) and the activity moves to that day with the same times.
  `components/DragToDay.tsx` is one `Gesture.Pan().activateAfterLongPress(380)` per row; a copy of the row's title follows the
  finger in the layer `DragGhost` draws over the screen, so nothing clips it on its way up to the grid.
- **"Move to...":** the same action for VoiceOver (an accessibility action on every row of a manager), Switch Control and Reduce
  Motion. Under Reduce Motion the row does not travel at all and a long press opens the sheet. `components/MoveSheet.tsx` has a
  `DateTimeField` ("New start") for a timed activity and a `DateField` ("New first day") for an all-day one. When it closes, a
  screen reader's focus goes back to what opened it (the row, or the detail's "Move to..." button).
- `move.ts` works out the body: an all-day activity keeps its number of days and `end` is the LAST day, inclusive; a timed one keeps
  its time of day and its duration.

## Writes and offline

Create, edit, delete and move go through the outbox (kinds `create`, `update`, `delete`, `move`; `outbox.ts`). The cached
activities change at once (a new one has a temporary negative id, below any temporary id still in the kept cache, and says
"Waiting to send"), the entry's id is the
`Idempotency-Key`, and when the server refuses for good the change is put back and a toast gives the server's sentence. A month that
was read before stays readable offline (the query cache is persisted). The edit form waits for a fresh read once, when it opens;
after that a refetch or a change of connection never resets what was typed. A timed activity that ends at midnight of the next
day gets a warning that a save removes its end.

## Files

- `module.ts`, `keys.ts`, `api.ts`, `schemas.ts` (zod mappers, the form schema, the body of a write), `types.ts`, `hooks.ts`
- `month.ts` (the range of a grid, the days an activity covers, the dots, a day's list), `move.ts`, `format.ts`
- `cache.ts` (optimistic changes in the query cache), `outbox.ts` (requests and handlers), `slots.ts` (`setDetailActions`)
- `components/`: `ActivityRow`, `DayAgenda`, `DragToDay`, `MoveSheet`, `DetailActionsSlot`
- `testing/`: made-up activities, the fake server's routes, and `pinToday()` (Sunday 22 November 2026, or a moment given)

## For part 2

- `setDetailActions(Component)` from `./slots` draws a block on the detail, under the facts and above the manager's buttons. It gets
  `{activity}`; check `activity.track_attendance` and `activity.can.mark_attendance` before drawing anything.
- Query keys for attendance belong under `['activity', 'detail', id, ...]`: a notice about the activity then makes them stale too.
- Add outbox kinds by extending `activityOutbox` in `module.ts`'s `outbox` map, and links by adding to `links`.

## Not checked here (needs a phone)

- The drag on a real screen: the 380 ms lift next to the page's own scroll, and that the grid is in view while a row is dragged.
- VoiceOver and TalkBack: the "Move to..." action, the spoken day buttons, focus after the sheet closes.
- The ghost card's shadow on Android and Liquid Glass bars on iOS 26.
