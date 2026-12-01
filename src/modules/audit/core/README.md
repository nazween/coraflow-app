# CoraAudit core (task C-APP-AUD-01)

What the other five audit tasks (runner and report, actions and issues, templates, analytics and settings, schedules and training) import.
They never edit these files. All paths are under `src/modules/audit/`.

| File | What it gives |
|---|---|
| `api.ts` | `auditRead<T>(action, params?, {signal})`, `auditWrite<T>(action, body?, {idempotencyKey})`, `auditUpload(form, {idempotencyKey})`; `READ_ACTIONS` (38) and `WRITE_ACTIONS` (37) with the `AuditReadAction` and `AuditWriteAction` unions (an action in neither list is a type error); `isReadAction`, `isWriteAction`; `readQuery`, `encodeInput`, `base64UrlEncode`. Answers are `{data, meta: {tz, datetime_format}}` and keep the website's keys. |
| `keys.ts` | `auditKeys.*` (every key starts with `audit`) and `auditNoticeKeys(notice)` for the manifest. |
| `schemas.ts` | Lenient zod schemas and `parseX` readers: `InspectionSummary`, `Inspection` (get_inspection), `TemplateSummary`, `ActionSummary`, `IssueSummary`, `AuditUser`, `AuditEmployee`, `AuditLocation`, `UpcomingInspection`, `ActivityRow`, `Dashboard`, `SearchResult`, `CreatedInspection`; `toNumber`, `toId`, `toFlag`. A row without an id is dropped from a list. |
| `dates.ts` | `auditDateTime`, `auditDay`, `auditDate`, `auditTime`, `auditYmd`, `auditIso`, `auditInstant`, `isAuditPast`, `auditDuration`, `toAuditDateTime`, `toAuditDate`; `zoneOf(meta)` reads `meta.tz`. |
| `outbox.ts` | The handlers of `answers.save`, `photo.upload` and `inspection.complete`; the entry builders `answersSaveEntry`, `batchAnswers` (300 a request), `photoUploadEntry`, `completeEntry`; `bindAuditClient` / `useBindAuditClient()` (call it in the runner so the handlers can refresh the cache). |
| `rejections.ts` | `useInspectionRejection(id)`, `getInspectionRejection(id)`, `clearInspectionRejection(id)`: the `inspection_locked` and `inspection_missing` refusals, kept by inspection id in memory. |
| `core/pickers.tsx` | `useAuditUsers()`, `useAllEmployees()` (10 minutes, never on disk) and `AuditPersonPicker` (single or multi; `source` `employees` or `users`). The picker reads a list into the same cache entry as the hooks and marks it `persist: false` too. |
| `core/routes.ts` | Route builders (`runRoute`, `reportRoute`, `inspectionRoute`) and `routeForWebUrl`. |
| `core/format.ts` | Pure words and groupings: `dashboardTabs` (the "All" tab and one per template family), `villaLabel`, `scoreText`, `inspectionTitle` / `inspectionSubtitle` / `inspectionDay` / `inspectionSpoken`, `upcomingTitle` / `upcomingSubtitle` / `upcomingIsLate` / `sortUpcoming`, `activityText`, `asOfText`, `statusWords`, `searchHitStatus`, `searchHitSubtitle`. |
| `core/data.ts` | The reads of the core screens, each checked with a schema: `fetchDashboard`, `fetchInspectionsPage` (limit and offset), `fetchUpcoming`, `fetchTemplates`, `fetchLocations`, `fetchSearch`; and the two online-only writes `startInspection`, `deleteInspection`. |
| `core/menu.ts` | `AUDIT_SECTIONS` (the section pages with their icons, subtitles and capabilities) and `visibleSections(can)`. |
| `core/hooks.ts` | `useDeleteInspection()`, which answers `(id, opener?)` (`audit.all`, a destructive `confirm()` online only; pass the Delete button that asked as `opener`, so a screen reader returns to it), `useGoBack(fallback)`, `useOpen()`, `isForbiddenError`. |
| `core/components/InspectionRow.tsx` | `InspectionRow` and the `InspectionStatusPill` / `ScorePill` of a list row. The row's `onDelete(inspection, opener)` receives its own Delete button, to hand to `useDeleteInspection`. `ScorePill` is drawn by the module (the kit's `Icon` and `Text` with `tabular`, on the kit `Pill`'s box and colours), because `Pill` cannot ask for equal-width digits; `__tests__/InspectionRow.test.tsx` keeps it equal to the kit's `Pill`. |
| `core/NewInspectionSheet.tsx` | The New inspection sheet; other screens may open it. |
| `core/testing/` | `installAuditRoutes(server, seed)`: a stand-in gateway for tests with state and `portal.overrides['read:<action>' or 'write:<action>']`; `openScreen` and the capability sets `INSPECTOR_CAPS`, `MANAGER_CAPS`, `ADMIN_CAPS`, `VIEWER_CAPS`. The made-up rows (`rawInspection`, `rawTemplate`, `rawSchedule`, `rawActivity`, `rawUser`, `defaultTemplates`, `defaultLocations`, `TEST_META`) are in `core/testing/fixtures.ts`, which loads nothing of the app: a pure test (a schema, a formatter) imports them from there. |

