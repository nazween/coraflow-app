# Wave C integration

These tests check that the ten Wave C modules fit the route export, the push map, Home and the Inbox. They do not change product code. A mismatch names the owning task from wave-C.md section 15.

Every suite runs from the app repo alone (CI and the TestFlight lane check out only the app). Two cases also compare the copies here with the portal clone at `D:\N.DEV\CoraFlow-portal`, and they are skipped when that clone is not next to this repo: `routes.fixture.json` against `docs/coraflow-native/api-v1/wave-c-routes.json` (in `kit.ts`), and `pushRoutes.fixture.json` against the nine push route classes in `app/Services/V1/Push/Routes` (in `deepLinks.test.ts`).

## Inbox counts

The merged shell reads `GET /inbox/counts` through the notification module. The query key is `['notification', 'counts']` (`useInboxCounts`, used by `src/features/shell/useInboxBadge.ts`). The answer shape is `{ counts, badge, rows }`.

The attendance counter's key on the server is `attendance.to_sign` (`AttendanceInboxCounter::key()`). The attendance manifest reads `counts['attendance.to_sign']` first, and `counts.attendance` when that key is absent. That is the difference wave-C.md section 18 risk 2 describes. Both shapes are read, so nothing is missing. `inbox.test.ts` checks this through `attendance.inbox.count` and through `registry.inboxSections`, for a person with `attendance.sign`.

A sheet notice also invalidates `['inbox', 'counts']`. The shell does not read that key. The Inbox tab still refreshes, because the same notice includes `['notification', 'counts']`. The dual read belongs to C-APP-ATT-01. No later task is required for the number to show.

## Contract

`contract.test.ts` names every function export of the 19 Wave C `api.ts` files in one table. A request function is called with sample arguments and must send at least one request; a call that throws before it sends, or does not settle, fails. Each request must match a method and path of `routes.fixture.json` (a copy of the portal route export). A helper that builds a download path, a URL or an outbox entry must send nothing, and its path is matched too. A helper listed as pure must send nothing. An export missing from the table fails the test.

One request leaves the Wave C export on purpose:

| Module file | Function | Request | Owner | Why |
|---|---|---|---|---|
| `fsms/admin/api` | `staffSearch` | `GET /events/staff-search` | C-APP-FSMS-02 | The FSMS access picker uses the Wave B events staff search. That route needs `event.create`, so an FSMS admin without it gets the server's refusal in the picker. |

It is in `KNOWN_CROSS_WAVE` and in a `test.failing` case, so the build stays green and the gap stays visible. If it is fixed, or another request leaves the export, the suite fails until the table and this list change.

## Home

`home.test.ts` gives each Home card the capabilities of the role it is shown to. For the three admin cards (audits, housekeeping, ledger alerts) it also renders the screen with those capabilities (the screen's own gate opens: `audit.access`, `hk.admin`, `city_ledger.admin`) and without the admin capability (the forbidden state shows).
