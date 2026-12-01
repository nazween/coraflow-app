# Buggy maintenance (`buggy`)

Requests for the buggy and the maintenance team (Gardening & Maintenance): a person's own requests, a new request, one request with
its progress, Cancel, and the maintenance team's update (status, assignee, notes). Wave B, task B-APP-12. Parity rows BUG-01 to
BUG-05.

```
src/modules/buggy/            this folder
src/app/m/buggy/              _layout.tsx, index.tsx, new.tsx, [id].tsx
```

| Route | Screen | What it shows |
|---|---|---|
| `/m/buggy` | `screens/RequestsScreen.tsx` | status chips with their numbers, "Ask for maintenance" (`buggy.request`), the department banner, a row for each request. `?status=pending` opens on a chip |
| `/m/buggy/new` | `screens/NewRequestScreen.tsx` | reason, location, priority. `?retry=<outbox entry id>` reopens a request the server refused |
| `/m/buggy/<id>` | `screens/RequestDetailScreen.tsx` | who asked, the facts, the progress line, "Cancel request" (`can.cancel`), "Update request" (`can.manage`) |

Each screen draws its own `NavBar` with Back and its own offline note: pushed `/m/` screens cover the tab bar and the shell's global
banner. Every screen has loading (skeleton), empty, error with "Try again", offline with nothing saved, the saved answer under the
offline note, and no access. The detail is not a native modal (`REQUEST_DETAIL_SCREEN_OPTIONS`): the confirm question and the
manager's sheet are drawn in the app's root view and would show behind a UIKit modal.

## Who sees what

`GET /buggy-requests` answers a person's own requests, or every request for a manager (`buggy.manage`: Admin and the department
Gardening & Maintenance). The row shows who asked only for a manager. The server decides; the app hides what it would refuse:
"Ask for maintenance" needs `buggy.request`, "Cancel request" needs `can.cancel` of the record, "Update request" needs `can.manage`.
A manager does not file requests unless they also hold `buggy.request`.

## The department's one open request (`hooks.ts`: `useDepartmentRequest`)

A department has one open request (pending, assigned or in progress) at a time. The app looks in the first page of what the person
may see for an open request filed by the person or by somebody of the same department. On the list's All chip that page is the list
on screen itself (no second request; pull to refresh and the notices keep it fresh). Elsewhere (another chip, the new-request
screen) it is asked under `['buggy','open']`, showing the cached All list meanwhile. When there is one, the list and the
new-request screen show the banner "Your department already has an open request." (it opens that request) and switch the button
off. Only the newest 25 requests are searched, so a manager's older open request is missed and the 409 sentence shows instead.

While a new request of this phone is still on its way (waiting or being sent), "Ask for maintenance" is off and the form says
"Your last request is still being sent." and cannot be sent: the server would refuse a second one. An ordinary person sees only their own requests, so a colleague's open request is not found this way:
the server answers 409 `active_request_exists` and the app says the same sentence (below).

## The three writes (`api.ts`, `outbox.ts`, `cache.ts`)

Every write is an outbox entry (kinds `create`, `cancel`, `update`), so it works without a connection and a lost answer never makes a
second request, WhatsApp message or e-mail to the maintenance team: the entry id is the `Idempotency-Key`.

- **create** changes nothing in the cache. The list shows the entry as a "Sending" row at once. A refusal for good (409, 403, 422)
  makes it an error row ("Not sent", the sentence, Dismiss; pressing it reopens the form with what was typed). A **429** (three new
  requests an hour) is not a refusal: the outbox keeps the entry and tries again later with the same key, and the row says "You are
  sending requests too quickly. Try again in a few minutes." meanwhile.
- **cancel** and **update** change every cached copy at once (status, pills, progress line, the Cancel row) and keep the cache as it
  was by entry id. A refusal puts it back, asks the lists again and says the sentence in a toast.
- **Sentences** (`format.ts`): 409 `active_request_exists` on a new request, "Your department already has an open request."; 429,
  "You are sending requests too quickly. Try again in a few minutes."; 409 `in_progress` on a cancel, "This request is already being
  worked on."; a manager's 409 `active_request_exists` is the server's own sentence (the request is another department's).
  Anything else is the server's sentence, or words made from the status and code.

The handlers know no screen: they write into the query client of the last screen that called `useBindBuggyClient()`.

## The progress line (`format.ts`: `progressSteps`)

Pending, Assigned, In progress, Completed in `ApprovalRoute`: the steps before the status are done, the status waits now, the rest
wait. A cancelled request shows the steps it reached and then "Cancelled" as the rejected step. The kit draws the words under each
step ("Approved", "Waiting for a decision"); `describeProgressStep` gives a screen reader words that fit a request instead.

## The manager's sheet (`components/ManageSheet.tsx`)

Status (five chips), "Assigned to" (a second pane of the same sheet, because a second sheet would close the first), and notes. The
people come from `assignees` of the detail answer, which only a manager gets. The PATCH carries the status, the assignee only when
somebody new was chosen, and the notes only when they changed: the server cannot clear either. A save that changes nothing closes.

## Inbox, Home and links

- Inbox section "Buggy requests" (`buggy.manage`, count `buggy.pending`): `components/InboxSection.tsx` draws the first three pending
  requests (`['buggy','inbox']`) and "See all" (`/m/buggy?status=pending`); the host draws the title and the count.
- No `quickAction`: Home's Buggy tile and its "Needs you" row open `/m/buggy`.
- `onNotice` makes the whole module stale and the Inbox counts (`['notification','counts']`). Home's summary has no buggy number.
- Links: `/buggy` to the list, `/buggy/create` to the form, `/buggy/<id>` to the request.

## Tests

`__tests__/`: the manifest, schemas, mappers, cache, the three screens and the Inbox section through the harness (`testing/portal.ts`
is a stand-in for the portal's buggy routes, `testing/open.tsx` opens a screen against it), and the routes through the real app.
