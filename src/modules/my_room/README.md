# My Room (`my_room`)

Every staff member's own room: the room, this week's captain, the roommates and the room's photos. Read only. Parity row ACC-14.
Plan: `docs/plans/wave-C.md` section 9; the website's page: `resources/views/accommodation/my_room.blade.php` of the portal (what
is shown and the wording); API: the portal's `docs/coraflow-native/api-v1/accommodation.md`, "GET /me/room". The screen has no
mockup of its own: it follows the designed screens nearest to it (the City Ledger hero, the grouped lists of Settings and Profile,
the states of ADDITIONS.md 2.5).

## Routes

| Route | Screen | Who |
|---|---|---|
| `/m/my_room` | `MyRoomScreen`: the hero (the room's name in the display face, the block and how many share, the flag), this week's captain (only when the room has one), the roommates with their marks, the photos, the room's note | everyone signed in (`my_room.access`) |

Web link (`module.ts`): `/my-room` to `/m/my_room`. The portal's push route class (`AccommodationRoutes`) sends the three pushes of
the website, `accommodation_assigned`, `accommodation_leader` and `accommodation_removed`, to the same route. Home draws its own My
room card and tile from the server and opens this screen; the quick action's key is `my_room`, the website's quick-action id, because
the saved order of Home tiles uses it.

`my_room.menu` follows the website's `mobile_menu.my_room` switch: the launcher tile can be switched off from the Mobile menu
settings while the route stays usable, as on the website.

## Data

One call, one key. `persist: true`: the room is saved on the phone, so it reads offline. No outbox: nothing is written here.

| Key | Holds |
|---|---|
| `['my_room', 'detail', 'me']` | the mapped answer of `GET /me/room` (`MyRoom`, or null for a person without a room) |

`onNotice` (a `my_room` / `room` notice) returns `['my_room','detail']` and `['home','summary']`. The Inbox counts are not touched.

## Rules worth knowing

- **The room is read every time the screen opens** (`staleTime: 0` in `hooks.ts`), even when the saved copy is seconds old. Two
  reasons: a tap on an accommodation push opens this screen and must show what the push is about, and one change on the website
  sends no notice (its "Remove captain" is a plain query update, which wave-C.md section 9 says My Room picks up when it is opened
  again). The saved copy stays on screen meanwhile. It is also read when the screen comes back into focus (`useLiveQuery`), when
  the app returns to the foreground, and on a change notice. Never on a timer.
- **The hero's name is the server's label without its block part** (`splitRoomLabel` in `format.ts`): "Room A-07" large, and
  "Block A · 3 share" on the next line, as the website's page writes them, so the block is not said twice. A screen reader gets
  the whole room as one line ("Room A-07, Block A, 3 share").
- **The captain block exists only when the server names a captain.** A room of one or two beds and an exempt room never have one,
  so nothing about a captain is drawn, as on the website. When the person is the captain the block says "You are this week's
  captain". The week (Monday to Sunday, Maldives time) is worked out on the phone with the datetime kit, because the answer does not
  carry it. It is the week in which the copy on screen was read: a copy saved on Sunday keeps its week until the room is read
  again, so the line always names the week of the captain it shows.
- **Marks are an icon and a word** (`Pill`): "You" for the person themselves, "Captain", "External" for a guest without a portal
  account. "You" and "Captain" use the kit's plain label (lagoon) and "External" its neutral one: in this design coral means "needs
  a look", which only the room flag uses. The marks may take up to 45 % of the window's width: as the text size grows, "You" and
  "Captain" go under one another instead of squeezing the name (the kit's `Row` never squeezes its trailing part itself).
- **The answer is kept loose where it can be.** A roommate without a name and a photo without a web address are left out and the
  rest of the room shows; an answer that is not the contract fails the load (an `ApiError` with the code `server_error`, which the
  error card puts into words with the kit's own sentence and which the query layer does not retry; the error's own message is
  not shown). A room with a number but no label is named "Room <number>".
- **The photo strip is drawn here, not with the kit's `PhotoStrip`**, whose tiles are plain images and cannot be opened. It keeps
  the kit's tile size, corners, fill and caption (the caption is for the eye: a screen reader hears the tile's label only).
  A tap opens `RoomPhotoViewer`, which is the shared `PhotoViewer` of the UI kit (`src/ui/media`) with the room's photos mapped in:
  full screen, pinch and double-tap zoom, a swipe sideways to the other photos ("2 of 3"), a swipe down or Close to close, and
  when the photo was taken and by whom under it. Screen reader focus goes back to the tile of the photo that was shown when it
  closes. The open photo is followed by its id, not its place in the list, because
  the room is read again while the viewer is open: a newer photo in front changes nothing, and when the open photo is gone the
  viewer closes for good (focus goes to the tile that took its place).
- **The blocks rise in order** when the room appears (`components/Rise.tsx`, the mockup's ".rise"; ADDITIONS.md 2.5, `ready`). It
  plays once, on the first appearance. Under Reduce Motion the fade stays and nothing travels.
- **Icons that do not exist in the set** (the mockup's sprite): the website's crown for the captain is `trophy` here, and its flag
  for the room flag is `alert`.
- Tests: `__tests__/`. `testing/portal.ts` is the stand-in portal with made-up people; `testing/open.tsx` opens the screen through
  the harness (also offline, signed in first, because a person who signs in offline never gets to read their permissions).
