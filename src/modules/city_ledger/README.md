# City ledger (`city_ledger`)

What a staff member has signed for in this period (the 21st to the 20th), against the limit they set for themselves; for ledger
administrators the same for all staff. Parity rows CL-01 to CL-07. Plan: `docs/plans/wave-C.md` section 10; screen design:
`design/mockups/a-lagoon-glass/ADDITIONS.md` section 6 (phone 12); API: the portal's `docs/coraflow-native/api-v1/city-ledger.md`.

## Routes

| Route | Screen | Who |
|---|---|---|
| `/m/city_ledger` | `LedgerScreen`: Mine; a person with `city_ledger.admin` gets a Mine / All staff switch and lands on All staff (`ADMIN_OPENS_ON` in `copy.ts`; `?pane=mine` lands on Mine) | everyone signed in |
| `/m/city_ledger/admin` | `LedgerScreen adminRoute`: always All staff; the forbidden state without `city_ledger.admin` (nothing is asked of the server) | administrators |
| `/m/city_ledger/admin/[staffId]?month=YYYY-MM` | `StaffLedgerScreen`: one person's charges, the total, the amount edit | administrators |

Web links (`module.ts`): `/city-ledger` to `/m/city_ledger`, `/admin/city-ledger` to `/m/city_ledger/admin`, and the page of one person
(`/admin/city-ledger/staff/:staffId`, which the employee profile of Wave D reaches through the registry) to `/m/city_ledger/admin/:staffId`;
a code that is not a staff code (`STAFF_CODE` in `schemas.ts`) leads to the list. The portal's push route class
(`CityLedgerRoutes::byUrl()`) is meant to list the same pairs; when this was written it listed the first two. Home draws its own ledger
card, tile and the Admin Home "Ledger alerts" card from the server and names these routes.

## Data

`persist: false`: every answer stays in memory. No outbox: the limit (`PUT /city-ledger/settings`) and an amount edit
(`PATCH /admin/city-ledger/transactions/{id}`) are online-only writes (`requireOnline`). The portal pages by number; `api.ts` turns the page
number into a cursor so `useApiInfiniteQuery` can page ("Load more").

| Key | Holds |
|---|---|
| `['city_ledger', 'mine', month]` | pages of the person's own charges; the facts about the whole period ride in each page's `meta.ledger` |
| `['city_ledger', 'current']` | first paint of the hero amount while the full ledger loads (running period only) |
| `['city_ledger', 'admin', 'list', month, search]` | pages of the All staff list; `meta.header` has the total and the staff count |
| `['city_ledger', 'admin', 'staff', staffId, month]` | one person's charges of a period |

`onNotice` (any `city_ledger` / `ledger` notice) returns `['city_ledger','mine']`, `['city_ledger','current']`, `['city_ledger','admin']` and
`['home','summary']`.

## Rules worth knowing

- Money is compared in whole cents (`ledgerMath.ts`): exactly 80 % is warn (coral ink), 100 % is over (danger red); the gauge, the legend
  ("85% of your $60.00 limit", "$8.80 left" or "$6.20 over") and the banner say the same thing in words. Copy says "your limit", never "credit".
- "Near limit" appears only when the server's `limit_ratio` is 0.8 or more (`isNearLimit`). The summary's "N near limit" pill counts only
  once every page is loaded, so it is never a partial number.
- The limit sheet's helper line is the constant `LIMIT_ALERT_HELPER` ("When I pass the limit"); the owner's answer on "At 80% and when I
  pass the limit" is a one-line change there.
- The amount edit takes the new charge and the person's new total from the server's answer; nothing is summed on the phone. The edit
  then makes the All staff lists, the person's own ledger and Home's summary stale (`invalidateAfterAmountChange`), as a limit save does:
  the server recomputes the person's totals, which Home's ledger card and the Admin Home "Ledger alerts" card are drawn from.
- The limit sheet and the Export action sheet give screen reader focus back to the button that opened them. The two nav-bar buttons are
  the screen's own `GlassButton`s for that reason: each holds the ref its sheet is given as `opener`.
- Motion (`motion.ts`, `components/FadeInView.tsx` and `usePeriodSwap.ts`; ADDITIONS.md 6.5): the limit banner fades in 300 ms after the
  card has arrived; the Mine / All staff switch fades the new pane in (220 ms); a step to another period slides the pane 24 pt to the
  side and fades it out (160 ms), swaps the period on screen, and slides it back in from the other side (260 ms). The swap runs on one
  pane view, which is keyed on the pane and not on the period, so the search field keeps its focus and the gauge moves to its new
  ratio instead of filling again. The period asked for is read from the first press (`swap.coming`) and shown at the swap; until then
  the pane draws what is in memory about the period on screen (`useLedgerAsShown`, `useAdminLedgerAsShown`). That keeps one read per
  step, and a failed one shows its card with "Try again" as before. The stepper's label changes at the swap, without motion of its
  own. Under Reduce Motion the banner fades at once and the swap is instant. The fades are shared values rather than `entering`
  animations, so a fade can wrap the view the swap animates without both writing its opacity.
  Not built: the glide of the search rows (the mockup's `flip()`), which the plan leaves optional.
- The export (`useLedgerExport`) does what the kit's `ExportButton` does, from an action sheet choice: Excel or CSV of the period.

## Tests

`__tests__/`: `ledgerMath` (period at the 20th and 21st, tones, legend and banner sentences, typed amounts), `schemas` (zod and the calls),
`module` (manifest and web links), `LedgerScreen.mine` (the period swap on the real clock: the other period is read from the press),
`LedgerScreen.motion` (Reduce Motion, the gauge for a screen reader),
`motion.clock` (the entrance motions of ADDITIONS.md 6.5 on a fake clock: the banner, the pane fade, the period swap and its quick
presses), `LimitSheet.flow`, `AllStaff.flow`, `StaffLedgerScreen.flow` (through the real app: Home is read again after an amount edit),
`notices.flow`, `route`, `ShakeView`. `testing/portal.ts` is a stand-in portal with made-up people (`TEST0001` style);
`testing/open.tsx` opens the screens through the harness; `testing/focus.ts` tells which control got screen reader focus back.
