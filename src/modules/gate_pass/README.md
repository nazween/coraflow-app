# Gate pass (`gate_pass`)

Wave B, task B-APP-04. Parity rows GP-01 to GP-09. The server side is `docs/coraflow-native/api-v1/gate_pass.md` in the portal repo;
the plan is `docs/plans/wave-B.md` section 3.2.

A gate pass lets items leave the resort and come back. The chain is: prepared, then Purchasing & Store, Finance and Security approve
it in that order, then the receiver signs a web form (QR 1), then the person who gets the items signs a second web form (QR 2).
The two forms stay on the website; the app only shows their links as QR codes.

## Routes

| Route | Screen | Needs |
|---|---|---|
| `/m/gate_pass` | `ListScreen`: All, Mine and (with `gate_pass.approvals`) To approve with its count. `?tab=approvals` opens on To approve | `gate_pass.access` |
| `/m/gate_pass/new` | `NewPassScreen`: three steps, items editor, review | `gate_pass.create` |
| `/m/gate_pass/[id]` | `DetailScreen`: a full-screen modal with the route, Approve and Reject, Share PDF | `gate_pass.access` |
| `/m/gate_pass/[id]/qr` | `QrScreen`: the receiver form code, then the items-received form code | `gate_pass.access` |

The route files in `src/app/m/gate_pass/` only render these screens. The Approve and Reject bar shows only for a pass whose
`can.approve` is true (the server works that out per pass); the To approve tab only with `gate_pass.approvals`.

## Files

```
module.ts        the manifest: inbox section, notice keys, web links, outbox handlers
keys.ts          query keys (list per scope, detail, counts, units, qr-links)
schemas.ts       zod parsers for what the server sends, the form rules, buildCreateBody, mapServerFields, quantity helpers
api.ts           the typed calls and paths
hooks.ts         queries (pass, counts, approvals rows, QR links, units) and navigation helpers
stage.ts         pills, the six-step route, small words
outbox.ts        create, approve and reject: optimistic change, handlers, the form's wait for its answer
draft.ts         the draft of a new pass (per person, never on a shared phone)
screens/         ListScreen, NewPassScreen, DetailScreen, QrScreen
components/      GatePassRow, InboxSection, ItemsList, ItemSheet, UnitPicker, RemarksSheet
testing/         made-up passes and a fake portal for the tests (the app never imports it)
```

## How the writes work

All three go through the outbox (`outbox: { create, approve, reject }`), so each carries an `Idempotency-Key` (the entry id).

- **approve and reject** use `useUndoableAction`: the row leaves the To approve list at once (`applyDecision` edits every cached
  copy and keeps what it changed), the write waits 5 s, and Undo cancels it so the server never hears of it. A refusal (403,
  409 `not_your_step`, `stale`, 422) puts the cache back and shows the server's sentence. An accepted answer (the pass in full)
  goes into the detail cache and the lists, counts, Inbox counts and Home are made stale. An approval can carry a remark,
  written in a small sheet before pressing Approve (`{remarks}`; none sends `{}`).
- **create** is queued from the form. Online, the form waits up to 8 s for the answer (`watchCreate`), so a 422 lands under the
  inputs (`mapServerFields` maps `items.0.quantity` to a numbered line under the items and sends the person back to the step that
  has the message). Offline, or when the answer is slow, the pass stays in the outbox, the form closes and the draft is kept,
  marked with the entry (`queuedId`). When the outbox sends it later, the handler clears the draft and tells the person; when the
  server refuses it, the handler writes what was typed back as the draft with the server's messages and says so.

## The draft

Kept per person as `gate_pass.draft.<users.id>` in the key-value store (user-scoped, so a sign-out takes it). Never written on a
shared phone, and never offered from one. It is written 500 ms after the last change and when the form closes, and offered
("Continue your draft?") when the form opens again. It is cleared when the create is accepted, and when the person starts again.
A draft whose pass is still waiting in the outbox is not offered, so a second pass is not made by mistake.

## Privacy

- The QR links are capability URLs: the query is `persist: false` (never on disk), read again every time the screen opens, and kept
  in memory for at most five minutes after the screen goes.
- Signatures, form tokens and the receiver's ID card number are never in an answer, and no schema here names them.
- No staff names, IDs or numbers in code, tests or fixtures: the tests use `TEST0004`, `Test Supplier 01` and `example.test`.

## Decisions worth knowing

- A rejected pass shows four steps, not six: the two forms can never happen, so they are left out of its route.
- The new-pass form has no discard question on a phone that keeps drafts (leaving saves the draft and says so); on a shared phone
  it keeps the kit's "Discard your changes?" question.
- The item sheet also has an optional serial number (the website's S/N field; the API takes `serial_number`).
- `onNotice` returns `['notification','counts']` and `['home','summary']` as the task's acceptance says (wave-B.md section 4 names
  only the first for this module; the second only costs one extra refresh of Home).

## Tests

`__tests__/` has one file per concern: `schemas` (parsers, rules, body, 422 mapping), `api`, `stage`, `draft`, `outbox` (cache
walk, restore, handlers, the form's wait), `module` (manifest, notices, web links, route files, the routes through the real app),
and one flow per screen group: `ListScreen`, `NewPassScreen`, `DetailScreen`, `QrScreen`, `InboxSection`. The approve and reject
flows wait for the real 5 s Undo window, so `DetailScreen.flow.test.tsx` takes about a minute.
