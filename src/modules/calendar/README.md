# Calendar module (`calendar`)

The portal calendar of resort dates, in the app (parity rows CAL-01 to CAL-05). Everybody who is signed in reads it; the
Human Resources department and Admins (`calendar.manage`) add, change and delete entries. It is not the Activities
calendar: the two modules share nothing.

## Screens and routes

| Route | Screen | Notes |
|---|---|---|
| `/m/calendar` | `screens/CalendarScreen.tsx` | `MonthGrid` with up to three dots per day in each entry's colour, the chosen day's entries in an `AgendaList` (colour bar, title, time range, place), an entry sheet, and for a manager "Add" |
| `/m/calendar/new?date=YYYY-MM-DD` | `screens/EntryFormScreen.tsx` | the form, prefilled with the chosen day (09:00 to 10:00) |
| `/m/calendar/[id]/edit` | `screens/EntryFormScreen.tsx` | the same form on an entry, with Delete (asks first) |

The route files in `src/app/m/calendar/` only render these screens.

## How it reads and writes

- **Reads:** `GET /calendar?from=&to=` for the 42 days a month grid shows (never more than the server's 92), one query per month
  (`['calendar', 'list', {view: 'month', month: 'YYYY-MM'}]`). A month that was seen stays readable offline. The server has no read of one
  entry, so the edit form finds its entry in a cached month, or reads the server's default range (`{view: 'around'}`) when a link
  opened it.
- **Writes:** `create`, `update` and `delete` go through the outbox (`outbox.ts`). The cache changes at once (`cache.ts`): a new
  entry has a temporary negative id and says "Waiting to send"; a refusal puts everything back and shows the server's sentence in a
  toast. An edit sends only the fields that were changed, so it never puts back what another manager changed.
- **Multi-day entries** mark every day they cover (`month.ts`); an entry that ends at exactly midnight does not spill onto the next day.

## Colours

`colors.ts` holds the eight swatches (Blue `#3788d8` is the default). A colour is only ever a dot, a bar or a swatch, never the
background of text, and each holds 3:1 on the card and the page in both colour schemes (`__tests__/colors.test.ts`). The meaning is
never the colour alone: every swatch has a name and the chosen one has a check mark. A colour the website stored that is not one of
the eight shows as a ninth chip, "Current colour", so saving does not change it.

## Rules worth knowing

- The server requires the title, the description and the place (1 to 255 characters each) and an end that is not before the start;
  the form says the same. On an edit a text the website left blank is not held to the rule while it stays unchanged.
- Moving the start moves the end with it, so the end never ends up before the start.
- `created_by_name` and `status` come only with `can.manage`; the sheet shows "Added by" when the answer has it.
- No push and no Home or Inbox counts: a change notice only makes the cached months stale.

## Tests

`__tests__/` holds the pure tests (month arithmetic, colours, schemas, wording), the screen flows (calendar, form), the outbox
(optimistic add, edit and delete and their rollback on a refusal) and the module tests (manifest, offline, routes, the real app).
`testing/` has the fake server routes and the clock; only tests import it.