Facts worth knowing:

- The runner (`/m/audit/run/[id]`) is a screen of the audit stack, full screen with no tab bar and no swipe to go back (`src/app/m/audit/_layout.tsx`), and NOT a native modal: on iOS a native modal covers the root view where the app's sheets and toasts are drawn, so the runner's sheets, its toasts and the report pushed over it would open behind it. The runner draws its own bar; the Android back button leaves it as it leaves any screen.
- `complete_inspection` reads `inspection_id` (not `id`); `completeEntry()` writes it that way.
- `create_inspection` answers `{existing_id, message}` with HTTP 200 when the person already has that template in progress.
- Lists page with `limit` and `offset`; the inspections list uses the offset as its cursor.
- `get_all_employees` sends no staff ID, so the picker uses `users.id` as text in its place for that list.
- The dates are the website's wall-clock text; always read them through `dates.ts`.
- The search answers a status as the website writes it (`"In_progress"`): `searchHitStatus` and `searchHitSubtitle` turn it into a pill or plain words.

## What the outbox handlers do

The runner enqueues; these handlers only react to the outbox (`src/lib/outbox`):

| Kind | Path | done (`onDone`) | refused for good (`onRejected`) |
|---|---|---|---|
| `answers.save` | `POST /audit/write/save_answers` | asks again for that one inspection, `['audit','inspection',id]` | keeps a `inspection_locked` / `inspection_missing` refusal |
| `photo.upload` | `POST /audit/upload` | the same | the same |
| `inspection.complete` | `POST /audit/write/complete_inspection` | that inspection, the lists, the dashboard and Home's summary | the same |

"Asks again" is `invalidateForNotice`: a query that is on screen is read again, the others are only marked stale. So the cached inspection
always holds what the server stored (a batch with the score it kept for each answer, a photo with its server address and id). The runner
keeps its draft over the cached copy, because a change still waiting on the phone is newer than the server.

A refusal the runner must act on is kept in `rejections.ts` as `{kind, inspection_id, reason, message}`; the runner reads
`useInspectionRejection(id)` when it mounts, so it reacts even when the refusal arrived while it was closed. The reason is the answer's
`reason` (`inspection_locked`, `inspection_missing`), and a Complete's bare 404 "Not found" counts as `inspection_missing`. Any other
refusal (a 422, a 403, a 409 `stale_question`, a 404 `answer_missing`) is said in a toast and not stored. A write that waited on a refused
one (`dependsOn`) dies silently: the first refusal already says why.

`photoUploadEntry()` cuts a caption to 255 characters, the most the website's upload takes, so a long note never makes the photo's entry
die with a 422.

**Bind the query client in the runner.** The handlers know no screen; they use the client of the last screen that bound one. Call
`useBindAuditClient()` (or `bindAuditClient(client)` before an enqueue) in the runner and the report, as the core screens do. With no client
bound nothing is refreshed and nothing throws.

For the keys: the runner may build its access key from the core's inspection key (`[...auditKeys.inspection(id), 'access']`). A
done batch or photo, a refusal and a delete all match that key too, because they work on the whole `['audit','inspection',id]` family.

## Testing a later audit screen

`core/testing/open.tsx` opens one screen through the harness against the stand-in portal:

```tsx
const { app, server, portal } = await openScreen(<MyScreen />, { caps: MANAGER_CAPS, portal: { inspections: [...] } });
portal.overrides['read:get_actions'] = forbidden();      // one answer you decide yourself
```

The stand-in answers the reads the core screens use (`dashboard_stats`, `get_inspections`, `get_templates`, `get_locations`,
`get_upcoming_inspections`, `get_users`, `get_all_employees`, `get_actions`, `search`) and the writes `create_inspection`,
`delete_inspection`, `complete_inspection`, `save_answers`. Add the actions your screens call with `portal.overrides`, or register your own
route before `openScreen` (the fake server answers the first route that matches).
