/**
 * A stand-in for the Accommodation endpoints of the portal (wave C section 9, task C-BE-ACC-01), for tests only. It keeps the
 * rooms in memory and answers as the real routes do: the same sentences as the website, 422 for a refusal, a move that hands
 * over the old room's captaincy, the first person in a room becoming its captain. Every person, room and photo is invented.
 */
import { apiError, created, createFakeServer, notFound, ok, validationFailed, type FakeServer } from '@/testing';

export interface PortalOccupant {
  assignment_id: number;
  /** users.id, or null for an external guest. */
  user_id: number | null;
  staff_id: string;
  name: string;
  department: string;
  is_captain: boolean;
  is_guest: boolean;
}

export interface PortalPhoto {
  id: number;
  url: string;
  uploaded_by_name: string | null;
  uploaded_at: string | null;
  expires_in_days: number;
}

export interface PortalRoom {
  id: number;
  block: string;
  room_number: string;
  capacity: number;
  notes: string | null;
  captain_exempt: boolean;
  flag_label: string | null;
  occupants: PortalOccupant[];
  photos: PortalPhoto[];
}

export interface PortalPerson {
  id: number;
  staff_id: string;
  name: string;
  department: string;
}

/** The people who can be put in a room. The first seven are housed in the seed rooms, the last two are not. */
export const PEOPLE: PortalPerson[] = [
  { id: 201, staff_id: 'TEST0201', name: 'Test Person One', department: 'Test Housekeeping' },
  { id: 202, staff_id: 'TEST0202', name: 'Test Person Two', department: 'Test Kitchen' },
  { id: 203, staff_id: 'TEST0203', name: 'Test Person Three', department: 'Test Stores' },
  { id: 204, staff_id: 'TEST0204', name: 'Test Person Four', department: 'Test Spa' },
  { id: 205, staff_id: 'TEST0205', name: 'Test Person Five', department: 'Test Kitchen' },
  { id: 206, staff_id: 'TEST0206', name: 'Test Person Six', department: 'Test Garden' },
  { id: 207, staff_id: 'TEST0207', name: 'Test Person Seven', department: 'Test Stores' },
  { id: 208, staff_id: 'TEST0208', name: 'Test Person Eight', department: 'Test Spa' },
  { id: 209, staff_id: 'TEST0209', name: 'Test Person Nine', department: 'Test Garden' },
];

const person = (id: number) => PEOPLE.find((item) => item.id === id) as PortalPerson;

let nextAssignment = 1000;
let nextRoom = 100;
let nextPhoto = 500;

function occupant(userId: number, captain = false): PortalOccupant {
  const who = person(userId);
  return {
    assignment_id: (nextAssignment += 1),
    user_id: who.id,
    staff_id: who.staff_id,
    name: who.name,
    department: who.department,
    is_captain: captain,
    is_guest: false,
  };
}

/** The rooms of every test: ids 1 to 6 in blocks A, B and C. */
export function seedRooms(): PortalRoom[] {
  const photo: PortalPhoto = {
    id: 1,
    url: 'https://portal.test/uploads/accommodation/room1_a.jpg',
    uploaded_by_name: 'Test Manager',
    uploaded_at: '2026-11-23T14:05:00+05:00',
    expires_in_days: 5,
  };
  return [
    { id: 1, block: 'A', room_number: 'A-01', capacity: 3, notes: 'Near the stairs', captain_exempt: false, flag_label: 'Needs maintenance', occupants: [occupant(201, true), occupant(202)], photos: [photo] },
    { id: 2, block: 'A', room_number: 'A-02', capacity: 3, notes: null, captain_exempt: false, flag_label: null, occupants: [], photos: [] },
    { id: 3, block: 'A', room_number: 'A-03', capacity: 2, notes: null, captain_exempt: false, flag_label: null, occupants: [occupant(203)], photos: [] },
    { id: 4, block: 'B', room_number: 'B-12', capacity: 4, notes: null, captain_exempt: false, flag_label: null, occupants: [occupant(204, true), occupant(205), occupant(206), occupant(207)], photos: [] },
    {
      id: 5,
      block: 'B',
      room_number: 'B-13',
      capacity: 4,
      notes: null,
      captain_exempt: false,
      flag_label: null,
      occupants: [{ assignment_id: (nextAssignment += 1), user_id: null, staff_id: '', name: 'Test Contractor', department: '', is_captain: false, is_guest: true }],
      photos: [],
    },
    { id: 6, block: 'C', room_number: 'C-01', capacity: 2, notes: null, captain_exempt: false, flag_label: null, occupants: [], photos: [] },
  ];
}

