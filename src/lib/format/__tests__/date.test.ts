/**
 * Dates are shown in Maldives time (Indian/Maldives, UTC+5, no daylight saving) whatever zone the phone is in.
 *
 * The machine that runs these tests may itself be at UTC+5 (or in Maldives), where a helper that reads the local zone
 * would still give the right answers. So the suite does not rely on the machine's zone. Three guards stand in for it:
 * - Intl.DateTimeFormat is wrapped: building one without timeZone 'Indian/Maldives' is recorded and throws, and every
 *   test checks that nothing was recorded;
 * - Date is wrapped: local-time construction (`new Date(y, m, d, ...)`, a string with no Z or offset, `Date.parse` of
 *   such a string) throws;
 * - every local-time method of Date.prototype (getters, setters, toString and toLocale* forms) throws.
 *
 * Setting process.env.TZ inside a Jest test file has no effect (the file gets a copy of process.env), so it is not done
 * here. A real zone change needs TZ set before Jest starts, for example in the npm script or the CI environment.
 */
import {
  MALDIVES_TIME_ZONE,
  dayGroup,
  formatDate,
  formatDateTime,
  formatTime,
  monthName,
  relativeTime,
} from '../date';

// ---------------------------------------------------------------------------------------------------------
// Guard 1: every Intl.DateTimeFormat names the Maldives zone
// ---------------------------------------------------------------------------------------------------------

const RealDateTimeFormat = Intl.DateTimeFormat;
/** The options of every DateTimeFormat built while the suite runs. */
const builtFormats: (Intl.DateTimeFormatOptions | undefined)[] = [];
/** The zones of the ones built without the Maldives zone. */
const zoneViolations: string[] = [];

function GuardedDateTimeFormat(
  locales?: string | string[],
  options?: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  builtFormats.push(options);
  if (options?.timeZone !== 'Indian/Maldives') {
    zoneViolations.push(String(options?.timeZone));
    throw new RangeError("Intl.DateTimeFormat without timeZone 'Indian/Maldives' reads the phone's zone");
  }
  return new RealDateTimeFormat(locales, options);
}
GuardedDateTimeFormat.prototype = RealDateTimeFormat.prototype;
GuardedDateTimeFormat.supportedLocalesOf = RealDateTimeFormat.supportedLocalesOf;

// ---------------------------------------------------------------------------------------------------------
// Guard 2: no Date is built from local wall-clock time
// ---------------------------------------------------------------------------------------------------------

