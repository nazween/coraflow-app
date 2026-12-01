# Exit pass, part 2: approvals and the gate

Task B-APP-03. Parity rows EXP-06 to EXP-14 and NOTIF-05 (wave B plan 3.1 and 4). Part 1 (`../README.md`) owns the hub, the form and
the pass detail; this folder plugs into them through `../slots.ts` and adds four routes.

## Routes

| Route | Screen | Who (capability) |
|---|---|---|
| `/m/exit_pass/pending` | `ApprovalsScreen`: Pending / Approved / Rejected, hint, 84 pt rows, filter sheet | `exit_pass.approve` |
| `/m/exit_pass/security-check` | `GateHubScreen`: "Scan a pass", the passes ready today, "Everyone leaving today" | `exit_pass.security` |
| `/m/exit_pass/security-check/scan` | `ScanScreen`: camera or typed number, then the result card | `exit_pass.security` |
| `/m/exit_pass/departures` | `TodayScreen`: four summary pills and everyone leaving today | `exit_pass.security` |

The route files (`src/app/m/exit_pass/{pending,security-check,departures}`) only render a screen. A person without the capability
gets `ForbiddenState` and the screen asks the server for nothing.

## What it adds to the manifest (`../module.ts`)

- `inbox`: title "Exit passes", cap `exit_pass.approve`, count `counts['exit_pass.pending'] ?? 0`, component `InboxSection` (the first
  three pending rows and "See all"; the Inbox tab draws the title and the count). This is the Approvals section NOTIF-05 waits for.
- `outbox`: `approve`, `reject`, `security_approve`, `security_reject` (`outbox.ts`).
- `links`: `/portal/exitpass/pending`, `/portal/exitpass/securityCheck`, `/portal/exitpass/todaysDeparture`.
- `onNotice` is part 1's: it names the module root `['exit_pass']`, which (TanStack matches by prefix) is the list, the detail, the
  counts, the approvals, the gate and Today, plus `['notification','counts']` and `['home','summary']`. `module.test.tsx` proves every
  key of this folder falls under it.
- `import './flow/register'`: fills the two slots (`HubRows`, `DetailFooter`).

## Keys (`keys.ts`)

`['exit_pass','approvals',{status,...filters}]`, `['exit_pass','gate']`, `['exit_pass','departures']`, `['exit_pass','counts']`.
`approvalsKey` drops empty filters and sorts the departments, so the same choice is one key. The filters live in the screen's state
(kept while it is mounted, never saved).

## Approving and rejecting (5 seconds of Undo)

The decision is made in the pass detail (`ApproverFooter` = the kit's `ApproveBar` + `RejectSheet`, through `useDecide`).

1. `markDecided(id)` (`decisions.ts`): the row in the Pending list **folds away** (`CollapsingItem`) and the Pending count (the
   server's number less the decided passes) goes down. No cache copy is taken: Undo or a refusal just ends the decision and the row
   opens again in place.
2. The write goes into the outbox with `notBefore = now + 5 s` (`useUndoableAction`); the toast "Approved" / "Rejected" offers Undo.
   Undo cancels the entry, so the server never hears of it.
3. After the window the outbox sends `POST /exit-passes/{id}/approve` (or `/reject {reason}`) with the entry id as `Idempotency-Key`.
   - Accepted (`outbox.ts`): the server's pass goes into the cache, the pass leaves the pending lists, the count goes down, the
     decision ends (all in one render, so the row never flashes back) and the module's queries, the Inbox counts and Home are marked stale.
   - Refused for good (a 409 `stale` or `not_pending`, a 403, a 404): the decision ends (the row comes back), the server's sentence is
     shown in a toast, and the queries are read again.

A reject needs a reason: the sheet's button stays off until a chip is chosen (Short-staffed, Clashes with roster, Need more detail,
Other); a note is optional. The reason is cut to 1000 characters (the server's limit) before it is saved.

## The gate

No delay and no Undo: `sendGate` (`outbox.ts`) edits the cache at once (the pass leaves the ready list, says "Let through" or
"Stopped" in Today, the summary moves one pass) and saves the write; with no connection it waits on the phone and goes by itself. A
refusal puts the cache back and shows the server's sentence for 8 seconds (the guard has turned to the next person).

`ScanScreen` reads a plain pass number, `EPID/123`, or an address that ends in `/exitpass/verify/<id>` (`scanCode.ts`), asks
`GET /exit-passes/{id}/verify`, and shows `ScanResultCard`: for `ready` the person, the days, Let through (primary) and Stop (56 pt);
for the other seven results the server's sentence with its icon (`look.ts`), and "Scan another". "Scan another" empties the screen,
the number field and any message, and drops a check still in flight. Stop asks for a reason with the chips of `StopSheet` (the gate's
reason is cut to 255 characters).

Every gate screen counts the pending writes of the module in the offline banner. A shared gate phone persists nothing of this: the
screens read the server on a cold start, and `decisions.ts` and `outbox.ts` register wipe hooks, so "End shift" forgets them.

## Files

`api.ts` (calls and outbox entries), `schemas.ts`, `types.ts`, `keys.ts`, `cache.ts` (what a decision leaves in the lists),
`decisions.ts`, `outbox.ts` (handlers, `sendGate`), `hooks.ts`, `look.ts` (words, pills, result looks), `scanCode.ts`, `register.ts`,
`components/`, `screens/`, `testing/portal.ts` (a stand-in portal for the new endpoints; `openFlow` registers it before part 1's),
`__tests__/`.

## Tests

```
npx jest src/modules/exit_pass/flow --maxWorkers=2
```

`units` (readers, scan codes, words, entries, keys), `module` (manifest, links, notice keys, slots), `outbox` (handlers, cache edits,
wipe), `ApprovalsScreen.flow`, `ApproveFlow.flow` (the detail over the list: Undo, send once, 409, reject), `GateScan.flow` (the eight
results, let through, stop, offline), `GateScreens.flow` (hub and Today), `Footers.flow` (capability hiding, hub rows, Inbox section),
`route`. A decision test waits out the real 5 seconds, so those tests take about 6 seconds each.

## Not checked here (needs a phone)

- The look of the approvals, the gate and the result card against the mockup's phone 5 in light and dark, and at the largest text sizes.
- The camera reading a QR code on a phone screen and on paper, in sunlight, and the torch.
- VoiceOver and TalkBack: the order of the approvals screen, the spoken result card, focus after the sheets close.
- The fold of a row (280 ms) and the morph of the Approve bar on a real device, and under Reduce Motion.
- The date picker inside the filter sheet on a small Android phone.
