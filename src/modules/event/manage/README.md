# Events (`event`), part 2: manage

Making and managing events: the manage list, a new event (for everyone or for teams, with a team builder), editing, deleting, adding
places, telling staff again (broadcast) and sharing the public link. Wave B, task B-APP-08. Parity rows EVT-09 to EVT-15. It builds on
part 1 (`../README.md`) and fills the two slots part 1 left for it; it changes part 1 in exactly one place, `../module.ts`.

```
src/modules/event/manage/     this folder
src/app/m/event/              manage/index.tsx, new.tsx, [id]/edit.tsx, [id]/broadcast.tsx   (thin: they render a screen from here)
```

| Route | Screen | What it does |
|---|---|---|
| `/m/event/manage` | `screens/ManageScreen.tsx` | every event (past ones too) for a person with `event.create`, "New event", a card opens the event; a new event that is still waiting shows with "Waiting to send" |
| `/m/event/new` | `screens/EventFormScreen.tsx` | the form: name, type, description, starts, ends, place, visibility, who it is for (individuals with places, or teams with a builder), "Tell staff" |
| `/m/event/<id>/edit` | `screens/EventFormScreen.tsx` | name, type, description, times, place, places and visibility; the teams are final (as on the website); Delete |
| `/m/event/<id>/broadcast` | `screens/BroadcastScreen.tsx` | tell staff again: the way, one sentence of what will happen, a question, the counts |

The slots (`register.ts`, imported by `../module.ts`): the hub's "Manage" button (`components/HubHeaderButtons.tsx`, only with `event.create`)
and the detail's block of actions (`components/DetailActions.tsx`): Edit and "Add places" when `can.manage`, "Tell staff" when
`can.broadcast`, "Share link" when the event has a public link, Delete when `can.delete`. Nothing is drawn when none applies. The server
enforces every rule too; the app only hides what it would refuse.

## Rights

`event.create` (the Human Resources department, or the role Admin or HOD; not Super Admin) opens the manage list, the new event form,
the edit form and the broadcast screen. One event's `can.manage`, `can.broadcast` and `can.delete` (its creator, HR, Admin) allow the
rest. A head of department who did not make the event has no Edit.

## The form (`schemas.ts`, `teamPlan.ts`)

- `makeEventFormSchema({editing, floor, locationRequired})` is the rule (zod). A name, a start, an end that is not before the start, and
  either the places of an individual event (1 to 100,000) or a team event's teams (1 to 100 teams of 1 to 1,000 players). The edit form
  has the places for either kind of event, and not below the people already on it. The server refuses a blank location on a change, so
  the edit of an event that has a place labels it "Where" (not optional) and will not let it be emptied; an empty place is never sent.
- A new event with "Tell staff" on is refused with no connection ("Connect to tell staff, or turn Tell staff off to save the event for
  later."): the announcement would otherwise fire whenever the phone next connects, perhaps hours later. Without "Tell staff" a new
  event is saved on the phone and sent later as usual.
- A team event's places are teams x players: shown, never typed. Each team has a name (the default is "Team N"), an optional leader
  and, when the creator sets the teams ("I will set the teams"), members. People choose their team otherwise, and member lists are
  not sent.
- **One person, one team.** A picker does not offer anybody who is already picked anywhere else (leader or member, any team), so the
  same person cannot be on two teams. A team holds at most `players_per_team` people, the leader included (the server counts it so):
  the members picker has `players_per_team - 1` places when the team has a leader, and `players_per_team` when it has none. A team
  that is over (the players were cut after people were chosen) says so under the team, and the form will not send.
- `buildCreateBody` makes the body of POST /events; `buildUpdateBody(initial, values)` makes the body of PATCH /events/{id} with only the
  fields that differ from what the form started with, so another manager's change is never put back.

## The writes (`api.ts`, `cache.ts`, `outbox.ts`)

| Write | Request | Outbox kind | At once on screen | Refused |
|---|---|---|---|---|
| New event | POST /events | `create` | a row with a temporary negative id and "Waiting to send" at the top of the manage list | the row goes, the server's sentence in a toast |
| Change | PATCH /events/{id} | `update` | the event changes in every list and the detail | the event goes back exactly |
| Delete | DELETE /events/{id} | `delete` | the row leaves every list | the row comes back where it was (not for a 404: it stays gone) |
| Add places | PATCH /events/{id}/capacity | `capacity` | the places and the places left change | they go back |

The outbox sends each with its own id as the `Idempotency-Key`, so a lost answer never makes a second event or announces it twice;
offline they wait on the phone. The handlers know no screen: they write into the query client of the last screen that bound one
(`useBindManageClient`). A refusal says the server's own sentence: the first message of a 422's fields (it names what is wrong), else
the error's message.

**Broadcast is not an outbox kind.** It reaches every active member of staff and cannot be taken back, so it is never queued for later:
the screen asks first (a question that names the way and what will happen, no Undo), sends it at once with an `Idempotency-Key`
(one for each way of telling, made the first time it is used and kept while the outcome is unknown, so a try that got no answer is
repeated with the same key; a final refusal the server stores under the key, such as 409 `recently_sent`, 403 or 422, spends it, so
the next press is a new request), turns the button off while it runs, shows the counts the server answered, refuses with "Connect to send
this." when the phone is offline, and says "This was sent a moment ago." for the server's 409 `recently_sent`.

## Share link

`share.ts` opens the system share sheet with `public_url` (`Share` of React Native: `expo-sharing` only shares files). A manager's
Private event has no link, and a link that is not a web address is not offered.

## Tests

`__tests__/` holds one file for each concern: `teamPlan`, `schemas`, `format` (the pure rules and words), `cache` and `outbox` (the
optimistic edits and the handlers), the screen flows (`EventFormScreen`, `BroadcastScreen`, `ManageScreen`, `DetailActions`), `module`
and `routes` (through the real app). `testing/portal.ts` is a stand-in portal that applies the server's manage rules on top of part 1's;
`testing/open.tsx` opens a screen against it. All people are made up (`TEST07xx`, "Sample Person n").
