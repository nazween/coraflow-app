/**
 * Lays the writes that have not reached the server yet over what the server said, so the screen shows every tap at once.
 *
 * The cache holds the server's answer. The writes that are on their way are (a) the entries waiting in the outbox (they survive a
 * restart of the app, so a room still shows what the attendant did when the app is opened again without signal) and (b) the writes
 * in flight at this moment (`pending.ts`). Both are a list of `{kind, body}` in the order they were tapped, and this file replays
 * them over the answer:
 *
 *   visit.in        a room with no visit gets an open one, with the tap time as its entry time
 *   visit.out       the tap time becomes the exit time
 *   visit.autosave  the sheet's flags and counters; Do not disturb, Double lock and Service refused finish the visit at once
 *   visit.save      the same, and the visit is locked (Done), with the tap time as the exit when there was none
 *   note.add        a note "waiting to be sent" at the end of the room's thread
 *
 * A write the server refused is no longer waiting, so it drops out of the list and the room is back as the server has it: that is the
 * whole rollback. The functions are pure; nothing here reads a clock or the network.
 */
import { formatTime } from '@/lib/format';

import { KIND_AUTOSAVE, KIND_IN, KIND_NOTE, KIND_OUT, KIND_SAVE, dayOf } from '../api';
import { SLOTS, outcomeOf, type Note, type Room, type RoomsData, type Slot, type Visit } from '../schemas';

/** A write on its way: the outbox entry's kind and body, or the same of a live write in flight. */
export interface PendingAction {
  /** The entry id, or the `client_uid` of a live write. */
  id: string;
  kind: string;
  body: Record<string, unknown>;
}

/** The body keys that are not counters. Every other number in a sheet body is the count of a towel or item. */
const NOT_COUNTERS: ReadonlySet<string> = new Set(['visit_id', 'room_no', 'slot', 'date', 'client_uid', 'client_at', 'queued', 'out_at', 'at', 'note_date']);

const isSlot = (value: unknown): value is Slot => value === 'morning' || value === 'evening';

function str(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The visit an action names: by `visit_id` (found in the rooms), or by `room_no` and `slot`. */
function locate(rooms: readonly Room[], body: Record<string, unknown>): { index: number; slot: Slot } | null {
  if (typeof body.visit_id === 'number') {
    for (let index = 0; index < rooms.length; index += 1) {
      for (const slot of SLOTS) {
        if (rooms[index].visits[slot]?.id === body.visit_id) return { index, slot };
      }
    }
    return null;
  }
  const roomNo = body.room_no === undefined || body.room_no === null ? null : String(body.room_no);
  if (roomNo === null || !isSlot(body.slot)) return null;
  const index = rooms.findIndex((room) => room.room_no === roomNo);
  return index < 0 ? null : { index, slot: body.slot };
}

/** A visit that exists on this phone only: its "in" has not been answered yet, so it has no id. */
export function optimisticVisit(input: { roomNo: string; slot: Slot; date: string; at: string | null }): Visit {
  return {
    id: null,
    room_no: input.roomNo,
    state: 'draft',
    service_slot: input.slot,
    visit_date: input.date,
    in_at: input.at,
    out_at: null,
    in_time: input.at ? formatTime(input.at) : '',
    out_time: '',
    status: null,
    pax: null,
    comment: null,
    dnd: false,
    refused: false,
    double_lock: false,
    refused_items: false,
    beddings_change: false,
    counters: {},
    auto_closed: false,
    auto_closed_at: null,
    auto_closed_label: null,
    outcome: 'in_progress',
    label: 'In progress',
    sent_late: false,
    sent_late_label: null,
    attendant: null,
    mine: true,
    can_edit: true,
  };
}

function boolOf(body: Record<string, unknown>, key: string): boolean {
  return body[key] === true;
}

function countersOf(body: Record<string, unknown>): Record<string, number> {
  const counters: Record<string, number> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!NOT_COUNTERS.has(key) && typeof value === 'number' && Number.isFinite(value)) counters[key] = Math.max(0, Math.floor(value));
  }
  return counters;
}

function stamp(at: string | null): { iso: string | null; time: string } {
  return { iso: at, time: at ? formatTime(at) : '' };
}

