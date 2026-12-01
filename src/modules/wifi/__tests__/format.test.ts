import { formatTime } from '@/lib/format';

import {
  changedAgo,
  deviceIcon,
  deviceSubtitle,
  metaLine,
  plural,
  resetsLeft,
  sentText,
  sinceSentence,
  sinceText,
  slotsLabel,
  slotsText,
  spokenCode,
  updatedLabel,
  waitText,
  worksOnText,
} from '../format';

// Maldives is UTC+5 all year: 2026-11-23 10:00 there is 05:00 UTC.
const NOW = Date.parse('2026-11-23T10:00:00+05:00');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('changedAgo', () => {
  it('says how long ago the code changed, in the unit that fits', () => {
    expect(changedAgo(ago(20_000), NOW)).toBe('Changed just now');
    expect(changedAgo(ago(12 * MIN), NOW)).toBe('Changed 12 min ago');
    expect(changedAgo(ago(1 * HOUR), NOW)).toBe('Changed 1 hour ago');
    expect(changedAgo(ago(5 * HOUR), NOW)).toBe('Changed 5 hours ago');
    expect(changedAgo(ago(1 * DAY + HOUR), NOW)).toBe('Changed 1 day ago');
    expect(changedAgo(ago(3 * DAY), NOW)).toBe('Changed 3 days ago');
  });

  it('gives a date after two weeks, and treats a clock that runs ahead as just now', () => {
    expect(changedAgo(ago(20 * DAY), NOW)).toBe('Changed on 3 Nov');
    expect(changedAgo(new Date(NOW + 5 * MIN).toISOString(), NOW)).toBe('Changed just now');
  });

  it('is empty without a date', () => {
    expect(changedAgo(null, NOW)).toBe('');
    expect(changedAgo('not a date', NOW)).toBe('');
  });
});

describe('the meta line under the code', () => {
  it('joins the change and the resets left', () => {
    expect(metaLine(ago(3 * DAY), 3, NOW)).toBe('Changed 3 days ago · 3 resets left today');
    expect(metaLine(ago(3 * DAY), 1, NOW)).toBe('Changed 3 days ago · 1 reset left today');
    expect(metaLine(ago(3 * DAY), 0, NOW)).toBe('Changed 3 days ago · 0 resets left today');
  });

  it('leaves out the part that is not known', () => {
    expect(metaLine(null, 2, NOW)).toBe('2 resets left today');
    expect(metaLine(ago(3 * DAY), null, NOW)).toBe('Changed 3 days ago');
    expect(metaLine(null, null, NOW)).toBe('');
    expect(resetsLeft(-1)).toBe('0 resets left today');
  });
});

describe('waitText', () => {
  it('names the wait the server asked for', () => {
    expect(waitText(1)).toBe('1 min');
    expect(waitText(30)).toBe('1 min');
    expect(waitText(61)).toBe('2 min');
    expect(waitText(45 * 60)).toBe('45 min');
    expect(waitText(5 * 3600)).toBe('5 h');
    expect(waitText(5 * 3600 + 20 * 60)).toBe('5 h 20 min');
  });
});

describe('when a session started', () => {
  it('shows the time for today, the weekday and time within a week, the date after that', () => {
    expect(sinceText(ago(30 * MIN), NOW)).toBe('09:30');
    // Sat 21 Nov 2026 is two days before Mon 23 Nov.
    expect(sinceText('2026-11-21T08:40:00+05:00', NOW)).toBe('Sat 08:40');
    expect(sinceText('2026-11-10T08:40:00+05:00', NOW)).toBe('10 Nov, 08:40');
    expect(sinceText(null, NOW)).toBe('');
  });

  it('counts the day in Maldives time, not the phone\'s', () => {
    // 23:30 on the 22nd in Maldives is 18:30 UTC; at 00:10 on the 23rd it is "yesterday" there.
    const justAfterMidnight = Date.parse('2026-11-23T00:10:00+05:00');
    expect(sinceText('2026-11-22T23:30:00+05:00', justAfterMidnight)).toBe('Sun 23:30');
    expect(sinceText('2026-11-23T00:05:00+05:00', justAfterMidnight)).toBe('00:05');
  });

  it('makes the sentences of a row and of a request', () => {
    expect(sinceSentence(ago(30 * MIN), NOW)).toBe('Since 09:30');
    expect(sinceSentence(null, NOW)).toBe('');
    expect(deviceSubtitle(ago(30 * MIN), '…9C:21:7F', NOW)).toBe('Since 09:30 · …9C:21:7F');
    expect(deviceSubtitle(null, '…9C:21:7F', NOW)).toBe('…9C:21:7F');
    expect(deviceSubtitle(null, null, NOW)).toBe('');
    expect(sentText(ago(14 * MIN), NOW)).toBe('sent today 09:46');
    expect(sentText('2026-11-21T08:40:00+05:00', NOW)).toBe('sent Sat 08:40');
    expect(sentText(null, NOW)).toBe('');
  });

  it('agrees with the shared time formatter for the clock part', () => {
    const instant = Date.parse('2026-11-23T07:12:00+05:00');
    expect(sinceText(new Date(instant).toISOString(), NOW)).toBe(formatTime(instant));
  });
});

describe('slots and the code', () => {
  it('writes the count, the label of the pips and the capacity', () => {
    expect(slotsText(2, 2)).toBe('2 of 2 in use');
    expect(slotsLabel(1, 3)).toBe('1 of 3 device slots in use');
    expect(worksOnText(1)).toBe('Your code works on 1 device');
    expect(worksOnText(2)).toBe('Your code works on 2 devices');
    expect(plural(0, 'slot')).toBe('0 slots');
  });

  it('reads the code as words and single digits', () => {
    expect(spokenCode(['coral', 'moon', '47'])).toBe('Your WiFi code: coral moon 4 7, typed as one word');
    expect(spokenCode(['coralmoon47'])).toBe('Your WiFi code: coralmoon47, typed as one word');
  });

  it('draws a tablet for a tablet and a phone for anything else', () => {
    expect(deviceIcon('Galaxy Tab A9')).toBe('tablet');
    expect(deviceIcon("Test iPad")).toBe('tablet');
    expect(deviceIcon('Test Phone')).toBe('phone');
    expect(deviceIcon('Device')).toBe('phone');
    expect(deviceIcon('Tabitha')).toBe('phone');
  });

  it('labels the refresh button of the Devices heading', () => {
    expect(updatedLabel(NOW - 5_000, false, NOW)).toBe('Just now');
    expect(updatedLabel(NOW - 4 * MIN, false, NOW)).toBe('4 min ago');
    expect(updatedLabel(NOW - 2 * HOUR, false, NOW)).toBe('2 hours ago');
    expect(updatedLabel(NOW, true, NOW)).toBe('Updating…');
    expect(updatedLabel(null, false, NOW)).toBe('Update');
  });
});
