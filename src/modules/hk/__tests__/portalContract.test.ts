/**
 * Y-APP-07: the housekeeping attendant and Minibar answers the portal REALLY gave, read by the app.
 *
 * `fixtures/portalCapture.json` holds answers recorded on 2026-11-29 from the local portal's own test setup (the portal's HkTestCase
 * clock, TV feed stand-in and made-up people: "Test Person 0001", staff ids TEST0001). Each entry is `{status, body}` exactly as the
 * portal sent it, with the envelope. Every answer goes through the app's own wire reader (`interpretResponse`) and then through the
 * zod readers of the module.
 *
 * The readers are tolerant on purpose: a missing key falls back to a default (`.catch()`), so a renamed or dropped key would show as
 * "no counters", "not mine" or "locked" and nothing would fail. These tests therefore assert the VALUES the portal sent, one by one,
 * so a reader that quietly falls back to a default fails here. They are the guard that the contract holds; the portal's own tests pin
 * the other side (`tests/Feature/Api/V1/Hk`).
 */
import fs from 'fs';
import path from 'path';

import { interpretResponse } from '@/lib/api/parse';
import { classifyResult } from '@/lib/outbox/classify';
import type { ApiError } from '@/lib/api';

import { addressOf, inBody, noteBody, sheetBody, sheetOf } from '../api';
import { cardView, stateOf } from '../minibar/board';
import { adminBody, eventBody, progressBody, saveBody, secondBody } from '../minibar/api';
import {
  parseBoard,
  parseEntry,
  parseEventAnswer,
  parseProgressAnswer,
  parseSaveAnswer,
} from '../minibar/schemas';
import { messageOf, noteFieldMessage, sentenceFor } from '../rejections';
import { catalogKeys, parseNoteAnswer, parseNotes, parseRooms, parseVisitAnswer, parseVisits, type Visit } from '../schemas';

type Captured = { status: number; body: unknown };

const capture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'portalCapture.json'), 'utf8')) as Record<string, Captured>;

/** The `data` of a success, read the way the client reads the wire. */
function data(name: string): unknown {
  const answer = capture[name];
  const read = interpretResponse(answer.status, null, JSON.stringify(answer.body));
  if (!read.ok) throw new Error(`${name} is not a success`);
  return read.result.data;
}

/** The ApiError the client makes of a refusal. */
function refusal(name: string): ApiError {
  const answer = capture[name];
  const read = interpretResponse(answer.status, null, JSON.stringify(answer.body));
  if (read.ok) throw new Error(`${name} is not a refusal`);
  return read.error;
}

const COUNTER_KEYS = [
  'bath_towel',
  'hand_towel',
  'face_towel',
  'bath_mat',
  'bath_rug_night',
  'beach_towel',
  'bath_robe',
  'dental_kit',
  'vanity_kit',
  'sanitary_bag',
  'shower_cap',
  'soap_bar',
  'loofah_pad',
  'nail_file',
  'shaving_kit',
  'comb',
];

const zeroes = (counts: Record<string, number> = {}) => Object.fromEntries(COUNTER_KEYS.map((key) => [key, counts[key] ?? 0]));

function flagsOf(visit: Visit) {
  return [visit.dnd, visit.refused, visit.double_lock, visit.refused_items];
}

