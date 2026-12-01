/**
 * What the handlers do with an answer and with a refusal, and the words of a refusal.
 */
import { QueryClient } from '@tanstack/react-query';

import type { OutboxEntry, OutboxError } from '@/lib/outbox';

import { hkOutbox, applyAnswer, bindHkClient, resetHkOutbox } from '../outbox';
import {
  FORBIDDEN_SENTENCE,
  GENERIC_SENTENCE,
  INVALID_SENTENCE,
  NOT_ALLOCATED_SENTENCE,
  STALE_SENTENCE,
  clearRejections,
  getRejections,
  messageOf,
  noteFieldMessage,
  rejectionFromError,
  sentenceFor,
} from '../rejections';
import { roomsKey } from '../keys';
import { createPortal, rawNote, rawVisit } from '../rooms/testing/portal';
import { parseRooms, type RoomsData } from '../schemas';

jest.mock('@/ui', () => ({ ...jest.requireActual('@/ui'), toast: jest.fn() }));

function seeded(visits: Record<string, unknown> = {}) {
  const client = new QueryClient();
  const portal = createPortal();
  const data = parseRooms({
    service: portal.service,
    rooms: portal.rooms.map((r) => ({ ...r, visits: { morning: visits[`${r.room_no as string}:morning`] ?? null, evening: null }, notes: [] })),
    catalog: portal.catalog,
    note_date: '2026-11-24',
  });
  client.setQueryData(roomsKey(null), { data, meta: {} });
  client.setQueryData(roomsKey('morning'), { data, meta: {} });
  const rooms = (key: ReturnType<typeof roomsKey>) => (client.getQueryData(key) as { data: RoomsData }).data.rooms;
  return { client, rooms };
}

function entry(kind: string, body: Record<string, unknown>, path = '/housekeeping/visits/in'): OutboxEntry {
  return { id: 'e1', userId: '1', module: 'hk', kind, method: 'POST', path, body, files: [], dependsOn: null, notBefore: null, createdAt: 0, attempts: 1, nextAt: null, state: 'sending', lastError: null };
}

beforeEach(() => {
  clearRejections();
  resetHkOutbox();
});

describe('an answer', () => {
  it('puts the server\'s visit into every cached rooms answer, whatever `remind` it was read with', () => {
    const { client, rooms } = seeded();
    applyAnswer(client, 'visit.in', { room_no: '101', slot: 'morning' }, { visit: rawVisit({ id: 9, room_no: '101' }), reopened: false });
    expect(rooms(roomsKey(null))[0].visits.morning?.id).toBe(9);
    expect(rooms(roomsKey('morning'))[0].visits.morning?.id).toBe(9);
    expect(rooms(roomsKey(null))[1].visits.morning).toBeNull();
  });

  it('opens the service again when the portal says the visit was reset since (`visit: null`)', () => {
    const { client, rooms } = seeded({ '101:morning': rawVisit({ id: 9, room_no: '101' }) });
    applyAnswer(client, 'visit.in', { room_no: '101', slot: 'morning' }, { visit: null, duplicate: true });
    expect(rooms(roomsKey(null))[0].visits.morning).toBeNull();
  });

  it('finds a reset visit by its id when the write named it that way', () => {
    const { client, rooms } = seeded({ '102:morning': rawVisit({ id: 12, room_no: '102' }) });
    applyAnswer(client, 'visit.save', { visit_id: 12 }, { visit: null, duplicate: true });
    expect(rooms(roomsKey(null))[1].visits.morning).toBeNull();
  });

  it('takes the whole thread of a room from the answer of a note', () => {
    const { client, rooms } = seeded();
    applyAnswer(client, 'note.add', { room_no: '101', body: 'x' }, { note: rawNote('portal-1', 'x'), notes: [rawNote('portal-1', 'x')], date: '2026-11-24' });
    expect(rooms(roomsKey(null))[0].notes.map((note) => note.id)).toEqual(['portal-1']);
  });

  it('marks the rooms stale when an answer has no visit at all', () => {
    const { client } = seeded();
    applyAnswer(client, 'visit.out', { visit_id: 1 }, {});
    expect(client.getQueryState(roomsKey(null))?.isInvalidated).toBe(true);
  });
});