const BLOCKS = ['A', 'B', 'C'];
const DEFAULTS = { A: 3, B: 4, C: 2 };

const labelOf = (room: PortalRoom) => `Room ${room.room_number} (Block ${room.block})`;
const captainsEnabled = (room: PortalRoom) => !room.captain_exempt && room.capacity > 2;

/** A room as `GET /accommodation` and every write answer it. */
export function roomJson(room: PortalRoom) {
  return {
    id: room.id,
    block: room.block,
    room_number: room.room_number,
    label: labelOf(room),
    capacity: room.capacity,
    notes: room.notes,
    captain_exempt: room.captain_exempt,
    captain_enabled: captainsEnabled(room),
    flag_label: room.flag_label,
    occupants: room.occupants.map((item) => ({
      assignment_id: item.assignment_id,
      staff_id: item.staff_id,
      name: item.name,
      department: item.department,
      is_captain: item.is_captain,
      is_guest: item.is_guest,
    })),
    photos: room.photos.map((item) => ({ ...item })),
  };
}

export interface AccommodationPortal {
  server: FakeServer;
  rooms: PortalRoom[];
  /** The notifications the real server would send, in order: "assigned", "removed", "captain". */
  told: string[];
  /** The field names of every multipart form the photo route received, in order. */
  uploads: string[][];
}

