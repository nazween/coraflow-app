# Format helpers (`@/lib/format`)

Small pure functions that every module uses to show dates, money and names. No React, no native packages, no import
from `src/modules`, `src/features` or `src/ui` (a test pins that).

```ts
import { formatDate, relativeTime, dayGroup, money, initials, maskPhone, isNonLatin } from '@/lib/format';
```

## Dates: always Maldives time

The server sends ISO 8601 with an offset. Every date helper shows it in `Indian/Maldives` (UTC+5, no daylight saving),
whatever zone the phone is in. The year, month and day come from `Intl.DateTimeFormat` with the zone named; the layout and
the month names are written here, so they do not depend on the phone's language. Nothing reads the phone's own zone; the
tests check that with guards that do not depend on the machine's zone (see Tests below).

| Call | Gives |
|---|---|
| `formatDate(iso)` | `12 Nov 2026`. Options: `{year: 'always' \| 'never' \| 'auto', weekday: true}` (`auto` hides this year's year), `{now}` for tests |
| `formatTime(iso)` | `08:05` (24 hour) |
| `formatDateTime(iso)` | `12 Nov 2026, 08:05` (same options as `formatDate`) |
| `relativeTime(iso)` | under a minute `Just now`; under an hour `2 min ago`; later the same day `09:30`; the day before `Yesterday`; else `12 Nov` (`12 Nov 2025` in another year) |
| `dayGroup(iso)` | list heading: `Today`, `Yesterday`, or the date as above |
| `monthName(11)` / `monthName(iso)` | `November`; second argument `'short'` gives `Nov`. A whole number 1 to 12 is a month number; a number of 100000 or more is epoch milliseconds; any other number (`0`, `13`) gives `''` |

Input may be an ISO string, epoch milliseconds or a `Date`. Text with a date and no offset is read as Maldives time; text with
only a date is that Maldives day. Missing or impossible dates give `''`, so a screen writes `formatDate(x) || '–'`.
`relativeTime(iso, now)` and `dayGroup(iso, now)` take the clock as an argument so tests do not need fake timers.

## Money and text

| Call | Gives |
|---|---|
| `money(412.5, 'USD')` | `$412.50`: two decimals, thousands separators, `-$5.00` for a negative. Takes the server's decimal strings too. `EUR` and `GBP` have symbols; any other code is written first (`MVR 1,500.00`). Not an amount: `''`. A missing or non-text currency is USD |
| `initials('Test Middle Person')` | `TP`: the first letter of the first and the last word, upper-cased; at most two; `''` for none |
| `maskPhone('+9607550114')` | `+960 ••• 0114`: country code and the last four digits stay; `7550114` is `••• 0114` |
| `isNonLatin(text)` | true when the text has a letter of a non-Latin script (Thaana, Bengali, Cyrillic, Arabic, CJK, Thai, Devanagari ...). It decides whether a Feed post offers Translate. Plain English, emoji and accented Latin are false |

## Tests

Table-driven, in `__tests__/`. The date tests do not trust the machine's zone (a machine at UTC+5 gives Maldives answers
even from the local zone), so they guard three ways: every `Intl.DateTimeFormat` must name `Indian/Maldives`; `new Date`
with year/month/day parts, or with text that has no Z or offset, throws, and so does `Date.parse` of such text; and every
local-time method of `Date` (getters, setters, `toString`, `toLocale*`) throws.

Setting `process.env.TZ` inside a Jest test file does nothing, so the tests do not do it. To run them under a real other
zone, set `TZ` before Jest starts (for example `TZ=Pacific/Honolulu npx jest src/lib/format`); a CI runner in UTC is
already a different zone from Maldives.