const RealDate = Date;
/** Text that ends in a time with Z or an offset: the only strings that name an instant without the local zone. */
const HAS_ZONE = /\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?\s*(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

function assertNotLocal(args: readonly unknown[]): void {
  if (args.length >= 2) {
    throw new Error("new Date(year, month, ...) reads the phone's zone; use Date.UTC");
  }
  const [only] = args;
  if (typeof only === 'string' && !HAS_ZONE.test(only.trim())) {
    throw new Error(`Date text without Z or an offset (${JSON.stringify(only)}) reads the phone's zone`);
  }
}

function GuardedDate(this: unknown, ...args: unknown[]): Date {
  if (!new.target) throw new Error("Date() as a function gives the phone's local time");
  assertNotLocal(args);
  return Reflect.construct(RealDate, args, new.target) as Date;
}
Object.setPrototypeOf(GuardedDate, RealDate); // Date.UTC and Date.now come through unchanged
GuardedDate.prototype = RealDate.prototype; // so instanceof Date holds for every date
GuardedDate.parse = (text: string): number => {
  assertNotLocal([String(text)]);
  return RealDate.parse(text);
};

// Installed while the file loads, before any describe block reads Date or Intl.DateTimeFormat.
globalThis.Date = GuardedDate as unknown as DateConstructor;
Intl.DateTimeFormat = GuardedDateTimeFormat as unknown as typeof Intl.DateTimeFormat;

afterAll(() => {
  globalThis.Date = RealDate;
  Intl.DateTimeFormat = RealDateTimeFormat;
});

// ---------------------------------------------------------------------------------------------------------
// Guard 3: no local-time method of Date is called
// ---------------------------------------------------------------------------------------------------------

const LOCAL_METHODS = [
  'getFullYear',
  'getMonth',
  'getDate',
  'getDay',
  'getHours',
  'getMinutes',
  'getSeconds',
  'getMilliseconds',
  'getTimezoneOffset',
  'setFullYear',
  'setMonth',
  'setDate',
  'setHours',
  'setMinutes',
  'setSeconds',
  'setMilliseconds',
  'toString',
  'toDateString',
  'toTimeString',
  'toLocaleString',
  'toLocaleDateString',
  'toLocaleTimeString',
] as const;

beforeEach(() => {
  for (const name of LOCAL_METHODS) {
    jest.spyOn(RealDate.prototype, name).mockImplementation(() => {
      throw new Error(`Date.prototype.${name} reads the phone's time zone; use Maldives time`);
    });
  }
});

afterEach(() => {
  jest.restoreAllMocks();
  // splice empties the list, so a violation fails the test that made it and not every test after it.
  expect(zoneViolations.splice(0)).toEqual([]);
});

describe('the guards', () => {
  it('stop local-time construction and parsing', () => {
    expect(() => new Date(2026, 10, 12)).toThrow(/Date\.UTC/);
    expect(() => new Date(2026, 10, 12, 8, 0, 0, 0)).toThrow(/Date\.UTC/);
    expect(() => new Date('2026-11-12T08:00:00')).toThrow(/without Z/);
    expect(() => new Date('2026-11-12')).toThrow(/without Z/);
    expect(() => Date.parse('2026-11-12 08:00')).toThrow(/without Z/);
    expect(() => (Date as unknown as () => string)()).toThrow();
  });

  it('let through every form that names the instant', () => {
    const instant = RealDate.UTC(2026, 10, 12, 3, 0, 0);
    expect(new Date('2026-11-12T08:00:00+05:00').getTime()).toBe(instant);
    expect(new Date('2026-11-12T03:00:00Z').getTime()).toBe(instant);
    expect(new Date(instant).getTime()).toBe(instant);
    expect(new Date(new Date(instant)).getTime()).toBe(instant);
    expect(Date.parse('2026-11-12T08:00:00+05:00')).toBe(instant);
    expect(Date.UTC(2026, 10, 12, 3)).toBe(instant);
    expect(new RealDate(instant)).toBeInstanceOf(Date);
  });

  it('stop the local-time methods', () => {
    const date = new Date(0);
    expect(() => date.getHours()).toThrow(/getHours/);
    expect(() => date.setHours(1)).toThrow(/setHours/);
    expect(() => date.toString()).toThrow(/toString/);
    expect(() => date.toLocaleDateString()).toThrow(/toLocaleDateString/);
    expect(date.getUTCHours()).toBe(0);
  });

  it('stop a DateTimeFormat without the Maldives zone', () => {
    expect(() => new Intl.DateTimeFormat('en-US', { hour: 'numeric' })).toThrow(/Indian\/Maldives/);
    expect(() => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' })).toThrow(/Indian\/Maldives/);
    expect(new Intl.DateTimeFormat('en-US', { timeZone: 'Indian/Maldives' })).toBeInstanceOf(RealDateTimeFormat);
    zoneViolations.length = 0; // the two above were made on purpose
  });

  it('see the helpers build their formatter with the Maldives zone', () => {
    builtFormats.length = 0;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fresh = require('../date') as typeof import('../date');
      expect(fresh.formatTime('2026-11-12T19:05:00Z')).toBe('00:05');
    });
    expect(builtFormats.length).toBeGreaterThan(0);
    expect(builtFormats.map((options) => options?.timeZone)).toEqual(builtFormats.map(() => 'Indian/Maldives'));
  });
});

/** Monday 23 November 2026, 10:30 in Maldives (05:30 UTC). */
const NOW = '2026-11-23T10:30:00+05:00';

type Row<T> = readonly [label: string, input: unknown, expected: T];

describe('the zone', () => {
  it('is Indian/Maldives', () => {
    expect(MALDIVES_TIME_ZONE).toBe('Indian/Maldives');
  });
});

