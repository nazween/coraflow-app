/**
 * Writes into the cached My rooms and notes answers (`['hk', 'rooms', remind]` and `['hk', 'notes', roomNo]`).
 *
 * The cache only ever holds what the SERVER said. A change that has not reached the server (a write waiting in the outbox, one in
 * flight) is laid over it when the screen draws (`overlay.ts`), so a refetch can never wipe a change that is still on its way, and a
 * refused change needs nothing more than a refetch to disappear.
 *
 * When a write is answered, `mergeVisit` puts the visit the server returned into every cached rooms answer, so the screen has the
 * server's id, times and labels at once instead of after the next read.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { ApiPage } from '@/lib/query';

import { NOTES_ROOT, ROOMS_ROOT, notesKey } from '../keys';
import type { Note, NotesData, RoomsData, Slot, Visit } from '../schemas';

type RoomsPage = ApiPage<RoomsData>;
type NotesPage = ApiPage<NotesData>;

function isRoomsPage(value: unknown): value is RoomsPage {
  return typeof value === 'object' && value !== null && 'data' in value && Array.isArray((value as RoomsPage).data?.rooms);
}

/** Changes every cached rooms answer with `change`; an answer it returns unchanged (the same object) is not written. */
function updateRooms(client: QueryClient, change: (data: RoomsData) => RoomsData): void {
  client.setQueriesData<RoomsPage>({ queryKey: ROOMS_ROOT }, (old) => {
    if (!isRoomsPage(old)) return old;
    const next = change(old.data);
    return next === old.data ? old : { ...old, data: next };
  });
}

/** Puts the server's visit into the room and service it belongs to. A room that is no longer in the list is left alone. */
export function mergeVisit(client: QueryClient, visit: Visit): void {
  updateRooms(client, (data) => {
    const index = data.rooms.findIndex((room) => room.room_no === visit.room_no);
    if (index < 0) return data;
    const rooms = data.rooms.slice();
    const room = rooms[index];
    rooms[index] = { ...room, visits: { ...room.visits, [visit.service_slot]: visit } };
    return { ...data, rooms };
  });
}

/** The server says a visit is gone (an admin reset it since): the service is open again. Named by room and service, or by visit id. */
export function clearVisit(client: QueryClient, target: { roomNo?: string; slot?: Slot; visitId?: number }): void {
  updateRooms(client, (data) => {
    let changed = false;
    const rooms = data.rooms.map((room) => {
      let visits = room.visits;
      for (const slot of ['morning', 'evening'] as const) {
        const visit = visits[slot];
        if (!visit) continue;
        const byId = target.visitId !== undefined && visit.id === target.visitId;
        const byRoom = target.roomNo !== undefined && target.slot === slot && room.room_no === target.roomNo;
        if (byId || byRoom) {
          visits = { ...visits, [slot]: null };
          changed = true;
        }
      }
      return visits === room.visits ? room : { ...room, visits };
    });
    return changed ? { ...data, rooms } : data;
  });
}

/** The server's whole thread of one room (the answer of a new note): every cached rooms answer and the notes answer take it. */
export function mergeNotes(client: QueryClient, roomNo: string, notes: Note[], date: string | null): void {
  updateRooms(client, (data) => {
    const index = data.rooms.findIndex((room) => room.room_no === roomNo);
    if (index < 0) return data;
    const rooms = data.rooms.slice();
    rooms[index] = { ...rooms[index], notes };
    return { ...data, rooms, note_date: date ?? data.note_date };
  });
  client.setQueriesData<NotesPage>({ queryKey: NOTES_ROOT }, (old) => {
    if (!old || typeof old !== 'object' || !old.data || typeof old.data !== 'object') return old;
    return { ...old, data: { ...old.data, date: date ?? old.data.date, notes: { ...old.data.notes, [roomNo]: notes } } };
  });
}

/** The cached notes answer of a room, if any. */
export function cachedNotes(client: QueryClient, roomNo: string): Note[] | null {
  const page = client.getQueryData<NotesPage>(notesKey(roomNo));
  return page?.data?.notes?.[roomNo] ?? null;
}

/** The room whose morning or evening visit has this id, in any cached rooms answer; null when no answer holds it. */
export function roomOfVisit(client: QueryClient, visitId: number): string | null {
  for (const [, page] of client.getQueriesData<RoomsPage>({ queryKey: ROOMS_ROOT })) {
    if (!isRoomsPage(page)) continue;
    for (const room of page.data.rooms) {
      if (room.visits.morning?.id === visitId || room.visits.evening?.id === visitId) return room.room_no;
    }
  }
  return null;
}

/** Marks every rooms answer stale and reads the ones on screen again. */
export function invalidateRooms(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: ROOMS_ROOT, refetchType: 'active' });
}
