/**
 * What `GET /me/room` may look like (wave C plan section 9, parity row ACC-14): the answer of the portal's documentation is
 * accepted, a person without a room is `{room: null}`, a key the app does not know is ignored, a mark that is missing is off, and
 * an answer that is not the contract fails the load instead of showing a wrong room.
 */
import { captainSchema, myRoomAnswerSchema, roommateSchema, roomPhotoSchema, roomSchema } from '../schemas';
import { CAPTAIN, PHOTO_URLS, answer, roomAnswer } from '../testing/portal';

describe('the answer of GET /me/room', () => {
  it('accepts the answer of the portal documentation', () => {
    const parsed = myRoomAnswerSchema.parse(answer());

    expect(parsed.room).toMatchObject({
      id: '12',
      block: 'A',
      room_number: 'A-07',
      label: 'Room A-07 (Block A)',
      capacity: 3,
      notes: null,
      flag_label: null,
      captain_enabled: true,
    });
    expect(parsed.room?.captain).toEqual({ name: CAPTAIN, is_me: false });
    expect(parsed.room?.roommates).toEqual([
      { name: CAPTAIN, department: 'Kitchen', is_captain: true, is_guest: false, is_me: false },
      { name: 'Test Person 0002', department: 'Laundry', is_captain: false, is_guest: false, is_me: true },
      { name: 'Test Person 0003', department: null, is_captain: false, is_guest: true, is_me: false },
    ]);
    expect(parsed.room?.photos).toEqual([
      {
        id: '5',
        url: PHOTO_URLS[0],
        uploaded_by_name: CAPTAIN,
        uploaded_at: '2026-11-23T10:00:00+05:00',
        expires_in_days: 5,
      },
      { id: '4', url: PHOTO_URLS[1], uploaded_by_name: null, uploaded_at: '2026-11-22T18:30:00+05:00', expires_in_days: 4 },
    ]);
  });

  it('reads {room: null} as a person without a room', () => {
    expect(myRoomAnswerSchema.parse({ room: null }).room).toBeNull();
  });

  it('ignores a key it does not know (a newer server)', () => {
    const parsed = myRoomAnswerSchema.parse({
      room: { ...roomAnswer(), floor: 2, captain: { name: CAPTAIN, is_me: false, since: '2026-11-23' },tz: 'Indian/Maldives' },
      cache: true,
    });

    expect(parsed).not.toHaveProperty('cache');
    expect(parsed.room).not.toHaveProperty('floor');
    expect(parsed.room?.captain).toEqual({ name: CAPTAIN, is_me: false });
  });

  it('allows what an older server leaves out: the block, the notes, the flag, the marks, a photo date and its uploader', () => {
    const parsed = myRoomAnswerSchema.parse({
      room: {
        id: 3,
        room_number: 'B-2',
        label: 'Room B-2',
        capacity: 2,
        captain_enabled: false,
        captain: null,
        roommates: [{ name: 'Test Person 0004' }, { name: '   ', department: 'Kitchen' }],
        photos: [{ id: 9, url: PHOTO_URLS[0] }],
      },
    });

    expect(parsed.room).toMatchObject({ id: '3', block: null, notes: null, flag_label: null });
    // A row without a name cannot be drawn: it is left out and the others stay.
    expect(parsed.room?.roommates).toEqual([{ name: 'Test Person 0004', department: null, is_captain: false, is_guest: false, is_me: false }]);
    expect(parsed.room?.photos).toEqual([{ id: '9', url: PHOTO_URLS[0], uploaded_by_name: null, uploaded_at: null, expires_in_days: null }]);
  });

  it('turns blank text into null, trims what it keeps and writes ids and numbers as text', () => {
    const mate = roommateSchema.parse({ name: '  Test Person 0005  ', department: '  ', is_guest: 0 });
    expect(mate).toEqual({ name: 'Test Person 0005', department: null, is_captain: false, is_guest: false, is_me: false });

    const photo = roomPhotoSchema.parse({ id: 77, url: `  ${PHOTO_URLS[1]}  `, uploaded_by_name: 12345, expires_in_days: 0 });
    expect(photo).toEqual({
      id: '77',
      url: PHOTO_URLS[1],
      uploaded_by_name: '12345',
      uploaded_at: null,
      expires_in_days: 0,
    });

    const captain = captainSchema.parse({ name: ' Test Person 0006 ', is_me: 1 });
    expect(captain).toEqual({ name: 'Test Person 0006', is_me: true });
  });

  it('refuses a roommate without a name and a photo without a web address', () => {
    expect(roommateSchema.safeParse({ department: 'Kitchen' }).success).toBe(false);
    expect(roommateSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(roomPhotoSchema.safeParse({ id: 1, url: 'file:///private/photo.jpg' }).success).toBe(false);
    expect(roomPhotoSchema.safeParse({ id: 1, url: '/uploads/accommodation/room12.jpg' }).success).toBe(false);
    expect(roomPhotoSchema.safeParse({ id: 1, url: '' }).success).toBe(false);
    expect(roomPhotoSchema.safeParse({ id: 1 }).success).toBe(false);
  });

  it('leaves out a row that cannot be drawn and keeps the others', () => {
    // Rows the server should never send, on purpose: untyped, because they break its own contract.
    const raw: Record<string, unknown> = {
      room: {
        ...roomAnswer(),
        roommates: [{ name: '   ' }, 'nobody', null, { name: 'Test Person 0007', is_me: true }],
        photos: [{ id: 1, url: 'not an address' }, { url: PHOTO_URLS[0] }, { id: 2, url: PHOTO_URLS[1] }],
      },
    };

    const parsed = myRoomAnswerSchema.parse(raw);

    expect(parsed.room?.roommates).toEqual([{ name: 'Test Person 0007', department: null, is_captain: false, is_guest: false, is_me: true }]);
    expect(parsed.room?.photos.map((photo) => photo.id)).toEqual(['2']);
  });

  it('fails the load when the answer is not the contract', () => {
    for (const wrong of [null, undefined, 'room', [], {}, { rooms: [] }, { room: { id: 1 } }]) {
      expect(myRoomAnswerSchema.safeParse(wrong).success).toBe(false);
    }
  });

  it('refuses a room that cannot be named: no label and no room number', () => {
    expect(roomSchema.safeParse({ ...roomAnswer(), label: '  ', room_number: '' }).success).toBe(false);
    expect(roomSchema.safeParse({ ...roomAnswer(), label: null, room_number: null }).success).toBe(false);
    // A room with a number but no label is still a room: the app writes "Room <number>".
    expect(roomSchema.safeParse({ ...roomAnswer(), label: null }).success).toBe(true);
  });

  it('refuses a capacity that is not a whole number of beds', () => {
    expect(roomSchema.safeParse({ ...roomAnswer(), capacity: '3 people' }).success).toBe(false);
    expect(roomSchema.safeParse({ ...roomAnswer(), capacity: -1 }).success).toBe(false);
    expect(roomSchema.safeParse({ ...roomAnswer(), capacity: 2.5 }).success).toBe(false);
    expect(roomSchema.parse({ ...roomAnswer(), capacity: '4' }).capacity).toBe(4);
  });
});
