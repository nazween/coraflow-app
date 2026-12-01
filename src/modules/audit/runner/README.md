# CoraAudit runner and report (task C-APP-AUD-02)

`/m/audit/run/[id]` (the inspection runner) and `/m/audit/report/[id]` (the report). Both are screens of the audit stack: no tab
bar, and each draws its own bar. The routes under `src/app/m/audit/` are thin and render from here. The core files of the module
(`../api.ts`, `keys.ts`, `schemas.ts`, `outbox.ts`, `rejections.ts`, `dates.ts`) belong to C-APP-AUD-01: imported, never edited.

| File | What it is |
|---|---|
| `access.ts` | Who may open the runner: the rule applied to the server's answer (`decideGate`). The 120 minutes are the website's. |
| `api.ts` | `getInspectionAccess(id)`, `fetchInspection`, and the online-only writes: `deleteInspectionPhoto`, `saveAnnotatedPhoto`, `saveSignature`, `sendInspectionReport`, `fetchReportStatus`, `fetchEmailTemplates`; the paths of the access route and the PDF; `isNotFound`. |
| `schemas.ts` | The access answer, the answers of sending a report, the saved e-mail templates, and the zod form of "Send report". |
| `batching.ts` | The pure rules of the answer batches: `mergeBatch`, `chunk` (300 a request), `planFlush` (replace or follow, and a defaults batch). |
| `draft.ts` | The draft of an inspection (`useRunnerDraft`): answers, notes and photos kept on the phone with `useDraft('audit:draft:' + id)`; what is forgotten once the server holds it. |
| `queue.ts` | `useAnswerQueue`: sends the draft through the outbox kinds `answers.save`, `photo.upload`, `inspection.complete`. |
| `questions.ts` | The question types, the template's options and scores, the conditional logic, what blocks Next, the steps of the walk. Pure. |
| `useRunner.ts` | Everything the runner shows and does for one inspection, over the draft, the queue and the questions. |
| `annotation.ts` | The red marker's paths and the picture sent to `save_annotated_photo` (Skia). |
| `report.ts` | The flagged items of a report, the PDF file name, the words of the e-mail. Pure. |
| `components/` | `AnswerTiles`, `QuestionView` (one control per type, the list editor, the saved line, the error), `EvidenceArea` (photos and note), `PhotoAnnotator`, `SignatureSheet`, `SectionList`, `ScoreBar`, `Attention` (shake or flash), `SendReportSheet`. |
| `screens/RunnerScreen.tsx`, `screens/ReportScreen.tsx` | The two screens. |
| `testing/` | For the tests only: made-up rows (`fixtures.ts`) and `openRunner` / `openReport` (`open.tsx`). The app never imports it. |

## The question types (every type the website's runner renders)

Read from `public/audit/js/inspection-runner.js` of the portal. The answer is always in the website's own format, so the website
shows what the app stored.

| Type | Control | `answer_value` | Score sent |
|---|---|---|---|
| `yes_no_na` | Three tiles with their own icon (tick, cross, dash) or the template's own options | the option's text | `options_json.scores[option]`, else 1 for Yes, 0 for No, none for N/A |
| `dropdown` | Tiles, one per option | the option's text | the template's score for the option, else the question's weight |
| `text` | Text area | the text | none |
| `number` | Number field, with the unit of `options_json.unit` | the number as text | none |
| `date` | Date field | `Y-m-d` | none |
| `datetime` | Date field and time field | `Y-m-dTHH:mm` (the website's `datetime-local` value) | none |
| `slider` | Stepper between the minimum and maximum of `options_json` (default 0 to 10, step 1) with a bar | the value as text | none |
| `checkbox` | One check row per option | the ticked option **indexes** joined by `||` (`"0||2"`); older option texts are read too | the scores of the ticked options added up |
| `checkbox_timed` | A list of items: a name, a flag, and a tick with a time for each option, Check all / Uncheck all, photos | JSON list `[{text, flagged, checks: {option: {checked, timestamp}}}]` | none |
| `snagging` | A list of items: a text, a flag, photos | JSON list `[{text, flagged}]` | none |
| `snagging_choice` | A list of items: a text, a flag, a choice from tiles, photos | JSON list `[{text, choice, flagged}]` | the template's scores of the choices added up |
| `photo` | The photo and note area (the photos are the answer) | none | none |
| `signature` | The signatures of the inspection and a Sign button | none | none |
| `section_header` | A step of its own: a divider with the section's name | none | none |
| `instruction` | A step of its own: a note | none | none |

A question hidden by the template's logic (`logic_json`: `enabled`, `condition` any or all, `action` show or hide, the
`equals`, `not_equals`, `not_empty` and `is_empty` operators) is left out of the walk, as on the website. A type this app does not
know is answered with a text field, as the website's runner does.

There is no slider component in the app's dependencies, so a slider question has a stepper. The icon set has no flag, image,
list, send or trash glyph: the nearest ones are used (`alert` for a flag, `camera` and `plus` for a photo, `menu` for the
sections, `mail` to send, `x` to remove, `copy` for the attached PDF).

## What stops Next

- A **required** question that was not answered: "This question is required. Answer it to move on."
- An answer the **template marks as needing evidence** (a No on an auto-fail question, or an option in `options_json.flagged`)
  when the question has neither a photo nor a note: "Add a photo or a note so the team can see what needs fixing."

