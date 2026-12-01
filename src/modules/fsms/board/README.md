# Food safety (FSMS): the core screens

Parity rows FSMS-01 to FSMS-10 and FSMS-12 (wave-C.md section 6). Reports, settings and access (FSMS-11 and FSMS-13 to FSMS-17) are the
second task's: it imports `../api.ts`, `../keys.ts` and `../schemas.ts` and never edits them.

The portal side is a gateway over the website's one dispatcher (`FsmsController::api()`): `GET /fsms/bootstrap`,
`GET /fsms/read/{action}`, `POST /fsms/write/{action}`. Answers keep the website's key names and date strings. Every rule (limits, flags,
who may do what) is the server's; the app asks and shows. Reference: `docs/coraflow-native/api-v1/fsms.md` in the portal.

## Routes

| Route | Screen | Notes |
|---|---|---|
| `/m/fsms` | `screens/BoardScreen` | `?outlet=` opens on that outlet when the person works there |
| `/m/fsms/record/[id]` | `screens/RecordScreen` | lines, history, Submit, Verify, Send back, Reopen, Delete entry; a non-number opens nothing |
| `/m/fsms/day-log` | `screens/DayLogScreen` | `?outlet=&date=` |
| `/m/fsms/sheet` | `screens/SheetScreen` | `?outlet=&tile=&month=`: a table that scrolls sideways, the day column fixed |

The entry form is not a route: it is a large sheet (`components/EntryFormSheet`) opened from the board and from the record.

## Field kinds (the form renderer)

`FieldRenderer` draws one field from its definition (`FsmsForms::publicDefs()`, in the bootstrap), never hard-coded per form. The kinds
`FsmsForms` defines (its docblock and all 19 forms), and how each is drawn:

| Kind | Used by | Drawn as |
|---|---|---|
| `number` | temperatures, humidity, ppm, pH | `Field` with the unit in the label, the number pad (symbol pad on iOS, signed pad on Android: a freezer's -18 needs the minus), only digits, one decimal point or comma, a leading minus; the server's range -60 to 1000 is checked at once |
| `time` | the check time, start and end times | `TimeField` (the time wheel, a minute at a time, with Now); `now: true` starts it at the resort's clock as the form opens on today (the phone's clock in Maldives time, as the website's `nowHHMM`; never the board answer's `now`, which is the moment the board was last read), at the check's time on a past day |
| `date` | expiry and defrosted dates | `DateField`; cleared when the field is not required |
| `select` | cook or reheat, food category, method, buffer | rows with a check on the chosen one (option words can be long); the options are the definition's value to label map |
| `staff` | personal hygiene (team member) | rows of `board.staff`; a check with a team member (`slot.member`) starts with that person chosen |
| `bool` | ticks of cleaning, hygiene and servicing | a 56 pt tick row |
| `checklist` | the cleaning checklist's areas | tick rows of `board.checklist`; ticks keep the order they were made in (the server compares with the saved order) |
| `text` | product, food, engineer, thermometer number | one line, up to 300 characters |
| anything else | a kind added later | drawn as `text`, so the form can still be filled in |

