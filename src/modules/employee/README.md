# Employees module (`src/modules/employee`)

HR and head-of-department screens for the staff directory (wave D, section 5.1; parity rows EMP-01 to EMP-14). This folder
holds the HR side (task D-APP-01). The head-of-department screens live in `hod/` (task D-APP-02), which reuses the parts listed
under "Shared with the HOD screens".

## Routes

| Route | Screen | Who |
|---|---|---|
| `/m/employee` | `HrListScreen`: the list (or the grid) | `employee.hr`. A person with only `employee.hod` is sent to `/m/employee/hod`; anyone else sees "You don't have access" |
| `/m/employee/new` | `NewEmployeeScreen` | `employee.hr` |
| `/m/employee/[id]` | `ProfileScreen` | `employee.hr`. The "•••" menu appears only for a person the caller may change (`manageable`) |
| `/m/employee/[id]/edit` | `EditEmployeeScreen` | `employee.hr`; department, position, role, status and switches only with `employee.admin_fields` |
| sheets | `ResetPasswordSheet`, `DeleteEmployeeSheet` | opened from the profile menu |

Route files in `src/app/m/employee/` only render a screen. `[id]` is `users.id`.

## Files

| File | What it holds |
|---|---|
| `module.ts` | The manifest: id `employee`, group `people`, `persist: false`, web links, the outbox kind `employee.status`, `onNotice` (list, detail and `hod` keys) |
| `api.ts` | One function per endpoint of `/hr/employees`, each read through a zod mapper |
| `schemas.ts` | Server shapes and parsers, the form rules (`buildEmployeeFormSchema`), the request-body builders, the reset-password rules |
| `keys.ts` | Query keys: `['employee','list',filters]`, `['employee','detail',id]`, `['employee','options']`, `['employee','hod',...]` |
| `status.ts` | Deactivate and activate: optimistic change, five-second Undo through the outbox, and the outbox handler |
| `hooks.ts` | `useEmployeeOptions`, `useEmployee`, `useDebouncedValue`, `useListLayout` (remembered per person) |
| `dates.ts` | Maldives-day helpers: ISO checks, the `DD-MM-YYYY` mask, 13 years, expiry warnings |
| `retryKey.ts` | One `Idempotency-Key` per body, so a lost answer plus a second tap never adds a person twice; a final 4xx refusal forgets the key, so the next tap is not answered with the stored refusal |
| `navigation.ts` | `useGo`, `useGoBack`, `refreshEmployees` |
| `components/` | `EmployeeRow`, `EmployeeCard`, `EmployeeForm`, `DateField`, `FlagSwitches`, `DocumentsGroup`, `ChoiceField` |
| `shared.ts` | What the HOD screens import (see below) |
| `testing/fixtures.ts` | Made-up people (`TP9001` style IDs), the fake server's `/hr/employees` routes, capability lists. Tests only |

## Rules this module keeps

- **HR data is private.** `persist: false` in the manifest and `persist: false` on every query keep it off the disk; every
  screen and sheet calls `useBlockScreenCapture()` (hooks.ts), which gives every mounted instance its own key: with the shared
  key `default`, closing a pushed profile or a sheet would let screenshots through while the list underneath is still shown.
  Nothing is logged. `__tests__/module.test.tsx` dehydrates the cache and checks that no employee query is in it, and that
  every file in `screens/` blocks screen capture; `__tests__/screenCapture.test.tsx` checks the keys with the library's own
  bookkeeping.
- **Writes need a connection.** They call the API directly, the control is disabled while offline, and a failure shows the
  server's sentence. The status change is the one write that goes through the outbox (it can be undone for five seconds).
- **Hide what is not allowed, the server refuses it anyway.** Department, position, role, status and the permission switches
  are shown and sent only with `employee.admin_fields` (edit) or when adding a person. The custom password and the "Ask them to
  change it at next sign-in" switch need `employee.password_custom`. Rows to other modules need their capability or the
  profile answer's `sections` flag.
- **The edit form sends only what changed**, compared with what it started from (not with a later refresh). An empty change
  sends nothing, because the server answers an empty body with 422.
- **No password ever shows**: not in the answer of a reset (decision D1), not in the toast, not in a log.

## Shared with the HOD screens (`shared.ts`)

`EmployeeRow` (+ `workLine`, `isVerified`), `EmployeeCard`, `EmployeeForm`, `DateField`, `FlagSwitches`, `DocumentsGroup`, the
schemas, `buildCreateBody`, `buildUpdateBody`, `requestStatusChange`, the keys, `useEmployeeOptions`, `useDebouncedValue` and the
date helpers.

`EmployeeForm` props: `mode` (`'hr' | 'hod'`), `intent` (`'create'` default, or `'edit'`), `showAdminFields`, `options`,
`initialValues`, `onSubmit(values)`, `disabled`, `checkDuplicates`. In mode `hod` it shows the personal fields and a required
Position and never department, role, status or switches; the submitted values contain `position`. `onSubmit` may throw an
`ApiError`: field messages of a 422 go under the inputs they name, anything else becomes a message above the button. The
duplicate check on blur is the HR route, so `hod` mode makes none unless `checkDuplicates` is given.

For the HOD calls: `buildCreateBody(values, { mode: 'hod' })` and `buildUpdateBody(initial, values, { mode: 'hod',
showAdminFields: false })` (it always carries the position with a change). `requestStatusChange({ client, id, target, path })`
takes the HOD path (`/hod/employees/<id>/status`) and refreshes the `['employee','hod']` queries as well.

## Not done here, on purpose

- The routes this module pushes belong to other tasks: `/m/department`, `/m/signin_admin/<id>`,
  `/m/settings/permissions/user/<id>`, `/m/wifi/admin/user/<staffId>`, and whatever the registry gives for the City Ledger web
  path. A row shows only when its capability or `sections` flag says so.
- The icon set has no "•••" glyph, so the menu button is a `GlassButton` with that text and the label "More actions".
- Dates use a typed `DD-MM-YYYY` field (`DateField`) because the UI kit has no date picker. Merge it with the other waves'
  copies when the waves are integrated.
