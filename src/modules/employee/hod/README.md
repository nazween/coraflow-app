# Employees: the head-of-department screens (`hod/`)

Task D-APP-02, parity rows EMP-11 to EMP-14. These screens belong to the Employees module (`src/modules/employee`, manifest
id `employee`); the HR screens are one folder up. A head of department sees only the people of their own department: the server
scopes every call, and a person of another department answers 404, the same as a person who does not exist.

## Routes (thin files in `src/app/m/employee/hod/`)

| Route | Screen | Needs |
|---|---|---|
| `/m/employee/hod` | `HodListScreen`: the department's Active people, search (300 ms), a Birthdays card, add button | `employee.hod` |
| `/m/employee/hod/new` | `HodNewScreen`: personal fields and Position | `employee.hod` |
| `/m/employee/hod/[id]` | `HodProfileScreen`: Contact, Personal, Work, Documents; menu: Edit, Change photo, Deactivate or Activate | `employee.hod` |
| `/m/employee/hod/[id]/edit` | `HodEditScreen`: personal fields, documents and Position | `employee.hod` |
| `/m/employee/hod/birthdays` | `BirthdaysScreen`: this month and next, soonest first | `employee.hod` |

`/m/employee` (HR list) sends a person who holds only `employee.hod` to `/m/employee/hod`. A push of type `birthday_reminder`
carries the route `/m/employee/hod/birthdays` (`resolveLink` accepts it for anyone with `employee.access`; the screen itself
needs `employee.hod`).

## Files

- `api.ts`: `fetchHodPage`, `fetchBirthdays`, `fetchHodEmployee`, `createHodEmployee`, `updateHodEmployee`, `uploadHodAvatar`,
  `hodStatusPath`. The answers use the HR parsers (`parseEmployeeList`, `parseEmployeeDetail`): the shapes are the same.
- `schemas.ts`: the birthday item (`parseBirthdays`, sorted by days left) and its words: "12 December · in 5 days", "turns 31".
- `keys.ts`: `hodKeys` (`['employee','hod','list',{q}]`, `['employee','hod','birthdays']`, `['employee','hod','detail',id]`).
- `hooks.ts`: `useHodEmployee`, `useHodBirthdays`. `routes.ts`: the route strings.
- `components/`: `BirthdayRow`, `BirthdaysCard`, `NotInDepartment`.
- `testing/fixtures.ts`: the fake `/hod/employees` routes, kept to the API reference (tests only).

## Rules these screens keep

- **No admin fields.** The form is `EmployeeForm` in mode `hod`: personal fields and a required Position, never department, role,
  status or permission switches. The server refuses those keys with a 422 and stores nothing.
- **The position goes with every change.** `buildUpdateBody(..., {mode: 'hod'})` adds it to any PATCH; a form with no change sends
  nothing. Only what changed is sent, so an unchanged phone number or email is never sent and never checked.
- **No HR calls.** No pick lists (`/hr/employees/options`) and no duplicate check (`/hr/employees/check`): the staff-ID rule is
  the website's, and the server's 422 appears under the field.
- **Status goes through the outbox.** Deactivate asks `confirm()`, shows the change at once and queues `employee.status` for
  five seconds with Undo, path `/hod/employees/<id>/status`. Activating asks nothing. Nobody sees Deactivate on their own account.
- **Private.** Every screen calls `useBlockScreenCapture()`, and every query is `persist: false` under `['employee','hod']`, so
  the module's change notice refreshes them and none is written to disk.
- **States.** Every screen has a loading skeleton, empty, error with "Try again", offline and no-access state. A 404 says
  "This person is not in your department". On the profile and the edit form a 403 or 404 wins over cached data: when a
  refetch (a change notice, a pull to refresh) answers 404, the cached person is replaced by that state at once. Other
  failures, such as a lost connection, keep showing what was loaded.

## Left out on purpose

The Access group (sign-in, permissions, WiFi, City Ledger rows) of the HR profile: those screens are HR and Admin screens, and the
server answers `sections` all false for a plain head of department. Reset password and Delete are HR-only routes.
There is no cake icon in the icon set, so the Birthdays card uses `sparkle`.