describe('formatDate', () => {
  const rows: Row<string>[] = [
    ['offset in Maldives time', '2026-11-12T08:00:00+05:00', '12 Nov 2026'],
    ['UTC late evening is already tomorrow in Maldives', '2026-11-11T20:00:00Z', '12 Nov 2026'],
    ['UTC just before Maldives midnight stays on the day', '2026-11-12T18:59:59Z', '12 Nov 2026'],
    ['UTC at Maldives midnight starts the next day', '2026-11-12T19:00:00Z', '13 Nov 2026'],
    ['a year boundary', '2026-12-31T20:00:00Z', '1 Jan 2027'],
    ['an offset behind Maldives', '2026-11-12T23:00:00-08:00', '13 Nov 2026'],
    ['no leading zero on the day', '2026-03-05T12:00:00+05:00', '5 Mar 2026'],
    ['fractional seconds', '2026-11-12T08:00:00.123456+05:00', '12 Nov 2026'],
    ['Z with fractional milliseconds', '2026-11-12T08:00:00.000Z', '12 Nov 2026'],
    ['lower-case z', '2026-11-12T08:00:00z', '12 Nov 2026'],
    ['offset without a colon', '2026-11-12T08:00:00+0500', '12 Nov 2026'],
    ['offset of hours only', '2026-11-12T08:00:00+05', '12 Nov 2026'],
    ['half-hour offset', '2026-11-12T20:00:00-03:30', '13 Nov 2026'],
    ['a date with no time is that Maldives day', '2026-11-12', '12 Nov 2026'],
    ['no offset means Maldives time', '2026-11-12T23:30:00', '12 Nov 2026'],
    ['a space between date and time', '2026-11-12 08:05:09', '12 Nov 2026'],
    ['surrounding spaces', '  2026-11-12T08:00:00+05:00  ', '12 Nov 2026'],
    ['leap day', '2028-02-29T12:00:00+05:00', '29 Feb 2028'],
    ['epoch milliseconds', Date.UTC(2026, 10, 12, 8, 0, 0), '12 Nov 2026'],
    ['a Date', new Date(Date.UTC(2026, 10, 12, 8, 0, 0)), '12 Nov 2026'],
  ];

  it.each(rows)('%s', (_label, input, expected) => {
    expect(formatDate(input as string)).toBe(expected);
  });

  const empty: Row<string>[] = [
    ['null', null, ''],
    ['undefined', undefined, ''],
    ['an empty string', '', ''],
    ['text', 'yesterday', ''],
    ['a month of 13', '2026-13-01', ''],
    ['a day that does not exist', '2026-02-30', ''],
    ['29 February in a common year', '2027-02-29', ''],
    ['an hour of 25', '2026-11-12T25:00:00+05:00', ''],
    ['a minute of 61', '2026-11-12T10:61:00+05:00', ''],
    ['NaN', Number.NaN, ''],
    ['an invalid Date', new Date(Number.NaN), ''],
    ['Infinity', Number.POSITIVE_INFINITY, ''],
  ];

  it.each(empty)('gives an empty string for %s', (_label, input, expected) => {
    expect(formatDate(input as string)).toBe(expected);
    expect(formatTime(input as string)).toBe(expected);
    expect(formatDateTime(input as string)).toBe(expected);
    expect(relativeTime(input as string, NOW)).toBe(expected);
    expect(dayGroup(input as string, NOW)).toBe(expected);
  });

  it('can add the weekday', () => {
    expect(formatDate('2026-11-12T08:00:00+05:00', { weekday: true })).toBe('Thu, 12 Nov 2026');
    expect(formatDate('2026-11-23T08:00:00+05:00', { weekday: true, year: 'never' })).toBe('Mon, 23 Nov');
    expect(formatDate('2026-11-01T08:00:00+05:00', { weekday: true })).toBe('Sun, 1 Nov 2026');
  });

  it('takes the weekday from the Maldives day, not the UTC day', () => {
    // 2026-11-12 20:00 UTC is Friday 13 Nov in Maldives.
    expect(formatDate('2026-11-12T20:00:00Z', { weekday: true })).toBe('Fri, 13 Nov 2026');
  });

  it('shows the year always, never, or only when it is not this year', () => {
    expect(formatDate('2026-11-12T08:00:00+05:00', { year: 'never' })).toBe('12 Nov');
    expect(formatDate('2026-11-12T08:00:00+05:00', { year: 'auto', now: NOW })).toBe('12 Nov');
    expect(formatDate('2025-11-12T08:00:00+05:00', { year: 'auto', now: NOW })).toBe('12 Nov 2025');
    expect(formatDate('2027-01-01T08:00:00+05:00', { year: 'auto', now: NOW })).toBe('1 Jan 2027');
  });

  it('decides "this year" in Maldives time', () => {
    // 2026-12-31 20:00 UTC is already 2027 in Maldives.
    expect(formatDate('2026-12-31T20:00:00Z', { year: 'auto', now: '2026-12-31T10:00:00Z' })).toBe('1 Jan 2027');
    expect(formatDate('2026-06-01T10:00:00Z', { year: 'auto', now: '2026-12-31T20:00:00Z' })).toBe('1 Jun 2026');
  });
});

