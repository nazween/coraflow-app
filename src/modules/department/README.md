# Departments module (`department`)

The list of departments that the staff forms pick from, with how many people are in each, and add, rename and delete
for HR. Parity rows DEPT-01 to DEPT-04 (wave D plan section 5.2). Route: `/m/department`.

There is no launcher tile. `department.menu` is a key the server never grants, so the Apps tab never shows the module;
the Employees "•••" menu and Settings, General open it by route string (`router.push('/m/department')`). The website's
`/form/departments/page` opens it too (manifest `links`). The module has no designations screen: decision D7, the
website has no data for them.

## Files

| File | What it holds |
|---|---|
| `module.ts` | The manifest: group `people`, `menuCap` `department.menu`, `links`, and `onNotice`, which makes the department list, `['employee','options']` and `['career','options']` stale |
| `keys.ts` | `departmentKeys` (`keys('department')`) and `departmentNoticeKeys()`, the three keys above, used by the manifest and by the screen after its own writes |
| `schemas.ts` | zod schemas of the payloads (`Department`, `RenamedDepartment`) and of the name form, with the messages shown to the person |
| `api.ts` | `fetchDepartments`, `addDepartment`, `renameDepartment`, `deleteDepartment(id, {force})`, and `isDuplicateName`, `isInUse`, `staffCountOf` for reading an error |
| `screens/DepartmentsScreen.tsx` | The screen: states, banners, the row action sheet, the two-step delete |
| `components/DepartmentRow.tsx` | One row: name, "12 people" (`peopleLabel`), opens the choices |
| `components/DepartmentSheet.tsx` | The Add and Rename sheet: one field, one button, server errors under the field |

## Behaviour worth knowing

- **Capability.** Everything needs `department.manage`. Without it the screen shows the "You don't have access" card and
  asks the server for nothing; a 403 from the server shows the same card.
- **Offline.** Every write needs a connection. Offline, a banner says so, "+" and the sheet button are grey, and both
  choices of a row are grey. The saved list stays readable.
- **Duplicate name.** Adding answers 409 `conflict` with `reason: duplicate`; renaming answers 422 `validation_failed`
  with `reason: duplicate`. Both show "That department already exists" under the field.
- **Rename** changes the list only. When `staff_on_old_name` is above zero a banner says how many people still carry the
  old name. The Save button waits for a different name.
- **Delete** asks first. A 409 `reason: in_use` (with `staff_count`) opens a second question that names the count; only
  Yes repeats the request with `?force=true`. The repeat gets a new idempotency key (the client makes one per call), so the
  stored 409 of the first request is not replayed.
- **Persistence.** The list is cached on disk like other modules (a department name and a head count are not personal).

## Tests

`__tests__/` has the schemas, the api calls (with `@/lib/api` mocked), the manifest, one flow test of the screen against a
fake portal that keeps its own list (`DepartmentsScreen.flow.test.tsx`: list, forbidden, loading, empty, error, offline,
add, rename, delete in two steps, no designations), and the route through the real app (`route.test.tsx`).