describe('My rooms: GET /housekeeping/rooms', () => {
  const rooms = parseRooms(data('rooms_full'));

  it('reads the service window, the board day and the catalog the portal sent', () => {
    expect(rooms.date).toBe('2026-11-26');
    expect(rooms.note_date).toBe('2026-11-26');
    expect(rooms.allocation_error).toBe(false);
    expect(rooms.remind).toBeNull();
    expect(rooms.service).toEqual({
      slot: 'morning',
      date: '2026-11-26',
      lock_time: '17:00',
      evening_opens_at: '16:00',
      service_day_end_time: '22:00',
      service_day_ended: false,
      morning_locked: false,
      evening_open: false,
      slots: { morning: { open: true, reason: null }, evening: { open: false, reason: 'Evening service opens at 16:00' } },
    });
    expect(catalogKeys(rooms.catalog)).toEqual(COUNTER_KEYS);
    expect(rooms.catalog.towels.map((entry) => entry.key)).toEqual(COUNTER_KEYS.slice(0, 7));
    expect(rooms.catalog.items.map((entry) => entry.key)).toEqual(['dental_kit', 'vanity_kit', 'sanitary_bag', 'shower_cap', 'soap_bar', 'loofah_pad', 'nail_file', 'shaving_kit', 'comb']);
    expect(rooms.catalog.towels[3]).toEqual({ key: 'bath_mat', label: 'Bath mat' });
  });

  it('keeps the rooms in the TV box order, each with its board line, census and both services', () => {
    expect(rooms.rooms.map((room) => room.room_no)).toEqual(['101', '102', '103', '104']);
    // As the TV box numbered them in the recording: the order of the list is what counts, the numbers only have to be read.
    expect(rooms.rooms.map((room) => room.sort_order)).toEqual([1, 2, 5, 6]);
    const [r101, r102, r103, r104] = rooms.rooms;
    expect(r101.info).toEqual({ status: 'ARR', label: 'Arrival', arrival: '14:30', arrival_date: '2026-11-26', departure_date: '2026-11-30' });
    expect(r101.census).toEqual({ room: '101', status: 'ARR', adults: 2, children: 1 });
    expect(r102.info).toEqual({ status: 'OCC', label: 'Occupied', arrival: null, arrival_date: '2026-11-22', departure_date: '2026-11-27' });
    expect(r102.census).toEqual({ room: '102', status: 'OCC', adults: 1, children: 0 });
    expect(r103.info.label).toBe('Departure');
    // The TV box had no row for room 104: every key is there and empty, and the census is null.
    expect(r104.info).toEqual({ status: null, label: null, arrival: null, arrival_date: null, departure_date: null });
    expect(r104.census).toBeNull();
    for (const room of rooms.rooms) expect(room.visits.evening).toBeNull();
  });

  it('reads a Done visit with every one of its keys, and the 16 counters of the catalog and nothing else', () => {
    const visit = rooms.rooms[0].visits.morning!;
    expect(visit.id).toBe(1);
    expect(visit.room_no).toBe('101');
    expect(visit.state).toBe('completed');
    expect(visit.service_slot).toBe('morning');
    expect(visit.visit_date).toBe('2026-11-26');
    expect(visit.in_at).toBe('2026-11-26T09:00:00+05:00');
    expect(visit.out_at).toBe('2026-11-26T09:00:00+05:00');
    expect(visit.in_time).toBe('09:00');
    expect(visit.out_time).toBe('09:00');
    expect(visit.status).toBe('ARR');
    expect(visit.pax).toBe(3);
    expect(visit.comment).toBeNull();
    expect(flagsOf(visit)).toEqual([false, false, false, false]);
    expect(visit.beddings_change).toBe(true);
    // `pax`, `arr_time`, `status`, `comment` and the times sit in the same `form` object and are not counters.
    expect(visit.counters).toEqual(zeroes({ bath_towel: 2, hand_towel: 1 }));
    expect(visit.outcome).toBe('done');
    expect(visit.label).toBe('Done');
    expect(visit.auto_closed).toBe(false);
    expect(visit.sent_late).toBe(false);
    expect(visit.attendant).toBe('Test Person 0004');
    expect(visit.mine).toBe(true);
    // A Done visit is locked for its own attendant.
    expect(visit.can_edit).toBe(false);
  });

  it('reads the Refused visit as a draft that is still the attendant\'s, and the Do not disturb visit as done', () => {
    const refused = rooms.rooms[1].visits.morning!;
    expect(refused.state).toBe('draft');
    expect(refused.outcome).toBe('refused_items');
    expect(flagsOf(refused)).toEqual([false, false, false, true]);
    expect(refused.can_edit).toBe(true);
    expect(refused.out_time).toBe('');
    expect(refused.counters).toEqual(zeroes());

    const dnd = rooms.rooms[2].visits.morning!;
    expect(dnd.state).toBe('completed');
    expect(dnd.outcome).toBe('dnd');
    expect(flagsOf(dnd)).toEqual([true, false, false, false]);
    expect(dnd.can_edit).toBe(false);
  });

  it('reads a visit that was sent late, with the entry and exit of the tap time', () => {
    const late = rooms.rooms[3].visits.morning!;
    expect(late.sent_late).toBe(true);
    expect(late.sent_late_label).toBe('Sent late (no signal)');
    expect(late.in_time).toBe('08:40');
    expect(late.out_time).toBe('08:50');
    expect(late.pax).toBeNull();
    expect(late.state).toBe('draft');
    expect(late.can_edit).toBe(true);
  });

  it('reads the thread of a room: the TV board note and the attendant\'s own, in the TV box key names', () => {
    const [tv, mine] = rooms.rooms[0].notes;
    expect(rooms.rooms[0].notes).toHaveLength(2);
    expect(tv).toMatchObject({ id: 'tv-1', source: 'admin', authorName: 'Test Front Desk', authorRole: 'admin', body: 'Late arrival.', time: '07:45', day: null, edited: false, movedFrom: null, stayStart: null });
    expect(mine).toMatchObject({ id: 'portal-1', source: 'portal', authorName: 'Test Person 0004', authorRole: 'attendant', body: 'Extra pillows please.', time: '09:00', stayStart: '2026-11-26' });
    expect(rooms.rooms[1].notes).toEqual([]);
  });

  it('reads the log reminder the portal gives with ?remind=', () => {
    const reminded = parseRooms(data('rooms_remind_morning'));
    expect(reminded.remind).toEqual({ slot: 'morning', rooms: ['101', '102', '103', '104'], cutoff: '17:00', closed: false });
    expect(parseRooms(data('rooms_start')).remind).toBeNull();
  });

  it('reads the service window after the morning lock and after the end of the service day', () => {
    const locked = parseRooms(data('rooms_17_05'));
    expect(locked.service.slot).toBe('evening');
    expect(locked.service.morning_locked).toBe(true);
    expect(locked.service.evening_open).toBe(true);
    expect(locked.service.slots.morning).toEqual({ open: false, reason: 'Morning service closed at 17:00' });
    expect(locked.service.slots.evening).toEqual({ open: true, reason: null });
    const closedMorning = locked.rooms[0].visits.morning!;
    expect(closedMorning.state).toBe('completed');
    expect(closedMorning.auto_closed).toBe(true);
    expect(closedMorning.auto_closed_label).toBe('Closed automatically at 17:00');
    expect(closedMorning.out_time).toBe('17:00');
    expect(closedMorning.can_edit).toBe(false);

    const ended = parseRooms(data('rooms_22_30'));
    expect(ended.service.service_day_ended).toBe(true);
    expect(ended.service.slots.evening).toEqual({ open: false, reason: 'Service day ended at 22:00' });
    expect(ended.rooms[0].visits.evening).toMatchObject({ auto_closed: true, auto_closed_label: 'Closed automatically at 22:00', in_time: '17:05', out_time: '22:00' });
  });

  it('reads the other two reads of the module: the light visits answer keyed room:slot, and the notes of the board day', () => {
    const visits = parseVisits(data('visits_full'));
    expect(Object.keys(visits.visits)).toEqual(['101:morning', '102:morning', '103:morning', '104:morning']);
    expect(visits.visits['101:morning'].outcome).toBe('done');
    expect(visits.rooms).toEqual(['101', '102', '103', '104']);
    expect(visits.service.date).toBe('2026-11-26');

    const notes = parseNotes(data('notes_full'));
    expect(notes.date).toBe('2026-11-26');
    expect(Object.keys(notes.notes)).toEqual(['101', '102', '103', '104']);
    expect(notes.notes['101'].map((note) => note.body)).toEqual(['Late arrival.', 'Extra pillows please.']);
    expect(notes.notes['102']).toEqual([]);
  });
});

