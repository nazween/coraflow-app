import {
  createRoomBody,
  newRoomFormSchema,
  parseAssignableUsers,
  parseCreatedAnswer,
  parseMessageAnswer,
  parseOverview,
  parseRoomAnswer,
  roomFormSchema,
  updateRoomBody,
  flagFormSchema,
  guestFormSchema,
  type NewRoomFormValues,
} from '../schemas';
import { accommodationPortal, roomJson, seedRooms } from '../testing/portal';

const form = (over: Partial<NewRoomFormValues> = {}): NewRoomFormValues => ({
  block: 'B',
  mode: 'single',
  room_number: 'B-20',
  bulk_from: '',
  bulk_to: '',
  capacity: 4,
  notes: '',
  ...over,
});

describe('the overview mapper', () => {
  it('reads the whole answer: blocks, defaults, numbers, rooms with occupants and photos', () => {
    const rooms = seedRooms();
    const overview = parseOverview({
      blocks: ['A', 'B', 'C'],
      defaults: { A: 3, B: 4, C: 2 },
      stats: { A: { rooms: 3, beds: 8, occupied: 3 } },
      rooms: rooms.map(roomJson),
    });

    expect(overview.blocks).toEqual(['A', 'B', 'C']);
    expect(overview.defaults).toEqual({ A: 3, B: 4, C: 2 });
    expect(overview.stats.A).toEqual({ rooms: 3, beds: 8, occupied: 3 });
    expect(overview.rooms).toHaveLength(6);
    const first = overview.rooms[0];
    expect(first).toMatchObject({ id: 1, block: 'A', room_number: 'A-01', capacity: 3, flag_label: 'Needs maintenance', captain_enabled: true });
    expect(first.occupants[0]).toMatchObject({ name: 'Test Person One', staff_id: 'TEST0201', is_captain: true, is_guest: false });
    expect(first.photos[0]).toMatchObject({ id: 1, uploaded_by_name: 'Test Manager', expires_in_days: 5 });
  });

  it('keeps an external guest as a guest, with no staff ID and no department', () => {
    const overview = parseOverview({ rooms: seedRooms().map(roomJson) });
    const guest = overview.rooms.find((room) => room.room_number === 'B-13')?.occupants[0];
    expect(guest).toMatchObject({ name: 'Test Contractor', staff_id: '', department: '', is_guest: true, is_captain: false });
  });

  it('is kind to what the server leaves out: the three blocks, no photos, no occupants, a blank note is no note', () => {
    const overview = parseOverview({
      rooms: [{ id: '7', block: 'A', room_number: 'A-07', capacity: '2', notes: '  ', flag_label: null }],
    });

    expect(overview.blocks).toEqual(['A', 'B', 'C']);
    expect(overview.defaults).toEqual({});
    expect(overview.rooms[0]).toMatchObject({ id: 7, capacity: 2, notes: null, flag_label: null, occupants: [], photos: [], captain_exempt: false, captain_enabled: false });
  });

  it('refuses an answer that is not the contract', () => {
    expect(() => parseOverview(null)).toThrow();
    expect(() => parseOverview({ rooms: [{ block: 'A' }] })).toThrow();
  });
});

describe('the answers of the writes', () => {
  it('reads {message, room}', () => {
    const [room] = seedRooms();
    const answer = parseRoomAnswer({ message: 'Test Person Two moved to Room A-01 (Block A).', room: roomJson(room) });
    expect(answer.message).toBe('Test Person Two moved to Room A-01 (Block A).');
    expect(answer.room?.id).toBe(1);
  });

  it('reads a delete: the room is null', () => {
    expect(parseRoomAnswer({ message: 'Room A-02 removed from Block A.', room: null })).toEqual({ message: 'Room A-02 removed from Block A.', room: null });
    expect(parseRoomAnswer({ message: 'Gone.' }).room).toBeNull();
  });

  it('reads the answer of New room as a list, whether the server says `room` or `rooms`', () => {
    const [one, two] = seedRooms();
    expect(parseCreatedAnswer({ message: 'Room A-01 added to Block A.', room: roomJson(one) }).rooms.map((room) => room.id)).toEqual([1]);
    expect(parseCreatedAnswer({ message: '2 room(s) added to Block A.', rooms: [roomJson(one), roomJson(two)] }).rooms.map((room) => room.id)).toEqual([1, 2]);
    expect(parseCreatedAnswer({ message: 'Nothing new.' }).rooms).toEqual([]);
  });

  it('reads the sentence of Rotate captains', () => {
    expect(parseMessageAnswer({ message: 'Captains rotated for 4 room(s).' }).message).toBe('Captains rotated for 4 room(s).');
  });
});

