# Wave B app contract notes (B-APP-30)

Checked against `docs/plans/wave-B.md` sections 3, 4 and 7. Product code was not changed. Fixtures are made-up people (`TEST0001` style).

## Mismatch

- **B-APP-09** (Activities list) and **B-APP-10** (import). `ImportHeaderAction` opens `/m/activity/import`, and the web path `/activities/bulk` resolves there, but `ActivitiesScreen` never renders the button. Part 2 recorded that part 1 has no bar slot (`src/modules/activity/extras/register.ts`, `extras/README.md`). A manager cannot reach Import from the list. The assertion is still in `reachability.test.tsx` (`it.failing`, name starts with `KNOWN GAP (B-APP-09 / B-APP-10)`). It stays red as an assertion and green as a suite result until the button is placed; then drop `it.failing`.

## Outside this suite's owns (reported, not fixed)

- **B-APP-00** (`src/features/workflow/FactsCard.tsx`, line 84). `<FactRow key={...} {...fact} />` spreads a fact that carries a `key` property, so React logs "A props object containing a "key" prop is being spread into JSX" on every detail screen (seen in the reachability and accessibility runs). Fix: take `key` out of the fact before spreading. No assertion depends on it.

## Not mismatches

- **B-APP-04.** A gate-pass notice also returns `["home","summary"]`. Section 4's explicit home list is exit pass, tasks, trips, events and activities. The extra matches the general rule: the Home row `gate_pass.pending` changes. Inbox counts are still returned.
- **B-APP-05** (trip), **B-APP-07** (event) and **B-APP-09** (activity). Their notices also return the Feed list key `["feed","list"]`, because their cards sit in the Feed. This is the binding of wave-A.md 2.5 (risk R14), which wave-B.md predates. `realtime.test.tsx` pins the key exactly. `["home","summary"]` is still returned. Inbox counts are not.

Registry, launcher caps, links, push samples, inbox sections, outbox paths, route files, shared-device persistence and the accessibility sweep matched the plan. The sweep checks that each screen reached its content (no forbidden, error or not-found state, no 4xx or 5xx answer), sweeps `/m/exit_pass/new` as people with no open pass (HR HOD, and HOD for the create-for-others picker), listed content-sized controls (mostly Back) and found no unlabelled pressable, no missing role, no declared target under 44 pt, and no status by colour alone.