describe('the writes: what the portal answers', () => {
  const visitOf = (name: string) => {
    const answer = parseVisitAnswer(data(name));
    expect(answer.hasVisit).toBe(true);
    return answer;
  };

  it('Room in answers the new draft, mine and editable, with the time it was entered', () => {
    const { visit, duplicate } = visitOf('in_101');
    expect(duplicate).toBe(false);
    expect(visit).toMatchObject({ id: 1, room_no: '101', state: 'draft', outcome: 'in_progress', in_time: '09:00', out_time: '', mine: true, can_edit: true, visit_date: '2026-11-26' });
    expect(visit!.counters).toEqual(zeroes());
  });

  it('an autosave answers the sheet as kept: the counters and Beddings changed', () => {
    const { visit } = visitOf('autosave_101');
    expect(visit!.beddings_change).toBe(true);
    expect(visit!.counters).toEqual(zeroes({ bath_towel: 2, hand_towel: 1 }));
    expect(visit!.state).toBe('draft');
    expect(visit!.out_time).toBe('');
  });

  it('Room out answers the exit and leaves the visit a draft; Done locks it', () => {
    const out = visitOf('out_101').visit!;
    expect(out.state).toBe('draft');
    expect(out.out_time).toBe('09:00');
    expect(out.out_at).toBe('2026-11-26T09:00:00+05:00');
    expect(data('out_101')).toMatchObject({ out_at: '2026-11-26T09:00:00+05:00' });

    const done = visitOf('save_101').visit!;
    expect(done).toMatchObject({ state: 'completed', outcome: 'done', can_edit: false });
    expect(done.counters).toEqual(zeroes({ bath_towel: 2, hand_towel: 1 }));
  });

  it('answers a repeat with duplicate true and the same visit', () => {
    const first = visitOf('in_102_first');
    const again = visitOf('in_102_duplicate');
    expect(first.duplicate).toBe(false);
    expect(again.duplicate).toBe(true);
    expect(again.visit!.id).toBe(first.visit!.id);
    expect(again.visit!.can_edit).toBe(true);
  });

  it('answers the outcomes: Refused keeps the visit open, Do not disturb finishes it', () => {
    expect(visitOf('refused_items_102').visit).toMatchObject({ state: 'draft', outcome: 'refused_items', refused_items: true, can_edit: true });
    expect(visitOf('dnd_103').visit).toMatchObject({ state: 'completed', outcome: 'dnd', dnd: true, out_time: '09:00', can_edit: false });
  });

  it('answers a queued Room in and Room out with the tap times and the Sent late line', () => {
    expect(visitOf('queued_in_104').visit).toMatchObject({ in_time: '08:40', sent_late: true, sent_late_label: 'Sent late (no signal)', out_time: '' });
    expect(visitOf('queued_out_104').visit).toMatchObject({ in_time: '08:40', out_time: '08:50', state: 'draft' });
    expect(visitOf('in_evening_105').visit).toMatchObject({ service_slot: 'evening', in_time: '17:05' });
  });

  it('adding a note answers 201 with the note, the whole thread and the board day; a repeat says duplicate', () => {
    expect(capture.note_post.status).toBe(201);
    expect(capture.note_duplicate.status).toBe(201);
    const first = parseNoteAnswer(data('note_post'));
    expect(first.note).toMatchObject({ id: 'portal-1', authorName: 'Test Person 0004', body: 'Extra pillows please.', time: '09:00' });
    expect(first.notes?.map((note) => note.id)).toEqual(['tv-1', 'portal-1']);
    expect(first.date).toBe('2026-11-26');
    expect(first.duplicate).toBe(false);
    expect(parseNoteAnswer(data('note_duplicate')).duplicate).toBe(true);
  });
});

