# Date and calendar kit

Maldives time helpers, a month grid, an agenda list, and date, time and date-time fields. Every Wave B module that shows or
asks for a date builds with these. No picker package is installed (master plan 9.1), so the controls are plain React Native.

```ts
import { DateField, MonthGrid, AgendaList, formatRange, toIso, nowMvt } from '@/features/datetime';
```

The folder knows no API and no module: components are controlled (`value` + `onChange`), and nothing here imports from
`src/modules`.

## Maldives time (`mvt.ts`)

Maldives is a fixed UTC+05:00 with no daylight saving, so there is no timezone database and the phone's own zone is never
read. A moment is held as its **wall clock in Maldives**:

```ts
interface MvtParts { y: number; m: number /* 1 to 12 */; d: number; hh: number; mm: number; ss: number }
```

`MvtInput` is anything that names a moment: parts (the time of day may be left out), a `"YYYY-MM-DD"` text (00:00), an ISO 8601
text (taken in Maldives time, whatever its offset), epoch milliseconds or a `Date`. The API sends dates as `YYYY-MM-DD` and
datetimes as ISO with `+05:00`; hand them to any function below as they are.

Rules: functions that **return text** (`ymd`, the `format*` functions) answer `''` for input that is not a moment, so a screen
can write `formatDay(x) || '-'`. Functions that **return parts** (`addDays`, `addMonths`, `startOfMonth`, `toEpochMs`) throw a
`RangeError` for bad input, and `parseIso` and `fromYmd` answer `null`. The file has no imports, uses no `Date` getter that
reads the phone's zone, no `toLocale*` and no `Intl`; its test runs it in plain Node under UTC, Asia/Tokyo, America/New_York,
Asia/Kolkata and Pacific/Auckland and demands identical answers.

```ts
nowMvt();                                   // { y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 }   reads Date.now(), so tests can fake it
todayYmd();                                 // '2026-11-22'
parseIso('2026-11-22T09:05:00Z');           // { y: 2026, m: 11, d: 22, hh: 14, mm: 5, ss: 0 }   null when it is not ISO
toIso({ y: 2026, m: 11, d: 22, hh: 14, mm: 5 });  // '2026-11-22T14:05:00+05:00'
toIso(nowMvt());                            // the moment now, ready to send
ymd('2026-11-22T19:30:00Z');                // '2026-11-23'   the Maldives day
fromYmd('2026-11-22');                      // { y: 2026, m: 11, d: 22, hh: 0, mm: 0, ss: 0 }   null for 2026-02-29
isValidYmd('2026-11-22');                   // true
toMvt(Date.now());                          // the parts of any input, or null
addDays('2026-11-30', 1);                   // 2026-12-01, time of day kept
addMonths('2026-01-31', 1);                 // 2026-02-28, kept inside the month
startOfMonth('2026-11-22');                 // 2026-11-01 00:00
startOfWeek('2026-11-22');                  // Monday 2026-11-16 (second argument: 0 for a Sunday start)
isSameDay('2026-11-22T19:30:00Z', '2026-11-23');   // true
isSameMonth('2026-11-01', '2026-11-30');    // true
compareDays('2026-11-21', '2026-11-22');    // -1
compareMoments(a, b);                       // -1, 0 or 1 by the real moment
diffDays('2026-11-22', '2026-12-02');       // 10
clampYmd('2026-11-01', '2026-11-05', null); // '2026-11-05'
weekdayOf('2026-11-22');                    // 0 (Sunday)
daysInMonth(2028, 2);                       // 29
monthMatrix(2026, 11);                      // 6 rows x 7 MonthCell { ymd, y, m, d, inMonth, weekday }, Monday first
monthMatrix(2026, 11, 0);                   // Sunday first
weekdayLetters();                           // ['M', 'T', 'W', 'T', 'F', 'S', 'S']
formatDay('2026-11-22');                    // 'Sun 22 Nov'
formatDate('2026-11-22');                   // 'Sun 22 Nov 2026'
formatLong('2026-11-22');                   // 'Sunday, 22 November 2026'   what a screen reader says for a day
formatTime('2026-11-22T14:05:00+05:00');    // '14:05'
formatDateTime('2026-11-22T14:05:00+05:00');// 'Sun 22 Nov 2026, 14:05'
formatMonth('2026-11-22');                  // 'November 2026'
formatRange('2026-11-22T14:05:00+05:00', '2026-11-22T16:00:00+05:00');  // 'Sun 22 Nov, 14:05 to 16:00'
formatRange('2026-11-22', '2026-11-24');    // 'Sun 22 Nov to Tue 24 Nov'   dates alone show no time
formatRange(start, null);                   // 'Sun 22 Nov, 14:05'
durationLabel('2026-11-22T14:00:00+05:00', '2026-11-22T15:30:00+05:00'); // '1 h 30 min'
durationLabel('2026-11-22', '2026-11-24');  // '3 days'   two dates count the days themselves
minutesLabel(135);                          // '2 h 15 min'
parseTime('7:05');                          // { hh: 7, mm: 5 }   null for 24:00; "HH:MM:SS" drops the seconds
timeText(7, 5);                             // '07:05'
combineIso('2026-11-22', '14:05');          // '2026-11-22T14:05:00+05:00'
minuteOfDay('2026-11-22T14:05:00+05:00');   // 845
toEpochMs('2026-11-22T14:05:00+05:00');     // the real moment in epoch milliseconds
fromEpochMs(Date.now());                    // the parts of an epoch moment
isValidParts({ y: 2026, m: 2, d: 30 });     // false
```

