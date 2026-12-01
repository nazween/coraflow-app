import { withRoom, withRooms, withoutPerson, withoutRoom } from '../cache';
import { parseOverview, type Room } from '../schemas';
import { roomJson, seedRooms } from '../testing/portal';

const overview = () => parseOverview({ rooms: seedRooms().map(roomJson), stats: {} });
const find = (rooms: readonly Room[], number: string) => rooms.find((room) => room.room_number === number)!;

describe('putting an answer into the overview', () => {
  it('replaces the room with the same id and counts the block again', () => {
    const before = overview();
    const changed = { ...find(before.rooms, 'A-02'), occupants: find(before.rooms, 'A-01').occupants.slice(0, 1) };
    const after = withRoom(before, changed);

    expect(find(after.rooms, 'A-02').occupants).toHaveLength(1);
    expect(after.rooms).toHaveLength(6);
    expect(after.stats.A).toEqual({ rooms: 3, beds: 8, occupied: 4 });
    // The other rooms are the same objects: nothing else is touched.
    expect(find(after.rooms, 'B-12')).toBe(find(before.rooms, 'B-12'));
  });

  it('adds a new room in its place: by block, then by the length of the number, then the number', () => {
    const before = overview();
    const added: Room = { ...find(before.rooms, 'A-02'), id: 77, room_number: 'A-10' };
    const after = withRoom(before, added);

    expect(after.rooms.filter((room) => room.block === 'A').map((room) => room.room_number)).toEqual(['A-01', 'A-02', 'A-03', 'A-10']);
    expect(after.stats.A.rooms).toBe(4);
  });

  it('adds a whole range', () => {
    const before = overview();
    const base = find(before.rooms, 'C-01');
    const after = withRooms(before, [
      { ...base, id: 81, room_number: 'C-02' },
      { ...base, id: 82, room_number: 'C-03' },
    ]);
    expect(after.stats.C).toEqual({ rooms: 3, beds: 6, occupied: 0 });
  });

  it('takes a deleted room out', () => {
    const after = withoutRoom(overview(), 2);
    expect(after.rooms.map((room) => room.room_number)).not.toContain('A-02');
    expect(after.stats.A.rooms).toBe(2);
  });

  it('takes a person out of the room they moved away from', () => {
    const after = withoutPerson(overview(), 1, 'TEST0202');
    expect(find(after.rooms, 'A-01').occupants.map((occupant) => occupant.name)).toEqual(['Test Person One']);
    expect(after.stats.A.occupied).toBe(2);
  });

  it('leaves the list alone for a guest (no staff ID)', () => {
    const before = overview();
    expect(withoutPerson(before, 5, '')).toBe(before);
  });
});
