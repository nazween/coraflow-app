# Tasks (`task`)

The staff app's tasks: three lists with open counts, a task with its status chips, comments, audit photos, Edit and Delete, a new-task
form and an edit form, and the Tasks section of the Inbox. Wave B plan 3.6, task B-APP-11, parity rows TASK-01 to TASK-08. The server
side is `docs/coraflow-native/api-v1/task.md` in the portal repo.

A task has an assignee (`assigned_to`) and an assigner (`assigned_by`). Both may open it, comment and change its status
(`can.view`, `can.comment`, `can.status`); only the assigner may edit and delete it (`can.edit`, `can.delete`). Anybody else gets 404,
which the app shows as "We couldn't find that task". The app only hides what the server's `can` says no to; the server enforces it.

## Routes

| Route | Screen | Needs |
|---|---|---|
| `/m/task` (`?tab=to_me\|by_me\|history`) | `TasksScreen`: a segmented control (To me, By me with their open counts, History), a search on the title, a filter sheet, a `CursorList` | `task.access` |
| `/m/task/[id]` | `TaskDetailScreen`: facts, people, notes, audit photos, status chips, Edit and Delete, the comments and their box | `task.access`, and what the server lets the person see |
| `/m/task/new` (`?retry=<entry id>`) | `TaskFormScreen`: a new task, or a refused one again | `task.create` |
| `/m/task/[id]/edit` | `EditTaskScreen` (the same form) | `can.edit` of the task |

A route file only renders a screen. An id that is not digits is a missing task, never an empty form. Home's tiles `tasks` and `my_tasks`
and the "Needs you" row `task.open` open `/m/task`; the manifest has no `quickAction`. The web paths `/tasks` and `/tasks/:id` open
`/m/task` and `/m/task/:id`.

## Files

```
module.ts        the manifest: id task, order 60, Inbox section, notice keys, links, outbox handlers
keys.ts          query keys: ['task','list',{scope,...}], ['task','detail',id], ['task','comments',id], ['task','counts']
api.ts           reads, taskQuery() (the filters as the server reads them), and the six writes as outbox entries
schemas.ts       zod parsers for what the server sends, and the form's rules
types.ts         Task, TaskDetail, TaskComment, TaskCounts, TaskFilters, TaskFields
status.ts        status and priority to label, tone and icon ("Canceled" in the API is "Cancelled" on screen)
format.ts        days, due notes, the other person of a row, row labels
cache.ts         optimistic edits of the cached lists, detail, counts and thread, and putting them back
outbox.ts        the handlers, and what the screens call to write
rejections.ts    what the server said about a refused write, in memory, by entry id
hooks.ts         queries, navigation, the writes still on the phone
screens/         TasksScreen, TaskDetailScreen, TaskFormScreen (and EditTaskScreen)
components/      TaskRow, StatusChips, CommentThread, CommentComposer, PhotoPager, InboxSection, FilterSheet, PendingRow,
                 PriorityPill, PersonRow, TaskFields, DetailFrame, StateFrame
testing/         a stand-in portal (portal.ts), openScreen (open.tsx) and small actions, for tests
__tests__/       unit tests (schemas, api, status, cache, manifest, layout) and flow tests for each screen group
```

## The lists

"To me" is the open tasks given to the person, "By me" the open tasks they gave out, History the closed ones of either kind. The
counts over the control come from `GET /tasks/counts` and follow the module's notices (and the person's own status taps, at once).
Each row has the title, the other person ("From ..." on To me, "To ..." on By me, whichever is not the person on History, "Given to
yourself" for a task they gave themselves), the priority as a pill with an icon and a word, the due day, and an "Overdue" pill while
the task is open and late. The status shows too when it is not the plain Pending, and always on History.

The search runs 300 ms after the last key. The filter sheet narrows by status (only Completed and Cancelled on History), priority, and
the two due days; on "By me" also the person, through the people picker (the sheet closes while the picker is open and comes back
with the person chosen, because only one sheet can be open). Filters apply with "Show tasks".

## Writes: the outbox

Nothing is sent from a screen. Each write is an outbox entry of kind `create`, `update`, `status`, `delete`, `comment_add` or
`comment_remove`; the entry id is the `Idempotency-Key`, so a lost answer never makes a second task or comment.

- **status**: a tap on a status chip changes the chip, the lists and the counts at once (a finished task leaves "To me"), plays the
  selection haptic (the chip does) and shows "Marked as completed" with Undo for 5 seconds (`useUndoableAction`). The entry waits
  5 seconds in the outbox: Undo cancels it, so the server never hears of it, and puts the cache back. A refusal (409 `stale`, 403, 404)
  puts it back and the server's sentence shows as a toast.
- **create**: the form saves the entry and goes back. "By me" shows it at once as a "Sending" row, and a refused one as a "Not sent" row
  with the server's sentence; pressing it reopens the form with the values (`/new?retry=<id>`, a 422's messages under the fields), and
  "Dismiss" forgets it. The sentence is kept in memory only; after a restart the row words the refusal from its status and code.
- **update**: only the fields that changed are sent; the lists and the detail show the change at once; a refusal puts them back.
- **delete**: asks first; the task leaves the lists at once; a refusal puts it back.
- **comment_add**: the thread shows the comment as "Sending..." from the outbox, offline too. When the server answers, the comment goes
  into the thread. A refused one stays with "Not sent. Tap to try again."; a tap sends it again (a new entry with the same words, the old
  one forgotten) and a long press asks before throwing it away.
- **comment_remove**: a long press on one's own comment asks first ("Delete this comment?"), then it leaves the thread at once. There
  is no delete on somebody else's comment; a screen reader gets a "Delete comment" action on one's own.

Every handler ends by marking the module's queries, the Inbox counts and Home's summary stale (`afterWriteKeys`).

## The detail and the keyboard

`DetailFrame` is the frame of the detail: a solid bar with Back, a scroll area, and the comment box pinned under it. It follows the
keyboard behaviour of the workflow kit's `FormScreen` (a keyboard view with no offset, the safe-area gap only while the keyboard is
down), so the box rides on top of the keyboard. The box takes 5000 characters and says how many are left from 500 on. After a send the
keyboard stays up and the thread scrolls to the end.

A task opens at once with what a list row already knew (`placeholderData`); its notes show a skeleton until the task itself is read, and
the edit form waits for it, so saving never looks as if the notes were empty. Audit tasks (`is_audit`) are ordinary tasks with photos
(`PhotoPager`: a horizontal pager with dots, one adjustable control for a screen reader, a full-screen view on a tap). Opening the audit
itself is Wave C.

## The Inbox section

`InboxSection` draws only the rows (the host draws the title and the count `task.open`): the first three open tasks given to the
person, from the same query as the "To me" tab, and "See all" to `/m/task`. A notice refreshes it with the lists.

## Notices

A `task` or `comment` notice makes the lists, the counts, the task and its thread stale, plus `['notification','counts']` and
`['home','summary']`. A notice with no id makes every task stale.

## Tests

`__tests__/`: unit tests for the schemas, the filter query and the entry builders, the status and priority words, the cache edits, the
rejections and the manifest; flow tests for the lists, the detail (status with and without Undo, comments offline and retried, deleting
one's own comment only, a stranger's deep link), the form (new, edit, refused), the Inbox section and the "Sending" and "Not sent" rows;
a layout test. They use the stand-in portal in `testing/portal.ts` (`installTaskRoutes`, `toMe`, `byMe`, `strangers`, `comment`) and
`testing/open.tsx` (`openScreen`, with `offline` for a cold start with no connection and `hold` to prepare state before the screen shows).
