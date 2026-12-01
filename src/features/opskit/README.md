# The operations kit

The pieces every Wave C module shares, so that housekeeping, attendance sheets, the city ledger, CoraAudit, transport, FSMS and
the other operations modules do not each invent a signature pad, a period stepper or an export button.

```ts
import { SignaturePad, PeriodStepper, ExportButton, useLiveQuery, DateField, StaffPicker /* ... */ } from '@/features/opskit';
```

Import from the folder, never from a file inside it. Nothing here imports `src/modules` (a module imports the kit, not the other
way round). The kit re-exports, unchanged, `DateField` and `TimeField` of the date kit (`@/features/datetime`) and `StaffPicker`
and the `Person` type of the workflow kit (`@/features/workflow`), so a Wave C module takes everything from one place. There is no
second date, time or person picker here. Money and dates in Maldives time come from `@/lib/format` and `@/features/datetime`, and
the online guard from `@/lib/net`; this kit adds only what those do not have.

## Rules every piece keeps

- **Controls** are at least 44 pt, with a role and a label, and say `disabled` or `busy` in their state.
- **Status is never colour alone**: an icon and a word.
- **Light and dark**: colours are theme tokens (`useTheme()`), never literals. The one exception is the signature picture, which is
  black ink on a transparent background in both, because that is what the server wants.
