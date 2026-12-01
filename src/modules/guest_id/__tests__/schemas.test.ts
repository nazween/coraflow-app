import {
  buildPhotoIndex,
  deviceStateSchema,
  groupByRoom,
  inHouseOn,
  parseGuests,
  parseOccupancy,
  parsePhotoRecords,
  registerFormSchema,
  registeredDeviceSchema,
  searchRooms,
  vipLabel,
  type Guest,
} from '../schemas';

const SECRET = `test-secret-${'0'.repeat(51)}`;

function guest(over: Partial<Guest> = {}): Guest {
  return {
    room: '101',
    name: 'Mr Test Guest',
    nationality: null,
    arrival: null,
    departure: null,
    vip: null,
    status: null,
    booking: null,
    tour: null,
    coach: null,
    ...over,
  };
}

describe('the device payloads', () => {
  it('reads the state of a phone, with or without a device', () => {
    expect(deviceStateSchema.parse({ status: 'approved', email_verified: true, device: { id: 4, name: 'Test Phone' } })).toEqual({
      status: 'approved',
      email_verified: true,
      device: { id: 4, name: 'Test Phone' },
    });
    expect(deviceStateSchema.parse({ status: 'no_device', email_verified: false, device: null })).toEqual({
      status: 'no_device',
      email_verified: false,
      device: null,
    });
    // A missing flag and a missing device are read as "no".
    expect(deviceStateSchema.parse({ status: 'pending' })).toEqual({ status: 'pending', email_verified: false, device: null });
  });

  it('refuses a status the app does not know', () => {
    expect(deviceStateSchema.safeParse({ status: 'frozen' }).success).toBe(false);
    expect(deviceStateSchema.safeParse(null).success).toBe(false);
  });

  it('needs the secret in a registration answer', () => {
    const answer = {
      device: { id: 4, name: 'Test Phone', status: 'pending', email_verified: false },
      device_secret: SECRET,
      requires_verification: true,
    };
    expect(registeredDeviceSchema.parse(answer).device_secret).toBe(SECRET);
    expect(registeredDeviceSchema.safeParse({ ...answer, device_secret: '' }).success).toBe(false);
    expect(registeredDeviceSchema.safeParse({ device: answer.device }).success).toBe(false);
    // An idempotent replay answers no data at all.
    expect(registeredDeviceSchema.safeParse(null).success).toBe(false);
  });

  it('checks the phone name as the server does', () => {
    expect(registerFormSchema.parse({ device_name: '  Test Phone  ' })).toEqual({ device_name: 'Test Phone' });
    expect(registerFormSchema.safeParse({ device_name: '   ' }).success).toBe(false);
    expect(registerFormSchema.safeParse({ device_name: 'x'.repeat(101) }).success).toBe(false);
    expect(registerFormSchema.safeParse({ device_name: 'x'.repeat(100) }).success).toBe(true);
  });
});

describe('reading the guests the remote sends', () => {
  it('reads the shape of the website page: a list under `guests`, camelCase keys, a name from title, first and last', () => {
    const guests = parseGuests({
      guests: [
        {
          room: '101',
          title: 'Mr',
          firstName: 'Test',
          lastName: 'Guest',
          nationality: 'DE',
          arrivalDate: '2026-11-20',
          departureDate: '2026-11-27',
          vipCode: '2',
          status: 'IN HOUSE',
          bookingRef: 'B-1',
          tourOperator: 'Test Tours',
          freedomCoach: 'Test Coach',
          somethingElse: 'ignored',
        },
      ],
    });

    expect(guests).toEqual([
      {
        room: '101',
        name: 'Mr Test Guest',
        nationality: 'DE',
        arrival: '2026-11-20',
        departure: '2026-11-27',
        vip: '2',
        status: 'IN HOUSE',
        booking: 'B-1',
        tour: 'Test Tours',
        coach: 'Test Coach',
      },
    ]);
  });

  it('also reads a bare list, snake_case keys, a display name and a room that is a number', () => {
    const guests = parseGuests([
      { room_no: 202, display_name: 'Ms Test Visitor', arrival_date: '2026-11-21', departure_date: '2026-11-22', vip_code: 'VIP1' },
    ]);
    expect(guests).toEqual([
      expect.objectContaining({ room: '202', name: 'Ms Test Visitor', arrival: '2026-11-21', departure: '2026-11-22', vip: 'VIP1' }),
    ]);
  });

  it('shows a missing value as null and never throws on the wrong type', () => {
    expect(parseGuests([{}])).toEqual([guest({ room: null, name: '' })]);
    expect(parseGuests([{ room: { nested: true }, firstName: 12, nationality: ['x'], vipCode: '  ' }])).toEqual([
      guest({ room: null, name: '12', nationality: null }),
    ]);
  });

  it('gives an empty list for anything that is not a list, and drops entries that are not objects', () => {
    expect(parseGuests(null)).toEqual([]);
    expect(parseGuests('nope')).toEqual([]);
    expect(parseGuests({ guests: 'nope' })).toEqual([]);
    expect(parseGuests({ error: true })).toEqual([]);
    expect(parseGuests([null, 3, 'x', [], { room: '5', lastName: 'Test' }])).toHaveLength(1);
  });
});

