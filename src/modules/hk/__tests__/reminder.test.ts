/**
 * Y-APP-07: the log reminder as the screen shows it now (`stillToLog`). The portal counts a room as still to log until its visit of
 * that service is Done; the screen drops a room from the list when its visit is Done, without waiting for the next read.
 */
import { stillToLog } from '../rooms/ReminderBanner';
import { parseRooms, type Reminder, type Room, type Slot } from '../schemas';

function rooms(visits: Record<string, Partial<Record<Slot, 'draft' | 'completed'>>>): Room[] {
  const raw = Object.entries(visits).map(([roomNo, slots]) => ({
    room_no: roomNo,
    visits: Object.fromEntries(
      (['morning', 'evening'] as const).map((slot) => [
        slot,
        slots[slot] ? { id: Number(roomNo) * 10 + (slot === 'morning' ? 1 : 2), room_no: roomNo, state: slots[slot], service_slot: slot, visit_date: '2026-11-26', form: {} } : null,
      ]),
    ),
  }));
  return parseRooms({ rooms: raw }).rooms;
}

const remind: Reminder = { slot: 'morning', rooms: ['101', '102', '103'], cutoff: '17:00', closed: false };

describe('stillToLog', () => {
  it('is the very same reminder while nothing of the reminded service is Done', () => {
    expect(stillToLog(remind, rooms({ '101': {}, '102': { morning: 'draft' }, '103': {} }))).toBe(remind);
  });

  it('drops a room whose visit of the reminded service is Done, and only that one', () => {
    const shown = stillToLog(remind, rooms({ '101': { morning: 'completed' }, '102': { morning: 'draft' }, '103': {} }));
    expect(shown.rooms).toEqual(['102', '103']);
    expect(shown).toMatchObject({ slot: 'morning', cutoff: '17:00', closed: false });
  });

  it('is not moved by the other service: an evening that is Done leaves the morning reminder alone', () => {
    expect(stillToLog(remind, rooms({ '101': { evening: 'completed' }, '102': {}, '103': {} })).rooms).toEqual(['101', '102', '103']);
    expect(stillToLog({ ...remind, slot: 'evening', rooms: ['101'] }, rooms({ '101': { evening: 'completed' } })).rooms).toEqual([]);
  });

  it('never adds a room: one the server did not list stays out, and an empty list stays empty', () => {
    expect(stillToLog({ ...remind, rooms: ['102'] }, rooms({ '101': {}, '102': {}, '103': {} })).rooms).toEqual(['102']);
    expect(stillToLog({ ...remind, rooms: [] }, rooms({ '101': { morning: 'completed' } })).rooms).toEqual([]);
  });
});