describe('the refusals: what the person is told, and what the outbox does with them', () => {
  const dead = (error: ApiError) =>
    classifyResult({ status: error.status, error: { status: error.status, code: error.code, message: error.message, fields: error.fields, reason: error.reason ?? undefined } }, 1).type;

  it('a Done visit cannot be changed: 403 not_editable with the sentence, final', () => {
    const error = refusal('autosave_after_done_101');
    expect(error).toMatchObject({ code: 'forbidden', reason: 'not_editable', message: 'You cannot edit this visit.' });
    expect(messageOf(error)).toBe('You cannot edit this visit.');
    expect(dead(error)).toBe('dead');
  });

  it('a room that is not yours: 403 not_allocated', () => {
    const error = refusal('in_not_allocated');
    expect(error).toMatchObject({ status: 403, reason: 'not_allocated', message: 'This room is not assigned to you.' });
    expect(refusal('note_not_allocated').reason).toBe('not_allocated');
    expect(dead(error)).toBe('dead');
  });

  it('the morning lock: 403 morning_closed on a change, a plain 422 sentence on a new Room in; both final', () => {
    const change = refusal('autosave_morning_closed');
    expect(change).toMatchObject({ status: 403, reason: 'morning_closed', message: 'Morning service closed at 17:00. Ask a supervisor to change this visit.' });
    expect(dead(change)).toBe('dead');
    const opening = refusal('in_morning_closed');
    expect(opening).toMatchObject({ status: 422, code: 'validation_failed', message: 'Morning service closed at 17:00.' });
    expect(opening.reason).toBeNull();
    expect(dead(opening)).toBe('dead');
    expect(refusal('in_evening_early').message).toBe('Evening service opens at 16:00.');
  });

  it('a second Room in on the same service: 422 with the sentence', () => {
    expect(refusal('in_102_again').message).toBe('A morning visit for room 102 is already open or completed for today.');
  });

  it('a note: the guest-name rule and the empty note come in fields.body, a stale queued note is stale_action', () => {
    const guest = refusal('note_guest_name');
    expect(guest.status).toBe(422);
    expect(guest.fields.body).toEqual(['Notes must not contain guest names. Describe the request instead.']);
    expect(noteFieldMessage(guest)).toBe('Notes must not contain guest names. Describe the request instead.');
    expect(noteFieldMessage(refusal('note_empty'))).toBe('Write a note before adding it.');

    const stale = refusal('note_stale');
    expect(stale).toMatchObject({ status: 422, reason: 'stale_action', message: 'This note was written more than 12 hours ago and was not saved.' });
    expect(dead(stale)).toBe('dead');
  });

  it('the 403 cases of the entry: an admin, a Minibar attendant on My rooms, and a Minibar attendant on the room-service routes', () => {
    expect(refusal('rooms_admin')).toMatchObject({ status: 403, code: 'forbidden', reason: 'use_admin', message: 'Housekeeping admins use the admin board.' });
    expect(refusal('rooms_minibar')).toMatchObject({ status: 403, code: 'forbidden', reason: 'minibar_only', message: 'Your Housekeeping access covers the Minibar only.' });
    // The middleware answers carry no reason: the app tells them apart by its capabilities, not by this answer.
    for (const name of ['visits_minibar', 'in_minibar', 'minibar_room_attendant']) {
      const error = refusal(name);
      expect(error).toMatchObject({ status: 403, code: 'forbidden', message: "You don't have access to this." });
      expect(error.reason).toBeNull();
    }
    expect(sentenceFor(403, 'forbidden', null)).toBe("You can't change this room any more.");
  });
});

