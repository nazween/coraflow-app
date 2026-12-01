/**
 * The mappers and schemas: what the answers become, with the catalog's counters, tolerant of what the portal may leave out.
 */
import { addressOf, dayOf, inBody, noteBody, sheetBody, sheetOf } from '../api';
import { createPortal, rawNote, rawVisit, room, service } from '../rooms/testing/portal';
import { catalogKeys, outcomeOf, parseNoteAnswer, parseNotes, parseRooms, parseService, parseVisit, parseVisitAnswer, parseVisits } from '../schemas';

describe('parseVisit', () => {
  it('reads the visit the portal sends, with the counters of the catalog split out of its form', () => {
    const visit = parseVisit(rawVisit({ id: 7, room_no: '101', counters: { bath_towel: 2, water_bottle: 3 }, beddings_change: true }));
    expect(visit).toMatchObject({
      id: 7,
      room_no: '101',
      state: 'draft',
      service_slot: 'morning',
      in_time: '09:00',
      out_time: '',
      outcome: 'in_progress',
      mine: true,
      can_edit: true,
      beddings_change: true,
    });
    expect(visit?.counters).toEqual({ bath_towel: 2, hand_towel: 0, water_bottle: 3 });
  });

  it('accepts counters it has never heard of: the catalog is the TV box list and changes', () => {
    const raw = rawVisit({ id: 8, room_no: '102' }) as { form: Record<string, unknown> };
    raw.form.slippers = 4;
    raw.form.surprise_key_nobody_planned = '5';
    const visit = parseVisit({ ...raw, a_key_added_next_year: true });
    expect(visit?.counters.slippers).toBe(4);
    expect(visit?.counters.surprise_key_nobody_planned).toBe(5);
    // The sheet's own fields are never counters.
    expect(Object.keys(visit?.counters ?? {})).not.toContain('pax');
    expect(Object.keys(visit?.counters ?? {})).not.toContain('in_at');
    expect(Object.keys(visit?.counters ?? {})).not.toContain('dnd');
  });

  it('works the outcome out like the server when it is missing, and keeps the sent late and auto closed lines', () => {
    const raw = rawVisit({ id: 9, room_no: '101', state: 'completed', sent_late: true, auto_closed_at: '2026-11-24T17:00:00+05:00' }) as Record<string, unknown>;
    delete raw.outcome;
    const visit = parseVisit(raw);
    expect(visit?.outcome).toBe('done');
    expect(visit?.sent_late_label).toBe('Sent late (no signal)');
    expect(visit?.auto_closed_label).toBe('Closed automatically at 17:00');
  });

  it('leaves out a visit with no id or no service instead of failing', () => {
    expect(parseVisit(null)).toBeNull();
    expect(parseVisit({ room_no: '101' })).toBeNull();
    expect(parseVisit({ ...rawVisit({ id: 1, room_no: '101' }), service_slot: 'noon' })).toBeNull();
  });

  it('orders the outcomes: Service refused, Double lock, DND, Refused, then Done and In progress', () => {
    const none = { dnd: false, refused: false, double_lock: false, refused_items: false };
    expect(outcomeOf({ ...none, dnd: true, refused: true }, 'completed')).toBe('refused');
    expect(outcomeOf({ ...none, dnd: true, double_lock: true }, 'completed')).toBe('double_lock');
    expect(outcomeOf({ ...none, dnd: true, refused_items: true }, 'completed')).toBe('dnd');
    expect(outcomeOf({ ...none, refused_items: true }, 'draft')).toBe('refused_items');
    expect(outcomeOf(none, 'completed')).toBe('done');
    expect(outcomeOf(none, 'draft')).toBe('in_progress');
  });
});

describe('parseRooms', () => {
  const body = () => ({
    date: '2026-11-24',
    service: service(),
    allocation_error: false,
    rooms: [
      {
        ...room('101'),
        info: { status: 'ARR', label: 'Arrival', arrival: '14:00', arrival_date: '2026-11-24', departure_date: '2026-11-28' },
        census: { room: '101', status: 'ARR', adults: 2, children: 1 },
        visits: { morning: rawVisit({ id: 1, room_no: '101' }), evening: null },
        notes: [rawNote('portal-1', 'Late arrival asked for a cot', { movedFrom: 105 })],
      },
      room('102'),
    ],
    note_date: '2026-11-24',
    catalog: createPortal().catalog,
    remind: { slot: 'morning', rooms: ['102', 105], cutoff: '17:00', closed: false },
  });

  it('reads the rooms, their visits and notes, the catalog and the reminder', () => {
    const data = parseRooms(body());
    expect(data.rooms.map((r) => r.room_no)).toEqual(['101', '102']);
    expect(data.rooms[0].visits.morning?.id).toBe(1);
    expect(data.rooms[0].visits.evening).toBeNull();
    expect(data.rooms[0].census).toEqual({ room: '101', status: 'ARR', adults: 2, children: 1 });
    expect(data.rooms[0].info.arrival).toBe('14:00');
    expect(data.rooms[0].notes[0]).toMatchObject({ id: 'portal-1', authorName: 'Test Attendant', movedFrom: '105' });
    expect(data.rooms[1].visits).toEqual({ morning: null, evening: null });
    expect(data.service.slots.evening).toEqual({ open: false, reason: 'Evening service opens at 16:00' });
    expect(catalogKeys(data.catalog)).toEqual(['bath_towel', 'hand_towel', 'water_bottle']);
    expect(data.remind).toEqual({ slot: 'morning', rooms: ['102', '105'], cutoff: '17:00', closed: false });
    expect(data.note_date).toBe('2026-11-24');
  });

  it('is tolerant: a room with no number is dropped, a missing census is null, a missing catalog is empty', () => {
    const data = parseRooms({ service: service(), rooms: [{ sort_order: 1 }, { room_no: 202, visits: [] }], catalog: null });
    expect(data.rooms.map((r) => r.room_no)).toEqual(['202']);
    expect(data.rooms[0].census).toBeNull();
    expect(data.rooms[0].visits).toEqual({ morning: null, evening: null });
    expect(data.catalog).toEqual({ towels: [], items: [] });
    expect(data.remind).toBeNull();
    expect(data.allocation_error).toBe(false);
  });

  it('reads the service window and falls back to "open" for what is missing, so the server stays the judge', () => {
    expect(parseService(null).slots).toEqual({ morning: { open: true, reason: null }, evening: { open: true, reason: null } });
    expect(parseService(service({ slot: 'evening', morning_locked: true })).slot).toBe('evening');
  });

  it('keeps allocation_error, which comes with an empty room list', () => {
    expect(parseRooms({ service: service(), allocation_error: true, rooms: [] }).allocation_error).toBe(true);
  });
});

