# Trips, part 1 (task B-APP-05)

Upcoming trips, one trip, joining and leaving it, and the people on it (parity rows TRIP-01 to TRIP-05). Part 2 (task
B-APP-06: manage and history, create and edit, managing people, the trip desk and the roll call) lives in `manage/` and plugs
into the screens here through `slots.ts`.

## Routes

| Route | Screen | What it is |
|---|---|---|
| `/m/trip` | `screens/UpcomingScreen` | `CursorList` of `TripCard`s from `GET /trips?scope=upcoming` |
| `/m/trip/[id]` | `screens/TripDetailScreen` | times, facts, places, Join or Leave, people preview, Admin-only Activity |
| `/m/trip/[id]/participants` | `screens/ParticipantsScreen` | staff and guests in two sections, with the total |

The route files in `src/app/m/trip/` only render these screens. Part 2 adds `manage/`, `new`, `security/`, `[id]/edit`,
`[id]/people` and `[id]/roll-call` next to them; the stack in `_layout.tsx` already holds them (no native header, every screen
draws its own `NavBar`).

## For part 2

- **Slots** (`slots.ts`), one component per slot, registered once at load and read through hooks:
  - `setHubHeaderAction(Component | null)`: the trailing end of the upcoming list's `NavBar`. One component draws both "Manage"
    (`trip.manage_list`) and "Trip desk" (`trip.security`), each behind its own `useCan`, and nothing when the person may use
    neither.
  - `setDetailActions(Component | null)`: a block under the Join card. It gets `{trip: TripDetail, placeholder: boolean}`. It is
    mounted for every trip, so check `trip.can.manage` / `trip.can.roll_call` before drawing. While `placeholder` is true the
    trip is only the row of a list (`staff` and `third_party` are empty).
  - With nothing registered both screens draw nothing for them (pinned by `__tests__/slots.test.tsx`). Tests reset them with
    `resetSlots()`.
- **Outbox**: `module.ts` uses `outbox: tripOutbox` from `outbox.ts` (`join`, `leave`). Add your own kinds by spreading it:
  `outbox: { ...tripOutbox, ...manageOutbox }`. `bindTripClient(client)` / `useBindTripClient()` give the handlers the query client
  to write into; call one from your screens too.
- **Keys** (`keys.ts`): `tripKeys.list({scope})` for every list (`tripListKey('manage')`), `tripDetailKey(id)`,
  `participantsKey(id)` (under the detail key, so a notice for the trip refreshes the names too). `afterWriteKeys(id?)` is what
  a write leaves stale (lists, the trip, Home's summary, the Feed list). A list of any scope that holds `Trip` rows follows
  `cache.ts` for free (`applyMembership`, `putTrip`, `restoreNumbers`).
- **Types and mappers**: `types.ts` (`Trip`, `TripDetail`, `TripCan`), `schemas.ts` (`parseTrip`, `parseTrips`,
  `parseTripDetail`, `parseParticipants`: tolerant, a row with no id is left out), `format.ts` (Maldives time, seats, the reasons
  a trip cannot be joined: `blockerOf`, `refusalSentence`).
- **Components** you can reuse: `TripCard` (a manage or history row can wrap it), `TripPills`, `SeatsBar`, `JoinButton`.
- **Test helpers**: `testing/portal.ts` (made-up trips and people, a stand-in portal with the part 1 endpoints that works out
  `joined` and the Join and Leave rights for the signed-in person, and `portal.hold()` to look at the screen while the server is
  still thinking) and `testing/open.tsx` (`openUpcoming`, `openDetail`, `openParticipants`). Trips are in 2099 so they are
  "upcoming" whatever the date of the run.

## What the screens do

- **Cards** show the date block (day and month, display face), the name, the place, "Leaves Sat 14 Mar, 09:00 · Back 17:30"
  (Maldives time through `@/features/datetime`), the places bar with "12 of 20 places taken" and the pills: "Joined", "Full",
  "Under way", "Closed", "Cancelled", "Waiting to send".
- **Join** changes the trip at once in every cached list and in the detail (person counted, one place less, the buttons swap,
  the person shows in the people preview), plays the success haptic and puts `POST /trips/{id}/join` in the outbox. The outbox's
  entry id is the Idempotency-Key, so a lost answer never joins twice. A refusal (409 `full`, `departed`, `closed`, or any other
  rule) puts the numbers back, shows "This trip is full." / "This trip has already left." / "This trip is closed." (or the
  server's own sentence for another reason), drops the dead entry and reads the trip again.
- **Leave** asks first ("Leave this trip?"), then does the same with `DELETE /trips/{id}/join`. A 409 `not_joined` is treated as
  done: nothing is put back, the person is told, the trip is read again.
- A double tap is one write: for 600 ms after a join or leave the button that took the first one's place ignores a press.
- **Offline**: the list and every opened trip are saved on the phone (module `persist: true`; nothing is saved on a shared
  phone). A trip that was only in the list opens from the list's row, with skeleton rows (or "The people load when you are back
  online.") where the people go. Join and leave are queued and shown as "Waiting to send".
- **Activity** is drawn only when the answer has `activity` (the server sends it only to the role Admin), folded until opened.
- **Notices**: `onNotice` returns the default keys (list, the trip, counts) plus `['home','summary']` (Home shows the next
  trips) and `['feed','list']` (the Feed's trip cards follow seats and status, wave A plan 2.5). Nothing waits on a person, so
  `['notification','counts']` is not returned.
- Home's tile `upcoming_trips` opens `/m/trip`, so the manifest declares no `quickAction`.

## Not checked here (needs a phone)

- The press feel and the success haptic of the Join button, and the card at the largest text size on a small phone.
- VoiceOver and TalkBack: the order inside the detail, the spoken sentence of a card, focus after the Leave question closes.
- The glass of the navigation bar over the list on a real device.
