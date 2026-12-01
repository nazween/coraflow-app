/**
 * The writes on their way, laid over the server's answer: what the screen shows while a write waits in the outbox or is in flight.
 */
import { KIND_AUTOSAVE, KIND_IN, KIND_NOTE, KIND_OUT, KIND_SAVE, addressOf } from '../api';
import { applyActions, type PendingAction } from '../rooms/overlay';
import { createPortal, rawVisit, room, service } from '../rooms/testing/portal';
import { parseRooms, type RoomsData } from '../schemas';

const AT = '2026-11-24T09:12:00+05:00';

function data(visits: Record<string, unknown> = {}, serviceDay?: string): RoomsData {
  const portal = createPortal({ rooms: [room('101'), room('102')], service: service(serviceDay ? { date: serviceDay } : {}) });
  return parseRooms({
    service: portal.service,
    rooms: portal.rooms.map((r) => ({ ...r, visits: { morning: visits[`${r.room_no as string}:morning`] ?? null, evening: null }, notes: [] })),
    catalog: portal.catalog,
    note_date: '2026-11-24',
  });
}

const act = (kind: string, body: Record<string, unknown>, id = `${kind}-${JSON.stringify(body).length}`): PendingAction => ({ id, kind, body: { client_at: AT, ...body } });
const flags = { dnd: false, refused: false, double_lock: false, refused_items: false, beddings_change: false };

describe('applyActions', () => {
  it('returns the very same answer when nothing is on its way', () => {
    const base = data();
    expect(applyActions(base, [])).toBe(base);
  });

  it('a queued "in" opens a visit on the phone: no id, the tap time as its entry, the attendant\'s own', () => {
    const next = applyActions(data(), [act(KIND_IN, { room_no: '101', slot: 'morning' })]);
    const visit = next.rooms[0].visits.morning;
    expect(visit).toMatchObject({ id: null, state: 'draft', in_time: '09:12', in_at: AT, out_time: '', outcome: 'in_progress', mine: true, can_edit: true, visit_date: '2026-11-24' });
    expect(next.rooms[1].visits.morning).toBeNull();
  });

  it('files a queued "in" under the day it was tapped, not the day of an older cached answer, and the follow-ups name that day', () => {
    // The phone opened My rooms without signal on an answer kept from 20 November; the Room in is tapped on the 24th.
    const next = applyActions(data({}, '2026-11-20'), [act(KIND_IN, { room_no: '101', slot: 'morning' })]);
    const visit = next.rooms[0].visits.morning;
    expect(visit?.visit_date).toBe('2026-11-24');
    expect(addressOf(visit, '101', 'morning', '2026-11-20')).toEqual({ room_no: '101', slot: 'morning', date: '2026-11-24' });
  });

  it('an "in" for a room that already has a visit changes nothing', () => {
    const base = data({ '101:morning': rawVisit({ id: 5, room_no: '101' }) });
    expect(applyActions(base, [act(KIND_IN, { room_no: '101', slot: 'morning' })])).toBe(base);
  });

  it('follows the order of the taps: in, a sheet, out and Done by room, slot and date while the "in" is still queued', () => {
    const next = applyActions(data(), [
      act(KIND_IN, { room_no: '101', slot: 'morning' }),
      act(KIND_AUTOSAVE, { room_no: '101', slot: 'morning', date: '2026-11-24', ...flags, bath_towel: 2, beddings_change: true }),
      act(KIND_OUT, { room_no: '101', slot: 'morning', date: '2026-11-24' }),
      act(KIND_SAVE, { room_no: '101', slot: 'morning', date: '2026-11-24', ...flags, bath_towel: 3, beddings_change: true }),
    ]);
    expect(next.rooms[0].visits.morning).toMatchObject({
      state: 'completed',
      outcome: 'done',
      out_time: '09:12',
      beddings_change: true,
      can_edit: false,
    });
    expect(next.rooms[0].visits.morning?.counters.bath_towel).toBe(3);
  });

  it('addresses a visit the server knows by visit_id', () => {
    const base = data({ '102:morning': rawVisit({ id: 31, room_no: '102' }) });
    const next = applyActions(base, [act(KIND_AUTOSAVE, { visit_id: 31, ...flags, water_bottle: 4 })]);
    expect(next.rooms[1].visits.morning?.counters.water_bottle).toBe(4);
    expect(next.rooms[1].visits.morning?.state).toBe('draft');
  });

  it('Do not disturb, Double lock and Service refused finish the visit at once and hold no counters', () => {
    for (const key of ['dnd', 'double_lock', 'refused'] as const) {
      const base = data({ '101:morning': rawVisit({ id: 5, room_no: '101', counters: { bath_towel: 2 }, beddings_change: true }) });
      const next = applyActions(base, [act(KIND_AUTOSAVE, { visit_id: 5, ...flags, [key]: true, bath_towel: 2, beddings_change: true })]);
      const visit = next.rooms[0].visits.morning;
      expect(visit).toMatchObject({ state: 'completed', outcome: key, beddings_change: false, can_edit: false });
      expect(visit?.counters.bath_towel).toBe(0);
      expect(visit?.out_time).toBe('09:12');
    }
  });

  it('Refused starts the counters at 0 and leaves the visit open', () => {
    const base = data({ '101:morning': rawVisit({ id: 5, room_no: '101', counters: { bath_towel: 2 } }) });
    const next = applyActions(base, [act(KIND_AUTOSAVE, { visit_id: 5, ...flags, refused_items: true, bath_towel: 2 })]);
    expect(next.rooms[0].visits.morning).toMatchObject({ state: 'draft', outcome: 'refused_items', can_edit: true });
    expect(next.rooms[0].visits.morning?.counters.bath_towel).toBe(0);
  });

  it('keeps one outcome at a time: Service refused beats Double lock, DND and Refused', () => {
    const base = data({ '101:morning': rawVisit({ id: 5, room_no: '101' }) });
    const next = applyActions(base, [act(KIND_SAVE, { visit_id: 5, ...flags, dnd: true, refused: true, double_lock: true })]);
    expect(next.rooms[0].visits.morning).toMatchObject({ refused: true, dnd: false, double_lock: false, outcome: 'refused' });
  });

  it('does not touch a visit that is already Done: the server would refuse the change', () => {
    const base = data({ '101:morning': rawVisit({ id: 5, room_no: '101', state: 'completed', out_at: '2026-11-24T09:40:00+05:00' }) });
    expect(applyActions(base, [act(KIND_AUTOSAVE, { visit_id: 5, ...flags, bath_towel: 9 })])).toBe(base);
  });

  it('puts a note waiting to be sent at the end of the room\'s thread', () => {
    const next = applyActions(data(), [act(KIND_NOTE, { room_no: '102', body: '  Cot asked for ', note_date: '2026-11-24' }, 'uid-1')]);
    expect(next.rooms[1].notes).toEqual([expect.objectContaining({ id: 'pending-uid-1', body: 'Cot asked for', pending: true, authorName: 'You', time: '09:12' })]);
    expect(next.rooms[0].notes).toEqual([]);
  });

  it('ignores a write about a room that is not in the list', () => {
    const base = data();
    expect(applyActions(base, [act(KIND_IN, { room_no: '999', slot: 'morning' }), act(KIND_NOTE, { room_no: '999', body: 'x' })])).toBe(base);
  });
});