describe('the Minibar: GET /housekeeping/minibar', () => {
  it('reads the empty board: the cards in the page order, the fifteen items, and three empty objects', () => {
    const board = parseBoard(data('mb_board_empty'));
    expect(board.date).toBe('2026-11-26');
    expect(board.cards.map((card) => card.id)).toEqual(['101', '102', '103', '104', '105', '111-master-bedroom', '111-kids', '888-living-room', '888-upstairs']);
    expect(board.cards[5]).toEqual({ id: '111-master-bedroom', room_no: '111', area: 'master_bedroom', area_label: 'Master Bedroom', label: 'Room 111 · Master Bedroom' });
    expect(board.cards[0]).toEqual({ id: '101', room_no: '101', area: 'main', area_label: null, label: 'Room 101' });
    expect(board.items).toHaveLength(15);
    expect(board.items[0]).toEqual({ key: 'coca_cola', label: 'Coca Cola' });
    expect(board.items[14]).toEqual({ key: 'oat_milk', label: 'Oat Milk' });
    expect(board.saved).toEqual({});
    expect(board.latest_events).toEqual({});
    expect(board.progress).toEqual({});
  });

  it('reads what is typed and not saved, the note with its author, and the newest event of a card', () => {
    const board = parseBoard(data('mb_board_progress'));
    const typed = board.progress['101'];
    expect(typed.items).toMatchObject({ beer: 2, coca_cola: 0 });
    expect(Object.keys(typed.items!)).toHaveLength(15);
    expect(typed.second_items).toBeNull();
    expect(typed.notes).toBe('Fridge is noisy');
    expect(typed.notes_by).toMatchObject({ staff_id: 'TEST0001', name: 'Test Person 0001', department: 'Housekeeping' });
    expect(typed.notes_at).toBe('2026-11-26T09:00:00+05:00');
    expect(board.latest_events['101']).toMatchObject({ type: 'reset', item_key: null, quantity: null, outcome: null, at: '2026-11-26T09:00:00+05:00' });
    expect(board.latest_events['101'].by).toMatchObject({ name: 'Test Person 0001' });
    expect(board.latest_events['111-kids']).toMatchObject({ type: 'outcome', outcome: 'dnd' });
    expect(board.saved).toEqual({});
  });

  it('reads a refilled card: locked, its version, its quantities and who saved it', () => {
    const board = parseBoard(data('mb_board_saved'));
    const entry = board.saved['101'];
    expect(entry).toMatchObject({ id: 1, card: '101', room_no: '101', area: 'main', outcome: 'refill', outcome_label: 'Refilled', locked: true, version: 1, total: 2 });
    expect(entry.items.beer).toBe(2);
    expect(Object.values(entry.items).reduce((sum, value) => sum + value, 0)).toBe(2);
    expect(entry.second).toEqual({ open: false, saved: false, items: null, total: 0, opened_by: null, opened_at: null, saved_by: null, saved_at: null });
    expect(entry.updated_by).toMatchObject({ name: 'Test Person 0001' });
    expect(entry.updated_at).toBe('2026-11-26T09:00:00+05:00');
    expect(stateOf(entry)).toBe('refilled');
    // The quantities typed before the save are the card's own now: the portal gave the draft's items back as null.
    expect(board.progress['101'].items).toBeNull();
    expect(board.progress['101'].notes).toBe('Fridge is noisy');
    const view = cardView(board, '101');
    expect(view.locked).toBe(true);
    expect(view.version).toBe(1);
    expect(view.total).toBe(2);
    expect(view.lastAction).toMatchObject({ type: 'save', outcome: 'refill' });
  });

  it('reads the second refill open, with who opened it and what is typed for it', () => {
    const board = parseBoard(data('mb_board_second_open'));
    const entry = board.saved['101'];
    expect(entry.version).toBe(2);
    expect(entry.second).toMatchObject({ open: true, saved: false, items: null, total: 0, saved_by: null });
    expect(entry.second.opened_by).toMatchObject({ staff_id: 'TEST0002', name: 'Test Person 0002' });
    expect(entry.second.opened_at).toBe('2026-11-26T09:00:00+05:00');
    expect(stateOf(entry)).toBe('second_open');
    expect(board.progress['101'].second_items).toMatchObject({ beer: 1 });
    expect(board.saved['102']).toMatchObject({ outcome: 'dnd', locked: true, outcome_label: 'DND', version: 1, total: 0 });
    expect(stateOf(board.saved['102'])).toBe('dnd');
  });

  it('reads the second refill saved: its quantities, total and who filled it', () => {
    const entry = parseBoard(data('mb_board_second_saved')).saved['101'];
    expect(entry.version).toBe(3);
    expect(entry.second).toMatchObject({ open: true, saved: true, total: 1 });
    expect(entry.second.items).toMatchObject({ beer: 1 });
    expect(entry.second.saved_by).toMatchObject({ staff_id: 'TEST0001' });
    expect(entry.second.opened_by).toMatchObject({ staff_id: 'TEST0002' });
    expect(stateOf(entry)).toBe('refilled');
  });

  it('reads a card an admin reopened: open and unlocked, its version moved on, the note kept', () => {
    const board = parseBoard(data('mb_board_cleared'));
    expect(board.saved['101']).toMatchObject({ outcome: 'open', locked: false, outcome_label: 'Ready', version: 4, total: 0 });
    expect(stateOf(board.saved['101'])).toBe('open');
    expect(board.progress['101'].notes).toBe('Fridge is noisy');
    expect(board.latest_events['101']).toMatchObject({ type: 'clear', quantity: 3, outcome: 'refill' });
    expect(cardView(board, '101').locked).toBe(false);
    expect(cardView(board, '101').version).toBe(4);
  });
});