Also exported: `MVT_OFFSET` (`'+05:00'`), `MVT_OFFSET_MINUTES` (300), `WEEKDAYS_SHORT`, `WEEKDAYS_LONG`, `MONTHS_SHORT`,
`MONTHS_LONG`, and the types `MvtParts`, `MvtPartsInput`, `MvtInput` and `MonthCell`.

## `MonthGrid`

Six rows of seven 44 pt day buttons, Monday first. Today has a ring, the chosen day a filled lagoon circle (white ink in light,
dark ink in dark), the days of the neighbouring months are muted, and a day with marks shows up to three dots. Swipe sideways or
use the header chevrons: the new month slides in over 200 ms (it only fades under Reduce Motion). Each day is announced as
`"Sunday, 22 November 2026, 2 items, selected"`, and today is spoken as the value "Today". A press on a neighbouring month's
day chooses it and moves to that month.

```tsx
const [selected, setSelected] = useState<string | null>(null);
const [month, setMonth] = useState(todayYmd());          // leave `month` out and the grid keeps the month itself

<MonthGrid
  month={month}
  onMonthChange={setMonth}                               // gets '2026-12-01'; load the marks of that month here
  selected={selected}
  onSelect={setSelected}                                 // gets '2026-11-10'
  marks={{ '2026-11-10': { count: 2, colors: [theme.color.coral, theme.color.teal] } }}
  minDate="2026-11-05"
  maxDate="2026-12-20"
/>
```

`marks` are keyed by `YYYY-MM-DD`. `colors` gives one dot colour each (up to three dots), `count` is the number a screen reader
hears; with only `count` the dots are sky ink. `weekStartsOn` (0 to 6) and `today` (for tests) are optional.

**Drag to another day** (Activities). The grid does not run the drag. The ref gives the pieces, in window coordinates:

```tsx
const grid = useRef<MonthGridHandle>(null);

<MonthGrid ref={grid} highlightDay={targetDay} onDropOnDay={(day) => move(item, day)} />

await grid.current?.refreshFrame();          // call when a drag starts: the screen may have scrolled
grid.current?.measureDay('2026-11-22');      // { x, y, width, height } or null for a day that is not shown
grid.current?.dayAt(absoluteX, absoluteY);   // '2026-11-22' or null: the day under the finger, to set highlightDay
grid.current?.drop(absoluteX, absoluteY);    // calls onDropOnDay for the day under that point (not for a blocked day)
```

Also exported: `DAY_SIZE` (44) and the types `MonthGridProps`, `MonthGridHandle`, `DayMark` and `DayRect`.

## `AgendaList`

Things grouped by day under sticky headers. It is a `SectionList`: it scrolls itself, so give it the screen's height (or put
`scrollEnabled={false}` and let a parent scroll). Days are in date order; entries keep the order they came in.

