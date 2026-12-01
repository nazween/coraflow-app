import {
  assignQuestion,
  bedsText,
  blockSegmentLabel,
  captainOf,
  computeStats,
  cutListSentence,
  expiryText,
  filterRooms,
  isFull,
  isMove,
  matchesByBlock,
  moveText,
  photoCaption,
  photoProblem,
  photoTooLargeSentence,
  rangePreview,
  rangeRoomNumber,
  roomSummary,
  toCandidate,
  UNREADABLE_ANSWER,
} from '../format';
import { MAX_PHOTO_BYTES, parseOverview, type AssignableUser } from '../schemas';
import { roomJson, seedRooms } from '../testing/portal';

const overview = parseOverview({ rooms: seedRooms().map(roomJson) });
const room = (number: string) => overview.rooms.find((item) => item.room_number === number)!;

const user = (over: Partial<AssignableUser> = {}): AssignableUser => ({
  id: 201,
  staff_id: 'TEST0201',
  name: 'Test Person One',
  department: 'Test Housekeeping',
  position: null,
  current_room: 'Room A-01 (Block A)',
  current_room_id: 1,
  ...over,
});

describe('a room in words', () => {
  it('counts the beds', () => {
    expect(bedsText(room('A-01'))).toBe('2 of 3 beds');
    expect(bedsText(room('A-02'))).toBe('0 of 3 beds');
    expect(isFull(room('B-12'))).toBe(true);
    expect(isFull(room('A-01'))).toBe(false);
  });

  it('finds the captain', () => {
    expect(captainOf(room('A-01'))?.name).toBe('Test Person One');
    expect(captainOf(room('A-02'))).toBeNull();
  });

  it('says it all in one sentence for a screen reader', () => {
    expect(roomSummary(room('A-01'))).toBe('Room A-01, Block A, 2 of 3 beds, flagged: Needs maintenance, captain Test Person One');
    expect(roomSummary(room('A-03'))).toBe('Room A-03, Block A, 1 of 2 beds, no captain');
  });

  it('names a block with one room in the singular, for the block switch', () => {
    expect(blockSegmentLabel('C', 1)).toBe('Block C, 1 room');
    expect(blockSegmentLabel('A', 3)).toBe('Block A, 3 rooms');
    expect(blockSegmentLabel('D', 0)).toBe('Block D, 0 rooms');
  });
});

describe('a search whose list the server cut', () => {
  it('says how many people matched, so that nobody is thought missing', () => {
    expect(cutListSentence(new Array(50), 73)).toBe('73 people match. Type more to narrow the list.');
  });

  it('says nothing when everyone who matched is on screen, or when the server did not say', () => {
    expect(cutListSentence(new Array(50), 50)).toBeNull();
    expect(cutListSentence(new Array(12), 12)).toBeNull();
    expect(cutListSentence(new Array(12), null)).toBeNull();
  });

  it('has plain words for an answer that could not be read: neither that the change was made nor that it was not', () => {
    expect(UNREADABLE_ANSWER).toBe("CoraFlow couldn't read the answer. The rooms are being loaded again to show what changed.");
  });
});

describe('a move', () => {
  it('names the room the person leaves: "Moves from B-12"', () => {
    expect(moveText(user({ current_room_id: 4 }), overview.rooms)).toBe('Moves from B-12');
  });

  it('falls back to the server\'s own words when the room is not in the list', () => {
    expect(moveText(user({ current_room: 'Room Z-99 (Block Z)', current_room_id: 99 }), overview.rooms)).toBe('Moves from Room Z-99 (Block Z)');
  });

  it('says so when the person has no room yet', () => {
    expect(moveText(user({ current_room: null, current_room_id: null }), overview.rooms)).toBe('Not in a room yet');
  });

  it('puts that line where the picker prints the position, and keeps where the person lives', () => {
    const candidate = toCandidate(user({ current_room_id: 4 }), overview.rooms);
    expect(candidate).toMatchObject({ id: 201, staff_id: 'TEST0201', position: 'Moves from B-12', current_room_id: 4, current_room: 'Room A-01 (Block A)' });
  });

  it('is a move only when the person lives in another room', () => {
    const target = room('A-02');
    expect(isMove({ current_room: 'Room A-01 (Block A)', current_room_id: 1 }, target)).toBe(true);
    expect(isMove({ current_room: null, current_room_id: null }, target)).toBe(false);
    expect(isMove({ current_room: 'Room A-02 (Block A)', current_room_id: target.id }, target)).toBe(false);
  });

  it('asks the question with the move in it, and says they will be told', () => {
    const moving = toCandidate(user({ current_room_id: 4 }), overview.rooms);
    expect(assignQuestion(moving, room('A-02'), overview.rooms)).toEqual({
      title: 'Move Test Person One to A-02?',
      message: 'They leave B-12 and move into Room A-02. They will be told.',
      confirmLabel: 'Move',
    });

    const fresh = toCandidate(user({ current_room: null, current_room_id: null }), overview.rooms);
    expect(assignQuestion(fresh, room('A-02'), overview.rooms)).toEqual({
      title: 'Add Test Person One to A-02?',
      message: 'They will be told they have been given Room A-02.',
      confirmLabel: 'Add',
    });
  });
});

