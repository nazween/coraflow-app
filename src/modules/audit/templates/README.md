# CoraAudit templates (task C-APP-AUD-04)

The templates list and the template builder of CoraAudit: parity rows AUD-11 to AUD-15. Everything is under `src/modules/audit/templates/`;
the three thin routes are in `src/app/m/audit/templates/` (`index.tsx`, `new.tsx`, `[id].tsx`). The core files of the module
(`../api.ts`, `../keys.ts`, `../schemas.ts`, `../dates.ts`, `../core/`) are imported and never edited here.

| File | What it gives |
|---|---|
| `api.ts` | `fetchTemplate(id, signal)` (get_template), `saveTemplate(payload, idempotencyKey)` (save_template, answers the id), `setTemplatePublished(id, published, key)` (publish_template), `deleteTemplate(id, key)` (delete_template) and `templateNotice(id)`, the keys a change to one template makes stale. The list is read with the core's `fetchTemplates`. |
| `schemas.ts` | `parseTemplateDetail(raw)`: one template of get_template with its sections and questions. `questionCount(template)`. |
| `format.ts` | The words of the list: `templateMeta`, `templateChanged`, `templateStatusWord`, `templateSpoken`, and the search and the status filter (`filterTemplates`, `TEMPLATE_FILTERS`). |
| `routes.ts` | `TEMPLATES_LIST_ROUTE`, `NEW_TEMPLATE_ROUTE`, `templateRoute(id)`, `templateIdOf(param)`. |
| `builder/types.ts` | The editing state (`BuilderState`, `BuilderSection`, `BuilderQuestion`), the 15 question types of the website (`QUESTION_TYPES`, `QUESTION_TYPE_DEFS`, `typeDefOf`) and its six ready-made sets of responses (`RESPONSE_PRESETS`). |
| `builder/reducer.ts` | Every change to the state, as pure functions: sections and questions added, renamed, moved, copied and removed; types and what each starts with; responses, scores, flags, defaults; logic rules. Readers such as `responseTexts`, `scoringOn`, `triggers`, `questionAt`. |
| `builder/payload.ts` | `buildSavePayload(state)`: the one payload of a save, key for key the website's own. `toBuilderState(template)`: a template from the server as state. `validateTemplate(state)`: what stops a save before anything is sent. `refusalTargets(fields, state)`: the sections and questions a refusal names. |
| `builder/draft.ts` | The draft on the phone: `draftOf`, `isDirty`, `fingerprint`, `reviveDraft` (a stored value checked before it is used). |
| `components/ReorderList.tsx` | A vertical list whose rows are dragged by a grip: the sections, and the questions of a section. Rows are as tall as their content. |
| `components/BuilderSections.tsx` | The cards of the sections with their questions, Add question and Add section. |
| `components/QuestionRow.tsx`, `components/TemplateRow.tsx` | One question row (editor and outline) and one template row of the list. |
| `components/QuestionSheet.tsx`, `ResponsesEditor.tsx`, `LogicEditor.tsx`, `BuilderParts.tsx` | The question sheet and what it holds. |
| `screens/TemplatesScreen.tsx` | `/m/audit/templates`: the list, with New template, Publish, Unpublish and Delete for a person with `audit.templates`. |
| `screens/TemplateBuilderScreen.tsx` | `/m/audit/templates/new` and `/m/audit/templates/[id]`: the builder, or an outline that cannot be changed. |
| `testing/portal.ts` | A stand-in for get_template and the three template writes, with state. Tests only. |

## Decisions worth knowing

- **The payload is the website's.** `template-builder.js` (the script of `template_builder.blade.php`) sends `id, name, description,
  category, icon_color, sections[]` with `id, name, sort_order, repeat_enabled, questions[]`, and each question with `id, type, label,
  required, scoring_weight, auto_fail, logic_json, options_json, sort_order`. The app sends the same keys in the same nesting
  (`__tests__/payload.test.ts` compares them with the website's own `save()`). It does not send the template-level `scoring_enabled` and
  `auto_fail_enabled`, which the website does not send either: the dispatcher writes 0 for both on every save (`AuditController.php`
  lines 712-713) and nothing on the portal reads them.
- **A published template is changed in place.** `saveTemplate` updates the row and adds 1 to its version; it never makes a new version
  and never unpublishes. The builder says so above the fields before anything is changed.
- **After a save the template is read again**, so sections and questions that were new have the ids the server gave them. The website
  keeps id 0 for them until the page is reloaded.
- **Every write is online only** and goes straight from the screen: nothing here uses the outbox. The draft on the phone keeps the work
  until there is a connection.
- **More careful than the website, on four points.** A response whose name another response already has is never written to the
  template (an answer is matched by the text of its response): the field keeps every keystroke and says the name is taken, the template
  keeps the last unique name, and the field goes back to it when it loses focus. A removed response takes its score, its flag and the default with it. A new Yes / No /
  N/A question keeps Yes, No and N/A when a response is added (the website's Add response replaces them with "Option 1"). A slider keeps
  its values when the type is changed and changed back.
- **"Required photo or note" rules do not exist on the website.** No column and no builder control holds one, so the sheet offers what
  does exist: Required, "Flag a No answer" (`auto_fail`, Flagged responses on the website), a flag per response, and logic rules.
- **Responses are not reordered.** The editor adds, renames, removes and scores a response. It does not move one up or down. A checkbox
  answer is stored as the indexes of the chosen responses (`docs/coraflow-native/api-v1/audit.md`, note 6: `"0||2||5"`), so a reorder would
  change what answers already given mean. The website's builder has no reorder either. The owner can confirm whether a later change should
  add Move up and Move down with a warning about answers already given.

## Testing a templates screen

```tsx
const { app, portal } = await openScreen(<TemplateBuilderScreen id="7" />, { caps: MANAGER_CAPS, customize: (_s, own) => installTemplates(own, [poolTemplate(7)]) });
```

`installTemplates` answers get_template, save_template, publish_template and delete_template the way the dispatcher does, and returns the
templates with a `log` of every write. A test that edits a template should wait 450 ms before it ends, so the draft's write lands before
the next test starts (see `afterEach` in the flow tests).

The `apple-design` skill was not available in the session that built this; the screens were compared with the mockup's patterns by hand
(lists like Approvals, groups like Settings, the floating action bar, the haptic rules of ADDITIONS.md section 2.5). The re-review of
2026-11-28 applied it at code level (no screenshots): 44 pt targets, status as icon plus word, theme colours in both schemes, destructive
actions confirmed, drag with button and screen-reader alternatives. A move from a More actions menu now ticks (selection) and is spoken.
Left as it is: TemplateRow's paddings 10 and 14 follow the mockup's list row and are not on the space scale.

- **A scoring weight of 0 is kept.** It is a real value (a room status, a free text or a header carries no points), the website sends it
  back unchanged, and the weight field shows and takes 0. A new question starts at 1. A blank weight field says the weight is not taken.
- **Save and its key.** One Idempotency-Key is kept only while the outcome of a save is unknown (a lost answer on a new template). Once a
  save is settled (taken, refused, or read back) the next Save goes with a new key, because the server replays a final answer for 7 days.
  A read-back that fails after a save the server took offers Try again, as after a failed save.