describe('formatTime', () => {
  const rows: Row<string>[] = [
    ['morning', '2026-11-12T08:05:00+05:00', '08:05'],
    ['midnight', '2026-11-12T00:00:00+05:00', '00:00'],
    ['last minute of the day', '2026-11-12T23:59:59+05:00', '23:59'],
    ['noon', '2026-11-12T12:00:00+05:00', '12:00'],
    ['UTC is converted (+5 h)', '2026-11-12T19:05:00Z', '00:05'],
    ['UTC afternoon', '2026-11-12T07:30:00Z', '12:30'],
    ['an offset ahead of Maldives', '2026-11-12T08:05:00+08:00', '05:05'],
    ['a half-hour offset', '2026-11-12T08:00:00+05:30', '07:30'],
    ['no offset means Maldives time', '2026-11-12T14:45:00', '14:45'],
    ['a date with no time is midnight', '2026-11-12', '00:00'],
  ];

  it.each(rows)('%s', (_label, input, expected) => {
    expect(formatTime(input as string)).toBe(expected);
  });
});

describe('formatDateTime', () => {
  it('joins the date and the 24-hour time', () => {
    expect(formatDateTime('2026-11-12T08:05:00+05:00')).toBe('12 Nov 2026, 08:05');
    expect(formatDateTime('2026-11-12T19:05:00Z')).toBe('13 Nov 2026, 00:05');
  });

  it('passes the date options on', () => {
    expect(formatDateTime('2026-11-12T08:05:00+05:00', { year: 'never' })).toBe('12 Nov, 08:05');
    expect(formatDateTime('2026-11-12T08:05:00+05:00', { weekday: true })).toBe('Thu, 12 Nov 2026, 08:05');
    expect(formatDateTime('2025-11-12T08:05:00+05:00', { year: 'auto', now: NOW })).toBe('12 Nov 2025, 08:05');
  });
});