describe('the handlers of the manifest', () => {
  it('records a refusal with the server\'s sentence and the room, and marks My rooms stale (the rollback)', () => {
    const { client } = seeded();
    bindHkClient(client);
    const error: OutboxError = { status: 422, code: 'validation_failed', reason: 'stale_action', message: STALE_SENTENCE };
    hkOutbox['visit.in'].onRejected?.(entry('visit.in', { room_no: '101', slot: 'morning', client_uid: 'abc-12345' }), error);
    expect(getRejections()).toEqual([expect.objectContaining({ kind: 'visit.in', room_no: '101', reason: 'stale_action', message: STALE_SENTENCE })]);
    expect(client.getQueryState(roomsKey(null))?.isInvalidated).toBe(true);
  });

  it('keeps the words of a refused note so they can be edited, and the Minibar card of a refused minibar write', () => {
    const { client } = seeded();
    bindHkClient(client);
    hkOutbox['note.add'].onRejected?.(
      entry('note.add', { room_no: '101', body: 'Mr Test wants a cot' }, '/housekeeping/notes'),
      { status: 422, code: 'validation_failed', fields: { body: ['No guest names.'] }, message: 'Please check.' },
    );
    hkOutbox['minibar.save'].onRejected?.(entry('minibar.save', {}, '/housekeeping/minibar/card-7'), { status: 409, code: 'conflict', reason: 'locked' });
    expect(getRejections()).toEqual([
      expect.objectContaining({ kind: 'note.add', room_no: '101', message: 'No guest names.', text: 'Mr Test wants a cot' }),
      expect.objectContaining({ kind: 'minibar.save', card: 'card-7', status: 409 }),
    ]);
  });

  it('names the room of a refused write that names its visit by visit_id only, from the cached rooms answer', () => {
    const { client } = seeded({ '101:morning': rawVisit({ id: 9, room_no: '101' }) });
    bindHkClient(client);
    hkOutbox['visit.out'].onRejected?.(entry('visit.out', { visit_id: 9 }, '/housekeeping/visits/out'), { status: 403, code: 'forbidden', reason: 'not_editable' });
    hkOutbox['visit.save'].onRejected?.(entry('visit.save', { visit_id: 404 }, '/housekeeping/visits/save'), { status: 403, code: 'forbidden', reason: 'not_editable' });
    expect(getRejections()).toEqual([
      expect.objectContaining({ kind: 'visit.out', room_no: '101', reason: 'not_editable' }),
      // A visit no cached answer holds: the room stays unknown rather than wrong.
      expect.objectContaining({ kind: 'visit.save', room_no: null }),
    ]);
  });

  it('still records a refusal when no screen has bound a client yet', () => {
    hkOutbox['visit.out'].onRejected?.(entry('visit.out', { visit_id: 3 }), { status: 403, code: 'forbidden', reason: 'not_editable' });
    expect(getRejections()).toHaveLength(1);
    expect(getRejections()[0].message).toBe('You cannot edit this visit.');
  });

  it('adds no second banner for a write that died because the one before it was refused: the rollback is the same', () => {
    const { client } = seeded();
    bindHkClient(client);
    hkOutbox['visit.autosave'].onRejected?.(
      entry('visit.autosave', { room_no: '101', slot: 'morning', client_uid: 'abc-12345' }),
      { code: 'dependency_failed', message: 'An earlier change this one depends on was refused.', reason: 'e0' },
    );
    expect(getRejections()).toEqual([]);
    expect(client.getQueryState(roomsKey(null))?.isInvalidated).toBe(true);
  });

  it('still records a refusal of the portal when a refusal of the same room is already shown: two causes, two banners', () => {
    const { client } = seeded();
    bindHkClient(client);
    const notYours: OutboxError = { status: 403, code: 'forbidden', reason: 'not_allocated', message: 'This room is not assigned to you.' };
    hkOutbox['visit.in'].onRejected?.(entry('visit.in', { room_no: '101', slot: 'morning' }), notYours);
    hkOutbox['visit.out'].onRejected?.(
      entry('visit.out', { room_no: '101', slot: 'morning' }),
      { status: 403, code: 'forbidden', reason: 'not_editable', message: 'You cannot edit this visit.' },
    );
    expect(getRejections()).toEqual([expect.objectContaining({ kind: 'visit.in', room_no: '101' }), expect.objectContaining({ kind: 'visit.out', room_no: '101' })]);
  });
});

describe('the words of a refusal', () => {
  it('uses the server\'s own sentence first', () => {
    expect(messageOf({ status: 403, code: 'forbidden', reason: 'not_allocated', message: 'This room is not assigned to you.' })).toBe(NOT_ALLOCATED_SENTENCE);
    expect(messageOf({ status: 422, message: '  Evening service opens at 16:00.  ' })).toBe('Evening service opens at 16:00.');
  });

  it('has its own sentence when the server sent none', () => {
    expect(sentenceFor(422, 'validation_failed', 'stale_action')).toBe(STALE_SENTENCE);
    expect(sentenceFor(403, 'forbidden', 'not_allocated')).toBe(NOT_ALLOCATED_SENTENCE);
    expect(sentenceFor(403, 'forbidden', undefined)).toBe(FORBIDDEN_SENTENCE);
    expect(sentenceFor(422, 'validation_failed', undefined)).toBe(INVALID_SENTENCE);
    expect(sentenceFor(undefined, undefined, undefined)).toBe(GENERIC_SENTENCE);
    expect(messageOf({ status: 422, reason: 'stale_action' })).toBe(STALE_SENTENCE);
  });

  it('shows the sentence of the body field under the note field (the guest-name rule), else the server\'s sentence', () => {
    expect(noteFieldMessage({ status: 422, message: 'Please check.', fields: { body: ['Notes must not contain guest names.'] } })).toBe('Notes must not contain guest names.');
    expect(noteFieldMessage({ status: 422, message: 'Write a note before adding it.' })).toBe('Write a note before adding it.');
    expect(rejectionFromError('note.add', { status: 422, fields: { body: ['x'] }, message: 'y' }).message).toBe('x');
    expect(rejectionFromError('visit.in', { status: 422, fields: { body: ['x'] }, message: 'y' }).message).toBe('y');
  });
});
