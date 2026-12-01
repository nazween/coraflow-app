# Activities, part 2: import and attendance

Task B-APP-10, parity rows ACT-08 to ACT-12. Part 1 (`../README.md`) owns the module folder, the calendar and the detail; this
folder plugs into it through `../slots.ts` and `../module.ts`. The API is `docs/plans/wave-B.md` section 3.5 and
`docs/coraflow-native/api-v1/activity.md` in the portal repo.

## Screens and routes

| Route | Screen | What it is |
|---|---|---|
| `/m/activity/import` | `screens/ImportScreen` | The eight columns explained, "Get the template" (`downloadAndShare` on `activities/import/template`), "Choose a file" (CSV or Excel up to 20 MB, checked before upload), "Import this file", then "Activities imported." or the list of rows that failed. `activity.manage` only. |
| `/m/activity/[id]/attendance` | `screens/AttendanceScreen` | Who was marked present (name, time, newest first) with the count. `activity.manage`: "Mark someone present" and Remove. |

The route files `src/app/m/activity/import.tsx` and `[id]/attendance.tsx` only render these screens. The website's
`/activities/bulk` page opens the import screen (a `links` entry in `module.ts`).

## Import (ACT-08, ACT-09)

- The file is picked with `pickDocument` (`importFile.ts`), refused on the phone when it is not `.csv`, `.txt`, `.xlsx` or `.xls` or is above
  20 MiB, then sent as the multipart field `file` (`api.uploadImport`). The picker's copy is deleted when another file is chosen, after the
  upload and when the screen goes.
- Each chosen file gets one Idempotency-Key. "Try again" after a lost answer sends the same file with the same key, so the server answers
  the first import again and the rows are imported once. The import route demands the key.
- The rows that pass are saved even when others fail, so the screen says so and asks for a new file with only the failed rows. Whatever the
  answer, the activity lists are marked stale (`afterWriteKeys` of part 1).
- It needs a connection and says so ("Importing needs a connection"); the picker works offline, the upload does not.
- `fetch` has no upload progress event, so the screen shows "Uploading <name>..." and a busy button, not a bar. A bar needs an XHR path in
  `src/lib/api`.

## Attendance (ACT-10 to ACT-12)

- Query key `['activity', 'detail', id, 'attendance']` (`keys.ts`), under the detail key, so a notice about the activity makes it stale. The
  manifest's `onNotice` also names it for the entity `attendance`.
- `AttendeeSearchSheet`: `GET activities/attendee-search?q=` (up to 20 employees, name and e-mail), 300 ms after the last key. The rows are
  employees (`employees.id`, the number `employee_id` takes), not staff accounts, so it does not use `StaffPicker`. Searches are cached in
  memory and never written to the phone. A tap marks the person and the sheet stays open.
- **Marking** (`outbox.ts`, kind `attendance_add`): the person shows at once with a "Sending" mark (a row with the negative id of the employee
  and `pending: true`), the entry is saved in the outbox (its id is the Idempotency-Key) and the queue sends it once, in order. The same
  person twice is one row: a second tap finds the first row and makes no entry. The server's own row replaces the waiting one.
- **Refusals** put the cache back and say why: 409 `not_started` "You can mark people once the activity has started.", 409 `attendance_off`
  "Attendance is not tracked for this activity." (and the screen closes, through `onAttendanceOff`), anything else the server's sentence.
- **Removing** (kind `attendance_remove`): a question first (`confirm`), then the row leaves at once. A refusal brings it back; a 404 (the
  mark is gone already) is what the person wanted. A mark that is still waiting in the outbox is cancelled there, so the server never hears
  of it; once it is on its way it cannot be, and the person is told to wait.
- A read keeps the waiting marks the outbox still holds and hides the marks whose removal is waiting (`mergePending`, `hooks.useAttendance`),
  so a read that lands while the queue is sending never makes somebody vanish for a moment.

## Plugging into part 1

- `register.ts` (imported by `module.ts`) calls `setDetailActions(AttendanceActions)`: the "Attendance" row on the detail of an activity that
  tracks attendance, for everybody who can open it.
- `components/ImportHeaderAction` is the "Import" button for the bar of the Activities screen. **Part 1 has no slot for that bar, so the
  screen has to place it**: in `ActivitiesScreen`, put `<ImportHeaderAction />` before the Add button in the NavBar's `trailing` (it draws
  nothing without `activity.manage`).

## Files

- `api.ts` (calls and outbox entries), `schemas.ts` (zod), `types.ts`, `keys.ts`, `routes.ts`, `importFile.ts`
- `attendanceCache.ts` (optimistic changes in the query cache), `outbox.ts` (requests and handlers), `hooks.ts` (`useAttendance`), `register.ts`
- `screens/`: `ImportScreen`, `AttendanceScreen`; `components/`: `AttendeeSearchSheet`, `FailureList`, `AttendanceActions`, `ImportHeaderAction`
- `testing/fixtures.ts`: made-up employees and marks, and the answers of the attendance and import routes on the fake server

## Not checked here (needs a phone)

- The system file picker offering the right files on iOS and Android, and the share sheet for the template.
- VoiceOver and TalkBack on the search sheet (focus returns to "Mark someone present" when it closes) and on the rows.
- Marking several people with a real weak signal, and the app being killed while marks wait.
