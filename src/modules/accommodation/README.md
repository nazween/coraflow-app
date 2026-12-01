# Accommodation (`accommodation`)

The staff housing manager: blocks and rooms, who lives where, the weekly room captains, flags, room photos, new rooms and the Excel
export. Parity rows ACC-01 to ACC-13 (My Room, ACC-14, is the `my_room` module, built by C-APP-ROOM-01). Reached from the launcher
(`accommodation.menu`), by route (`/m/accommodation`) and from the website link `/accommodation`. The website keeps the block it
shows in `?tab=` (`/accommodation?tab=B`); the link carries it to the route as `?block=B`.

The web calls the role "captain" on the page and "leader" in its code. The server's keys say `is_captain` and the routes say
`leader`; the app says captain everywhere.

The server is `routes/api_v1/accommodation.php` of the portal (described in `docs/coraflow-native/api-v1/accommodation.md`).
The stand-in portal of the tests (`testing/portal.ts`) follows those routes: the same fields, `meta.total` on the people search,
200 for a person put in a room, 201 for a new room or a photo, and a range that made nothing answers 200.

## Who may

`accommodation.access` (Admin, HR HOD and the people HR has granted it to) opens the screens. The server uses one rule for access
and for every write, so the app gates on `accommodation.access` only: without it the screens show the "no access" card and ask for
nothing. The server enforces the same rule on every route and answers 403 to anyone else.

## Screens

| Route | File | What it is |
|---|---|---|
| `/m/accommodation` | `screens/OverviewScreen.tsx` | Block switch (the blocks the server lists, with their room counts), the block's numbers (rooms, beds, occupied), a search over room numbers and occupant names, a two-column grid of room cards, Export. `+` opens New room, "•••" holds Rotate captains now. `?block=B` opens on a block. |
| `/m/accommodation/new` | `screens/NewRoomScreen.tsx` | One room (a number) or a range (from, to) for a block, with the beds of each (the block's usual share to start with: A 3, B 4, C 2) and a note. |

Components: `RoomCard` (number in the display face, a dot per bed, "2 of 4 beds", the flag as a pill, the captain mark: an icon and
the word "Captain"), `RoomSheet` (large sheet: occupants, Add occupant, photos, Flag, Edit, Delete), `OccupantRow`, `FlagSheet`,
`GuestSheet` (an external guest by name), `RoomFormSheet` (Edit: number, beds, notes, exemption from the captain rotation).

## Server calls (`api.ts`, all under `/api/v1`)

`GET /accommodation`, `GET /accommodation/assignable-users?q=`, `GET /accommodation/export`, `POST /accommodation/rooms`,
`PATCH` and `DELETE /accommodation/rooms/{id}`, `POST /accommodation/rooms/{id}/flag`, `POST /accommodation/rooms/{id}/occupants`
(`{user_id}` or `{guest_name}`), `DELETE /accommodation/assignments/{id}`, `POST /accommodation/rooms/{id}/photos` (multipart
`photo`), `DELETE /accommodation/photos/{id}`, `PUT` and `DELETE /accommodation/rooms/{id}/leader`, `POST /accommodation/rotate-leaders`.
Every write that changes a room answers `{message, room}` (`room` is null after a delete, `rooms` holds a range).

## Rules the screens keep

- **Online only.** There is no outbox kind. Every write asks for a connection at the moment of the press (`requireOnline`), runs
  one at a time, and is greyed while the phone is offline. `persist` is false: nothing is written to the disk, and the module is in
  the no-persist list of the registry.
- **The server's sentence.** A write that goes through shows the server's `message` as a toast; a refusal (422: room full, already
  in this room, a guest name twice) shows the server's own sentence. The sentence is shown after the sheet that was waiting for
  the answer has closed, because opening a sheet takes a toast away (`useWrites({ announce })`).
- **One key per write, kept while its answer is outstanding** (`retryKey.ts`, plan section 5.5). There is no outbox, so a person
  sends a write again by pressing again. Each write has a name (the room, the person, the label ...), and every try of the same
  write sends the same `Idempotency-Key`. When the first answer was lost, the server answers the next try with its first answer: a
  new captain and their roommates are not told twice, and a photo is not stored twice. A write that went through, or that the server
  refused for good (a 4xx it keeps against the key), forgets its key at once, so the next press is a new write and is not answered
  with an old refusal. The key of a lost try is reused for five minutes only (`REUSE_WINDOW_MS`): a press made later is a new
  write, because the room may have been changed again in between and the stored answer describes the room as it was then.
  Inside the five minutes the same holds: each write names its scopes (its room, its block for an edit, delete or range, the
  person for an add, move or removal; Rotate captains touches every room), and a write that goes through forgets the held keys of
  the other writes that share a scope, so a replay never follows a change made in between (captain P2 lost, captain removed,
  captain P2 again is a new write). A photo upload's key is the exception (sticky): the same photo must not be stored twice, so
  Retry keeps its key. Any try that reused a key reads the overview again, because the replayed room is the room at the first try.
- **One write at a time.** A press while a write is out sends nothing and says so (`BUSY_SENTENCE`). While Rotate captains runs a
  banner says so, and the "•••" action reads "Rotating captains..." and is off; it is off while any other write is out too.
- **Refusals under their fields.** New room, Edit room and the guest sheet put a 422's `fields` under the inputs they name
  (plan 9.6); the toast says it too.
- **An answer that cannot be read.** When the server's answer is not the shape the app expects (`UNREADABLE_ANSWER` in `format.ts`),
  the screen says so without blaming the connection, and reads the overview again, because it cannot know whether the change was made.
- **The room comes from the answer.** The answer's `room` replaces the room in the cached overview (`cache.ts`, numbers counted
  again), so the screen never reads the whole overview for an ordinary write. The exceptions read it in the background: a **move**
  (the room the person left may have a new captain, and only the server knows who), **Rotate captains** (the answer is a sentence
  only), and any **refusal** (it means the screen was out of date).