Also read from a definition: `required` (empty blocks Save; a tick and a checklist may be empty), `fill: "later"` ("Can be filled in
later": an edit that only fills it needs no reason), `when: has_display | no_display` (a dishwasher's fields by the tile's `has_display`),
`help` (the hint under the field), `unit`, `options`, `now`.

## The entry form

- **Live check.** 400 ms after the last change the values go to the `evaluate` read (nested input as `input`, base64url JSON). The answer
  is the flag, the explaining lines and a `blocking` sentence. A blocking sentence is a danger banner in the form and keeps Save off. A
  deviation asks for a corrective action (4 characters; quick answers as chips). An answer about earlier values is dropped, and a Save
  never rests on a verdict about values that are no longer on screen (`useEvaluate`).
- **Reason rule.** Changing a value that was already recorded needs a reason of 3 characters; the form asks for it (a panel inside the same
  sheet: a second sheet would close the form) and sends it with the line. Filling a field that was empty and changing only the corrective
  action need none. The comparison is the server's (`entryForm.checkEdit`): both sides are made the way the server stores a value.
- **Save** goes through the outbox, kind `entry.save` (POST `/fsms/write/save_entry`). The sheet closes once the line is safe on the phone;
  the tile says "Waiting to send" until it is sent. The record shows the same line under Lines (what it holds, and where it stands) until
  the server has it, and its connection banner counts it. A 422 or 403 shows the server's sentence on the tile and under the record's
  lines, the entry stays, and "Fix and send again" reopens the form with the values that were sent. Offline there is no verdict: the form
  says so and Save still works (the server checks the line when it is sent).
- **A refused line thrown away.** Dismiss asks first ("Throw this line away?"): what was typed is lost for good. A refused line that is
  on no tile on screen (saved for a day that has passed, or for equipment that is no longer there) is said in a banner above the tiles,
  with a way to the day it was saved for; when that day is the one on screen and still no tile holds it, the banner offers to throw it away.
- **The sentence of a refused line** is kept in memory and in the store (`fsms.refusal.<entry id>`, the person's own), so a tile still says it
  after a restart (the outbox itself keeps only the status and the code of a refusal). It goes with the line, and a sign-out forgets it.
- **Read only.** A person without `fsms.enter`, without the form in `me.forms`, or on a tile that says `can_enter: false`, sees the form
  without Save (and the board offers the record instead).

## Statuses (icon + word, the server's own)

Tile state or check: `ok` Done, `warning` Outside target, `deviation` Deviation, `due` Due now, `overdue` Overdue, `missed` Missed,
`upcoming` Later, `none` Nothing yet. A line's flag: `ok` In limit, `warning` Outside target, `deviation` Deviation. Record: `open` Open,
`submitted` Waiting for verification, `verified` Verified, `rejected` Sent back (a tile shows the record's status when it is locked or sent
back). A status the app does not know is shown with its own word.

## Files

- `components/` TileGrid (TileCard, two columns), EntryFormSheet, FieldRenderer (ChoiceList), ReasonSheet (ReasonPanel), Checklist,
  EntryLine, QueuedLine (the row of a line still on the phone, in the record), DayStepper, OutletPicker, StateFrame.
- `hooks.ts` queries (`useLiveQuery` for the board, record, day log and sheet: read again on focus; notices come through the module's
  `onNotice`), the remembered outlet (`kv`, per person), `useEvaluate`, route helpers.
- `entryForm.ts`, `format.ts`, `status.ts`, `dates.ts`: pure logic, unit tested.
- `testing/` the stand-in portal, the made-up data of the tests (no real people, IDs or numbers), and a clock a test can set.
- `../outbox.ts` the outbox side: the handler of `entry.save`, which outbox entries are lines of this module and of which tile
  (`queuedLines`, `linesOfTile`), the sentences of refused lines, and the question asked before one is thrown away (`dismissRefused`).

## Decisions and deviations

- The task text names `evaluate {type, values}` and `record {type + unit + service + date}`; the dispatcher's real inputs are
  `evaluate {form, outlet_id, unit_id, date, record_id, data}` and `record {record_id}`. The app follows the dispatcher.
- A sheet scrolls its content, so the `FloatingActionBar` cannot float over a form inside one: it is placed in the flow at the end of the
  form (Cancel and Save, the same component).
- "Today" for the day stepper is the Maldives date of the phone (`todayYmd`); the board's own `today` decides whether a past-day note shows.
- Delete entry, Send back and Reopen ask with `confirm()` first, then for the reason (the server wants one for each).
- The record needs its outlet and tile to offer Add or Change: it finds the outlet by the record's outlet name in the bootstrap and the tile on
  the board of that outlet and day. A record opened without them (a push or a link before the board loaded) still shows, submits, verifies.
  For the same reason it shows the lines still on the phone only when that tile is found (`linesOfTile`: the same outlet, form, unit,
  service and period as the tile).
- The time a new line opens at is the phone's clock in Maldives time, read each time the form opens, as the website reads the browser's
  (`nowHHMM`). It is not the board answer's `now`: the board has no timer, so on a board left open that time is minutes or hours old, and
  a line saved with it gets a wrong check time and a false "entered late" (the server flags a stated time more than 30 minutes before
  the save).
- A line that is being changed sends the corrective action it was recorded with, as the website does. The server stores what is sent and
  stores nothing when nothing is sent, so a deviation changed to an in-limit reading would otherwise lose the action it was recorded with.
  A new line sends one only for a deviation, or offline (where there is no verdict) when something was typed.
- The reason for changing a recorded value is kept by the form, not by the box that asks for it: going back to the form and returning
  keeps what was written.
- The day column of the month sheet has a least width and grows with its content (the status caption under a day, at larger text
  sizes); the scrolling columns take what is left.
- The month sheet shows what the website's paper sheet shows: the corrective action under a line that has one, and a last column,
  "Verified by". Every cell is one screen-reader element whose label starts with the spoken day and its column ("Sunday, 1 November
  2026, 1st check: In limit, ..."), because the fixed day pane is read before the scrolling cells.
- The day log and the month sheet need the bootstrap for their outlet: when it fails with nothing cached they show its error (Try
  again loads the bootstrap) or, for a 403, the forbidden state. Pull to refresh loads the bootstrap again, and the log or sheet only
  once an outlet is known.
- A reason typed for delete, send back or reopen stays in its sheet when the phone is offline at send ("Needs a connection").
- The outbox forgets a refused entry after seven days on its own. A sentence kept in the store for such an entry stays there until the
  person signs out: one short line of text, and nothing is shown for it.
- `onNotice` also marks `report` stale on a record notice and `access` stale on a settings notice, so the second task's screens refresh without
  editing `keys.ts`. No notice moves Home or the Inbox (no number of either is made from food safety).
- No icon for a thermometer, a flame or a snowflake exists in the design system: the nearest ones are used (shield, sun, asterisk, bottle).