- **Text scales** with the system size (up to the theme's caps; chart text up to 1.2) and nothing has a fixed height.
- **Reduce Motion** removes the bar growth and the line fade; the pieces are simply there.

## Periods and months (`period.ts`)

Two kinds of block, both written "YYYY-MM":

- a **month** is the calendar month ("2026-11");
- a **period** runs from the 21st to the 20th and is named after the month whose 20th ends it: "2026-12" is 21 Nov to 20 Dec. The
  21st and every later day of a month belong to the NEXT month's period.

```ts
currentPeriodMonth('2026-11-20')   // '2026-11'   (the 20th still ends the running period)
currentPeriodMonth('2026-11-21')   // '2026-12'
currentPeriodMonth('2026-12-21')   // '2027-01'   (across the year end)
periodBounds('2026-12')            // { start: '2026-11-21', end: '2026-12-20' }
periodLabel('2026-12')             // '21 Nov – 20 Dec'  (an en dash)
periodLabel('2027-01', { year: true })  // '21 Dec 2026 – 20 Jan 2027'
daysInPeriod('2026-12')            // 30
dayOfPeriod('2026-11-22')          // 2
periodCaption('2026-12')           // 'This period · day 2 of 30', 'Closed' or 'Not started'
shiftPeriod('2026-12', -1)         // '2026-11'
```

`now` is anything the date kit understands (a Date, epoch milliseconds, parts, an ISO text); left out, it is the real clock, so
`jest.useFakeTimers({ now })` controls it. Month helpers: `currentMonth`, `shiftMonth`, `compareMonths`, `monthLabel`, `monthBounds`,
`isMonthKey`, `parseMonthKey`, `monthKey`.

## The old portal's dates (`legacyDates.ts`)

The website's gateways send "Y-m-d H:i:s" and "Y-m-d". They carry no offset and are read as Maldives time, unless the answer says
otherwise: pass its `meta.tz` as the second argument ("UTC", "+05:30" or minutes; an unknown zone name counts as Maldives).

```ts
parseLegacy('2026-11-22 23:59:59')        // { y: 2026, m: 11, d: 22, hh: 23, mm: 59, ss: 59 }   null for bad text
legacyDayTime('2026-11-22 14:05:00')      // 'Sun 22 Nov, 14:05'    (also legacyDay, legacyDate, legacyTime, legacyYmd)
legacyToIso('2026-11-22 14:05:00')        // '2026-11-22T14:05:00+05:00'
legacyDayTime('2026-11-22 20:00:00', 'UTC')  // 'Mon 23 Nov, 01:00'
toLegacyDateTime(Date.now())              // '2026-11-22 14:05:00'  (for a gateway write)
```

A day alone ("Y-m-d") has no time, so no zone moves it, and `legacyTime` gives "" for it. Formatters give "" and readers `null` for
what they cannot read: a screen shows a dash, never "Invalid Date".

## SignaturePad

A Skia pad to sign on with one finger. The pad on screen uses the theme's text colour on the card colour; what it hands out is drawn
again from the strokes, black on transparent, cropped to the ink, at most 1200 pixels wide (1500 high) and 204 800 bytes (the
server's `signature_max_bytes`), drawn 20 % smaller until it fits.

```tsx
const pad = useRef<SignaturePadHandle>(null);
<SignaturePad ref={pad} onChange={(url) => setSigned(url !== null)} onDrawingChange={setDrawing} />
const url = await pad.current?.toDataUrl();   // 'data:image/png;base64,...', or null when empty
pad.current?.clear();  pad.current?.isEmpty();
```

`onChange` fires about 150 ms after a stroke ends with the picture, and at once with `null` when cleared. `toDataUrl()` rejects with a
sentence a person can read (`SignatureTooLargeError`) only when the signature is too detailed to shrink. Put the pad in a
`ScrollView` with `scrollEnabled={!drawing}`. A screen reader hears "Signature pad", empty or signed, and a separate "Clear
signature" button; drawing itself needs a finger, so offer "Use my last signature" where the server has one.

## PeriodStepper and MonthStepper

Two 44 pt arrows around a 17 pt label with a 13 pt caption (ADDITIONS.md 6.3). Values are "YYYY-MM".

```tsx
<PeriodStepper value={period} onChange={setPeriod} />                       // next arrow dimmed on the running period
<PeriodStepper value={period} onChange={setPeriod} max={null} min="2026-01" />
<MonthStepper value={month} onChange={setMonth} months={data.available_months} caption={locked ? 'Locked' : undefined} />
```

With `months`, the arrows jump to the nearest month in the list before or after `value`. The selection haptic plays on each step; a
dimmed arrow plays none. The mockup places the period stepper with margins 12 / 16: pass them through `style`.

## BarChart, LineChart and StatGrid

```tsx
<BarChart data={[{ label: 'Mon', value: 4 }, ...]} title="Trips this week" />
<BarChart data={departments} title="Trips by department" horizontal />      // long names: one row per bar
<LineChart data={scores} title="Average score" min={0} max={100} formatValue={(v) => `${v}%`} />
<StatGrid items={[{ label: 'Trips', value: 42 }, { label: 'Fuel', value: 310, unit: 'L' }, ...]} />
```

Charts are react-native-svg, scale themselves (the top of the scale is a round number at or above the highest value; a line starts
at 0 unless `min` says otherwise), write each value as text for 12 points or fewer, and are ONE element for a screen reader whose
label lists the points ("Trips by department. Bar chart, 3 values. Front Office 12, ..."). With more than 12 points the values are left
out and the labels thinned to about six. A bar chart's labels sit under the bars, so use `horizontal` for long names. Always show the
same facts as text elsewhere on the screen (a list under the chart): the chart is a picture.

`StatGrid` is two columns of cards (a muted name, a numeral in the display face that counts up, an optional unit and caption). No
cell has a fixed height; a number that is too wide shrinks to 60 %.

## ExportButton

```tsx
<ExportButton label="Share as PDF" path={`/attendance-sheets/${id}/export`} query={{ format: 'pdf' }}
              fileName={`Attendance ${period}.pdf`} mime="application/pdf" />
```

Downloads `path` + `query` (written the way the API client writes a query) with the person's own token (`getAccessToken`) through
`downloadAndShare`, shows a spinner and "Preparing..." and, when the server says how large the file is, a bar, then opens the share
sheet and plays the success haptic. A refusal is a toast with the server's own sentence; a download cancelled by a sign-out is silent.
It ignores a second press while it works, is dimmed while the phone is offline (and says "Needs a connection" to a screen reader), is
never retried by itself, and takes `disabled` for a reason of the screen's ("One PDF holds up to 40 sheets").

## PhotoStrip

```tsx
<PhotoStrip photos={photos} onAdd={start} onRemove={remove} onRetry={start} max={6} maxBytes={5 * 1024 * 1024} />
```

An Add tile first (the camera or the library through `pickImage`, which shrinks the picture), then a thumbnail per photo
(`{id, uri, state?: 'uploading' | 'failed' | 'done', caption?, label?, headers?}`). The screen owns the list: it adds a photo in the
"uploading" state when `onAdd` fires, changes its state as the upload goes, and calls `discardPicked(uri)` afterwards. A state is an
icon and a word under the picture; a failed photo has Retry; Remove asks first. A picture above `maxBytes` is refused with a sentence
before it is added. A remote `uri` is drawn by expo-image, with `headers` from `authHeaders()` when the server wants the sign-in.
A tap on a photo (in a `readOnly` strip too) opens it full screen in the shared `PhotoViewer` of `src/ui/media` (pinch and
double-tap zoom, paging between the strip's photos); screen reader focus goes back to its tile when the viewer closes.

## useLiveQuery

```tsx
const rooms = useLiveQuery(hkKeys.custom('rooms', remind), ({ signal }) => api.get<Rooms>('/housekeeping/rooms', { signal }));
const notes = useLiveQuery(hkKeys.custom('notes', roomNo), fetchNotes, { feedInterval: 60_000, enabled: cardOpen });
```

`useApiQuery` that also reads again when the screen comes back into focus, and, only with `feedInterval`, on a timer while the screen is
focused and the app is in the foreground. It never polls by itself: the socket and the pulse already refresh a screen through the
module's `onNotice`. Options are `useApiQuery`'s, except the two polling ones.

## useDraft and useDebouncedCallback

```tsx
const { draft, setDraft, clear, ready, restored } = useDraft('audit:draft:' + id, { answers: {}, notes: '' });
setDraft((d) => ({ ...d, notes }));          // shown at once, stored 300 ms after the last change, and on unmount
await clear();                               // after the draft was sent

const search = useDebouncedCallback((text: string) => setQuery(text), 300);   // .cancel() .flush() .pending()
```

A draft is JSON in the key-value store under `draft.<key>` (user-scoped: every sign-out and "End shift" empties it, and a wipe also drops
a save that is still waiting, even from a screen that unmounts afterwards). A value that cannot be stored stays in memory.

## Tests

`testing/skiaFake.tsx` replaces `@shopify/react-native-skia` (views for Canvas and Path, and an off-screen surface whose "PNG" grows
with the pixel count), and `testing/svg.ts` reads what react-native-svg drew. Both are for tests only:

```ts
jest.mock('@shopify/react-native-skia', () => require('../testing/skiaFake').skiaModule);
```

Tests that create a `QueryClient` under real timers should call `client.clear()` afterwards, or Jest keeps waiting for its 24 hour timers.