```tsx
const list = useRef<AgendaListHandle>(null);

<AgendaList<Activity>
  ref={list}
  items={activities}
  getDay={(a) => a.starts_at}                  // 'YYYY-MM-DD' or an ISO text: its Maldives day is used
  keyExtractor={(a) => String(a.id)}
  days={weekDays}                              // optional: also list these days, empty ones say "Nothing planned"
  emptyMessage="No activities"                 // default "Nothing planned"
  renderItem={(a) => <Row title={a.title} subtitle={formatRange(a.starts_at, a.ends_at)} />}
  onRefresh={refetch}
  refreshing={isRefetching}
  onEndReached={fetchNextPage}
  bottomInset={TAB_BAR_CLEARANCE}
/>

list.current?.scrollToDay('2026-11-24');       // returns the day it went to (the next later day when that one is not listed)
```

Headers read as `"Today, Sun 22 Nov"`, `"Tomorrow, ..."`, `"Yesterday, ..."` or `"Tue 24 Nov"`, and a screen reader hears
`"Sunday, 22 November 2026, today"` as a heading. Entries whose day cannot be read go last under "No date". Also exported:
`agendaDayTitle(day, today)`, `AGENDA_EMPTY_MESSAGE` and the types `AgendaListProps`, `AgendaListHandle` and `AgendaItemInfo`.

## `DateField`, `TimeField`, `DateTimeField`

Each looks and behaves like `Field` (label, value text, error, hint, disabled; 54 pt box, same outline) and opens a `Sheet`.
**Inside a sheet** (a filter sheet, say) a field opens its picker in place, under the box, instead: the UI kit shows one sheet
at a time, so a second sheet would close the one the field sits in. Pressing the box again closes the in-place picker without
a change.
Values: `DateField` is `"YYYY-MM-DD"`, `TimeField` is `"HH:MM"` (24-hour), `DateTimeField` is ISO with `+05:00`. Each also accepts
any text `mvt.ts` can read (an ISO text in another offset, `"HH:MM:SS"`) and shows it in Maldives time, but only writes its own
format. `""` is no value.

The sheet holds a **draft**: a day or time picked there is kept only when **Done** is pressed. Closing the sheet any other way
(swipe, scrim, Close button, Android back) leaves the value as it was. `onBlur` is called whenever the sheet closes.

They work with react-hook-form's `Controller` without an adapter (the `ref` gives `focus()`, `open()` and `close()`):

```tsx
<Controller control={control} name="startDate" render={({ field, fieldState }) => (
  <DateField {...field} label="Start date" minDate={todayYmd()} error={fieldState.error?.message} />
)} />

<Controller control={control} name="pickup" render={({ field, fieldState }) => (
  <TimeField {...field} label="Pick-up time" minuteStep={5} error={fieldState.error?.message} />
)} />

<Controller control={control} name="leavesAt" render={({ field, fieldState }) => (
  <DateTimeField {...field} label="Leaving" minDate={toIso(nowMvt())} clearable error={fieldState.error?.message} />
)} />
```

- **`DateField`**: a `MonthGrid`, "Today" and "Done" (and "Clear" with `clearable`). `minDate` / `maxDate` block days outside the
  range; "Today" is off when today is outside it. `marks` shows dots; `today` and `weekStartsOn` as in `MonthGrid`.
- **`TimeField`**: a `TimeWheel` (hours 00 to 23 and minutes in steps of 5 as two snapping columns with a band, or "Type it" for
  two numeric boxes that take any minute), "Now" and "Done". A column moved outside the range snaps back to it. A typed time is
  never rewritten (15 is typed through 01): one outside the range is refused with "Not before 10:00." or "Not after 18:30.",
  and "Done" stays off until the typed time is allowed. **A time of day has no
  date, so `TimeField` takes `minTime` / `maxTime` (`"HH:MM"`) instead of `minDate` / `maxDate`.** `minuteStep` changes the
  steps.
- **`DateTimeField`**: a `MonthGrid` with a three-row `TimeWheel` under it, "Now" and "Done". `minDate` / `maxDate` are ISO texts
  (an exact moment) or `YYYY-MM-DD` dates (the start of that day as an earliest, the end of it as a latest); a draft outside the
  range snaps to the nearest allowed moment, and a typed time outside the bounds of its day is refused as in `TimeField`. An ISO
  bound with seconds counts on the whole minute inside it (an earliest of 14:22:33 allows 14:23 on; a latest of 18:30:59 allows
  up to 18:30), so the value never falls outside the bound.