describe('the people of the picker', () => {
  it('reads where each person lives now, so that a move can be named', () => {
    const users = parseAssignableUsers([
      { id: 201, staff_id: 'TEST0201', name: 'Test Person One', department: 'Test Housekeeping', position: null, current_room: 'Room A-01 (Block A)', current_room_id: 1 },
      { id: 208, staff_id: 'TEST0208', name: 'Test Person Eight', department: null, position: 'Test Position', current_room: null, current_room_id: null },
    ]);
    expect(users[0]).toMatchObject({ current_room: 'Room A-01 (Block A)', current_room_id: 1, position: null });
    expect(users[1]).toMatchObject({ current_room: null, current_room_id: null, department: null });
  });

  it('is an empty list for no answer', () => {
    expect(parseAssignableUsers(null)).toEqual([]);
  });
});

describe('the New room form', () => {
  it('takes one room with its number', () => {
    expect(newRoomFormSchema.safeParse(form()).success).toBe(true);
  });

  it('wants a number for one room', () => {
    const result = newRoomFormSchema.safeParse(form({ room_number: '   ' }));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ['room_number'], message: 'Enter a room number.' });
  });

  it('takes a range, and ignores the single number while it is a range', () => {
    expect(newRoomFormSchema.safeParse(form({ mode: 'range', room_number: '', bulk_from: '1', bulk_to: '44' })).success).toBe(true);
  });

  it('wants whole numbers from 1 to 200 for a range, the last not below the first', () => {
    const bad = (from: string, to: string) => newRoomFormSchema.safeParse(form({ mode: 'range', bulk_from: from, bulk_to: to }));

    expect(bad('', '5').error?.issues.map((issue) => issue.path[0])).toEqual(['bulk_from']);
    expect(bad('0', '5').success).toBe(false);
    expect(bad('1', '201').success).toBe(false);
    expect(bad('1.5', '5').success).toBe(false);
    const order = bad('10', '4');
    expect(order.success).toBe(false);
    expect(order.error?.issues[0]).toMatchObject({ path: ['bulk_to'], message: 'The last number must be the same as the first or higher.' });
    expect(bad('7', '7').success).toBe(true);
  });

  it('keeps the beds between 1 and 10', () => {
    expect(newRoomFormSchema.safeParse(form({ capacity: 0 })).success).toBe(false);
    expect(newRoomFormSchema.safeParse(form({ capacity: 11 })).success).toBe(false);
    expect(newRoomFormSchema.safeParse(form({ capacity: 10 })).success).toBe(true);
  });
});

describe('the body of New room', () => {
  it('sends one room with its trimmed number, and leaves a blank note out', () => {
    expect(createRoomBody(form({ room_number: ' B-20 ', notes: '  ' }))).toEqual({ block: 'B', capacity: 4, room_number: 'B-20' });
  });

  it('sends a range as numbers, with the note when there is one', () => {
    expect(createRoomBody(form({ mode: 'range', room_number: 'ignored', bulk_from: '5', bulk_to: '12', notes: ' Annexe ' }))).toEqual({
      block: 'B',
      capacity: 4,
      bulk_from: 5,
      bulk_to: 12,
      notes: 'Annexe',
    });
  });
});

describe('the other forms', () => {
  it('Edit wants a number and between 1 and 10 beds, and sends a blank note as null', () => {
    const values = { room_number: ' A-09 ', capacity: 3, notes: ' ', captain_exempt: true };
    expect(roomFormSchema.safeParse(values).success).toBe(true);
    expect(roomFormSchema.safeParse({ ...values, room_number: '' }).success).toBe(false);
    expect(roomFormSchema.safeParse({ ...values, capacity: 11 }).success).toBe(false);
    expect(updateRoomBody(values)).toEqual({ room_number: 'A-09', capacity: 3, notes: null, captain_exempt: true });
  });

  it('Flag takes up to 50 characters, and a blank label (which removes the flag)', () => {
    expect(flagFormSchema.safeParse({ flag_label: '' }).success).toBe(true);
    expect(flagFormSchema.safeParse({ flag_label: 'x'.repeat(50) }).success).toBe(true);
    expect(flagFormSchema.safeParse({ flag_label: 'x'.repeat(51) }).success).toBe(false);
  });

  it('an external guest needs a name of up to 100 characters', () => {
    expect(guestFormSchema.safeParse({ guest_name: '   ' }).error?.issues[0].message).toBe("Enter the guest's name.");
    expect(guestFormSchema.safeParse({ guest_name: 'x'.repeat(101) }).success).toBe(false);
    expect(guestFormSchema.safeParse({ guest_name: ' Test Contractor ' }).data).toEqual({ guest_name: 'Test Contractor' });
  });
});

