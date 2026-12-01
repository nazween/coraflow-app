/**
 * The words under a Room in / Room out button that is off (`offWord`): whose visit it is, the server's reason for a service that cannot
 * be worked, or "Closed" when it sent none. And which of the two buttons shows them (`ioLooks`).
 */
import { parseVisit, type SlotState } from '../schemas';
import { NOT_YOUR_VISIT, ioLooks, offWord } from '../rooms/RoomInOut';
import { rawVisit } from '../rooms/testing/portal';

const OPEN: SlotState = { open: true, reason: null };
const CLOSED: SlotState = { open: false, reason: 'Morning service closed at 17:00' };
const CLOSED_WITHOUT_REASON: SlotState = { open: false, reason: null };

const visit = (input: Parameters<typeof rawVisit>[0]) => parseVisit(rawVisit(input));

describe('the words under a Room in / Room out button that is off', () => {
  it("says 'Not your visit' for a visit somebody else logged, whatever the service", () => {
    expect(offWord(visit({ id: 1, room_no: '101', mine: false }), OPEN)).toBe(NOT_YOUR_VISIT);
    expect(offWord(visit({ id: 1, room_no: '101', mine: false }), CLOSED)).toBe(NOT_YOUR_VISIT);
  });

  it("is the server's own reason for a service that cannot be worked, or 'Closed' when it sent none", () => {
    expect(offWord(null, CLOSED)).toBe('Morning service closed at 17:00');
    expect(offWord(visit({ id: 1, room_no: '101' }), CLOSED)).toBe('Morning service closed at 17:00');
    expect(offWord(null, CLOSED_WITHOUT_REASON)).toBe('Closed');
  });

  it("is 'Locked' for the attendant's own visit that is done while the service is still open", () => {
    expect(offWord(visit({ id: 1, room_no: '101', state: 'completed' }), OPEN)).toBe('Locked');
  });
});

describe('which button shows them', () => {
  it('Room in on a room without a visit, and Room out on a visit with an entry time and no exit', () => {
    const own = visit({ id: 1, room_no: '101' });
    expect(ioLooks({ visit: null, canAct: false, closedWord: 'Morning service closed at 17:00' })).toEqual({
      in: { state: 'off', sub: 'Morning service closed at 17:00' },
      out: { state: 'off', sub: 'After Room in' },
    });
    expect(ioLooks({ visit: own, canAct: false, closedWord: NOT_YOUR_VISIT })).toEqual({
      in: { state: 'recorded', sub: '09:00' },
      out: { state: 'off', sub: NOT_YOUR_VISIT },
    });
    expect(ioLooks({ visit: own, canAct: true, closedWord: 'Never shown' })).toEqual({
      in: { state: 'recorded', sub: '09:00' },
      out: { state: 'ready', sub: 'Tap as you leave' },
    });
  });
});