- **They will be told.** Assigning or removing a staff member, and making someone captain, send notifications from the server.
  The question before each says so ("They will be told."). External guests are never told and never captain.
- **A move is clear.** The picker (`StaffPicker`, fed by `assignable-users`) shows each person's room: "Moves from B-12" or "Not in a
  room yet". People already in the room are not offered. The question says "Move Test Person from B-12 to A-02?".
- **A search the server cut.** The server lists at most 50 people and says in `meta.total` how many matched. When that is more than
  it listed, the picker's line under its title says "73 people match. Type more to narrow the list." The search sends at most 100
  characters, which is all the server takes.
- **Photos.** JPG, PNG or WebP up to 5 MB. The limit is passed to the picker (`maxBytes`), and a photo above it (or of another
  kind) is refused before any upload with a plain sentence (`photoProblem`). Each photo shows who sent it, when and in how many days
  it expires. A photo that failed stays with Retry. Deleting asks first. A photo that went is deleted from the phone at once, and
  so is one that failed when the screen closes: nothing of this module stays on the phone.
- **One sheet at a time.** The sheet host shows a single sheet, so the room sheet steps aside while the picker, the flag, edit or
  guest sheet is open and comes back when it closes (the screen keeps which room is open). Confirmation questions are action
  sheets and show over the room sheet.
- **Screen reader focus.** Each question is given the button that asked for it (`opener`), so focus returns to that button when the
  question has closed: Remove, Make captain, Remove captain and Delete room in the room sheet. The question about a person picked
  is asked one tick after the picker has closed and the room sheet is back, because the sheet host moves focus into a sheet as it
  rises: asked at once, the question would take focus and lose it to the room sheet's title. That question returns focus to
  "Add occupant".
- **Search.** Narrows the block that is shown. When nothing matches there but another block has matches, the empty card says
  "1 room matches in Block B." and offers to show it.

## Query keys (`keys.ts`)

`['accommodation', 'overview']` is the one cached read. `onNotice` returns it for every notice of the module (`accommodation` /
`room`), so a change from the website, the weekly rotation or another phone refreshes a mounted screen. No Home card and no Inbox
count depend on this module, so the cross-module keys are not returned.

## Tests

`__tests__/`: `schemas.test.ts` (mappers and forms), `format.test.ts` (move wording, search, counts, photo guard, range preview),
`cache.test.ts`, `api.test.ts`, `retryKey.test.ts` (which answers end a key and which keep it), `module.test.ts`,
`OverviewScreen.flow.test.tsx`, `NewRoomScreen.flow.test.tsx`, `route.test.tsx`.
`testing/portal.ts` is a stand-in for the portal's routes that keeps the rooms in memory and answers with the website's own
sentences (made-up people and rooms only).

The flow tests cover, among the rest: sending a photo, a captain change and a new room again after the answer was lost (the fake
server replays its first answer and the route runs once), a new key after a refusal, where screen reader focus goes after each
question, the cut search list, and the copy of a failed photo going when the screen closes.

## Icons

The icon set has no flag, crown, trash or download. The flag pill and button use `alert`, the captain mark uses `key`, and Export
uses the default share icon.