describe('the Minibar writes: what the portal answers', () => {
  it('a save, the second refill, the two admin routes: {entry, version, last_saved_at, last_action_at}', () => {
    const saved = parseSaveAnswer(data('mb_save_refill_no_version'));
    expect(saved.version).toBe(1);
    expect(saved.last_saved_at).toBe('2026-11-26T09:00:00+05:00');
    expect(saved.last_action_at).toBe('2026-11-26T09:00:00+05:00');
    expect(saved.entry).toMatchObject({ outcome: 'refill', locked: true, version: 1, total: 2 });

    expect(parseSaveAnswer(data('mb_open_second'))).toMatchObject({ version: 2, entry: { second: { open: true, saved: false } } });
    expect(parseSaveAnswer(data('mb_second_save'))).toMatchObject({ version: 3, entry: { second: { open: true, saved: true, total: 1 } } });
    expect(parseSaveAnswer(data('mb_clear'))).toMatchObject({ version: 4, entry: { outcome: 'open', locked: false } });
  });

  it('a button event: {event, last_action_at}, for each action the app logs', () => {
    expect(parseEventAnswer(data('mb_event_step')).event).toMatchObject({ type: 'step', item_key: 'beer', quantity: 2, outcome: null });
    expect(parseEventAnswer(data('mb_event_toggle')).event).toMatchObject({ type: 'toggle', item_key: null, quantity: 1 });
    expect(parseEventAnswer(data('mb_event_outcome')).event).toMatchObject({ type: 'outcome', outcome: 'dnd' });
    expect(parseEventAnswer(data('mb_event_reset')).event).toMatchObject({ type: 'reset', quantity: null });
    expect(parseEventAnswer(data('mb_event_step')).last_action_at).toBe('2026-11-26T09:00:00+05:00');
  });

  it('the progress auto-save: what was kept, what a locked card dropped, and the resort time', () => {
    expect(parseProgressAnswer(data('mb_progress_items'))).toEqual({ saved: ['items', 'notes'], ignored: [], at: '09:00' });
    expect(parseProgressAnswer(data('mb_progress_after_lock'))).toEqual({ saved: [], ignored: ['items'], at: '09:00' });
    expect(parseProgressAnswer(data('mb_progress_second'))).toEqual({ saved: ['second_items'], ignored: [], at: '09:00' });
  });

  it('the refusals: a locked card carries the stored entry, the others a reason the app can tell apart', () => {
    const locked = refusal('mb_save_locked');
    expect(locked).toMatchObject({ status: 409, code: 'conflict', reason: 'locked' });
    expect(locked.message).toBe('This Minibar was already refilled today. A housekeeping admin has to open a second refill or clear it.');
    const details = (locked.extra as { details: { entry: unknown; version: unknown } }).details;
    expect(details.version).toBe(1);
    expect(parseEntry(details.entry)).toMatchObject({ outcome: 'refill', locked: true, version: 1, card: '101' });
    expect(classifyResult({ status: locked.status, error: { status: locked.status, code: locked.code, reason: locked.reason ?? undefined } }, 1).type).toBe('dead');

    expect(refusal('mb_second_again')).toMatchObject({ status: 409, code: 'conflict', reason: 'locked' });
    expect(refusal('mb_save_stale_version')).toMatchObject({ status: 409, code: 'conflict', reason: 'version_changed' });
    expect(refusal('mb_clear_stale')).toMatchObject({ status: 409, code: 'conflict', reason: 'version_changed' });
    expect(refusal('mb_save_unknown_card')).toMatchObject({ status: 422, code: 'validation_failed', reason: 'unknown_card', message: 'Unknown Minibar room or area.' });
    expect(refusal('mb_save_wrong_day')).toMatchObject({ status: 422, reason: 'service_day_changed' });
    expect(refusal('mb_save_refill_empty')).toMatchObject({ status: 422, message: 'Enter at least one item, or select Items already there.' });
  });
});

