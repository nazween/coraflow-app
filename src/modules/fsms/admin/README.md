# Food safety (FSMS): reports, settings and access

Parity rows FSMS-11 (the month report) and FSMS-13 to FSMS-17 (the CSV export, the settings and who has access), task C-APP-FSMS-02.
The board, the record, the day log and the month sheet are the core's (`../board/README.md`). This folder imports `../api.ts`,
`../keys.ts` and `../schemas.ts` and never edits them.

The portal side is a gateway over the website's one dispatcher (`FsmsController::api()`): `GET /fsms/read/{action}` and
`POST /fsms/write/{action}`, plus `GET /fsms/export`. Every rule (which limit applies, who may do what) is the server's; the app asks,
edits a copy and sends it back. Reference: `docs/coraflow-native/api-v1/fsms.md` in the portal, and `FsmsController`
(`a_report`, `export`, `a_settings_get`, `a_settings_save`, `a_access_list`, `a_access_save`) with `public/js/fsms.js`
(`initReports`, `initSettings`) for what each screen lists and sends.

## Routes

| Route | Screen | Needs | Notes |
|---|---|---|---|
| `/m/fsms/reports` | `screens/ReportsScreen` | `fsms.verify` | `?outlet=&month=`; the month report in four parts, and the CSV export |
| `/m/fsms/settings` | `screens/SettingsScreen` | `fsms.admin` | one grouped list; each row says what it holds |
| `/m/fsms/settings/access` | `screens/AccessScreen` | `fsms.admin` | `?person=` opens that person's sheet |
| `/m/fsms/settings/outlets` | `screens/OutletsScreen` | `fsms.admin` | add an outlet; name, order, in use |
| `/m/fsms/settings/forms` | `screens/FormsScreen` | `fsms.admin` | `?outlet=`; the kitchen forms and services of each outlet |
| `/m/fsms/settings/units` | `screens/UnitsScreen` | `fsms.admin` | the equipment, by outlet |
| `/m/fsms/settings/checklist` | `screens/ChecklistScreen` | `fsms.admin` | the cleaning areas, with their order |
| `/m/fsms/settings/roster` | `screens/RosterScreen` | `fsms.admin` | the hygiene roster (the kitchen's team, not portal users) |
| `/m/fsms/settings/service-times` | `screens/TimesScreen` | `fsms.admin` | service starts and the check times of every timed form |
| `/m/fsms/settings/limits` | `screens/LimitsScreen` | `fsms.admin` | the numbers every reading is checked against |

No screen of the app opens the reports or the settings yet. They are reached by their routes, and by a link, a push or a web path
through the manifest's links (`src/modules/fsms/module.ts`: `/fsms/reports`, `/fsms/settings`); the board's bar offers only "Records
of the day". A Reports action (for a holder of `fsms.verify`) and a Settings action (for `fsms.admin`) belong to the board
(`../board/screens/BoardScreen.tsx`, task C-APP-FSMS-01). A record's row in the report opens the month sheet of the core
(`/m/fsms/sheet?outlet=&tile=&month=`).

## The report

- The outlet is picked as on the board (the pick is remembered per person); the month is stepped back from this one.
- Four parts, as the website's tabs: **Overview** (four numbers, then each record with its completion and what was missed, out of
  limit and late), **Missed**, **Deviations**, **People** (each person's lines, the share bar of the website, and "3 (7.5%) entered
  late"). The website's fifth tab, the month sheet, is the record's row.
- The outlets come from the bootstrap. While it is on its way the rows load; if it fails, the screen says so with Try again, which
  asks for the bootstrap again (the report follows).
- It is a list. The only numbers set apart are the four of the overview (`StatGrid`).
- **Export as CSV** opens a sheet with one row per record *form*: the server's file holds one form for one month
  (`GET /fsms/export?outlet_id=&month=&form=`; `form` is needed, a missing one is 404). The website puts a CSV button on every
  record row, where many rows share one form; here each form is listed once, with how many of the outlet's records use it.
  The file is named as the server names its own attachment, `fsms_<form>_<outlet>_<month>.csv`, and goes through the share sheet
  (`ExportButton`). Offline, the button is dimmed.

## How the settings are saved

- One query, `['fsms', 'settings']`, holds the whole answer of `settings_get`. Every page edits a copy of the part it shows.
- The server's `settings_save` takes **one section a call**: `outlet`, `unit`, `check_item`, `staff` (each with one `item`), `limits`
  and `times`. Each page sends the section it changed, in the shape the website sends it, whole:
  - `limits`: every group and every key, the ones not opened as they were loaded (the server keeps only what it is sent);
  - `times`: the three service starts and every timed form's times (the server replaces both);
  - an outlet item: all six keys (`id, name, sort_order, is_active, services, forms`), whichever page sends it, so the forms page
    saves the name and the order as they were, and the outlets page the forms and services.
- Every write is **online only, behind an explicit Save** (`components/SaveBar`). Offline, Save is grey. A form validates first
  with the website's own sentences under the field (the server answers one sentence, never errors tied to fields); a refusal that
  still comes back is shown by the section that sent it, above its Save.
- A "Saved" toast and the success haptic confirm each save (several saves made by one press of Save, as the checklist's: once,
  after the last); the answer of a save (the whole settings) replaces the loaded ones.
- The Idempotency-Key of a try whose answer was lost is sent again for the same write within five minutes (`retryKey.ts`). The keys
  are kept for the app's life and named by who sends the write, not by the form: an admin who closes "Add outlet" after a lost
  answer, opens it again and presses Save sends the same key, so a new outlet or a piece of equipment is not added twice.
- A 403 on a save is one flag for the module: every settings page becomes the forbidden state until a settings read succeeds again.
  The flag is kept for the person it was said to, so the next person on a shared phone does not start under it.
- A refusal of a read (403) is titled with the server's own sentence ("FSMS admins only", "You do not work in this outlet").
- **Newer settings while a page is open.** The limits and the check times forms follow the settings query (`freshForm.ts`): when a
  refresh, a notice or another admin's save brings newer settings, every field not changed here takes the server's value and a
  changed field keeps what was typed. A Save sends the typed value of a changed field only; every other key goes back as the server
  has it now, never as it was when the page opened.
- **A refresh that fails** keeps what is loaded on screen, under a "Couldn't refresh" banner with Try again (`AdminLoad`); a form
  under it keeps what was typed. Only a 403 takes a loaded screen away. The full error state is for a screen with nothing loaded.
- The settings and the access list are **never written to the phone's disk** (`persist: false`): both are online-only admin screens,
  and the access list is other people's details in bulk. The report and the bootstrap follow the module's persistence.

## The pages

- **The list** follows the Settings screen of the mockup (screen 10): a large title with a line under it, three groups (People,
  Kitchens, Checks), rows with an icon, a title, a line that says what the page holds, and a chevron. The pages pushed from it have
  their title in the bar and a lead under it, as the mockup's detail screens.
- **Limits**: a minimum and a maximum (`min`/`max`, `<name>_min`/`<name>_max`) share a row with two numeric fields and one unit;
  their title and default sit on a line of their own and the two fields share the width under it, so the title keeps its room on
  a narrow phone and at large text sizes. Every other limit is a field of its own, at the right of its title. Under each is the default of the FSMS record forms. The units are read from how
  `FsmsForms::evaluate()` compares each limit (°C, %, ppm, pH, days, hours, minutes); a limit the app does not know has no unit
  rather than a wrong one.
- **The cleaning checklist**: a tick keeps an area on the checklist and takes it off; **Up** and **Down** put the areas of an outlet
  in the order they are cleaned (buttons, not a drag: a drag cannot be done with a screen reader). The ticks and the new order are
  saved together behind one Save, one save for each area that changed, with one "Saved"; the new places are ten apart. Adding an
  area has its own Save in the sheet, opened from the "Add area" row under the outlet's areas. The areas of several outlets can be
  changed in one pass: each outlet changes only its own rows of the draft. An area or a team member added while a change waits to
  be saved joins the list at once (the checklist and the roster merge the server's rows into the draft). The website has no order: it lists
  the areas by their place and then by name, and keeps the place of each.
- **Equipment** and **the forms of an outlet** are two pages, as the website has two tabs. On the forms page the forms come from the
  bootstrap: loading rows while it is on its way, and Try again when it failed. The equipment sheet waits for the kinds of
  equipment (also the bootstrap's) the same way.
- **Access**: a list (search by name, department or number) with a sheet per person: the role, the verifier switch, and for a user
  the outlets and **every form by group**, the equipment forms too (the website's sheet lists them all, and `access_save` takes any
  form the server defines), with Tick all and Clear. While the form definitions are on their way the sheet shows loading rows in
  their place, and Try again when they failed.
- **Adding a person.** Nobody is added from the app, and nobody from the website either. `access_save` takes only a person who
  already has food safety access in the portal (`FsmsService::canOpen`: an Admin or Super Admin, or `fsms_management`, or an FSMS
  role), and `access_list` already holds every such person; so a person the staff search finds who is not on the list is refused by
  the server, with its sentence. A new person starts in the portal, under Permissions: Food Safety Access. **Find a person** is
  shown only to a holder of `event.create`: the search it uses is the events module's `GET /events/staff-search` (the portal has
  no food safety search of its own, and that one answers 403 to everybody else), and it opens the sheet of the person found. The
  list's own search field finds anybody on the list without that capability. A food safety staff search of its own would be a
  portal decision.

## Decisions and deviations

- Two route files are beyond the seven the task brief names: `units.tsx` (the website's Equipment tab) and `roster.tsx` (its
  Hygiene roster tab). "Edits what the web settings page edits" needs both.
- **A person the server refuses.** `access_save` takes only a person who already passes `fsms.access`; the list says who does not
  yet (`has_access` false, shown as "No portal access"). Save stays within reach for them: when the server refuses, the sheet shows
  the server's sentence ("This person does not have FSMS access in the portal") where Save was pressed, and stays open. The website
  greys its button out instead. A portal admin's role cannot be changed, as on the website; an FSMS admin who is not a portal
  admin can be made a user again.
- **A sheet gives focus back to what opened it.** The bar's own action and a Section heading's action take no ref, so the controls
  that open a sheet are the module's own: `BarAction` (a bar button drawn as the bar draws its own) for "Export as CSV", "Add outlet"
  and "Add equipment", and an `AddRow` at the end of an outlet's card for "Add area" and "Add team member" (`components/SheetOpeners`).
- Without the capability, a screen is the forbidden state under a sentence of its own ("Reports are for FSMS admins and verifiers",
  "FSMS admins only"); when the server is the one that refuses, the sentence is the server's.
- The sentences of the forms are the server's ("Outlet name is required", "25:00 is not a time like 06:00",
  "chiller / target must be a number"), so a person reads the same words whoever stops the save.
- A record kept as needed has no completion: the report shows n/a, as the website shows "no schedule".
- No icon is missing: the nearest existing ones are used (equipment: shield, forms: clip, limits: dialpad).

## Files

- `api.ts` the calls; `schemas.ts` the answers read with zod and the form schemas; `payloads.ts` the bodies the website sends;
  `report.ts` the report mapper; `format.ts` words and shapes (units of the limits, the limits as rows, forms by group);
  `hooks.ts` the queries, the saves, the routes; `retryKey.ts` the Idempotency-Key of a retried write; `freshForm.ts` keeps a
  settings form on the server's newest values.
- `components/` `AdminFrame` (the screen, its load states and the forbidden states), `SaveBar`, `FormSheet`, `CheckList`,
  `FieldRows` (a switch line, a chip picker), `SheetOpeners` (`BarAction`, `AddRow`: the controls that open a sheet and keep the ref
  the sheet gives focus back to).
- `testing/` the stand-in portal for these endpoints (it keeps to the website's rules for a save), the made-up data of the tests
  and `openAdmin`. No real people, IDs or numbers anywhere.