describe('relativeTime', () => {
  const rows: Row<string>[] = [
    ['this very second', '2026-11-23T10:30:00+05:00', 'Just now'],
    ['30 seconds ago', '2026-11-23T10:29:30+05:00', 'Just now'],
    ['59 seconds ago', '2026-11-23T10:29:01+05:00', 'Just now'],
    ['exactly one minute ago', '2026-11-23T10:29:00+05:00', '1 min ago'],
    ['2 minutes and a bit ago', '2026-11-23T10:27:40+05:00', '2 min ago'],
    ['29 minutes 59 seconds ago', '2026-11-23T10:00:01+05:00', '29 min ago'],
    ['59 minutes ago', '2026-11-23T09:31:00+05:00', '59 min ago'],
    ['59 minutes 59 seconds ago', '2026-11-23T09:30:01+05:00', '59 min ago'],
    ['exactly one hour ago, the same day', '2026-11-23T09:30:00+05:00', '09:30'],
    ['earlier today', '2026-11-23T04:15:00+05:00', '04:15'],
    ['midnight this morning', '2026-11-23T00:00:00+05:00', '00:00'],
    ['UTC time that is today in Maldives', '2026-11-22T19:30:00Z', '00:30'],
    ['23:59 yesterday', '2026-11-22T23:59:00+05:00', 'Yesterday'],
    ['UTC time that is still yesterday in Maldives', '2026-11-22T18:59:00Z', 'Yesterday'],
    ['00:00 yesterday', '2026-11-22T00:00:00+05:00', 'Yesterday'],
    ['23:59 the day before yesterday', '2026-11-21T23:59:00+05:00', '21 Nov'],
    ['two weeks ago', '2026-11-09T09:00:00+05:00', '9 Nov'],
    ['earlier this year', '2026-01-05T09:00:00+05:00', '5 Jan'],
    ['last year', '2025-11-12T09:00:00+05:00', '12 Nov 2025'],
    ['30 seconds ahead (clock skew)', '2026-11-23T10:30:30+05:00', 'Just now'],
    ['later today', '2026-11-23T12:30:00+05:00', '12:30'],
    ['tomorrow', '2026-11-24T09:00:00+05:00', '24 Nov'],
    ['next year', '2027-01-05T09:00:00+05:00', '5 Jan 2027'],
  ];

  it.each(rows)('%s', (_label, input, expected) => {
    expect(relativeTime(input as string, NOW)).toBe(expected);
  });

  it('says "min ago" for under an hour even when that crosses midnight', () => {
    expect(relativeTime('2026-11-22T23:50:00+05:00', '2026-11-23T00:20:00+05:00')).toBe('30 min ago');
  });

  it('says "Yesterday" for more than an hour back across midnight', () => {
    expect(relativeTime('2026-11-22T23:30:00+05:00', '2026-11-23T01:00:00+05:00')).toBe('Yesterday');
  });

  it('decides "Yesterday" by the Maldives calendar day, not by 24 hours', () => {
    expect(relativeTime('2026-11-22T01:30:00+05:00', '2026-11-23T00:30:00+05:00')).toBe('Yesterday');
    expect(relativeTime('2026-11-21T18:30:00+05:00', '2026-11-23T00:30:00+05:00')).toBe('21 Nov');
  });

  it('puts the year on a date of another year, judged in Maldives time', () => {
    expect(relativeTime('2026-12-30T10:00:00+05:00', '2027-01-03T10:00:00+05:00')).toBe('30 Dec 2026');
    // 2026-12-31 20:00 UTC is 1 Jan 2027 in Maldives: the same year as "now", so no year.
    expect(relativeTime('2026-12-31T20:00:00Z', '2027-01-03T10:00:00+05:00')).toBe('1 Jan');
  });

  it('says "Yesterday" across New Year', () => {
    expect(relativeTime('2026-12-31T12:00:00+05:00', '2027-01-01T10:00:00+05:00')).toBe('Yesterday');
  });

  it('accepts numbers and Dates for both arguments', () => {
    const now = Date.UTC(2026, 10, 23, 5, 30, 0);
    expect(relativeTime(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(relativeTime(new Date(now - 5 * 60_000), new Date(now))).toBe('5 min ago');
  });

  it('uses the clock when no "now" is given', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-23T05:30:00Z'));
    try {
      expect(relativeTime('2026-11-23T05:25:00Z')).toBe('5 min ago');
      expect(dayGroup('2026-11-23T05:25:00Z')).toBe('Today');
    } finally {
      jest.useRealTimers();
    }
  });

  it('falls back to the clock when "now" is not a date', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-23T05:30:00Z'));
    try {
      expect(relativeTime('2026-11-23T05:25:00Z', 'soon')).toBe('5 min ago');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('dayGroup', () => {
  const rows: Row<string>[] = [
    ['now', '2026-11-23T10:30:00+05:00', 'Today'],
    ['00:00 today', '2026-11-23T00:00:00+05:00', 'Today'],
    ['late today', '2026-11-23T23:59:59+05:00', 'Today'],
    ['UTC that is today in Maldives', '2026-11-22T19:00:00Z', 'Today'],
    ['23:59 yesterday', '2026-11-22T23:59:59+05:00', 'Yesterday'],
    ['UTC that is yesterday in Maldives', '2026-11-22T18:59:59Z', 'Yesterday'],
    ['00:00 yesterday', '2026-11-22T00:00:00+05:00', 'Yesterday'],
    ['the day before yesterday', '2026-11-21T12:00:00+05:00', '21 Nov'],
    ['earlier this year', '2026-01-05T12:00:00+05:00', '5 Jan'],
    ['last year', '2025-12-31T12:00:00+05:00', '31 Dec 2025'],
    ['tomorrow', '2026-11-24T12:00:00+05:00', '24 Nov'],
    ['a date with no time', '2026-11-23', 'Today'],
  ];

  it.each(rows)('%s', (_label, input, expected) => {
    expect(dayGroup(input as string, NOW)).toBe(expected);
  });

  it('groups a list the way a feed shows it', () => {
    const stamps = [
      '2026-11-23T09:00:00+05:00',
      '2026-11-23T01:00:00+05:00',
      '2026-11-22T22:00:00+05:00',
      '2026-11-12T22:00:00+05:00',
    ];
    expect(stamps.map((stamp) => dayGroup(stamp, NOW))).toEqual(['Today', 'Today', 'Yesterday', '12 Nov']);
  });
});

describe('monthName', () => {
  const long = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  it('names the months 1 to 12', () => {
    expect(long.map((_name, index) => monthName(index + 1))).toEqual(long);
  });

  it('has a short form of three letters', () => {
    expect(long.map((_name, index) => monthName(index + 1, 'short'))).toEqual(long.map((name) => name.slice(0, 3)));
  });

  it('names the month of a date, in Maldives time', () => {
    expect(monthName('2026-11-12T08:00:00+05:00')).toBe('November');
    expect(monthName('2026-12-31T20:00:00Z')).toBe('January');
    expect(monthName('2026-12-31T18:59:00Z', 'short')).toBe('Dec');
    expect(monthName(new Date(Date.UTC(2026, 2, 5)))).toBe('March');
  });

  it('treats only whole numbers 1 to 12 as a month number, a large number as epoch milliseconds', () => {
    expect(monthName(Date.UTC(2026, 10, 12))).toBe('November');
    expect(monthName(100_000)).toBe('January'); // 1 January 1970, 00:01:40 UTC
  });

  const mistakes: [string, number][] = [
    ['0, a 0-based January', 0],
    ['13', 13],
    ['-1', -1],
    ['1.5', 1.5],
    ['99,999', 99_999],
  ];

  it.each(mistakes)('gives an empty string for a small number that is not a month: %s', (_label, value) => {
    expect(monthName(value)).toBe('');
    expect(monthName(value, 'short')).toBe('');
  });

  it('gives an empty string when there is no month', () => {
    expect(monthName(null)).toBe('');
    expect(monthName(undefined)).toBe('');
    expect(monthName('')).toBe('');
    expect(monthName('nope')).toBe('');
    expect(monthName(Number.NaN)).toBe('');
  });
});

describe('when Intl cannot do the zone', () => {
  const realDateTimeFormat = Intl.DateTimeFormat;

  afterEach(() => {
    Intl.DateTimeFormat = realDateTimeFormat;
    jest.resetModules();
  });

  type Failure = 'throws' | 'no-parts' | 'garbage' | 'twelve-hour';

  /** A 12-hour answer for any moment: hour 1 to 12 next to a dayPeriod, wrong if read as a 24-hour clock. */
  const TWELVE_HOUR_PARTS = [
    { type: 'month', value: '6' },
    { type: 'literal', value: '/' },
    { type: 'day', value: '15' },
    { type: 'literal', value: '/' },
    { type: 'year', value: '2020' },
    { type: 'literal', value: ', ' },
    { type: 'hour', value: '3' },
    { type: 'literal', value: ':' },
    { type: 'minute', value: '07' },
    { type: 'literal', value: ' ' },
    { type: 'dayPeriod', value: 'PM' },
  ];

  function partsFor(failure: Failure) {
    if (failure === 'no-parts') return [];
    if (failure === 'twelve-hour') return TWELVE_HOUR_PARTS;
    return [{ type: 'year', value: 'abc' }];
  }

  function loadWithBrokenIntl(failure: Failure) {
    jest.resetModules();
    Intl.DateTimeFormat = function BrokenDateTimeFormat() {
      if (failure === 'throws') throw new RangeError('Invalid time zone specified: Indian/Maldives');
      return { formatToParts: () => partsFor(failure) };
    } as unknown as typeof Intl.DateTimeFormat;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('../date') as typeof import('../date');
  }

  it.each(['throws', 'no-parts', 'garbage', 'twelve-hour'] as const)(
    'keeps the same answers by using the fixed +05:00 offset (%s)',
    (failure) => {
      const date = loadWithBrokenIntl(failure);
      expect(date.formatDate('2026-12-31T20:00:00Z')).toBe('1 Jan 2027');
      expect(date.formatTime('2026-11-12T19:05:00Z')).toBe('00:05');
      expect(date.relativeTime('2026-11-22T18:59:00Z', NOW)).toBe('Yesterday');
      expect(date.formatDate('2026-11-12T08:00:00+05:00', { weekday: true })).toBe('Thu, 12 Nov 2026');
    },
  );
});