The sentence sits between the saved line and the photo and note area, next to the control it is about (REVIEW.md C3), the error
haptic plays, and the control shakes. Under Reduce Motion it does not shake: it flashes its danger colour instead. An answer that
needs evidence opens the photo and note area by itself.

An optional question may be skipped, as on the website. Complete refuses while a required question is unanswered and takes the
person to the first one.

## Offline

- The route asks `GET /audit/inspections/{id}/access` first when online and keeps the answer next to the inspection
  (`[...auditKeys.inspection(id), 'access']`). `editable: false` opens the report instead: no draft is made. Offline the kept answer
  is used; with none kept the runner opens, and the server's `409 inspection_locked` on the first save is the safety net.
- A yes/no question the template gives a default (`options_json.default_answer`) and that nobody answered is shown as answered
  and sent first, once, as `save_answers` with `mode: defaults`. The server stores that only where the question still has no
  answer. A question hidden by its logic is included, as on the website: the score is worked out from the stored rows.
- Answers live in the draft. A change is sent 700 ms after typing stops and on Next, as a batch (`save_answers`, at most 300 a
  request). While the newest answers batch of the inspection is still waiting and was never tried, it is taken back and replaced
  by the merged batch, even when a photo was queued after it. The outbox sends one entry at a time, oldest first, so the merged
  batch still goes out after that photo. A photo first lets the answers made before it go out, so it never overtakes them. A
  batch that was already tried cannot be taken back (the server may have stored it): the change then follows it in a second batch
  that waits for the first.
- A photo is shown at once from its local file (shrunk by `pickImage` to 1600 pixels) and uploaded as multipart with
  `inspection_id`, `question_id` and `type inspection_photo`. Deleting a photo the server holds is online only.
- Complete waits for the waiting batch (or, with no batch, the waiting photo) through `dependsOn`, then opens the report with
  `replace`, so Back from the report never reopens a finished inspection. Online it says the inspection is being completed (the
  server has not answered yet); offline, that it will be completed when the phone is back online. A second tap while the
  Complete is being asked for or queued is ignored. Limit: the outbox takes one `dependsOn`, so the Complete waits on the newest
  batch only. The outbox sends in order, so the photos queued before it still go first, but a photo refused for good does not
  stop the Complete (it stays on screen with "Upload failed").
- Each question remembers in the draft the batch that carried its answer (`sent`). Once that batch has left the outbox it was
  delivered: the answer is never sent again from the draft, and once the copy of the inspection in hand was read after the
  delivery was seen, the server's copy wins (an answer corrected meanwhile on the website or another phone is not replaced).
  Only an answer that was never queued, or whose batch was refused and then sent again with "Try again", counts as unsent.
- The report forgets the draft once the inspection is completed and nothing of it is in the outbox (waiting or refused).
- A note cleared on the phone is kept in the draft as an empty note and sent as `notes: null`.
- Offline with an inspection (or a report) this phone never opened, the screen says so with "Try again" instead of a skeleton.
- `inspection_locked` makes the runner read-only and offers "Open report"; from then on the route opens the report.
  `inspection_missing` drops the draft, says the server's sentence and closes the runner.
- Marking up a photo (Skia, red marker, Undo, Clear) and signing are online only, and the message says so before anything opens.

## Decisions taken here

- **The score is the server's.** The gateway gives no running score for an inspection in progress (the website scores it at
  Complete), so the runner shows the score of `get_inspection` with a dash until there is one, the count of questions answered,
  and an "Updating" mark while a batch is on its way (not next to a dash). Nothing is scored on the phone. Open item for the
  owner: a running score needs a score field in the answer of `save_answers` or `get_inspection`.
- **A flag is shown with an icon and a word** ("Flagged" on a danger pill, and the control reads "Remove flag"), for the
  question and for each list item, never by colour alone. Choosing an option only ever sets the flag, as the website's `irAnswer`
  does: a flag set by hand stays until it is taken off.
- **Removing a list item** discards the photos of this phone of that item and moves those of the items after it up one item;
  an upload that was never tried is queued again with the new caption, one on its way keeps its old one.
- **The report is built from `get_inspection`**, as the website's report page does. `client_report` is a diagnostic that answers
  `{}` (audit.md, note 1).
- **The e-mail asks the connection first**, then confirms. The message can be read with nothing over it, and nobody is asked to
  confirm what cannot happen.
- A kept answer the server never shows (a question that left the template) is offered once per opening, not after every refetch.
- A draft is kept until the server is seen to hold the same value, note and flag, so a refetch under a waiting batch never makes
  an answer flicker back.

## Tests

`__tests__`: the pure parts (`batching`, `questions`, `draft`, `schemas`, `api`, `access`, `report`) and the two screen flows.
Two things about the harness matter there, and are written in `testing/open.tsx`:

- the storage is emptied after each test but not awaited, so a draft saved as a screen goes away can land afterwards;
- the connection monitor of `@/lib/net` is not the one the shell uses, so the helper hands it the harness's fake.

Not checked on a phone: the marker's export to Skia, the signature and the shutter flash's feel, VoiceOver order in the sheets,
and the progress of a sent report against the live portal.
