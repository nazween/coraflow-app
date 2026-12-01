# The workflow kit

The pieces every Wave B module shares, so that every approval, list, form and people picker in the app behaves the same:
exit pass, gate pass, trips, events, activities, tasks, buggy and calendar. They are built from the
approved mockup's phone 5 ("Approvals · exit pass") and from the UI kit (`@/ui`), with the theme only: no colour, size or
duration is written in these files except where the mockup gives one that the theme has no token for, and each of those
is a named constant with the mockup's selector next to it.

```ts
import { CursorList, ModalDetail, PersonHeader /* ... */ } from '@/features/workflow';
```

Import from the folder, never from a file inside it. Nothing here imports `src/modules` (a module imports the kit, not the
other way round) or `src/lib/api` (data comes in through props, so the kit is tested without a server).

## Rules every piece keeps

- **Controls** are at least 44 pt, with a role, a label and the state (`disabled`, `busy`, `checked`).
- **Status is never colour alone**: an icon and a word.
- **Text scales** with the system text size (up to the theme's caps) and rows have no fixed heights.
- **Light and dark**: the colours are theme tokens. The one exception is the QR code, which is black on white in both.
- **Reduce Motion** removes travel and keeps fades; loops stand still. **Reduce Transparency** makes the glass opaque (the
  UI kit does that).
- **Undo is real** and local (the outbox's `notBefore`); the list is usable as soon as the optimistic change is applied
  (review M1); toasts never cover an open sheet (review M8); a sheet keeps its primary action above the home indicator (C2).

## Types

```ts
import type { Can, Person, Step } from '@/features/workflow';

const person: Person = { id: 42, staff_id: 'TEST0001', name: 'Alex Example', department: 'Front Office', position: 'Guest Relations' };
const route: Step[] = [
  { key: 'submitted', label: 'Submitted', state: 'done', by: 'Alex Example', at: 'Sat 21 Nov, 10:12' },
  { key: 'hod', label: 'Head of department', state: 'now' },
];
const can: Can = { approve: true, reject: true, cancel: false }; // `can` of an API resource: what this person may do with the record
```

`Person.id` is `users.id` (null for a guest), `staff_id` is the staff ID, `Step.state` is `done | now | waiting | rejected`.

## Lists

### CursorList

A cursor-paged list on FlashList and `useApiInfiniteQuery`: skeleton rows while it loads, `EmptyState`, `ErrorState` with
"Try again", `ForbiddenState` on a 403 (also when rows are cached: a 403 is final and takes them away), pull to refresh, and the next page when the end is near.

```tsx
<CursorList
  queryKey={exitPassKeys.list({ status })}
  fetchPage={(cursor, signal) => api.get<Pass[], CursorMeta>('/exit-passes', { query: { cursor, status }, signal })}
  renderItem={({ item }) => <PassRow pass={item} onPress={() => router.push(`/m/exit_pass/${item.id}`)} />}
  keyExtractor={(pass) => String(pass.id)}
  skeletonCount={6}
  empty={{ title: 'All caught up', message: 'New exit passes from your team will appear here.' }}
  header={<Segmented accessibilityLabel="Show passes" value={status} onChange={setStatus} options={STATUS_OPTIONS} />}
/>
```

`fetchPage(cursor, signal)` answers `{ data, meta: { next_cursor } }`; the paging stops when `next_cursor` is null or
`has_more` is false. Put it in a `<Screen scroll="list">` and it runs under the NavBar and the tab bar. It adds 16 pt at the
sides of its content (`contentContainerStyle={{ paddingHorizontal: 0 }}` for full-bleed rows).

### CollapsingItem

Wraps one row so that it leaves the way the mockup's `.ap-li.gone` does (height 280 ms, fade 200 ms) and comes back in place
on Undo. Under Reduce Motion it fades and then drops. In a `CursorList` (a FlashList, which hands the wrapper of a removed
row to another item) always pass `itemKey`: when it changes the wrapper shows the new item as it is, with no animation.

```tsx
const [leaving, setLeaving] = useState<Set<number>>(new Set());

<CursorList
  renderItem={({ item }) => (
    <CollapsingItem itemKey={item.id} collapsed={leaving.has(item.id)} onCollapsed={() => dropFromCache(item.id)}>
      <PassRow pass={item} />
    </CollapsingItem>
  )}
  /* ... */
/>;
```

## An approval's detail

### ModalDetail

The full-screen modal a row opens: a solid bar with a Close button (an x, not a chevron), the title, a scroll area with room
for a floating footer, and the footer. The route fades in (the router's own) and the content grows from 0.97 to 1 over 340 ms.

```tsx
// src/app/m/exit_pass/[id].tsx  (a thin route file)
<Stack.Screen name="[id]" options={MODAL_DETAIL_SCREEN_OPTIONS} />

<ModalDetail title="Exit pass" closeLabel="Close exit pass" onClose={router.back} onRefresh={refetch}
  footer={<ApproveBar rejectRef={rejectButtonRef} onApprove={approve} onReject={() => setRejecting(true)} onSettled={router.back} />}>
  <PersonHeader person={pass.person} status={STATUS[pass.status]} />
  <OutBackCard out={out} back={back} duration="1 day 4 h" />
  <FactsCard facts={facts} />
  <ApprovalRoute steps={pass.route} />
</ModalDetail>
```

### PersonHeader

The avatar (64 pt), the name in the display face at 26 pt, "department · position · staff ID" and the status pill.

```tsx
<PersonHeader
  person={pass.person}
  status={{ tone: 'coral', icon: 'clock', label: 'Waiting for you' }}
/>
```

### OutBackCard

"Out" and "Back" as 30 pt numerals with equal-width digits, the length of the stay between them. It reads as one sentence.

```tsx
<OutBackCard
  out={{ time: '14:00', date: 'Tue 24 Nov' }}
  back={{ time: '18:00', date: 'Wed 25 Nov' }}
  duration="1 day 4 h"
/>
```

### FactsCard

Key and value rows, with an optional icon before the value.

```tsx
<FactsCard
  facts={[
    { label: 'Purpose', value: 'Family visit' },
    { label: 'Transport', value: 'Seaplane', icon: 'plane' },
    { label: 'Going to', value: 'Malé', icon: 'pin' },
  ]}
/>
```

### ApprovalRoute

The timeline: done is a teal-ink dot with a check, "now" has a ring that breathes on a 1.8 s loop (still under Reduce Motion),
the next steps are grey, a refusal is a danger dot with a cross. Each step is read as one sentence: "Head of department:
approved by Sample Person".

```tsx
<ApprovalRoute
  steps={[
    { key: 'submitted', label: 'Submitted', state: 'done', by: 'Alex Example', at: 'Sat 21 Nov, 10:12' },
    { key: 'hod', label: 'Head of department', state: 'now', remarks: 'Waiting for your decision' },
    { key: 'hr', label: 'HR', state: 'waiting' },
  ]}
  icons={{ hod: 'me', hr: 'people' }}
/>
```

`icons` picks the dot of a step that is not done (default: a clock for "now", a dashed circle after it). `describeStep`
words a step for a screen reader when the default sentence is not right.

### StatusPill

`{ tone, icon, label }` on the UI kit's `Pill`. Keep a module's statuses as a table.

```tsx
const STATUS = {
  pending: { tone: 'coral', icon: 'clock', label: 'Waiting for you' },
  approved: { tone: 'teal', icon: 'check', label: 'Approved' },
  rejected: { tone: 'danger', icon: 'x', label: 'Rejected' },
} as const;

<StatusPill {...STATUS[pass.status]} />
```

## Approve, reject, undo

### ApproveBar

A glass bar with Reject (outlined, danger ink, 116 pt) and Approve (coral, black ink). Approve plays a haptic `success` once,
calls `onApprove` at once and morphs into a 54 pt teal circle with a check (320 ms, then the check 240 ms after 200 ms).
`onSettled` runs 520 ms after the press: close the detail there. Both buttons have `disabled` and `busy`. `rejectRef`
(and `approveRef`) hand the button to a ref: pass the same ref to the `RejectSheet` as `opener`, so screen reader focus goes
back to Reject when the sheet closes. Labels stay on one line and shrink a little at the largest text sizes.

```tsx
const rejectButtonRef = useRef<View>(null);

<ApproveBar
  rejectRef={rejectButtonRef}
  approveLabel="Approve exit pass"
  onApprove={() => undoable.run({ /* see useUndoableAction */ })}
  onReject={() => setRejecting(true)}
  onSettled={router.back}
  approveDisabled={!pass.can.approve}
/>
```

`resetKey` brings the bar back to its first state if the screen stays open after an approve.

### RejectSheet

Reason chips, an optional note and a danger button that stays disabled, with "Choose a reason to continue.", until a reason
is chosen. It is a `Sheet` at the fit detent: it closes by swipe, scrim tap or Close and gives focus back to `opener`.
`onSubmit` gets `{ reason }`: the chip, or "<chip>: <note>".

```tsx
// rejectButtonRef is the ref given to ApproveBar's rejectRef (see above).
<RejectSheet
  visible={rejecting}
  onClose={() => setRejecting(false)}
  opener={rejectButtonRef}
  title="Reject this exit pass?"
  subtitle="Alex will see your reason in CoraFlow."
  noteLabel="Note for Alex (optional)"
  confirmLabel="Reject exit pass"
  reasons={['Short-staffed', 'Clashes with roster', 'Need more detail', 'Other']}
  onSubmit={({ reason }) => {
    setRejecting(false);
    void undoable.run({ /* enqueue a POST /exit-passes/:id/reject with { reason } */ });
  }}
/>
```

### useUndoableAction

The mockup's 5-second Undo. `run` calls `optimistic` at once, puts the write in the outbox with
`notBefore = now + 5000`, and shows the toast "Approved" with Undo. Undo cancels the entry (the server never hears of it)
and calls `rollback`. If the write is already being sent, the toast says so and nothing is rolled back.

```tsx
const undoable = useUndoableAction();

const approve = () =>
  undoable.run({
    enqueue: { module: 'exit_pass', kind: 'approve', method: 'POST', path: `/exit-passes/${pass.id}/approve` },
    optimistic: () => markApproved(pass.id),
    rollback: () => markPending(pass.id),
    message: 'Approved',
    toastDelayMs: SETTLE_MS, // optional: the mockup shows the toast after the check has been drawn
  });
```

The outbox is the app's (`getOutbox()`), or the one given as `useUndoableAction({ outbox })`, or an `UndoOutboxProvider`'s
(tests, stories). The module's manifest still declares the `outbox` handler for `exit_pass.approve`: `onRejected` rolls the
optimistic change back when the server refuses it.

## People

### StaffPicker

A large sheet: a search field (the search runs 300 ms after the last key), the people found as check rows. `single` closes on
a tap; `multi` keeps the choices and has "Done (n)" and an optional `max`. The search is yours.

```tsx
<StaffPicker
  visible={picking}
  onClose={() => setPicking(false)}
  opener={addButtonRef}
  mode="multi"
  max={8}
  selected={guests}
  excludeStaffIds={[host.staff_id]}
  search={(query, signal) => api.get<Person[]>('/people', { query: { q: query }, signal }).then((r) => r.data)}
  onDone={setGuests}
/>
```

Single mode: pass `onPick={(person) => ...}`. `onClose` runs after a pick or Done as well as after a dismissal, so the owner
only has to set `visible` to false in it.

### ParticipantList

Rows with the picture, the name, the department and a slot at the end.

```tsx
<ParticipantList
  people={trip.participants}
  renderTrailing={(person) => (person.staff_id === trip.leader.staff_id ? <Pill tone="lagoon" icon="check" label="Leader" /> : null)}
  onPressPerson={(person) => router.push(`/m/trip/people/${person.staff_id}`)}
  empty={{ title: 'No one has joined yet', message: 'People who join will appear here.' }}
/>
```

## QR codes

### QrCard

The value as a QR code, black on a white plate with a quiet zone of exactly four modules in light and dark mode, the value as
text under it, and "QR code for <label>" for a screen reader. It is drawn on the phone, so it works offline.

```tsx
<QrCard value={pass.code} label={`Gate pass ${pass.code}`} caption="Show this at the gate" />
```

### QrScanner

Reads QR codes with `expo-camera`. It explains what the camera is for before it asks, shows a denied state with "Open
Settings" and "Type the number instead", has a torch button, and reports each code once through `onCode` (the same code is
not reported again until it has been out of sight for 2 s). The camera is unmounted when the screen loses focus.

```tsx
<QrScanner
  onCode={(value) => lookUp(value)}
  onManualEntry={() => setTyping(true)}
  active={!lookingUp}
/>
```

It must have a parent with a size (`flex: 1` in a screen, or a fixed height in a card).

## Forms

### FormScreen

The scaffold of a form: a bar with Cancel and the title, a scroll area that keeps the field in view and keeps taps working
with the keyboard up, a sticky primary button above the keyboard, and a discard question when the form is dirty (Cancel and
the Android back button).

```tsx
const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues });
const { submit, busy } = useSubmit((values: Values) => createPass(values), { form });

<FormScreen
  title="New exit pass"
  dirty={form.formState.isDirty}
  onClose={router.back}
  submitLabel="Send for approval"
  submitting={busy}
  onSubmit={form.handleSubmit(submit)}
>
  <Group>
    <Section title="Details">
      <Controller control={form.control} name="purpose" render={({ field, fieldState }) => (
        <Field label="Purpose" {...field} error={fieldState.error?.message} />
      )} />
    </Section>
  </Group>
</FormScreen>
```

A route can set `gestureEnabled: !dirty` so the iOS swipe does not skip the question.

`FormScreen` is the whole screen of a full-screen route (`headerShown: false`): it draws its own bar, and its keyboard lift
assumes it starts at the top of the window. Do not put it under the router's header. While `submitting` is true, Cancel and
the Android back button do nothing.

### applyFieldErrors

Puts the messages of a 422 under the inputs and focuses the first. It answers `false` when the error has no fields.

```ts
try {
  await save(values);
} catch (error) {
  if (!applyFieldErrors(form, error, { map: { start_date: 'startDate' }, only: ['purpose', 'startDate'] })) {
    toast({ message: errorSentence(error), tone: 'danger' });
  }
}
```

`map` renames server fields to form fields; `only` skips a server field the form does not show, so its message is not lost.

### useSubmit

Wraps a submit function with a busy state, runs it once for a double tap, puts 422 fields under the inputs and shows one toast
with the server's sentence for every other failure. It never rejects.

```tsx
const { submit, busy } = useSubmit((values: Values) => api.post('/exit-passes', values), { form });

<FormScreen submitting={busy} onSubmit={form.handleSubmit(submit)} /* ... */ />
```

A failure that the shell handles (401, a forced step, a cancelled call) shows no toast.

## Gallery

`stories` (also exported as `workflowStories`) has one entry per visual component, in the shape of the UI kit's stories:
`{ id, title, render }`. The dev gallery lists the arrays it is told about; to show these, add this to the gallery's groups:

```ts
import { workflowStories } from '@/features/workflow';
// GALLERY_GROUPS: { id: 'workflow', title: 'Workflow kit', stories: workflowStories }
```

## Not checked here (needs a phone)

- The glass of the approve bar next to the other floating surfaces (Liquid Glass on iOS 26, blur below, opaque on Android).
- The keyboard lift of `FormScreen` on Android with edge-to-edge (it uses `KeyboardAvoidingView` with `padding`).
- VoiceOver and TalkBack: the order inside `ApprovalRoute`, the spoken sentences, focus after the reject sheet closes.
- `QrScanner` on a real camera (permission prompt, torch, the 2 s repeat rule) and a printed code scanned from `QrCard`.
- The breathing ring and the approve morph at 60 fps on a low-end Android phone.