Common props: `label`, `placeholder`, `error`, `hint`, `disabled`, `reserveHint` (default true: keeps the line under the box
so a form does not jump), `clearable`, `title` (the sheet's title; default the label), `accessibilityLabel`, `testID`.

Also exported: `PickerField` (the box the three are made of: use it to build another picker, such as a person), `PickerFooter`
(the "Today / Done" row), `focusView`, `TimeWheel` (the two columns on their own, 3 or 5 rows), `WHEEL_ITEM` (44),
`clampTime(time, min, max)`, `currentTime(step)`, `PickerSurface` and `useInSheet()` (a picker in a sheet, or in place when
already inside one) and the types `DateFieldProps`, `TimeFieldProps`, `DateTimeFieldProps`,
`PickerFieldHandle`, `PickerFieldProps`, `PickerFooterProps`, `TimeWheelProps` and `WheelTime`.

```tsx
// A time picker with no sheet, for a form that has room for it.
const [time, setTime] = useState({ hh: 9, mm: 0 });
<TimeWheel hh={time.hh} mm={time.mm} onChange={setTime} min={{ hh: 8, mm: 0 }} max={{ hh: 18, mm: 0 }} />

// Another picker field: the same box, your own sheet.
<PickerField label="Driver" valueText={driver?.name} placeholder="Choose" icon="people" onPress={openDriverSheet} />
```

## Accessibility and motion

- Every day is a button with its spoken date. The time columns have the `adjustable` role (swipe up and down to step) and the
  `increment` / `decrement` actions; "Type it" is there for Switch Control. Fields read as `"<label>, <value or not set>"` with
  the error or hint as the hint, and `expanded` while the sheet is open. A new error is announced.
- Text scales with the phone setting up to the theme limit (1.6 for body text); the grid keeps 44 pt cells and the fields grow
  taller instead of cutting text. Dark mode uses the theme's colours only.
- Reduce Motion: the month change fades instead of sliding, and the wheel snaps back without a glide. Haptics: a selection tick
  for every row a column passes and every month change.

## Stories

`datetimeStories` (MonthGrid, AgendaList, DateField, TimeField, DateTimeField; ids `datetime-*`) is exported from the index in
the same shape as the `src/ui` folders. The dev gallery lists a folder through `GALLERY_GROUPS` in
`src/features/gallery/GalleryScreen.tsx`; its owner adds one line there:
`{ id: 'datetime', title: 'Date and calendar', stories: datetimeStories }`.

## Running the tests in another phone zone

A Jest test cannot change the zone of its own process, so `mvt.test.ts` starts plain Node children (Node strips the types of
`mvt.ts`) under five zones. To run the whole folder, components included, under one zone, preload a one-line script that sets
`process.env.TZ` and run Jest in one process (Node on Windows ignores `TZ` on the command line, but honours it when it is set
from inside):

```
echo "if (process.env.CF_TZ) process.env.TZ = process.env.CF_TZ;" > tzfix.cjs
CF_TZ=Asia/Tokyo NODE_OPTIONS="--require ./tzfix.cjs" npx jest src/features/datetime --runInBand
```

The folder passes under UTC, Asia/Tokyo and America/New_York (and under the machine's own Maldives zone).

## Limits worth knowing

- `measureDay` and `dayAt` answer from the grid's last measurement; call `refreshFrame()` when a drag starts.
- The month slide animates the incoming month only (the old one is replaced at once), over 200 ms.
- The wheel's list is the gesture handler's `FlatList`, so that dragging a column inside a sheet scrolls the column and does not
  pull the sheet down. That interplay can only be judged on a phone: it is on the manual checklist.
- In a development build React Native logs "VirtualizedLists should never be nested inside plain ScrollViews" once per wheel
  column, because the sheet's content scrolls vertically too. The columns hold at most 60 rows and render them all, so the
  warning costs nothing; it does not appear in Jest or in a release build. It is not a defect.
- A "Now" or a clamp that glides a column plays the selection tick for each row it passes.
- Inside a sheet the picker opens in place under the field, so the host sheet grows; give the host sheet the `large` detent
  when it holds several date fields. `MonthGrid` or `TimeWheel` can also be put straight into the host sheet.
