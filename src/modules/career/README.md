# Careers module (`career`)

Careers management for HR: the job list, create and edit, publish and unpublish, the applicants of a job, an applicant's
status and the CV download. Parity rows CAR-01 to CAR-09 (wave D plan section 5.3). The server side is
`docs/coraflow-native/api-v1/career.md` in the portal repo. The public careers board and the application form stay on the
website; the app only manages.

Launcher: group `people`, title "Careers", entry `/m/career`, `menuCap` `career.menu`.

## Routes

| Route | Screen | What it does |
|---|---|---|
| `/m/career` | `JobsScreen` | Segmented All, Published, Draft, Expired; department chip; "Load more" (15 a page); a row per job |
| `/m/career/new` | `JobFormScreen` | A new job (saved as a draft, then opens on its own screen) |
| `/m/career/[id]` | `JobScreen` | The job, its public link (Copy, Share), counts per applicant status, a row to the applicants; the bar with Applicants and Publish or Unpublish; "•••" with Edit and Delete |
| `/m/career/[id]/edit` | `JobFormScreen` | Edit; sends the whole form, as the website's form does |
| `/m/career/[id]/applicants` | `ApplicantsScreen` | Status chips (with counts), a row per applicant, "Load more" |
| `/m/career/[id]/applicants/[applicationId]` | `ApplicantScreen` | The application, e-mail and phone rows, links, message and cover letter, Change status, Download CV |

The website's `/hr/careers` opens `/m/career`, and `/hr/careers/:id/applicants` opens `/m/career/:id/applicants` (manifest
`links`; the id must be digits).

## Files

| File | What it holds |
|---|---|
| `module.ts` | The manifest: `links`, `onNotice` and the outbox handler for `career.applicant_status` |
| `keys.ts` | `careerKeys` and the key helpers. `['career','options']` is the key the Departments module makes stale when a department changes |
| `schemas.ts` | zod mappers of every answer, the job form's rules (`buildJobFormSchema`), the request body (`buildJobBody`), and small facts (`jobStateOf`, `payLine`) |
| `api.ts` | The calls. `fetchJobPage` turns the server's page numbers into a cursor so that the shared infinite-query hook can be used |
| `status.ts` | The applicant status: optimistic change in the cache, outbox entry, handler that refreshes or rolls back |
| `hooks.ts` | `useJobs`, `useJob`, `useJobOptions`, `useApplicants`, `useApplicant` |
| `links.ts` | `mailtoLink`, `telLink`, `webLink`: a link is made only from text that really is an address, number or web page |
| `share.ts`, `dates.ts`, `navigation.ts`, `retryKey.ts` | Copy and Share of the public link, the `DD-MM-YYYY` helpers, `useGo`/`useGoBack`, the idempotency key that survives a lost answer |
| `components/` | `JobRow`, `JobForm`, `DateField`, `ApplicantRow`, `StatusPill`, `PublicLink`, `ChoiceRow`, `FormScroll` |
| `screens/` | The five screens |
| `testing/fixtures.ts` | Made-up jobs and applicants and a fake `/hr/careers` for tests |

## Capabilities

The server grants `career.access`, `career.manage` and `career.menu` together, to role Admin and to the head of Human Resources
(decision D8: the `career_management` permission flag alone grants nothing).

- Every screen needs `career.access`; without it the screen shows the "no access" card and asks for nothing.
- Everything that changes something needs `career.manage`: the New job button, the job bar and its "•••" menu, the status change
  and the CV download. Without it those controls are not there.

## Behaviour worth knowing

- **Writes need a connection.** Create, edit, publish, unpublish and delete call the API directly. Offline, their buttons are grey
  and a banner says so. The one exception is an applicant's status, which goes through the outbox (below).
- **Publishing** puts the job in the staff feed for everyone and sends everyone a notification, so the confirmation says so.
  A 409 `conflict` with `reason: already_published` (or `not_published` when unpublishing) refreshes the job and shows the
  server's sentence. Each write keeps one `Idempotency-Key` while its answer is lost (`retryKey.ts`).
- **Delete** warns that applications may be removed with the job: the server only removes them if the database cascades.
- **Applicant status** changes at once in every cached list of that job, and goes to the outbox as `career.applicant_status`
  (`PATCH /hr/careers/<jobId>/applicants/<id>`, body `{status}`, the entry id is the key). When the server accepts it, the
  applicant lists, the job's counts and the job list are made stale. When it refuses for good (422, 403, 404, conflict), the
  rows are put back and the server's sentence is shown in a toast. It also works offline: the change waits in the outbox.
- **Download CV** is shown only when the application has a CV (`cv_available`). It calls `downloadAndShare` with
  `getToken: getAccessToken` from `@/lib/api`; the module reads the token in no other way (`privacy.test.ts` scans for it). A 404
  says "This CV is no longer on file". The file is named and typed from the applicant's `cv_type` (`pdf`, `doc` or `docx`: the
  extension only, never the stored file name), so a Word CV is saved and shared as a Word file. When the server leaves
  `cv_type` out (a portal without the D-BE-04 addition) the CV is taken to be a PDF.
- **Applicants are members of the public.** The applicant schema lists the keys the app may hold and zod drops every other one,
  so an IP address or a stored file name can never reach a screen or the cache. Every applicants query is `persist: false`
  (memory only, never on the phone's disk). E-mail and phone rows open `mailto:` and `tel:` only for text that is only an
  address or a number; LinkedIn and portfolio links open in the in-app browser only when they are `http` or `https` (an address
  typed without a scheme gets `https://`), and anything else stays plain text.
- **One applicant** has no call of its own on the server, so `ApplicantScreen` reads the job's unfiltered applicant list (the same
  query as the list screen) and takes the row out of it, reading further pages (up to 20) when needed.
- **The edit form** starts only from the job as the server answers it when the form opens (`useJob(..., {alwaysRefetch: true})`),
  never from the cached copy the job screen shows, because an edit sends the whole form and an old copy would put back what
  another HR user changed on the website. The skeleton shows until that read is back (offline too); a failed read shows the
  error with Try again.
- **Dates** are typed as `DD-MM-YYYY` in a small masked field (the UI kit has no date picker) and travel as `YYYY-MM-DD`. A new
  job starts today (Maldives day) and shows the pay.

## Decisions and open points

- **Copy link** opens the system share sheet with the bare link (it has a Copy action), because `expo-clipboard` is not
  installed in this build and `expo-sharing` only shares files. When `expo-clipboard` is added, only `copyLink` in `share.ts`
  changes (the code is in its comment). **Share** uses React Native's own `Share`, for the same reason.
- The job form also has Experience and Age (text, optional), which the API takes and the plan's form list did not name.
- "Load more" is a button on both lists (not infinite scroll): it is the plan's wording for the jobs, and the applicants use the
  same control for one behaviour.
- Applicants are not blocked from screenshots (wave D rule 2 does not list this module).

## Tests

`__tests__/` has the mappers and the form rules (`schemas.test.ts`), the calls against a fake portal (`api.test.ts`), the date
mask and the links, one flow per screen group (`JobsScreen`, `JobFormScreen`, `JobScreen`, `ApplicantsScreen`,
`ApplicantScreen`), the optimistic status and its rollback (`status.test.ts`, and in `ApplicantScreen.flow.test.tsx` through
the outbox), the manifest, the routes through the real app and the "applicants never reach the disk" check
(`module.test.tsx`), and source scans for the token, the IP address, colours and imports (`privacy.test.ts`). Each
capability-gated control has a test that it is absent without its capability.
