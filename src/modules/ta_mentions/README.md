# Reviews (`ta_mentions`): TripAdvisor guest mentions

Wave C, section 12; parity rows TA-01 to TA-08. The server side is described in
`docs/coraflow-native/api-v1/ta-mentions.md` of the portal repository.

A manager logs which staff members guests named in reviews (`ta_mentions.log`). Everybody who is signed in sees their own
count (`ta_mentions.access`). The launcher tile needs `ta_mentions.menu`; the quick action is for everybody.

## Screens

| Route | Screen | Who may open it | What it does |
|---|---|---|---|
| `/m/ta_mentions` | `screens/LogMentionsScreen.tsx` | people who may log | The form: month, optional period label, rows of person and count. Save posts the batch and opens it. Under it: the five newest batches. Anybody who may not log is sent to My mentions. |
| `/m/ta_mentions/batches` | `screens/BatchesScreen.tsx` | people who may log | Every batch, 20 a page, newest first. |
| `/m/ta_mentions/batches/[id]` | `screens/BatchScreen.tsx` | people who may log | One batch with its ranked entries. Edit and Delete only when the server says `can_edit`. |
| `/m/ta_mentions/batches/[id]/edit` | `screens/EditBatchScreen.tsx` | the author, or an Admin | The same form, filled from the batch. |
| `/m/ta_mentions/mine` | `screens/MyMentionsScreen.tsx` | everybody who is signed in | The running-period total as a large numeral, the totals by month, and the history. |

The route files in `src/app/m/ta_mentions/` only render these screens. Other modules reach them by route (the Home card
opens `/m/ta_mentions`, the quick action `/m/ta_mentions/mine`); the website's three pages open them too (`links` in
`module.ts`).

## Files

- `module.ts` the manifest. `onNotice` makes every query of the module stale, and names two lists of other modules
  (`['home','summary']` and `['feed','list']`, wave-A.md 2.5). There is no outbox kind: logging is online only.
- `api.ts` one function per endpoint; every answer is checked by `schemas.ts` before a screen sees it.
- `keys.ts`, `hooks.ts` the query keys and the query hooks; `refreshTaMentions()` after a write.
- `schemas.ts` the zod schemas, the mappers, and the rules of the form (`batchFormSchema`); `batchBody()` and
  `positionsInBody()` say what a save sends and where each row is in it.
- `refusal.ts`, `useSaveBatch.ts` what a refused write shows, and the one way a batch is saved.
- `components/MentionRow.tsx` one row of the form; `components/BatchForm.tsx` the form; `components/BatchRow.tsx`
  one batch in a list.
- `navigation.ts` the routes of the module as plain text, and `useGoBack`: back one screen, or to a fallback when a link
  or a push opened the screen with nothing under it (the Home tab by default; the log form for the list, and the list
  for a batch).
- `testing/portal.ts` a stand-in for the eight endpoints, and `testing/fakeScreens.tsx` the stand-in screens of the route
  files' test. For tests only.

## Rules the screens keep

- **Online only.** A new batch posts to the staff feed and tells all staff, so nothing waits in the outbox. Without a
  connection Save and Add person are switched off and the banner says why.
- **One save, one batch.** A save whose answer never arrived is sent again under the same `Idempotency-Key`, so the
  server makes one batch and one feed post. Any answer the server gave ends that request: the next save has a new key.
- **After a write on this phone** every query of the module is made stale, and so are the Home summary and the Feed list
  (the same keys as `onNotice`): with realtime off nothing else tells Home and the Feed.
- **No person twice.** The picker leaves out the people on the list, and the form keeps the rule too (by id).
- **Shown order and sent order.** Rows are shown highest count first; rows with the same count keep the order they had on
  screen. The body goes by count too, highest first, but rows with the same count go in the order they were added, which
  is not always the order on screen. The server numbers the rows of the body, so a message it puts on
  `entries.2.mention_count` lands under the row that is third in the body (`positionsInBody`), whichever row is third
  on screen.
- **A 422 lands under its input** (month, period label, a row's person, a row's count). Anything else is one banner
  above Save. A 403 on an edit or a delete says "You can only change mentions you posted".
- **The edit starts from the server**, never from a copy on the phone, because it sends the whole form. So the edit form
  says it is offline whenever it has no connection before its own read came back, saved copy or not.
- **My mentions paints its numeral from `GET /ta-mentions/current`**, a small answer, before `GET /ta-mentions/mine`
  arrives; the running total of `/mine` is the one that stays.
- **A delete takes the person back** to the screen under the batch, unless they left the batch screen while the delete
  was on its way.
- **Offline:** saved lists and details stay on screen with a banner; with nothing saved, the screen says so and offers
  "Try again".

## Tests

`npx jest src/modules/ta_mentions --maxWorkers=2`. The mappers, the manifest and the form rules are unit tests
(`api`, `module`, `schemas`); every screen has a flow test on the stand-in portal (`LogMentionsScreen`,
`EditBatchScreen`, `BatchScreen`, `BatchesScreen`, `MyMentionsScreen`); `routes` checks that each route file renders its
screen with the parameter of the route; `app.flow` starts the whole app and lets its own router open the routes.
