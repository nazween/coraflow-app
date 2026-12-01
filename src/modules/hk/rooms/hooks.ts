/**
 * The hooks of My rooms: the rooms with the writes on their way laid over them (`useRooms`), the notes of an open card
 * (`useRoomNotes`) and every action of a card (`useRoomActions`).
 *
 * The cache holds what the server said; `useRooms` lays the writes that have not been answered over it (`overlay.ts`), so a tap shows at
 * once, also without signal, and a refused write simply drops out and the room is as the server has it.
 *
 * `useRoomActions` is the one place a card writes. Every write goes through `sendLiveFirst` (live.ts): posted at once when the phone is
 * online and nothing is waiting, kept on the phone (the outbox) otherwise. Counters, the Beddings changed box and the Refused chip are
 * held as a draft on the card and sent as ONE autosave of the whole sheet 700 ms after the last change; Done sends the whole sheet as
 * `visit.save`.
 *
 * A card is one instance per room and shows both services of the room, one at a time (Morning, Evening). The draft and the autosave
 * that waits for it therefore belong to the SERVICE they were made for: switching services inside the 700 ms must not send a morning
 * change to the evening visit, show a morning draft on the evening card, or drop it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useDebouncedCallback, useLiveQuery } from '@/features/opskit';
import { toast } from '@/ui';

import {
  EMPTY_SHEET,
  KIND_AUTOSAVE,
  KIND_IN,
  KIND_NOTE,
  KIND_OUT,
  KIND_PATH,
  KIND_SAVE,
  addressOf,
  dayOf,
  fetchNotes,
  fetchRooms,
  inBody,
  noteBody,
  sheetBody,
  sheetOf,
  type AttendantKind,
  type Sheet,
} from '../api';
import { notesKey, roomsKey } from '../keys';
import { applyAnswer, refuse, useBindHkClient } from '../outbox';
import { sendLiveFirst, type LiveResult, type Prepared } from '../live';
import { noteFieldMessage } from '../rejections';
import { parseVisitAnswer, type Catalog, type FlagKey, type Note, type Room, type Service, type Slot, type Visit } from '../schemas';
import { beginInflight, endInflight, handOverInflight, usePendingWrites } from './pending';
import { applyActions } from './overlay';
import { isNoService } from './status';

/** The wait after the last change of a card before its sheet is sent. */
export const AUTOSAVE_DELAY_MS = 700;

/** How often the notes of an open card are read again: notes written on the TV board cannot notify. */
export const NOTES_REFRESH_MS = 60_000;

/** The counters of a sheet go up to this. */
export const MAX_COUNT = 99;

export const NOT_KEPT_MESSAGE = "We couldn't save that on this phone. Try again.";

// ---------------------------------------------------------------------------------------------------------
// The rooms
// ---------------------------------------------------------------------------------------------------------

export function useRooms(remind: Slot | null) {
  useBindHkClient();
  const query = useLiveQuery(roomsKey(remind), ({ signal }) => fetchRooms(remind, signal));
  const { actions } = usePendingWrites();
  const server = query.data?.data ?? null;
  const data = useMemo(() => (server ? applyActions(server, actions) : null), [server, actions]);
  const { refetch } = query;
  useServiceBoundaryRefresh(
    server?.service ?? null,
    useCallback(() => refetch({ cancelRefetch: false }), [refetch]),
  );
  return { query, server, data };
}

// ---------------------------------------------------------------------------------------------------------
// The service window moves on while the screen stays open
// ---------------------------------------------------------------------------------------------------------

/**
 * The timer that reads the rooms again when the service window moves on. A phone, a test or a person may leave My rooms open across the
 * 16:00 opening of the evening, the morning lock or the end of the service day: the server's answer says "Evening service opens at
 * 16:00" and the buttons stay off until something reads the rooms again. The website asks every 30 seconds; the app does not poll, it
 * waits for the one moment the answer is known to change (its own `lock_time`, `evening_opens_at`, `service_day_end_time` and the
 * midnight that starts the next service day). The server still decides what may be worked: the phone only chooses WHEN to ask.
 *
 * `now` is a field so that a test can set the clock. `graceMs` lets the server's own clock pass the boundary first, and the second read
 * `retryMs` later catches a phone whose clock runs a little ahead (it is cancelled when the first read already moved the window on).
 */
export const serviceTiming = { now: (): number => Date.now(), graceMs: 3_000, retryMs: 30_000, retrySpanMs: 600_000 };

/** The longest wait of one timer: a day and two hours (the next boundary is never further away than the next midnight). */
const MAX_BOUNDARY_WAIT_MS = 26 * 3_600_000;

