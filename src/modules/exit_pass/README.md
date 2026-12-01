# Exit pass (part 1)

The staff app's exit pass: the hub with a person's own passes, a new pass (or the open one for editing), the pass detail with its
QR code, a request for other people, and the list of every pass. Wave B plan 3.1, parity rows EXP-01 to EXP-05, EXP-15 and EXP-16.
Approving, the gate and Today's departures are part 2 (task B-APP-03, `flow/`), which plugs in through `slots.ts`.

## Routes

| Route | Screen | Who |
|---|---|---|
| `/m/exit_pass` | `HubScreen`: "New pass", entry rows, "My passes" (a `CursorList` on `scope=mine`) | `exit_pass.access` |
| `/m/exit_pass/new` (`?retry=<entry id>`) | `PassFormScreen`: new pass, the open pass for editing, or a refused request again | `exit_pass.create` |
| `/m/exit_pass/[id]` | `PassDetailScreen`, drawn full screen by `ModalDetail` on a fading stack screen (`PASS_DETAIL_SCREEN_OPTIONS` in hooks.ts; not a native modal, which on iOS would hide confirm sheets, toasts and the edit form) | `exit_pass.access`, and what the server lets the person see |
| `/m/exit_pass/[id]/edit` | `EditPassScreen` (the same form) | `can.edit` of the pass |
| `/m/exit_pass/on-behalf` (`?retry=`) | `OnBehalfScreen`: people (up to 30), the same fields, a result sheet | `exit_pass.create_for_others` |
| `/m/exit_pass/all` | `AllPassesScreen`: `scope=all`, search, filter sheet | `exit_pass.view_all` (the sysadmin account) |

A route file only renders a screen. An id that is not digits is a missing pass, never an empty form.

Part 2 owns `pending/`, `security-check/` and `departures/` under the same folder; they share this folder's `_layout.tsx`.

## Files

`module.ts` (manifest), `api.ts` (reads, and the four writes as outbox entries), `keys.ts`, `schemas.ts` (zod: answers and the form's
rules), `types.ts`, `choices.ts` (the six leave types and two transfer modes, used when the form query has no answer), `stage.ts`
(stage to pill, steps to the route), `format.ts` (days and sentences), `cache.ts` (optimistic edits and putting them back),
`outbox.ts` (the handlers), `rejections.ts` (what the server said, in memory), `hooks.ts`, `slots.ts`, `screens/`, `components/`,
`testing/` (a stand-in portal and helpers for tests), `__tests__/`.

## Writes: the outbox

Nothing is sent from a screen. Each write is an outbox entry of kind `create`, `update`, `delete` or `on_behalf`; the entry id is the
`Idempotency-Key`, so a lost answer never makes a second pass.

- **create**: the form saves the entry and goes back. The hub shows it at once as a "Sending" row (from `useOutbox('exit_pass')`),
  and when the server answers 409 `open_pass_exists` or 422 the row becomes an error row ("Not sent", the server's sentence) that
  reopens the form with the values (`/new?retry=<id>`): the banner holds the sentence, a 422's messages sit under the fields, and
  sending it again forgets the refused entry. The sentence is kept in memory only (`rejections.ts`); after a restart the row words
  the refusal from its status and code.
- **update**: the cached pass shows the change at once and only the fields that changed are sent. A refusal (409 `locked` or
  `stale`) puts the cache back and the server's sentence shows as a toast.
- **delete**: "Withdraw request" (the owner) or "Delete pass" (an approver) asks first, then the pass leaves the lists at once. A
  409 puts it back.
- **on_behalf**: while the phone is online the screen waits (up to 20 s) for the answer and shows it in a result sheet; offline, or
  after 20 s, the request waits on the phone and its result arrives as a toast.

Every handler ends by marking the module's queries, the Inbox counts and Home's summary stale (`afterWriteKeys`).

## Offline and shared phones

An approved pass keeps its code with no connection: the QR is drawn on the phone from the cached pass, and a pass opened from a row of
a list the phone has already loaded shows at once (`placeholderData` from the list cache). On a shared phone nothing is written to
disk (the query layer's rule), so with no connection and nothing in memory the detail says so. The "All passes" list is never
persisted. The QR screen does not change the brightness or keep the screen awake (decision D13); it only suggests more brightness.

## The seams for part 2 (`slots.ts`)

```ts
import { setDetailFooter, setHubRows } from '@/modules/exit_pass/slots';

setHubRows(({ canApprove, canGate }) => <Card>...</Card>);          // Approvals and Gate rows
setDetailFooter(({ pass, close }) => <ApproveBar ... onSettled={close} />); // the floating footer
```

- The hub mounts the rows component only for a person who holds `exit_pass.approve` or `exit_pass.security` and tells it which. It
  draws the "All passes" and "Request for other people" rows itself, so part 2 draws Approvals (with its count) and Gate only.
- The detail mounts the footer only when the pass says somebody may act on it (`can.approve`, `can.reject`, `can.security_approve` or
  `can.security_reject`), as the `footer` of `ModalDetail`.
- Part 2 adds its own manifest fields (links for `/portal/exitpass/pending` and the others, an `inbox` section) in `module.ts`.
- `exitPassKeys.all()` is what a notice makes stale, so part 2's own keys under `['exit_pass', ...]` refresh with it.
- `resetSlots()` takes both components away (for tests).

## Tests

`__tests__/`: unit tests for the schemas, the stage and route mappers, the formats, the entry builders, the cache edits, the
rejections and the manifest; flow tests for the hub, the form, the detail, the request for other people and the all-passes list; a
route test through the real route files; a layout test. They use the stand-in portal in `testing/portal.ts` (`installExitPassRoutes`,
`rawPass`) and `testing/open.tsx` (`openScreen`, with `offline` for a cold start with no connection).

```
npx jest src/modules/exit_pass --maxWorkers=2
```

## Not checked here (needs a phone)

- The look of the hub, the detail and the forms against the mockup's phone 5, in light and dark, at the largest text sizes.
- VoiceOver and TalkBack: the order of the detail, the spoken route, focus after the result sheet and the pickers close.
- The QR code scanned from a real phone screen at the jetty, and whether the screen dims while the guard scans (decision D13).
- The date picker inside the filter sheet on a small Android phone.
