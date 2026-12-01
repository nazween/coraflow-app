# Settings, Permissions (`src/modules/settings/permissions`)

Who holds which of the 18 permission flags, with bulk tools. Parity rows SET-12 to SET-19 (wave D plan section 5.8; the
server side is `docs/coraflow-native/api-v1/admin_permissions.md` in the portal repo). A wrong tap here changes what other
people can do, so every bulk action shows a count before it runs.

This folder belongs to the Settings module (`settings`) but stands alone: it has its own `api.ts`, `keys.ts`, `schemas.ts`
and components, and imports nothing from the other settings folders. The module manifest and the Settings top list belong to
D-APP-10 and link here by route string.

## Routes (`src/app/m/settings/permissions/`)

| Route | File | Screen |
|---|---|---|
| `/m/settings/permissions` | `index.tsx` | `PermissionsScreen`: stats, search, chips, people, select mode. `?select=1` opens in select mode |
| `/m/settings/permissions/user/[id]` | `user/[id].tsx` | `PersonScreen`: 18 switches, two role pickers, history. `[id]` is the numeric `users.id`; anything else is "not found" without a request |
| `/m/settings/permissions/templates` | `templates.tsx` | `TemplatesScreen`: the templates, preview and apply for the people picked on the list |
| `/m/settings/permissions/by-filter` | `by-filter.tsx` | `ByFilterScreen`: department or role, count, permissions, confirm |

Every route needs `settings.access` (role Admin or Super Admin on the server). Without it the screen shows "You don't have
access" and asks for nothing; a 403 from the server shows the same card. The employee profile links to
`/m/settings/permissions/user/<id>`, which loads `GET users/{id}` and so works when opened straight from there.

## Files

| File | What it holds |
|---|---|
| `schemas.ts` | zod readers (`parsePerson`, `parsePeople`, `parseCatalog`, `parseStats`, `parseTemplates`, `parseHistory`, the two preview answers), the filters (`PeopleFilters`, `peopleQuery`), `buildPermissions` (real booleans), `cleanIds`, `MAX_BULK_PEOPLE` (200), and the words (`workLine`, `roleLabel`, `topFlags`, `changeText`, `sourceLabel`, `describePermissions`, `changeQuestion`) |
| `api.ts` | `fetchCatalog`, `fetchStats`, `fetchPeoplePage`, `fetchPerson`, `fetchHistory`, `fetchTemplates`, `previewFilter`, `previewTemplate`, and the writes `setFlag`, `setBulk`, `setByFilter`, `applyTemplate`, `setAuditRole`, `setHousekeepingRole`; `TooManyPeopleError`; `writeFailureMessage` |
| `keys.ts` | `permissionsKeys` and `afterWriteKeys()`; every key starts `['settings','permissions', ...]` |
| `hooks.ts` | the queries (`useCatalog`, `useStats`, `usePeople`, `usePerson`, `useHistory`, `useTemplates`, `useFilterPreview`, `useTemplatePreview`), `refreshPermissions`, `patchPersonCache`, `useDebouncedValue` |
| `selection.ts` | `usePermissionSelection`: the select-mode state (ids only, in memory), shared by the list and Templates |
| `components/` | `PersonRow`, `FlagSwitchRow`, `RolePicker`, `ChoiceSheet`, `FlagPickerSheet`, `HistoryRow`, `StatsHeader`, `SavedTick`, `Frame` (`AccessGate`, `OfflineNote`, `useGo`, `useGoBack`) |
| `screens/` | `PermissionsScreen`, `PersonScreen`, `TemplatesScreen`, `ByFilterScreen` |
| `testing/fixtures.ts` | made-up people (`TP9001` style), the 18 flags, and `installPermissionRoutes(server)`: a fake portal that keeps people, templates and history and applies the real server's rules |

## Behaviour worth knowing

- **Query keys.** `['settings','permissions','user', id]` holds one person (`GET users/{id}`; a route text and a row's number
  give the same key), `…'list', filters]` the people list, `…'stats']`, `…'catalog']`, `…'log', id]`, `…'templates']`. Every query
  sets `meta.persist: false` (names and what each person may do never reach the disk) and every screen blocks screenshots.
- **Page by page.** The list is paged by number (`?page=`, 24 a page, `meta {page, per_page, total}`). `fetchPeoplePage` turns the
  next page number into the cursor the query layer pages by (`meta.next_cursor` is `"2"` after page 1, null after the last), so
  the screen uses `useApiInfiniteQuery` and loads the next page when the list reaches its end.
- **Filters** reach the query named as the web form names them: `department`, `role`, `search` (debounced 300 ms),
  `has_permission`. An empty filter is left out.
- **A switch saves as it is flipped** (`PATCH users/{id}` with `{permission, value}`, `value` a real boolean): the switch moves at
  once, a spinner shows, then "Saved". The answer replaces only that one flag in the cached person, so two answers that arrive in
  the other order cannot undo each other. A failure puts the switch back with an error haptic and a toast: the server's own
  sentence for a 403, 404, 409 or 422, otherwise "Couldn't save. Check your connection."
- **Roles.** Audit role and housekeeping role are rows that open a sheet of the roles with "None" first; a pick saves at once
  (`PUT …/audit-role`, `…/housekeeping-role`, `null` for none).
- **Select mode.** "Select" in the bar, or a long press on a row. A tap picks or un-picks, "Select all" picks the rows loaded so
  far. The glass bar offers "Set permissions" and "Apply template", both grey until someone is picked. More than 200 picked shows
  a banner and a toast and sends nothing (`TooManyPeopleError` also stops it in `api.ts`, before any request).
- **Set permissions.** The sheet picks "Turn on" or "Turn off" and the permissions to change (the rest stay as they are, they are
  not named in the request). "Review change" asks "Change N people?" with the count and what will be turned on and off; only the
  confirm sends `POST bulk`.
- **By filter.** Department or role, then a value, then the count from `POST by-filter/preview` (asked again each time, never
  kept), then the permissions, then "Change N people?" with that count, then `POST by-filter`. The preview is always asked before
  the write.
- **Templates.** With people picked, a template opens a preview (`POST templates/apply/preview`: people, permissions switched on,
  permissions switched off) and a banner that says every permission the template does not turn on is switched off. "Apply
  template" asks a destructive question and only then sends `POST templates/apply`. Without people a template can be looked at
  but not applied, and the screen offers "Choose people".
- **After a write** the list, the stats, the cached people and the cached histories are made stale and the ones on screen refetch
  (`invalidateForNotice`), so the rows and the numbers follow. A change notice (`settings`/`permissions`) from the Settings
  manifest does the same for another phone's change.
- **Offline.** Every write needs a connection: switches, pickers and the bar are grey with the note "Offline · settings can't be
  changed". What was loaded stays readable. With nothing loaded the list says "Couldn't load people" with "Try again".

## Tests

`__tests__/` has the schemas and keys (`schemas.test.ts`), the api calls against the fake portal (`api.test.ts`), one flow per
screen (`PermissionsScreen.flow.test.tsx`, `PersonScreen.flow.test.tsx`, `TemplatesScreen.flow.test.tsx`,
`ByFilterScreen.flow.test.tsx`) and the four routes through the real app (`route.test.tsx`). Run them with
`npx jest src/modules/settings/permissions --maxWorkers=2`.