describe('the answers as the portal sends them', () => {
  // The shapes are copied from the portal's reference for these routes (docs/coraflow-native/api-v1/accommodation.md: "The Room
  // object" and "Writing"), which documents routes/api_v1/accommodation.php and its resources. The app must read them as they are.

  const ROOM_OBJECT = {
    id: 12,
    block: 'A',
    room_number: 'A-07',
    label: 'Room A-07 (Block A)',
    capacity: 3,
    notes: 'Sea view',
    captain_exempt: false,
    captain_enabled: true,
    flag_label: 'Needs repair',
    occupants: [
      { assignment_id: 31, staff_id: 'TEST0001', name: 'Test Person 0001', department: 'Kitchen', is_captain: true, is_guest: false },
      { assignment_id: 32, staff_id: '', name: 'Test Guest', department: '', is_captain: false, is_guest: true },
    ],
    photos: [
      {
        id: 5,
        url: 'https://portal.example.test/uploads/accommodation/room12_20261123100000_ab12cd.jpg',
        uploaded_by_name: 'Test Person 0002',
        uploaded_at: '2026-11-23T10:00:00+05:00',
        expires_in_days: 7,
      },
    ],
  };

  it('reads a Room of GET /accommodation as it is, without changing a field', () => {
    const overview = parseOverview({
      blocks: ['A', 'B', 'C'],
      defaults: { A: 3, B: 4, C: 2 },
      stats: { A: { rooms: 1, beds: 3, occupied: 2 }, B: { rooms: 0, beds: 0, occupied: 0 }, C: { rooms: 0, beds: 0, occupied: 0 } },
      rooms: [ROOM_OBJECT],
    });

    expect(overview.rooms[0]).toEqual(ROOM_OBJECT);
    expect(overview.stats.B).toEqual({ rooms: 0, beds: 0, occupied: 0 });
  });

  it('reads a room with nothing set: no note, no flag, no occupants, no photos', () => {
    const room = parseOverview({ rooms: [{ id: 13, block: 'C', room_number: 'C-02', label: 'Room C-02 (Block C)', capacity: 2, notes: null, captain_exempt: false, captain_enabled: false, flag_label: null, occupants: [], photos: [] }] }).rooms[0];

    expect(room).toMatchObject({ id: 13, notes: null, flag_label: null, captain_enabled: false, occupants: [], photos: [] });
  });

  it('reads the answer of a write ({message, room}), of a delete (room null) and of New room (room and rooms)', () => {
    expect(parseRoomAnswer({ message: 'Test Person 0001 is now the captain of Room A-07 (Block A).', room: ROOM_OBJECT })).toEqual({
      message: 'Test Person 0001 is now the captain of Room A-07 (Block A).',
      room: ROOM_OBJECT,
    });
    expect(parseRoomAnswer({ message: 'Room A-07 removed from Block A.', room: null })).toEqual({ message: 'Room A-07 removed from Block A.', room: null });

    // One room: `room` is the new room and `rooms` holds it. A range: `room` is null and `rooms` holds what the request made.
    const one = parseCreatedAnswer({ message: 'Room A-07 added to Block A.', room: ROOM_OBJECT, rooms: [ROOM_OBJECT] });
    expect(one.rooms.map((item) => item.id)).toEqual([12]);
    const range = parseCreatedAnswer({ message: '2 room(s) added to Block B.', room: null, rooms: [ROOM_OBJECT] });
    expect(range.message).toBe('2 room(s) added to Block B.');
    expect(range.rooms).toHaveLength(1);
    expect(parseCreatedAnswer({ message: '4 room(s) added to Block C, 4 already existed.', room: null, rooms: [] }).rooms).toEqual([]);
  });

  it('reads a person of GET /accommodation/assignable-users as it is, housed or not', () => {
    const users = parseAssignableUsers([
      { id: 7, staff_id: 'TEST0001', name: 'Test Person 0001', department: 'Kitchen', position: 'Cook', current_room: 'Room A-07 (Block A)', current_room_id: 12 },
      { id: 8, staff_id: 'TEST0002', name: 'Test Person 0002', department: null, position: null, current_room: null, current_room_id: null },
    ]);

    expect(users[0]).toEqual({ id: 7, staff_id: 'TEST0001', name: 'Test Person 0001', department: 'Kitchen', position: 'Cook', current_room: 'Room A-07 (Block A)', current_room_id: 12 });
    expect(users[1]).toEqual({ id: 8, staff_id: 'TEST0002', name: 'Test Person 0002', department: null, position: null, current_room: null, current_room_id: null });
  });

  it('reads the sentence of Rotate captains in the server\'s own words', () => {
    expect(parseMessageAnswer({ message: 'Captains rotated for 3 room(s). 1 room(s) skipped (already rotated or exempt).' }).message).toBe(
      'Captains rotated for 3 room(s). 1 room(s) skipped (already rotated or exempt).',
    );
  });
});

describe('the stand-in portal itself', () => {
  it('answers the overview in the shape the mapper reads', async () => {
    const { rooms } = accommodationPortal();
    expect(parseOverview({ rooms: rooms.map(roomJson) }).rooms).toHaveLength(6);
  });
});