describe('the other answers', () => {
  it('parseVisits reads an object keyed room:slot and an empty list that arrived as []', () => {
    const data = parseVisits({ date: '2026-11-24', service: service(), rooms: ['101', 102], catalog: null, visits: { '101:morning': rawVisit({ id: 3, room_no: '101' }) } });
    expect(Object.keys(data.visits)).toEqual(['101:morning']);
    expect(data.rooms).toEqual(['101', '102']);
    expect(parseVisits({ visits: [] }).visits).toEqual({});
  });

  it('parseNotes reads the notes keyed by room', () => {
    const data = parseNotes({ date: '2026-11-24', notes: { '101': [rawNote('tv-1', 'Spare pillows'), { nonsense: true }], '102': [] } });
    expect(data.notes['101'].map((n) => n.id)).toEqual(['tv-1']);
    expect(data.notes['102']).toEqual([]);
    expect(parseNotes({ notes: [] }).notes).toEqual({});
  });

  it('parseVisitAnswer tells a visit that was reset since (null) from an answer without one', () => {
    expect(parseVisitAnswer({ visit: rawVisit({ id: 4, room_no: '101' }), duplicate: true })).toMatchObject({ hasVisit: true, duplicate: true, visit: { id: 4 } });
    expect(parseVisitAnswer({ visit: null, duplicate: true })).toEqual({ visit: null, hasVisit: true, duplicate: true });
    expect(parseVisitAnswer({})).toEqual({ visit: null, hasVisit: false, duplicate: false });
  });

  it('parseNoteAnswer reads the new note, the whole thread and the board day', () => {
    const answer = parseNoteAnswer({ note: rawNote('portal-2', 'Cot added'), notes: [rawNote('portal-1', 'a'), rawNote('portal-2', 'Cot added')], date: '2026-11-24' });
    expect(answer.note?.id).toBe('portal-2');
    expect(answer.notes).toHaveLength(2);
    expect(answer.date).toBe('2026-11-24');
    expect(parseNoteAnswer({ note: null, notes: [], date: null, duplicate: true }).duplicate).toBe(true);
  });
});

describe('the bodies of the writes', () => {
  const catalog = createPortal().catalog;

  it('sends the whole sheet: the four flags, Beddings changed and one integer for EVERY key of the catalog', () => {
    const body = sheetBody({ dnd: false, refused: false, double_lock: false, refused_items: false, beddings_change: true, counters: { bath_towel: 2 } }, catalog);
    expect(body).toEqual({ dnd: false, refused: false, double_lock: false, refused_items: false, beddings_change: true, bath_towel: 2, hand_towel: 0, water_bottle: 0 });
  });

  it('never sends the supervisor comment, the TV status or the guest count', () => {
    const body = sheetBody(sheetOf(parseVisit(rawVisit({ id: 1, room_no: '101', comment: 'Check the balcony' }))), catalog);
    expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['comment']));
    expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['pax']));
    expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['status']));
  });

  it('addresses a visit the server knows by visit_id', () => {
    expect(addressOf(parseVisit(rawVisit({ id: 12, room_no: '101' })), '101', 'morning', '2026-11-24')).toEqual({ visit_id: 12 });
  });

  it('addresses a visit that exists only on this phone by room_no, slot and date, never by visit_id', () => {
    expect(addressOf(null, '101', 'morning', '2026-11-24')).toEqual({ room_no: '101', slot: 'morning', date: '2026-11-24' });
    const local = { ...parseVisit(rawVisit({ id: 1, room_no: '101' }))!, id: null };
    expect(addressOf(local, '101', 'morning', '2026-11-24')).toEqual({ room_no: '101', slot: 'morning', date: '2026-11-24' });
  });

  it('reads the day of a tap time in its own offset, as the portal does', () => {
    expect(dayOf('2026-11-24T23:30:00+05:00')).toBe('2026-11-24');
    expect(dayOf('2026-11-24T00:10:00-03:00')).toBe('2026-11-24');
    expect(dayOf(null)).toBeNull();
    expect(dayOf('soon')).toBeNull();
  });

  it('builds the in body and the note body (trimmed, with the board day)', () => {
    expect(inBody('101', 'evening')).toEqual({ room_no: '101', slot: 'evening' });
    expect(noteBody('101', '  Spare cot  ', '2026-11-24')).toEqual({ room_no: '101', body: 'Spare cot', note_date: '2026-11-24' });
    expect(noteBody('101', 'x', null)).toEqual({ room_no: '101', body: 'x' });
  });
});
