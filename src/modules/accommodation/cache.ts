/**
 * Changes to the cached overview that follow an answer of the server. Every write answers with the room as it is now, so the
 * screen puts that room into the list it already has instead of reading the whole overview again. These are pure functions of
 * the overview; `hooks.ts` applies them to the query cache.
 */
import { computeStats } from './format';
import type { Overview, Room } from './schemas';

/** The same overview with the numbers of every block counted again from the rooms. */
function recount(overview: Overview, rooms: Room[]): Overview {
  return { ...overview, rooms, stats: computeStats(overview.blocks, rooms) };
}

/** Rooms are listed by block, then by the length of the number, then the number: the server's order. */
function compareRooms(a: Room, b: Room): number {
  if (a.block !== b.block) return a.block < b.block ? -1 : 1;
  if (a.room_number.length !== b.room_number.length) return a.room_number.length - b.room_number.length;
  return a.room_number < b.room_number ? -1 : a.room_number > b.room_number ? 1 : 0;
}

/** Puts a room in: replaces the room with the same id, or adds it in its place when it is new. */
export function withRoom(overview: Overview, room: Room): Overview {
  const exists = overview.rooms.some((item) => item.id === room.id);
  const rooms = exists ? overview.rooms.map((item) => (item.id === room.id ? room : item)) : [...overview.rooms, room].sort(compareRooms);
  return recount(overview, rooms);
}

/** Puts several rooms in (a range that was just made). */
export function withRooms(overview: Overview, added: readonly Room[]): Overview {
  return added.reduce((current, room) => withRoom(current, room), overview);
}

/** Takes a room out (it was deleted). */
export function withoutRoom(overview: Overview, roomId: number): Overview {
  return recount(
    overview,
    overview.rooms.filter((room) => room.id !== roomId),
  );
}

/**
 * Takes a person out of a room they just moved away from. The server hands the old room's captaincy to someone else when the
 * person was captain, and the answer of the move does not carry that room, so the screen reads the overview again afterwards;
 * this keeps the old room honest until then.
 */
export function withoutPerson(overview: Overview, roomId: number, staffId: string): Overview {
  if (staffId === '') return overview;
  const rooms = overview.rooms.map((room) =>
    room.id === roomId ? { ...room, occupants: room.occupants.filter((occupant) => occupant.staff_id !== staffId) } : room,
  );
  return recount(overview, rooms);
}