const MS_PER_DAY = 86_400_000;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;
const YYYY_MM_DD = /^\d{4}-\d{2}-\d{2}$/;

/** A time on a service day, at the resort (UTC+5, no daylight saving), as epoch milliseconds; null when either part is not readable. */
function atResort(date: string, time: string): number | null {
  if (!YYYY_MM_DD.test(date) || !HH_MM.test(time)) return null;
  const ms = Date.parse(`${date}T${time}:00+05:00`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * The next moment after `now` (epoch milliseconds) at which the service window of an answer is known to change, or null when none is
 * left on its service day. Only changes that have not happened yet are counted: an evening that is already open does not open again.
 */
export function nextServiceBoundary(service: Service, now: number): number | null {
  const candidates: (number | null)[] = [];
  if (!service.service_day_ended) {
    if (!service.evening_open && service.evening_opens_at) candidates.push(atResort(service.date, service.evening_opens_at));
    if (!service.morning_locked && service.lock_time) candidates.push(atResort(service.date, service.lock_time));
    if (service.service_day_end_time) candidates.push(atResort(service.date, service.service_day_end_time));
  }
  // Midnight starts the next service day: the morning of the new day opens and everything of this one is closed.
  const start = atResort(service.date, '00:00');
  if (start !== null) candidates.push(start + MS_PER_DAY);

  const future = candidates.filter((at): at is number => at !== null && at > now);
  return future.length === 0 ? null : Math.min(...future);
}

/**
 * Calls `refetch` just after the next boundary of the service window (`nextServiceBoundary`), then again every `retryMs` for up to
 * `retrySpanMs` (ten minutes) while the answer still shows the same window: a phone whose clock runs ahead of the server's reads before
 * the server has moved on, and the later reads catch up with it. A new answer with another window clears these timers and sets new
 * ones for its own next boundary, so normally only the first read is made.
 */
export function useServiceBoundaryRefresh(service: Service | null, refetch: () => unknown): void {
  const latest = useRef(refetch);
  useEffect(() => {
    latest.current = refetch;
  });
  const windowKey = service
    ? [service.date, service.lock_time, service.evening_opens_at, service.service_day_end_time, service.service_day_ended, service.morning_locked, service.evening_open].join('|')
    : null;

  useEffect(() => {
    if (!service) return undefined;
    const now = serviceTiming.now();
    const at = nextServiceBoundary(service, now);
    if (at === null) return undefined;
    const wait = Math.min(at - now, MAX_BOUNDARY_WAIT_MS) + serviceTiming.graceMs;
    const read = () => void latest.current();
    const retries = serviceTiming.retryMs > 0 ? Math.floor(serviceTiming.retrySpanMs / serviceTiming.retryMs) : 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (let k = 0; k <= retries; k += 1) timers.push(setTimeout(read, wait + k * serviceTiming.retryMs));
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
    // The window stands for the answer: the timers are set again only when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowKey]);
}

/** The notes of a room: the server's thread (the newest of the rooms answer and the notes answer), then the ones waiting to be sent. */
export function useRoomNotes(room: Room, roomsUpdatedAt: number): { notes: Note[]; refreshing: boolean } {
  // Mounted only while the card is open, so the minute timer runs only then.
  const query = useLiveQuery(notesKey(room.room_no), ({ signal }) => fetchNotes(undefined, signal), { feedInterval: NOTES_REFRESH_MS });
  const fromNotes = query.data?.data.notes[room.room_no];
  const newerNotes = fromNotes !== undefined && query.dataUpdatedAt >= roomsUpdatedAt;
  const notes = useMemo(() => {
    const waiting = room.notes.filter((note) => note.pending === true);
    const server = newerNotes && fromNotes ? fromNotes : room.notes.filter((note) => note.pending !== true);
    return [...server, ...waiting];
  }, [room.notes, fromNotes, newerNotes]);
  return { notes, refreshing: query.isFetching };
}

// ---------------------------------------------------------------------------------------------------------
// The actions of one card
// ---------------------------------------------------------------------------------------------------------

export interface RoomActionsInput {
  room: Room;
  slot: Slot;
  service: Service;
  catalog: Catalog;
  noteDate: string | null;
}

export type NoteResult = { ok: true } | { ok: false; message: string };

export interface RoomActions {
  /** What the card shows as its sheet: the draft (changes not sent yet) over the visit's own. */
  sheet: Sheet;
  roomIn(): void;
  roomOut(): void;
  /** Done: saves the whole sheet and locks the visit. */
  done(): void;
  /** Picks an outcome chip, or clears the Refused chip (`null`). Do not disturb, Double lock and Service refused finish the visit at once. */
  chooseOutcome(key: FlagKey | null): void;
  /**
   * True from the tap on an outcome chip of a room with no visit until its sheet is on its way: the visit is being opened first. The
   * sheet already shows the picked outcome; the card keeps its chips, counters and Done read only meanwhile, so nothing is sent twice.
   */
  picking: boolean;
  setCounter(key: string, value: number): void;
  setBeddings(value: boolean): void;
  addNote(text: string): Promise<NoteResult>;
}

/** A sheet changed on a card and not sent yet. It belongs to the service it was changed for. */
interface Draft {
  slot: Slot;
  sheet: Sheet;
}

/** What the autosave is told when a change is made: the sheet, and the service and the visit it was made for. */
interface AutosaveItem {
  sheet: Sheet;
  slot: Slot;
  visit: Visit | null;
}

export function useRoomActions({ room, slot, service, catalog, noteDate }: RoomActionsInput): RoomActions {
  const client = useQueryClient();
  const visit = room.visits[slot];
  const [draft, setDraft] = useState<Draft | null>(null);
  // The outcome picked on a room with no visit, shown from the tap while the Room in before it is still being answered.
  const [picked, setPicked] = useState<Draft | null>(null);
  const picking = picked?.slot === slot;
  // A draft is only its own service's sheet. A draft of the other service is not what this card shows: that card shows its visit's sheet.
  const sheet: Sheet = picked?.slot === slot ? picked.sheet : draft?.slot === slot ? draft.sheet : sheetOf(visit);

  /**
   * One write of a service of the room: shown at once, then posted or kept, then its answer applied or its refusal recorded. `ofSlot`
   * is the service the write is about, which is not always the one the card shows now (a waiting autosave goes to the service it was
   * made for).
   */
  const submit = useCallback(
    async (
      kind: AttendantKind,
      body: Record<string, unknown>,
      ofSlot: Slot,
      options: { record?: boolean; onPrepared?: (prepared: Prepared) => void } = {},
    ): Promise<LiveResult> => {
      // What the write really carries (with its three offline fields): the answer is applied against it.
      const carried: { body: Record<string, unknown> } = { body };
      const result = await sendLiveFirst(
        { kind, path: KIND_PATH[kind], body, subject: { room_no: room.room_no, slot: ofSlot } },
        {
          onBegin(p: Prepared) {
            carried.body = p.body;
            options.onPrepared?.(p);
            beginInflight({ id: p.clientUid, kind, body: p.body });
          },
        },
      );
      const sent = carried.body;
      switch (result.status) {
        case 'sent':
          // The server's own visit goes into the cache first, so the change never flickers out between the two.
          applyAnswer(client, kind, sent, result.data);
          endInflight(result.clientUid);
          break;
        case 'queued':
          handOverInflight(result.clientUid, result.entryId);
          break;
        case 'rejected':
          endInflight(result.clientUid);
          // A refused note is the note sheet's to explain (under its field); every other refusal is recorded and the card is read again.
          if (options.record !== false) refuse(client, kind, result.error, { room_no: room.room_no, text: null });
          break;
        default:
          endInflight(result.clientUid);
          toast({ message: NOT_KEPT_MESSAGE, tone: 'danger' });
          break;
      }
      return result;
    },
    [client, room.room_no],
  );

  // Only the fallback day of an address: a visit the phone opened itself carries the day of its Room in tap (see `addressOf`).
  const date = service.date;
  const addressFor = (v: Visit | null, ofSlot: Slot = slot, day: string = date) => addressOf(v, room.room_no, ofSlot, day);

  const sendSheet = (kind: typeof KIND_AUTOSAVE | typeof KIND_SAVE, next: Sheet, v: Visit | null, ofSlot: Slot = slot, day?: string) =>
    submit(kind, { ...addressFor(v, ofSlot, day), ...sheetBody(next, catalog) }, ofSlot);

  // A second tap on Room in, Room out or Done while the first is still being sent is ignored: the portal would answer it with a refusal
  // ("already open", "cannot edit") for a change that went through.
  const busy = useRef(new Set<string>());
  const once = (name: string, run: () => Promise<unknown>) => {
    if (busy.current.has(name)) return;
    busy.current.add(name);
    void run().finally(() => busy.current.delete(name));
  };

  /** What the debouncer holds right now: the change it is waiting to send. */
  const held = useRef<AutosaveItem | null>(null);

  const autosave = useDebouncedCallback(
    (item: AutosaveItem) => {
      // Sent to the service and the visit it was made for, whatever the card shows now.
      held.current = null;
      void sendSheet(KIND_AUTOSAVE, item.sheet, item.visit, item.slot);
      setDraft((current) => (current?.slot === item.slot ? null : current));
    },
    AUTOSAVE_DELAY_MS,
    { flushOnUnmount: true },
  );

  /** Forgets the change that waits for its 700 ms: Done and an outcome chip send the whole sheet themselves. */
  const dropWaiting = () => {
    autosave.cancel();
    held.current = null;
  };

  /**
   * A change of the other service may still wait for its 700 ms. It is about another visit, so nothing this card does now may
   * replace it or drop it: it goes out at once, to the service and the visit it was made for.
   */
  const sendOtherService = () => {
    if (held.current && held.current.slot !== slot) autosave.flush();
  };

  const change = (next: Sheet) => {
    sendOtherService();
    const item: AutosaveItem = { sheet: next, slot, visit };
    held.current = item;
    setDraft({ slot, sheet: next });
    autosave(item);
  };

  /** Forgets this service's draft, and only it. */
  const dropDraft = () => setDraft((current) => (current?.slot === slot ? null : current));

  /**
   * Opens the visit of a room that has none. Answers the visit to address the next write to (null while the "in" is kept on the phone)
   * and the day of the "in" tap, which names it until then; or null when it could not be opened.
   */
  const openVisit = async (ofSlot: Slot): Promise<{ visit: Visit | null; day: string } | null> => {
    let day = date;
    const result = await submit(KIND_IN, inBody(room.room_no, ofSlot), ofSlot, {
      onPrepared(p) {
        day = dayOf(p.clientAt) ?? day;
      },
    });
    if (result.status === 'rejected' || result.status === 'failed') return null;
    return { visit: result.status === 'sent' ? parseVisitAnswer(result.data).visit : null, day };
  };

  return {
    sheet,
    picking,

    roomIn() {
      once('in', () => submit(KIND_IN, inBody(room.room_no, slot), slot));
    },

    roomOut() {
      once('out', () => submit(KIND_OUT, addressFor(visit), slot));
    },

    done() {
      // The save carries the whole sheet of this service, so an autosave of it that was still waiting for its 700 ms is of no use.
      sendOtherService();
      dropWaiting();
      once('done', () => sendSheet(KIND_SAVE, sheet, visit, slot));
      dropDraft();
    },

    chooseOutcome(key) {
      sendOtherService();
      dropWaiting();
      // The draft goes now, before the write goes out. The counters are open again as soon as the write is on its way: a counter tapped
      // then is a new draft, and must not be wiped when the answer of this write comes.
      dropDraft();
      const flags = { dnd: false, refused: false, double_lock: false, refused_items: false };
      const zeroed: Sheet = { ...EMPTY_SHEET, counters: {} };
      if (key === null) {
        // Refused (the one outcome that leaves the visit open) is picked again: back to a plain sheet.
        void sendSheet(KIND_AUTOSAVE, { ...sheet, refused_items: false }, visit, slot);
        return;
      }
      const next: Sheet = { ...zeroed, ...flags, [key]: true };
      // Do not disturb, Double lock and Service refused finish the visit like Done does; Refused starts the counters at 0 and leaves
      // the sheet open for what the guest asked for.
      const kind = isNoService(key) ? KIND_SAVE : KIND_AUTOSAVE;
      if (visit) {
        // Laid over the card the moment it is called (the write is in flight at once), so the chips show it and lock straight away.
        void sendSheet(kind, next, visit, slot);
        return;
      }
      // A room still To do: the visit is opened first, and the sheet follows the answer of that Room in. The picked outcome shows from
      // the tap, and a second tap in the meantime is ignored: the portal would refuse a second sheet for the visit the first one locked.
      const ofSlot = slot;
      once('outcome', async () => {
        setPicked({ slot: ofSlot, sheet: next });
        try {
          const opened = await openVisit(ofSlot);
          if (!opened) return;
          await sendSheet(kind, next, opened.visit, ofSlot, opened.day);
        } finally {
          setPicked((current) => (current?.slot === ofSlot ? null : current));
        }
      });
    },

    setCounter(key, value) {
      const count = Math.min(MAX_COUNT, Math.max(0, Math.floor(value)));
      change({ ...sheet, counters: { ...sheet.counters, [key]: count } });
    },

    setBeddings(value) {
      change({ ...sheet, beddings_change: value });
    },

    async addNote(text) {
      const result = await submit(KIND_NOTE, noteBody(room.room_no, text, noteDate), slot, { record: false });
      switch (result.status) {
        case 'sent':
        case 'queued':
          return { ok: true };
        case 'rejected':
          return { ok: false, message: noteFieldMessage(result.error) };
        default:
          return { ok: false, message: NOT_KEPT_MESSAGE };
      }
    },
  };
}