/** The visit after a sheet (autosave or Done) is applied to it, the way the server's `saveVisit` works it out. */
function withSheet(visit: Visit, body: Record<string, unknown>, complete: boolean, at: string | null): Visit {
  const flags = {
    dnd: boolOf(body, 'dnd'),
    refused: boolOf(body, 'refused'),
    double_lock: boolOf(body, 'double_lock'),
    refused_items: boolOf(body, 'refused_items'),
  };
  // One outcome at a time: Service refused, Double lock, DND, Refused (the server keeps the first of them).
  if (flags.refused) Object.assign(flags, { dnd: false, double_lock: false, refused_items: false });
  else if (flags.double_lock) Object.assign(flags, { dnd: false, refused_items: false });
  else if (flags.dnd) Object.assign(flags, { refused_items: false });

  const noService = flags.dnd || flags.refused || flags.double_lock;
  const becameRefusedItems = flags.refused_items && !visit.refused_items;
  const zero = noService || becameRefusedItems;

  const counters: Record<string, number> = {};
  const sent = countersOf(body);
  for (const key of new Set([...Object.keys(visit.counters), ...Object.keys(sent)])) counters[key] = zero ? 0 : (sent[key] ?? 0);

  const state = complete || noService ? 'completed' : visit.state;
  const exit = stamp(at);
  const out = visit.out_at === null && (state === 'completed' || noService) ? exit : { iso: visit.out_at, time: visit.out_time };
  return {
    ...visit,
    ...flags,
    beddings_change: zero ? false : boolOf(body, 'beddings_change'),
    counters,
    state,
    out_at: out.iso,
    out_time: out.time,
    outcome: outcomeOf(flags, state),
    can_edit: state === 'completed' ? false : visit.can_edit,
  };
}

function pendingNote(action: PendingAction, body: Record<string, unknown>): Note {
  const at = str(body.client_at);
  return {
    id: `pending-${action.id}`,
    source: 'portal',
    authorName: 'You',
    authorRole: 'attendant',
    body: typeof body.body === 'string' ? body.body.trim() : '',
    at,
    time: at ? formatTime(at) : null,
    day: null,
    movedFrom: null,
    stayStart: null,
    edited: false,
    pending: true,
  };
}

/** Replays the writes that are on their way over the server's answer. The answer is returned as it is when there are none. */
export function applyActions(data: RoomsData, actions: readonly PendingAction[]): RoomsData {
  if (actions.length === 0) return data;
  const rooms = data.rooms.slice();
  let changed = false;

  for (const action of actions) {
    const body = action.body;
    const at = str(body.client_at);

    if (action.kind === KIND_NOTE) {
      const roomNo = body.room_no === undefined ? null : String(body.room_no);
      const index = roomNo === null ? -1 : rooms.findIndex((room) => room.room_no === roomNo);
      if (index < 0 || typeof body.body !== 'string' || body.body.trim() === '') continue;
      rooms[index] = { ...rooms[index], notes: [...rooms[index].notes, pendingNote(action, body)] };
      changed = true;
      continue;
    }

    const found = locate(rooms, body);
    if (!found) continue;
    const room = rooms[found.index];
    const visit = room.visits[found.slot];
    let next: Visit | null = visit;

    switch (action.kind) {
      case KIND_IN:
        // Filed under the day of the tap, as the portal files a queued "in": the cached answer may be of an earlier day.
        if (!visit) next = optimisticVisit({ roomNo: room.room_no, slot: found.slot, date: str(body.date) ?? dayOf(at) ?? data.service.date, at });
        break;
      case KIND_OUT:
        if (visit && visit.state === 'draft') {
          const exit = stamp(at);
          next = { ...visit, out_at: exit.iso ?? visit.out_at, out_time: exit.iso ? exit.time : visit.out_time };
        }
        break;
      case KIND_AUTOSAVE:
        if (visit && visit.state === 'draft') next = withSheet(visit, body, false, at);
        break;
      case KIND_SAVE:
        if (visit && visit.state === 'draft') next = withSheet(visit, body, true, at);
        break;
      default:
        break;
    }

    if (next !== visit) {
      rooms[found.index] = { ...room, visits: { ...room.visits, [found.slot]: next } };
      changed = true;
    }
  }

  return changed ? { ...data, rooms } : data;
}