describe('who is in the house', () => {
  const today = '2026-11-23';

  it('leaves out a guest who departs on the day', () => {
    const guests = [guest({ departure: '2026-11-23' }), guest({ room: '102', departure: '2026-11-24' }), guest({ room: '103' })];
    expect(inHouseOn(guests, '2026-11-23', today).map((g) => g.room)).toEqual(['102', '103']);
    // The time part of a date is ignored.
    expect(inHouseOn([guest({ departure: '2026-11-23T10:00:00' })], '2026-11-23', today)).toEqual([]);
  });

  it('counts a checked-out guest only for a past day', () => {
    const out = guest({ status: 'CHECKED OUT', departure: '2026-11-22' });
    expect(inHouseOn([out], '2026-11-23', today)).toEqual([]);
    expect(inHouseOn([out], '2026-11-24', today)).toEqual([]);
    expect(inHouseOn([out], '2026-11-20', today)).toEqual([out]);
  });
});

describe('rooms', () => {
  it('groups guests by room, keeps the highest VIP level and fills gaps from the other guests', () => {
    const rooms = groupByRoom([
      guest({ room: '12', name: 'Mr A', vip: '3' }),
      guest({ room: '2', name: 'Ms B', nationality: 'FR', tour: 'Test Tours' }),
      guest({ room: '12', name: 'Ms C', vip: '1', nationality: 'IT' }),
      guest({ room: '12', name: '', vip: '2' }),
    ]);

    expect(rooms.map((r) => r.room)).toEqual(['2', '12']);
    expect(rooms[1]).toMatchObject({ names: ['Mr A', 'Ms C'], vip: '1', nationality: 'IT' });
    expect(rooms[1].guests).toHaveLength(3);
    expect(rooms[0]).toMatchObject({ names: ['Ms B'], nationality: 'FR', tour: 'Test Tours' });
  });

  it('sorts rooms by number, with rooms that have none last, and gives a guest without a room a row of their own', () => {
    const rooms = groupByRoom([
      guest({ room: null, name: 'Mr No Room' }),
      guest({ room: 'Villa 10' }),
      guest({ room: 'Villa 2' }),
      guest({ room: null, name: 'Ms Also No Room' }),
    ]);
    expect(rooms.map((r) => r.room)).toEqual(['Villa 2', 'Villa 10', null, null]);
    expect(new Set(rooms.map((r) => r.key)).size).toBe(4);
  });

  it('searches the room number and every name, ignoring letter case', () => {
    const rooms = groupByRoom([
      guest({ room: '101', name: 'Mr Alpha' }),
      guest({ room: '202', name: 'Ms Beta' }),
      guest({ room: '202', name: 'Mr Gamma' }),
    ]);
    expect(searchRooms(rooms, 'gam').map((r) => r.room)).toEqual(['202']);
    expect(searchRooms(rooms, ' 101 ').map((r) => r.room)).toEqual(['101']);
    expect(searchRooms(rooms, 'ALPHA').map((r) => r.room)).toEqual(['101']);
    expect(searchRooms(rooms, '   ')).toHaveLength(2);
    expect(searchRooms(rooms, 'zzz')).toEqual([]);
  });

  it('writes a VIP level the same way whatever the remote sent', () => {
    expect(vipLabel('1')).toBe('VIP 1');
    expect(vipLabel('VIP1')).toBe('VIP 1');
    expect(vipLabel('vip 3')).toBe('VIP 3');
    expect(vipLabel('VIP')).toBe('VIP');
    expect(vipLabel(null)).toBeNull();
  });
});