const refuse = (message: string) => apiError('validation_failed', message, 422);
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** A portal with the seed rooms (or the rooms given), ready for `renderWithApp({ server })`. */
export function accommodationPortal(initial: PortalRoom[] = seedRooms()): AccommodationPortal {
  const server = createFakeServer();
  const rooms = initial;
  const told: string[] = [];
  const uploads: string[][] = [];
  const find = (id: unknown) => rooms.find((room) => room.id === Number(id));
  const roomOfAssignment = (id: unknown) => rooms.find((room) => room.occupants.some((item) => item.assignment_id === Number(id)));
  const currentRoomOf = (userId: number) => rooms.find((room) => room.occupants.some((item) => item.user_id === userId));

  const overview = () => {
    const stats: Record<string, { rooms: number; beds: number; occupied: number }> = {};
    for (const block of BLOCKS) stats[block] = { rooms: 0, beds: 0, occupied: 0 };
    for (const room of rooms) {
      stats[room.block].rooms += 1;
      stats[room.block].beds += room.capacity;
      stats[room.block].occupied += room.occupants.length;
    }
    return { blocks: BLOCKS, defaults: DEFAULTS, stats, rooms: rooms.map(roomJson) };
  };

  /** The longest-living staff occupant takes over, as the website does when the captain leaves. */
  const handOver = (room: PortalRoom) => {
    if (!captainsEnabled(room)) return;
    const next = room.occupants.find((item) => item.user_id !== null);
    if (next) {
      for (const item of room.occupants) item.is_captain = item === next;
      told.push('captain');
    }
  };

  server.get('/accommodation', () => ok(overview()));

  server.get('/accommodation/assignable-users', (req) => {
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const users = PEOPLE.filter((item) => q === '' || [item.name, item.staff_id, item.department].some((part) => part.toLowerCase().includes(q))).map((item) => {
      const current = currentRoomOf(item.id);
      return {
        id: item.id,
        staff_id: item.staff_id,
        name: item.name,
        department: item.department,
        position: 'Test Position',
        current_room: current ? labelOf(current) : null,
        current_room_id: current ? current.id : null,
      };
    });
    // At most 50 are listed, and meta.total says how many matched before that cut, as the real route answers.
    return ok(users.slice(0, 50), { total: users.length });
  });

  server.post(
    '/accommodation/rooms',
    (req) => {
      const body = req.body as Record<string, unknown>;
      const block = String(body.block ?? '');
      const capacity = Number(body.capacity);
      if (!BLOCKS.includes(block)) return validationFailed({ block: ['The selected block is invalid.'] });
      if (!(capacity >= 1 && capacity <= 10)) return validationFailed({ capacity: ['The capacity must be between 1 and 10.'] });
      const notes = text(body.notes) || null;
      const make = (number: string): PortalRoom => ({ id: (nextRoom += 1), block, room_number: number, capacity, notes, captain_exempt: false, flag_label: null, occupants: [], photos: [] });
      if (body.bulk_from !== undefined) {
        const from = Number(body.bulk_from);
        const to = Number(body.bulk_to);
        if (!(to >= from)) return validationFailed({ bulk_to: ['The bulk to must be greater than or equal to bulk from.'] });
        const added: PortalRoom[] = [];
        let skipped = 0;
        for (let n = from; n <= to; n += 1) {
          const number = `${block}-${String(n).padStart(2, '0')}`;
          if (rooms.some((room) => room.block === block && room.room_number === number)) {
            skipped += 1;
            continue;
          }
          const room = make(number);
          rooms.push(room);
          added.push(room);
        }
        // As the real route answers: `room` is null for a range, 201 when it made rooms and 200 when every number existed.
        const answer = {
          message: `${added.length} room(s) added to Block ${block}${skipped ? `, ${skipped} already existed` : ''}.`,
          room: null,
          rooms: added.map(roomJson),
        };
        return added.length > 0 ? created(answer) : ok(answer);
      }
      const number = text(body.room_number);
      if (rooms.some((room) => room.block === block && room.room_number === number)) return refuse(`Room ${number} already exists in Block ${block}.`);
      const room = make(number);
      rooms.push(room);
      return created({ message: `Room ${number} added to Block ${block}.`, room: roomJson(room), rooms: [roomJson(room)] });
    },
    { idempotency: 'required' },
  );

  server.patch('/accommodation/rooms/:id', (req) => {
    const room = find(req.params.id);
    if (!room) return notFound();
    const body = req.body as Record<string, unknown>;
    const capacity = Number(body.capacity);
    if (capacity < room.occupants.length) return refuse(`Capacity cannot be lower than the current ${room.occupants.length} occupant(s).`);
    const exempt = body.captain_exempt === true || body.captain_exempt === 1 || body.captain_exempt === '1';
    if (exempt && !room.captain_exempt) for (const item of room.occupants) item.is_captain = false;
    room.room_number = text(body.room_number);
    room.capacity = capacity;
    room.notes = text(body.notes) || null;
    room.captain_exempt = exempt;
    return ok({ message: `Room ${room.room_number} updated.`, room: roomJson(room) });
  });

  server.delete(
    '/accommodation/rooms/:id',
    (req) => {
      const room = find(req.params.id);
      if (!room) return notFound();
      if (room.occupants.length > 0) return refuse('Move the occupants out before deleting this room.');
      rooms.splice(rooms.indexOf(room), 1);
      return ok({ message: `Room ${room.room_number} removed from Block ${room.block}.`, room: null });
    },
    { idempotency: 'required' },
  );

  server.post('/accommodation/rooms/:id/flag', (req) => {
    const room = find(req.params.id);
    if (!room) return notFound();
    const label = text((req.body as Record<string, unknown>).flag_label);
    room.flag_label = label || null;
    return ok({ message: label ? `${labelOf(room)} flagged: ${label}` : `Flag removed from ${labelOf(room)}.`, room: roomJson(room) });
  });

  server.post(
    '/accommodation/rooms/:id/occupants',
    (req) => {
      const room = find(req.params.id);
      if (!room) return notFound();
      const body = req.body as Record<string, unknown>;
      if (room.occupants.length >= room.capacity) return refuse(`${labelOf(room)} is already full (${room.capacity} share).`);
      if (body.user_id === undefined || body.user_id === null) {
        const name = text(body.guest_name);
        if (room.occupants.some((item) => item.is_guest && item.name.toLowerCase() === name.toLowerCase())) return refuse(`"${name}" is already in ${labelOf(room)}.`);
        room.occupants.push({ assignment_id: (nextAssignment += 1), user_id: null, staff_id: '', name, department: '', is_captain: false, is_guest: true });
        return ok({ message: `${name} (external) allocated to ${labelOf(room)}.`, room: roomJson(room) });
      }
      const who = person(Number(body.user_id));
      const previous = currentRoomOf(who.id);
      if (previous && previous.id === room.id) return refuse(`${who.name} is already in ${labelOf(room)}.`);
      if (previous) {
        const wasCaptain = previous.occupants.find((item) => item.user_id === who.id)?.is_captain === true;
        previous.occupants = previous.occupants.filter((item) => item.user_id !== who.id);
        if (wasCaptain) handOver(previous);
      }
      const wasEmpty = !room.occupants.some((item) => item.user_id !== null);
      room.occupants.push(occupant(who.id));
      told.push('assigned');
      if (wasEmpty && captainsEnabled(room)) {
        room.occupants[room.occupants.length - 1].is_captain = true;
        told.push('captain');
      }
      return ok({ message: `${who.name} ${previous ? 'moved to' : 'allocated to'} ${labelOf(room)}.`, room: roomJson(room) });
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/accommodation/assignments/:id',
    (req) => {
      const room = roomOfAssignment(req.params.id);
      if (!room) return notFound();
      const gone = room.occupants.find((item) => item.assignment_id === Number(req.params.id)) as PortalOccupant;
      room.occupants = room.occupants.filter((item) => item !== gone);
      if (!gone.is_guest) told.push('removed');
      if (gone.is_captain) handOver(room);
      return ok({ message: `${gone.name} removed from ${labelOf(room)}.`, room: roomJson(room) });
    },
    { idempotency: 'required' },
  );

  server.put(
    '/accommodation/rooms/:id/leader',
    (req) => {
      const room = find(req.params.id);
      if (!room) return notFound();
      const target = room.occupants.find((item) => item.assignment_id === Number((req.body as Record<string, unknown>).assignment_id));
      if (!target) return refuse('That occupant is not in this room.');
      if (target.is_guest) return refuse('External staff cannot be made room captain.');
      if (!captainsEnabled(room)) return refuse('1-2 share rooms do not have captains.');
      for (const item of room.occupants) item.is_captain = item === target;
      told.push('captain');
      return ok({ message: `${target.name} is now the captain of ${labelOf(room)}.`, room: roomJson(room) });
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/accommodation/rooms/:id/leader',
    (req) => {
      const room = find(req.params.id);
      if (!room) return notFound();
      const current = room.occupants.find((item) => item.is_captain);
      if (!current) return refuse(`${labelOf(room)} has no captain to remove.`);
      for (const item of room.occupants) item.is_captain = false;
      return ok({ message: `${current.name} removed as captain of ${labelOf(room)}.`, room: roomJson(room) });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/accommodation/rooms/:id/photos',
    (req) => {
      const room = find(req.params.id);
      if (!room) return notFound();
      const fields = req.form ? [...req.form.keys()] : [];
      uploads.push(fields);
      if (!fields.includes('photo')) return validationFailed({ photo: ['The photo field is required.'] });
      const id = (nextPhoto += 1);
      room.photos.unshift({ id, url: `https://portal.test/uploads/accommodation/new_${id}.jpg`, uploaded_by_name: 'Test Manager', uploaded_at: '2026-11-24T09:30:00+05:00', expires_in_days: 7 });
      return created({ message: `Photo added to ${labelOf(room)}, visible for 1 week.`, room: roomJson(room) });
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/accommodation/photos/:id',
    (req) => {
      const room = rooms.find((item) => item.photos.some((photo) => photo.id === Number(req.params.id)));
      if (!room) return notFound();
      room.photos = room.photos.filter((photo) => photo.id !== Number(req.params.id));
      return ok({ message: 'Photo removed.', room: roomJson(room) });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/accommodation/rotate-leaders',
    () => {
      let rotated = 0;
      for (const room of rooms) {
        if (!captainsEnabled(room) || room.occupants.length === 0) continue;
        const staff = room.occupants.filter((item) => item.user_id !== null);
        if (staff.length === 0) continue;
        const current = staff.findIndex((item) => item.is_captain);
        const next = staff[(current + 1) % staff.length];
        for (const item of room.occupants) item.is_captain = item === next;
        rotated += 1;
      }
      return ok({ message: `Captains rotated for ${rotated} room(s).` });
    },
    { idempotency: 'required' },
  );

  return { server, rooms, told, uploads };
}