describe('searching and counting', () => {
  it('searches a block by room number, in any case and any part', () => {
    expect(filterRooms(overview.rooms, 'A', '').map((item) => item.room_number)).toEqual(['A-01', 'A-02', 'A-03']);
    expect(filterRooms(overview.rooms, 'A', ' a-02 ').map((item) => item.room_number)).toEqual(['A-02']);
    expect(filterRooms(overview.rooms, 'A', '0').map((item) => item.room_number)).toEqual(['A-01', 'A-02', 'A-03']);
  });

  it('searches a block by the name of an occupant', () => {
    expect(filterRooms(overview.rooms, 'A', 'person two').map((item) => item.room_number)).toEqual(['A-01']);
    expect(filterRooms(overview.rooms, 'B', 'contractor').map((item) => item.room_number)).toEqual(['B-13']);
    expect(filterRooms(overview.rooms, 'A', 'contractor')).toEqual([]);
  });

  it('counts the matches in every block, so that the screen can say where to look', () => {
    expect(matchesByBlock(overview.rooms, ['A', 'B', 'C'], 'contractor')).toEqual({ A: 0, B: 1, C: 0 });
  });

  it('counts rooms, beds and occupied beds per block', () => {
    expect(computeStats(['A', 'B', 'C'], overview.rooms)).toEqual({
      A: { rooms: 3, beds: 8, occupied: 3 },
      B: { rooms: 2, beds: 8, occupied: 5 },
      C: { rooms: 1, beds: 2, occupied: 0 },
    });
  });
});

describe('photos', () => {
  it('says when a photo goes', () => {
    expect(expiryText(5)).toBe('expires in 5 days');
    expect(expiryText(1)).toBe('expires tomorrow');
    expect(expiryText(0)).toBe('expires today');
  });

  it('says who sent it, when (Maldives time) and when it expires', () => {
    expect(photoCaption({ uploaded_by_name: 'Test Manager', uploaded_at: '2026-11-23T14:05:00+05:00', expires_in_days: 5 })).toBe(
      'Test Manager · 23 Nov, 14:05 · expires in 5 days',
    );
    expect(photoCaption({ uploaded_by_name: null, uploaded_at: null, expires_in_days: 2 })).toBe('expires in 2 days');
  });

  it('refuses a photo above 5 MB with a clear sentence, before anything is sent', () => {
    expect(photoProblem({ size: MAX_PHOTO_BYTES + 1, type: 'image/jpeg' })).toBe(photoTooLargeSentence(MAX_PHOTO_BYTES + 1));
    expect(photoTooLargeSentence(6.2 * 1024 * 1024)).toBe('That photo is too large (6.2 MB). Photos can be up to 5 MB.');
    expect(photoProblem({ size: MAX_PHOTO_BYTES, type: 'image/jpeg' })).toBeNull();
  });

  it('takes JPG, PNG and WebP and refuses another kind', () => {
    for (const type of ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'IMAGE/PNG']) expect(photoProblem({ size: 1000, type })).toBeNull();
    expect(photoProblem({ size: 1000, type: 'image/gif' })).toBe('Use a JPG, PNG or WebP photo.');
    expect(photoProblem({ size: 1000, type: 'application/pdf' })).toBe('Use a JPG, PNG or WebP photo.');
    // A picked photo that did not say its size or type is left to the server, which checks both.
    expect(photoProblem({})).toBeNull();
  });
});

describe('a range of new rooms', () => {
  it('numbers rooms as the server does', () => {
    expect(rangeRoomNumber('B', 5)).toBe('B-05');
    expect(rangeRoomNumber('A', 44)).toBe('A-44');
  });

  it('says what a range will make', () => {
    expect(rangePreview('B', '5', '12')).toBe('B-05 to B-12, 8 rooms');
    expect(rangePreview('B', '7', '7')).toBe('B-07, 1 room');
    expect(rangePreview('B', '', '12')).toBeNull();
    expect(rangePreview('B', '9', '3')).toBeNull();
    expect(rangePreview('B', '1', '201')).toBeNull();
  });
});