describe('the requests the app builds: the keys the portal accepted on 2026-11-29', () => {
  // Every body below was posted to the local portal (see docs/qa/hk-attendant-audit-2026-11-29.md) and answered 200 or 201.
  const catalog = parseRooms(data('rooms_start')).catalog;
  const sheet = { dnd: false, refused: false, double_lock: false, refused_items: false, beddings_change: true, counters: { bath_towel: 2, comb: 3 } };

  it('Room in is {room_no, slot}; the others name their visit by visit_id, or by room_no, slot and date while its Room in is queued', () => {
    expect(Object.keys(inBody('101', 'morning'))).toEqual(['room_no', 'slot']);
    const known = parseVisitAnswer(data('in_101')).visit;
    expect(addressOf(known, '101', 'morning', '2026-11-26')).toEqual({ visit_id: 1 });
    expect(addressOf(null, '104', 'morning', '2026-11-26')).toEqual({ room_no: '104', slot: 'morning', date: '2026-11-26' });
  });

  it('the sheet is the four flags, Beddings changed, and one integer for EVERY key of the portal\'s catalog, in its order', () => {
    const body = sheetBody(sheet, catalog);
    expect(Object.keys(body)).toEqual(['dnd', 'refused', 'double_lock', 'refused_items', 'beddings_change', ...COUNTER_KEYS]);
    expect(body).toMatchObject({ beddings_change: true, bath_towel: 2, comb: 3, face_towel: 0 });
    // Never the supervisor's comment, the TV status or the guest count.
    for (const key of ['comment', 'status', 'pax', 'out_at', 'in_at']) expect(body).not.toHaveProperty(key);
  });

  it('a note is {room_no, body, note_date}, trimmed', () => {
    expect(noteBody('101', '  Extra pillows please.  ', '2026-11-26')).toEqual({ room_no: '101', body: 'Extra pillows please.', note_date: '2026-11-26' });
    expect(Object.keys(noteBody('101', 'x', null))).toEqual(['room_no', 'body']);
  });

  it('the Minibar bodies carry the service day, the version only when the card has one, and every item of the list for a refill', () => {
    const board = parseBoard(data('mb_board_empty'));
    const itemKeys = board.items.map((item) => item.key);
    expect(Object.keys(saveBody({ outcome: 'refill', items: { beer: 2 }, date: '2026-11-26', version: null, itemKeys }))).toEqual(['outcome', 'items', 'entry_date']);
    expect(Object.keys(saveBody({ outcome: 'refill', items: { beer: 2 }, date: '2026-11-26', version: 3, itemKeys }))).toEqual(['outcome', 'items', 'entry_date', 'version']);
    expect(Object.keys(saveBody({ outcome: 'refill', items: { beer: 2 }, date: '2026-11-26', version: null, itemKeys }).items as object)).toEqual(itemKeys);
    expect(saveBody({ outcome: 'dnd', items: { beer: 9 }, date: '2026-11-26', version: null, itemKeys })).toEqual({ outcome: 'dnd', entry_date: '2026-11-26' });
    expect(Object.keys(secondBody({ items: { beer: 1 }, date: '2026-11-26', version: 2, itemKeys }))).toEqual(['items', 'version', 'entry_date']);
    expect(eventBody({ action: 'step', itemKey: 'beer', quantity: 3 }, '2026-11-26')).toEqual({ action: 'step', item_key: 'beer', quantity: 3, entry_date: '2026-11-26' });
    expect(eventBody({ action: 'toggle', quantity: 1 }, '2026-11-26')).toEqual({ action: 'toggle', quantity: 1, entry_date: '2026-11-26' });
    expect(eventBody({ action: 'outcome', outcome: 'doublelock' }, '2026-11-26')).toEqual({ action: 'outcome', outcome: 'doublelock', entry_date: '2026-11-26' });
    expect(eventBody({ action: 'reset' }, '2026-11-26')).toEqual({ action: 'reset', entry_date: '2026-11-26' });
    expect(Object.keys(progressBody({ items: { beer: 2 }, second_items: { beer: 1 }, notes: '' }, '2026-11-26', itemKeys))).toEqual(['items', 'second_items', 'notes', 'entry_date']);
    expect(adminBody(2, '2026-11-26')).toEqual({ version: 2, entry_date: '2026-11-26' });
    expect(Object.keys(sheetOf(null))).toEqual(['dnd', 'refused', 'double_lock', 'refused_items', 'beddings_change', 'counters']);
  });
});
