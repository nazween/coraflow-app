/**
 * The words of My Room: the room's name and its share line, who this week's captain is and which week it is, how a roommate reads
 * to a screen reader, and when a photo goes away. Made-up people only.
 */
import { MY_ROOM } from '../testing/model';
import {
  CAPTAIN_DUTY,
  captainDutyLine,
  captainTitle,
  expiresInText,
  photoCaption,
  photoCredit,
  photoLabel,
  roommateLabel,
  roomSpoken,
  roomTitle,
  shareLine,
  splitRoomLabel,
  weekRange,
} from '../format';
import { CAPTAIN, GUEST, ME, NOW, WEEK } from '../testing/portal';

describe("the room's name", () => {
  it('splits the label the server sends into the room and its block', () => {
    expect(splitRoomLabel('Room A-07 (Block A)')).toEqual({ main: 'Room A-07', block: 'Block A' });
    expect(splitRoomLabel('  Room B-214 (Block B)  ')).toEqual({ main: 'Room B-214', block: 'Block B' });
    // A label without a block part is the whole name.
    expect(splitRoomLabel('Room C-4')).toEqual({ main: 'Room C-4', block: null });
    expect(splitRoomLabel('')).toEqual({ main: '', block: null });
  });

  it('names the room by the label, without repeating the block', () => {
    expect(roomTitle(MY_ROOM)).toBe('Room A-07');
  });

  it('writes the block and how many share, as the website does', () => {
    expect(shareLine(MY_ROOM)).toBe('Block A · 3 share');
    expect(shareLine({ block: 'B', capacity: 1 })).toBe('Block B · 1 share');
    expect(shareLine({ block: null, capacity: 4 })).toBe('4 share');
    // Nothing is known: no line at all, not an empty one with a dot in the middle.
    expect(shareLine({ block: null, capacity: null })).toBe('');
    expect(shareLine({ block: '  ', capacity: null })).toBe('');
  });

  it('reads the whole room to a screen reader in one line: the room, the block, how many share', () => {
    expect(roomSpoken(MY_ROOM)).toBe('Room A-07, Block A, 3 share');
    expect(roomSpoken({ block: null, capacity: null, label: 'Room C-4' })).toBe('Room C-4');
  });
});

describe("this week's captain", () => {
  it("says “You are this week's captain” when the person is the captain, and names anybody else", () => {
    expect(captainTitle({ name: ME, isMe: true })).toBe("You are this week's captain");
    expect(captainTitle({ name: CAPTAIN, isMe: false })).toBe("Test Person 0001 is this week's captain");
  });

  it('is the week from Monday to Sunday, in Maldives time', () => {
    expect(weekRange(NOW)).toBe(WEEK);
    // Sunday evening is still the same week.
    expect(weekRange(Date.parse('2026-11-29T23:30:00+05:00'))).toBe(WEEK);
    // Sunday 20:30 UTC is already Monday in the Maldives.
    expect(weekRange(Date.parse('2026-11-22T20:30:00Z'))).toBe(WEEK);
  });

  it('writes the year when the week crosses New Year', () => {
    expect(weekRange(Date.parse('2027-01-01T09:00:00+05:00'))).toBe('Mon 28 Dec 2026 to Sun 3 Jan 2027');
  });

  it('needs no clock: without one it uses now, and never answers an empty line', () => {
    expect(weekRange()).toMatch(/^Mon \d{1,2} [A-Z][a-z]{2}( \d{4})? to Sun \d{1,2} [A-Z][a-z]{2}( \d{4})?$/);
  });

  it('says what the captain does, and the week, as the website does', () => {
    expect(CAPTAIN_DUTY).toBe('Responsible for cleaning and reporting room issues');
    expect(captainDutyLine(NOW)).toBe(`Responsible for cleaning and reporting room issues · ${WEEK}`);
  });
});

describe('a roommate', () => {
  const plain = { name: 'Test Person 0004', department: null, isCaptain: false, isGuest: false, isMe: false };

  it('reads as the name and the department', () => {
    expect(roommateLabel({ ...plain, department: 'Kitchen' })).toBe('Test Person 0004, Kitchen');
    expect(roommateLabel(plain)).toBe('Test Person 0004');
  });

  it('says “you” for the person themselves, “captain” for the captain and “external” for a guest', () => {
    expect(roommateLabel(MY_ROOM.roommates[0])).toBe(`${CAPTAIN}, Kitchen, captain`);
    expect(roommateLabel(MY_ROOM.roommates[1])).toBe(`${ME}, you, Laundry`);
    expect(roommateLabel(MY_ROOM.roommates[2])).toBe(`${GUEST}, external`);
    expect(roommateLabel({ name: ME, department: 'Laundry', isCaptain: true, isGuest: false, isMe: true })).toBe(`${ME}, you, Laundry, captain`);
  });
});

describe('a photo', () => {
  const [newest, older] = MY_ROOM.photos;

  it('says how long a photo stays', () => {
    expect(expiresInText(5)).toBe('5 days left');
    expect(expiresInText(1)).toBe('1 day left');
    expect(expiresInText(0)).toBe('Expires today');
    expect(expiresInText(null)).toBe('');
  });

  it('has the day and the time left under it in the strip', () => {
    expect(photoCaption(newest, NOW)).toBe('23 Nov · 5 days left');
    expect(photoCaption(older, NOW)).toBe('22 Nov · 4 days left');
    // A photo without a date still says when it goes, and one without a count still says when it was taken.
    expect(photoCaption({ ...newest, uploadedAt: null }, NOW)).toBe('5 days left');
    expect(photoCaption({ ...newest, expiresInDays: null }, NOW)).toBe('23 Nov');
    expect(photoCaption({ ...newest, uploadedAt: 'not a date', expiresInDays: null }, NOW)).toBe('');
    // Another year is named.
    expect(photoCaption({ ...newest, uploadedAt: '2025-12-30T08:00:00+05:00' }, NOW)).toBe('30 Dec 2025 · 5 days left');
  });

  it('tells a screen reader which photo it is', () => {
    expect(photoLabel(newest, 0, 2, NOW)).toBe('Photo 1 of 2, 23 Nov, 5 days left');
    expect(photoLabel(older, 1, 2, NOW)).toBe('Photo 2 of 2, 22 Nov, 4 days left');
    expect(photoLabel({ ...older, uploadedAt: null, expiresInDays: null }, 0, 1, NOW)).toBe('Photo 1 of 1');
  });

  it('says when it was taken and by whom in the full-screen view (no year: a photo lives a week)', () => {
    expect(photoCredit(newest, NOW)).toBe('23 Nov, 10:00 · by Test Person 0001');
    expect(photoCredit(older, NOW)).toBe('22 Nov, 18:30');
    expect(photoCredit({ ...older, uploadedAt: null }, NOW)).toBe('');
    // Taken in another year, that year is named.
    expect(photoCredit({ ...older, uploadedAt: '2025-12-30T18:30:00+05:00' }, NOW)).toBe('30 Dec 2025, 18:30');
  });
});
