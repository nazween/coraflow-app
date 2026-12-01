# Events (`event`), part 1

The staff events of the resort: the upcoming events as cards, the past events, one event with Join and Leave (or "Choose a team"
for a team event), the team cards with "Join this team", and who is on the event. Wave B, task B-APP-07. Parity rows EVT-01 to
EVT-08. Part 2 (task B-APP-08: manage, create, edit, broadcast, share the link, add places) lives in `manage/` and fills the two
slots below; it also adds its own links and outbox kinds to `module.ts`.

```
src/modules/event/            this folder (everything except manage/)
src/app/m/event/              _layout.tsx, index.tsx, history.tsx, [id]/index.tsx, [id]/teams.tsx, [id]/participants.tsx
```

| Route | Screen | What it shows |
|---|---|---|
| `/m/event` | `screens/UpcomingScreen.tsx` | a card for each upcoming event, a "Past events" row, part 2's button in the navigation bar |
| `/m/event/history` | `screens/HistoryScreen.tsx` | the same cards for events that are over or closed |
| `/m/event/<id>` | `screens/EventDetailScreen.tsx` | when and where, places, Join / Leave / Choose a team, the first five people with "See all", the Activity trail (role Admin only), part 2's block |
| `/m/event/<id>/teams` | `screens/TeamsScreen.tsx` | one card for each team with "Join this team" |
| `/m/event/<id>/participants` | `screens/ParticipantsScreen.tsx` | everybody with the time they joined, or one block for each team, and the total |

Each screen draws its own `NavBar` with Back and its own offline note: pushed `/m/` screens cover the tab bar and the shell's
global banner. Every screen has loading (skeleton), empty, error with "Try again", offline with nothing saved ("No connection"),
the saved answer under the offline note, and no access.

## The API (`api.ts`, `schemas.ts`, `types.ts`)

`GET /events?scope=upcoming|history&cursor=` (part 2 adds `manage`), `GET /events/{id}`, `GET /events/{id}/teams`,
`GET /events/{id}/participants`, and the three writes `POST /events/{id}/join`, `DELETE /events/{id}/join` and
`POST /events/{id}/teams/{teamId}/join`. Every answer goes through a tolerant zod schema first: a row it cannot read is left
out of a list, an unknown status is `closed` (which hides every action), an unknown team join mode means nobody can choose, a
missing flag is "no", and a team with no name is "Team <number>". The type of one event is `EventItem` (not `Event`, which is a
DOM type); `EventDetail` adds `teams?` and `activity?`; `EventTeam` and `Participants` are the other two shapes.

## Joining, leaving and choosing a team (`cache.ts`, `outbox.ts`, `hooks.ts`)

1. **At once.** `requestMembership` and `requestTeamJoin` change every cached copy of the event (every list, the detail, the
   team cards, the participants): the person is counted, a place goes, the buttons swap, and they show on the participants
   or on the team's card. What was there is kept by outbox entry id (`snapshotOf`).
2. **Through the outbox.** The write is saved with `outbox.enqueue` (kinds `join`, `leave`, `team_join`), which sends it with its
   own id as the `Idempotency-Key`. Offline it waits, and the card and the detail say "Waiting to send" (`usePendingChanges`).
3. **The answer.** 2xx writes the event the server answered into the cache and marks the module's queries stale. A refusal
   (409 `ended`, `closed`, `full`, `team_full`, `teams_final`, `team_event`, `not_team_event`, `not_joined`, `leader_cannot_leave`,
   a 403 or a 404) puts everything back and shows the **server's own sentence** in a toast (the app's words for the reason are
   the fallback, `sentenceOf`). "Not on this event" after a leave is what the person wanted: nothing is put back and the toast
   is quiet (`info`). The refused entry is dismissed, so nothing is left to retry.

The handlers know no screen: they write into the query client of the last screen that called `useBindEventClient()` (every
screen of the module does). A screen is not needed for the write to go out.

## For part 2

- `slots.ts`: `setHubHeaderAction(Component | null)` draws in the navigation bar of the upcoming screen (the "Manage" button;
  check `useCan('event.create')` yourself); `setDetailActions(Component | null)` draws under the Join card on the detail and gets
  `{ event: EventDetail, placeholder: boolean }` (check `event.can.manage`, `event.can.broadcast`, `event.can.delete`).
  `useHubHeaderAction()` and `useDetailActions()` read them; `components/SlotHosts.tsx` renders them with `createElement`
  (the React compiler forbids naming a changing component in JSX).
- `keys.ts`: `eventKeys`, `eventListKey('manage')`, `eventDetailKey(id)`, `teamsKey(id)`, `participantsKey(id)`, `afterWriteKeys(id)`
  (what a write leaves stale), `eventNoticeKeys` (the manifest's `onNotice`: the default keys plus Home's summary).
- `cache.ts`: `putEvent(client, event)` writes an answer into every list and the detail, `findEvent`, and the optimistic helpers.
  `outbox.ts`: `bindEventClient`, `useBindEventClient`, `eventOutbox` (spread it into the manifest's `outbox`), `sentenceOf`.
- `module.ts`: add `{ web: '/portal/events', app: () => '/m/event/manage' }` and your outbox kinds there. This part declares the
  links `/portal/events/upcoming`, `/portal/events/history`, `/portal/events/:id/join` and `/events`.
- Every test of this part runs with the module left out of the saved cache (`testing/open.tsx`), so one test never reads
  another's answers.

## Tests

`__tests__/` holds one file for each concern: `schemas` (the mappers), `format` (words, dates, blockers), `cache` (optimistic
edits and their undoing), `outbox` (handlers and sentences), `components` (cards and buttons in every state, light and dark),
the screen flows (`EventLists`, `EventDetailScreen`, `TeamsScreen`, `ParticipantsScreen`), `slots`, `module` and `routes` (through
the real app). `testing/portal.ts` is a stand-in portal that applies the server's rules (join, leave, team join, participants),
with `holdWrites(portal)` to look at the screen between a tap and the server's answer; `testing/open.tsx` opens a screen against it.
All people are made up (`TEST07xx`, "Sample Person n").
