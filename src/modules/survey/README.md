# Surveys module (`survey`), HR side

The rounds of the Staff Survey, the department link of every team with its QR code, the results, the free-text suggestions and
the Excel export. Parity rows SURV-01 to SURV-11 (wave D plan section 5.4, API reference `api-v1/survey.md` in the portal repo).
Routes: `/m/survey`, `/m/survey/<id>`, `/m/survey/<id>/results`, `/m/survey/<id>/suggestions`.

**Answering is not here.** Staff answer on an anonymous web page (`/survey/<token>`). The app never shows that page, never
opens it in a web view, and never sends the signed-in session to it. That separation is the point of the module's privacy rules
and is pinned by tests (see "The survey address" below).

## Files

| File | What it holds |
|---|---|
| `module.ts` | The manifest: id `survey`, title "Surveys", group `people`, `menuCap` `survey.menu`, `persist: false`, `links` `/surveys` and `/surveys/:id`, `onNotice` |
| `keys.ts` | `surveyKeys` (`keys('survey')`), `roundKey`, `resultsKey`, `suggestionsKey` and `surveyNoticeKeys` (what a change notice makes stale) |
| `schemas.ts` | zod schemas of every payload, tolerant where the answer comes straight out of a server service (results), the five filters (`cleanFilters`), and the rules of the title and department name fields |
| `api.ts` | One function for each endpoint, `shareExport` (the Excel download), `isHasResponses` and `isRoundId` |
| `hooks.ts` | `useBlockScreenCapture`, the four query hooks, `useSwitchSave` (a switch that saves as it is flipped), `refreshRound` and `patchRound` |
| `format.ts`, `rtl.ts` | Pure helpers: how an average is written, the bar widths, the words for counts, grouping of suggestions, Thaana detection |
| `linkActions.ts` | The only place that hands a survey address to the phone: the share sheet and the system browser |
| `navigation.ts` | The routes of the module and `leave()` |
| `screens/` | `RoundsScreen`, `RoundScreen`, `ResultsScreen`, `SuggestionsScreen` |
| `components/` | `RoundRow`, `LinkRow`, `LinkSheet`, `FilterChips`, `ScoreBar`, `Distribution`, `SuggestionRow` and the helpers `RoundSheet`, `LinkNameSheet`, `ExportSheet`, `SectionRow`, `SectionSheet`, `OneFieldForm`, `SwitchRow`, `SaveMark` |
| `testing/portal.ts` | A fake portal for the tests: the survey routes over a small in-memory state |

## Behaviour worth knowing

- **Capability.** Every screen needs `survey.manage` (the server's rule: a person with the `survey_management` flag, the shared
  `sysadmin` account or an HR head of department; an ordinary Admin is refused). Without it a screen shows the "no access" card,
  every control that writes is absent, and nothing is requested. A 403 from the server shows the same card. The launcher tile
  needs `survey.menu`.
- **Rounds.** The list shows every round with its status Pill (icon and word), answers and links. "+" opens a sheet with a title and the
  note "Department links are copied from the last round."; the new round opens at once.
- **A round.** An editable title (the button waits for a different text), the "Accepting answers" switch (PATCH `status`), the
  total as a count-up numeral, and one row for every department link with its own switch (PATCH `is_open`) and its answer count.
  Switches save as they are flipped: a spinner, then a "Saved" tick; on failure they spring back with an error haptic and the toast
  "Couldn't save. Check your connection." Every change needs a connection (controls are grey offline).
- **The link sheet.** The QR code is drawn on the phone from `url` (`react-native-qrcode-svg`, black on white in both colour schemes, so a
  scanner reads it). Copy link, Share, "Open in browser", Rename, Delete (asks first). Deleting a link that has answers is a 409 with
  `reason: has_responses`: the sheet says "This link already has answers. Close it instead." and offers "Close link".
- **Results.** One chip per filter (department link, gender, level, tenure, language); the choice is a query parameter of the
  request. A section is a bar with its average written beside it; a section opens a sheet with its questions, the 1 to 5
  distribution of each (five bars with their counts) and the average of every department link. A dash means nobody answered, never 0.
  Bars are plain Views whose fill is the theme's teal ink; every bar has a label such as "Wellbeing, average 4.2 of 5".
- **Suggestions.** Grouped by question, a language Pill and the department on every row. A row whose text holds a Thaana letter
  (U+0780 to U+07BF) is laid out right to left: the words decide, not the language the person picked.
- **Export.** A warning Banner about small groups (the portal does no masking), then `downloadAndShare` fetches the XLSX from
  `/surveys/<id>/export` with `getToken: getAccessToken` (the token goes only to that v1 URL), shares it and deletes it. Closing
  the sheet while the file is coming cancels the transfer.
- **Realtime.** The portal sends "survey / round / <id> / responded" at most once per round per ten minutes on purpose, so there is no
  polling. It refreshes the round and its results that are on screen, nothing else (not the list, not the suggestions). Any other
  notice about the round also refreshes the list and the suggestions.
- **Never persisted, screenshots blocked.** `persist: false` in the manifest, `persist: false` on every query, and every screen calls
  `usePreventScreenCapture` with a key of its own (`survey:<id>`), so closing one screen never lets a screenshot through while another
  survey screen is still shown.

## The survey address

A survey link's address goes to exactly two things: the system share sheet (Copy link and Share) and the system browser
(`Linking.openURL`). Never to `api.*` (the client refuses a full URL), never to a web view or `expo-web-browser`, never to
`downloadAndShare`. The API client's token, device id and headers therefore never reach the public page. `RoundScreen.flow.test.tsx`
asserts it by pressing every control of the sheet and checking what each receiver was given.

"Copy link" uses the share sheet's own "Copy" action because no clipboard package is installed (master plan 9.1 lists none, as in the
Feed settings module). When `expo-clipboard` is added, only `copyLink` in `linkActions.ts` changes:
`await Clipboard.setStringAsync(url)`.

## Tests

`__tests__/` has the schemas, the pure helpers, the api calls (with `@/lib/api` mocked), the manifest and the notice keys, one flow
test for each screen against the fake portal (`RoundsScreen`, `RoundScreen`, `ResultsScreen`, `SuggestionsScreen`), the real QR drawing
(`LinkSheetQr.test.tsx`), screenshots and persistence (`screenCapture.test.tsx`), the change notices through the realtime shell
(`notices.flow.test.tsx`) and the four routes through the real app (`route.test.tsx`).