describe('occupancy', () => {
  it('reads the website keys, the portal snake_case ones, and numbers written as text', () => {
    expect(parseOccupancy({ occupancy: 87.5, occupiedRooms: 70, totalRooms: 80, adults: 140, children: 12 })).toEqual({
      percent: 87.5,
      rooms: 70,
      total: 80,
      adults: 140,
      children: 12,
    });
    expect(parseOccupancy({ occupancy_pct: '85%', rooms_occupied: '68', rooms_total: '80', adults: '1', children: '0' })).toEqual({
      percent: 85,
      rooms: 68,
      total: 80,
      adults: 1,
      children: 0,
    });
  });

  it('falls back to 100 rooms, as the website does, and to nothing for a missing value', () => {
    expect(parseOccupancy({ occupancy: 50, occupiedRooms: 50 })).toMatchObject({ rooms: 50, total: 100 });
    expect(parseOccupancy({})).toEqual({ percent: null, rooms: null, total: null, adults: null, children: null });
    expect(parseOccupancy(null)).toEqual({ percent: null, rooms: null, total: null, adults: null, children: null });
    expect(parseOccupancy({ occupancy: 'lots' }).percent).toBeNull();
  });
});

describe('finding a guest photo', () => {
  const keyed = {
    photos: {
      '2026-11-20_101_Mr Test Guest': { filepath: 'p/one.jpg', room_no: '101', guest_name: 'Mr Test Guest' },
      '2026-11-22_101_Mr Test Guest': { filepath: 'p/newer.jpg', room_no: '101', guest_name: 'Mr Test Guest' },
      '2026-11-22_305_Ms Mover': { filepath: 'p/mover.png', room_no: '305', guest_name: 'Ms Mover' },
      '2026-11-22_400_Ms No Photo': { room_no: '400', guest_name: 'Ms No Photo' },
    },
  };

  it('finds the record of the day first, then the same room and name on another day, then the same name in another room', () => {
    const index = buildPhotoIndex(parsePhotoRecords(keyed), '2026-11-20');

    expect(index.find('2026-11-20', '101', 'Mr Test Guest')).toBe('p/one.jpg');
    // Another day: the newest record of that room and name.
    expect(index.find('2026-11-25', '101', 'Mr Test Guest')).toBe('p/newer.jpg');
    // The guest changed room.
    expect(index.find('2026-11-25', '999', 'Ms Mover')).toBe('p/mover.png');
    // A record with no file path is not a photo.
    expect(index.find('2026-11-22', '400', 'Ms No Photo')).toBeNull();
    expect(index.find('2026-11-22', '101', '')).toBeNull();
    expect(index.size).toBe(3);
  });

  it('reads a list of records too, with room or room_no and name or guest_name, as records of the shown day', () => {
    const index = buildPhotoIndex(
      parsePhotoRecords({
        photos: [{ filepath: 'a.jpg', room: '7', name: 'Mr List' }, { filepath: 'b.jpg', room_no: '8', guest_name: 'Ms List' }, { room: '9' }],
      }),
      '2026-11-23',
    );
    expect(index.find('2026-11-23', '7', 'Mr List')).toBe('a.jpg');
    expect(index.find('2026-11-23', '8', 'Ms List')).toBe('b.jpg');
    expect(index.size).toBe(2);
  });

  it('reads a bare list and nothing at all without throwing', () => {
    expect(parsePhotoRecords([{ filepath: 'a.jpg', room: '1', name: 'Mr X' }])).toHaveLength(1);
    expect(parsePhotoRecords(null)).toEqual([]);
    expect(parsePhotoRecords({ photos: 'nope' })).toEqual([]);
    expect(buildPhotoIndex([], '2026-11-23').find('2026-11-23', '1', 'Mr X')).toBeNull();
  });
});
