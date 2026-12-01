# Trips, part 2 (task B-APP-06)

Managing trips and the gate's work (parity rows TRIP-06 to TRIP-16): the manager's list and history, creating, editing and
deleting a trip, the people and guests on it (with a people file), the trip desk, the roll call and the departed and returned
marks. Part 1 (`../`, task B-APP-05) owns the module folder, the hub, the detail and `slots.ts`; this folder plugs into it.

## Routes

| Route | Screen | What it is |
|---|---|---|
| `/m/trip/manage` (`?tab=history`) | `screens/ManageScreen` | Segmented Upcoming / History over `GET /trips?scope=manage` and `scope=history`; "New trip" with `trip.create` |
| `/m/trip/new` | `screens/TripFormScreen` | the form of a new trip |
| `/m/trip/[id]/edit` | `screens/TripFormScreen` | the same form for a trip the person manages (`can.manage`), with status and Delete |
| `/m/trip/[id]/people` | `screens/PeopleScreen` | staff and guests with Remove, Add staff, Add a guest, Import from a file |
| `/m/trip/security` | `screens/SecurityBoardScreen` | the trip desk (`trip.security`): trips from today on with Departed / Returned pills |
| `/m/trip/[id]/roll-call` | `screens/RollCallScreen` | Leaving / Returning, one 56 pt row per person, Save roll call, Mark as left / returned |

The route files in `src/app/m/trip/` only render these screens. `module.ts` adds the nine outbox kinds, the three web links
(`/portal/trips`, `/portal/trips/history`, `/portal/trips/security/view`) and `import './manage/register'`.

## What plugs into part 1

`register.ts` registers two components through `../slots.ts`, once when the module loads:

- **Hub header** (`components/HeaderButtons`): "Manage" for `trip.manage_list`, "Trip desk" for `trip.security`; nothing for a person
  with neither.
- **Detail** (`components/DetailActions`): "Edit trip" and "Participants" when `trip.can.manage`, "Roll call" when `trip.can.roll_call`.
  The rights come with the trip, so another head of department has `trip.manage_list` but sees none of the rows on a trip that is
  not theirs.

## Writes

Every write goes through the outbox (`outbox.ts`; the kinds and paths are in `api.ts`). The Idempotency-Key is the entry id.

| Kind | Request | On screen before the answer | Refusal |
|---|---|---|---|
| `create` | `POST /trips` (JSON, or multipart with `participants_csv`) | nothing | the form shows it; offline it is a toast |
| `update` | `PATCH /trips/{id}` with only the changed fields | the edit, in every list and the detail | put back, 422 under its field, 409 `duplicate` as a sentence |
| `delete` | `DELETE /trips/{id}` | the trip leaves the lists | put back, toast |
| `participant_add` | `POST /trips/{id}/participants` | the person is counted and listed | put back, "This trip is full." |
| `participant_remove` | `DELETE .../participants/staff/{id}` or `.../third-party/{id}` | the person leaves the list | put back; a 404 means "already off", kept |
| `third_party_add` | `POST .../participants/third-party` | the guest, with a temporary negative id | put back, "This trip is full." |
| `roll_call` | `POST /trips/{id}/roll-call` | the ticks stay on screen | the ticks come back, toast |
| `departed`, `returned` | `POST /trips/{id}/departed` or `/returned` | the flag | put back, toast |

- **A new trip and an edit wait for the answer while the phone is online** (up to 20 s, `waitForEntry`): the form has to show
  "That trip already exists. No duplicate was created." (and open that trip), the summary of the people file in a sheet, and a 422
  under its field. Offline, or when the answer is slow, the write goes on by itself and the handler speaks when it comes.
- **The people file.** On a new trip the file is the entry's `files` (`participants_csv`), so it is sent with the trip. "Import from a
  file" on the people screen is a direct upload, because its summary is shown at once: offline it says "Importing a file needs a
  connection. Connect and try again." and opens no picker.
- **Cache helpers** are in `cache.ts` (capture and restore a trip's cached rows, patch, remove, add and remove people, write an
  answer). They keep the shape of part 1's cache (`../cache.ts`) and the age of every query.

## The roll call

Used on shared gate phones with a poor signal, so nothing is written to the disk except the outbox.

- The ticks that are not saved yet are in memory (`rollCallStore.ts`, emptied by the wipe at sign-out and End shift).
- "Save roll call" sends ONE write with every person and guest of the direction (`buildRollCallBody`). An earlier roll call of the
  same trip and direction that was never tried is taken out of the queue first, so the latest replaces it.
- The screen says what is where: "Not saved yet" (ticked here only), "Waiting to send" (in the outbox), "Saved on the server".
  A queued roll call is what the screen shows as the marks until the server answers; the answer is then written into the cache.
- "Mark as left" / "Mark as returned" asks first, needs the marks to be saved, and is queued behind the roll call.
- The direction the screen opens on follows the trip (Returning once it has left and is not back) and does not change when the trip is
  marked as left.

## Decisions

- **Department picker.** The server's departments list is for `department.manage` only, so the chips are the person's own department
  and, for those who may read the list, all of them; a field takes any other name. A department cannot be changed on an edit (the
  PATCH does not take it): the edit shows it as a line.
- **Guests' contact numbers** are shown to a manager on the people screen (the server sends them only to managers and Security) and
  nowhere else; the app cannot enter one (`third-party` takes a name and an organisation only).
- **Places** cannot go below the people on the trip when they are changed; a trip that is over full already can be edited as long as
  its places are left alone (the server's rule).
- **Delete** goes to the manager's list with `router.replace`, so a Back from there reaches the deleted trip's page, which says
  "We can't find that trip".

## Tests

`__tests__/` has one file per screen group, the schemas, the manifest and the routes. `testing/portal.ts` is a stand-in portal for
the part 2 endpoints (it extends part 1's), `testing/open.tsx` opens a screen against it, and `testing/stubDateTime.tsx` replaces the
date and time picker in form tests (the datetime kit tests the real one). The test environment's FormData is the standard one: the
stand-in portal records what a multipart request carried in `portal.creates` and `portal.imports`.

## Not checked here (needs a phone)

- The press feel of a 56 pt row with a thumb, in sun and with a glove; the haptics of Save and the marks.
- The real date and time picker inside this form, VoiceOver and TalkBack order on the roll call, and the keyboard lift of the form
  with the department field.
- The system file picker with a CSV from a real phone (Android reports a CSV under several names; the kit lists them all).
