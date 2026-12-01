/**
 * A stand-in for the portal's housekeeping attendant endpoints (`api-v1/hk.md`), for the tests of this module. Tests only: the app never
 * imports it.
 *
 * It keeps the rules a test of My rooms can notice: a visit has the server's shape (`formData` plus `can_edit`), a repeated `client_uid`
 * is acknowledged with `duplicate: true` and applies nothing twice, a queued action tapped more than 12 hours ago answers 422
 * `stale_action`, a note with a guest name answers 422 with the sentence in `fields.body`, and a room that is not listed is
 * `403 not_allocated`. A visit that is Done cannot be changed again by its attendant (out, autosave and save answer `403 not_editable`). A test changes `portal` (its rooms, service, visits) before or between renders and reads what was really applied
 * from the fake server's log (`server.applied(...)`).
 */
import { created, forbidden, isFakeReply, ok, validationFailed, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

export const TEST_DATE = '2026-11-24';

type Raw = Record<string, unknown>;

export interface HkPortal {
  service: Raw;
  /** The allocated rooms, in the order the TV box sent. `visits` and `notes` of a room are filled from the stores below. */
  rooms: Raw[];
  catalog: { towels: { key: string; label: string }[]; items: { key: string; label: string }[] };
  /** Visits by "<room>:<slot>" (raw, as the portal sends them). */
  visits: Record<string, Raw>;
  notes: Record<string, Raw[]>;
  noteDate: string;
  allocationError: boolean;
  remind: Raw | null;
  /** The client_uid values the portal has applied, with the visit id they made. */
  appliedUids: Map<string, number | null>;
  nextVisitId: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** An ISO 8601 time in Maldives time (+05:00) for an instant. */
export function mvIso(date: Date): string {
  const shifted = new Date(date.getTime() + 5 * 3_600_000);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}+05:00`;
}

const hhmm = (iso: string | null) => (iso ? iso.slice(11, 16) : '');

export function service(overrides: Raw = {}): Raw {
  return {
    slot: 'morning',
    date: TEST_DATE,
    lock_time: '17:00',
    evening_opens_at: '16:00',
    service_day_end_time: '22:00',
    service_day_ended: false,
    morning_locked: false,
    evening_open: false,
    slots: { morning: { open: true, reason: null }, evening: { open: false, reason: 'Evening service opens at 16:00' } },
    ...overrides,
  };
}

export function room(roomNo: string, overrides: Raw = {}): Raw {
  return {
    room_no: roomNo,
    sort_order: Number(roomNo),
    info: { status: 'OCC', label: 'Occupied', arrival: null, arrival_date: '2026-11-22', departure_date: '2026-11-27' },
    census: { room: roomNo, status: 'OCC', adults: 2, children: 0 },
    ...overrides,
  };
}

/** A visit as the portal sends it. `counters` fill `form` next to the sheet fields. */
export function rawVisit(input: {
  id: number;
  room_no: string;
  slot?: 'morning' | 'evening';
  state?: 'draft' | 'completed';
  in_at?: string | null;
  out_at?: string | null;
  flags?: Partial<Record<'dnd' | 'refused' | 'double_lock' | 'refused_items', boolean>>;
  counters?: Record<string, number>;
  beddings_change?: boolean;
  mine?: boolean;
  comment?: string | null;
  sent_late?: boolean;
  auto_closed_at?: string | null;
}): Raw {
  const flags = { dnd: false, refused: false, double_lock: false, refused_items: false, ...input.flags };
  const state = input.state ?? 'draft';
  const outcome = flags.refused ? 'refused' : flags.double_lock ? 'double_lock' : flags.dnd ? 'dnd' : flags.refused_items ? 'refused_items' : state === 'completed' ? 'done' : 'in_progress';
  const inAt = input.in_at === undefined ? `${TEST_DATE}T09:00:00+05:00` : input.in_at;
  const mine = input.mine ?? true;
  return {
    id: input.id,
    room_no: input.room_no,
    state,
    service_slot: input.slot ?? 'morning',
    visit_date: TEST_DATE,
    in_at: inAt,
    out_at: input.out_at ?? null,
    status: 'OCC',
    ...flags,
    pax: 2,
    arr_time: null,
    comment: input.comment ?? null,
    auto_closed: input.auto_closed_at != null,
    auto_closed_at: input.auto_closed_at ?? null,
    auto_closed_label: input.auto_closed_at && outcome === 'done' ? `Closed automatically at ${hhmm(input.auto_closed_at)}` : null,
    outcome,
    label: outcome,
    sent_late: input.sent_late ?? false,
    synced_late_at: null,
    sent_late_label: input.sent_late ? 'Sent late (no signal)' : null,
    attendant: 'Test Attendant',
    mine,
    can_edit: mine && state === 'draft',
    form: {
      in_at: hhmm(inAt),
      out_at: hhmm(input.out_at ?? null),
      pax: 2,
      arr_time: '',
      status: 'OCC',
      ...flags,
      comment: input.comment ?? '',
      beddings_change: input.beddings_change ?? false,
      bath_towel: 0,
      hand_towel: 0,
      water_bottle: 0,
      ...input.counters,
    },
  };
}

export function rawNote(id: string, body: string, overrides: Raw = {}): Raw {
  return {
    id,
    source: 'portal',
    authorName: 'Test Attendant',
    authorRole: 'attendant',
    body,
    at: `${TEST_DATE}T08:30:00+05:00`,
    time: '08:30',
    day: null,
    movedFrom: null,
    stayStart: null,
    edited: false,
    ...overrides,
  };
}

export function createPortal(overrides: Partial<HkPortal> = {}): HkPortal {
  return {
    service: service(),
    rooms: [room('101'), room('102'), room('103')],
    catalog: {
      towels: [
        { key: 'bath_towel', label: 'Bath towel' },
        { key: 'hand_towel', label: 'Hand towel' },
      ],
      items: [{ key: 'water_bottle', label: 'Water bottle' }],
    },
    visits: {},
    notes: {},
    noteDate: TEST_DATE,
    allocationError: false,
    remind: null,
    appliedUids: new Map(),
    nextVisitId: 500,
    ...overrides,
  };
}

function roomsBody(portal: HkPortal): Raw {
  return {
    date: (portal.service as { date: string }).date,
    service: portal.service,
    allocation_error: portal.allocationError,
    rooms: portal.allocationError
      ? []
      : portal.rooms.map((r) => {
          const no = r.room_no as string;
          return { ...r, visits: { morning: portal.visits[`${no}:morning`] ?? null, evening: portal.visits[`${no}:evening`] ?? null }, notes: portal.notes[no] ?? [] };
        }),
    note_date: portal.noteDate,
    catalog: portal.catalog,
    remind: portal.remind,
  };
}

const GUEST_NAME = /\b(Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z]/;
export const GUEST_NAME_SENTENCE = 'Notes must not contain guest names. Describe the request instead.';
export const STALE_SENTENCE = 'This change was made more than 12 hours ago and was not saved.';

const refuse = (message: string, reason?: string, fields: Record<string, string[]> = {}) => validationFailed(fields, message, reason);

export const NOT_EDITABLE_SENTENCE = 'You cannot edit this visit.';

/** The portal's `HousekeepingPermissions::canEditVisit`: an attendant changes only a visit that is still a draft. */
const notEditable = (visit: Raw) => (visit.state === 'draft' ? null : forbidden(NOT_EDITABLE_SENTENCE, 'not_editable'));

function isStale(body: Raw): boolean {
  if (body.queued !== true || typeof body.client_at !== 'string') return false;
  return Date.now() - new Date(body.client_at).getTime() > 12 * 3_600_000;
}

/** Registers the attendant routes on a fake server and answers the portal the tests can change. */
export function installHkRoutes(server: FakeServer, overrides: Partial<HkPortal> = {}): HkPortal {
  const portal = createPortal(overrides);
  const isListed = (roomNo: unknown) => portal.rooms.some((r) => r.room_no === roomNo);
  const stamp = (body: Raw) => (body.queued === true && typeof body.client_at === 'string' ? mvIso(new Date(body.client_at)) : mvIso(new Date()));

  server.get('/housekeeping/rooms', () => ok(roomsBody(portal)));
  server.get('/housekeeping/visits', () => ok({ date: TEST_DATE, service: portal.service, rooms: portal.rooms.map((r) => r.room_no), catalog: portal.catalog, visits: portal.visits }));
  server.get('/housekeeping/notes', () => {
    const notes: Record<string, Raw[]> = {};
    for (const r of portal.rooms) notes[r.room_no as string] = portal.notes[r.room_no as string] ?? [];
    return ok({ date: portal.noteDate, notes });
  });

  const visitKey = (body: Raw): string | null => {
    if (typeof body.visit_id === 'number') {
      return Object.keys(portal.visits).find((key) => portal.visits[key].id === body.visit_id) ?? null;
    }
    return `${String(body.room_no)}:${String(body.slot)}`;
  };

  /** Runs one attendant action once: the portal's `client_uid` rule, the stale rule and the allocation rule. */
  const action = (req: FakeRequest, apply: (body: Raw, key: string | null) => Raw | FakeReply) => {
    const body = (req.body ?? {}) as Raw;
    const uid = typeof body.client_uid === 'string' ? body.client_uid : null;
    const key = visitKey(body);
    if (uid && portal.appliedUids.has(uid)) {
      const visit = key ? (portal.visits[key] ?? null) : null;
      return ok({ visit, duplicate: true });
    }
    if (isStale(body)) {
      return refuse(STALE_SENTENCE, 'stale_action');
    }
    const roomNo = key ? key.split(':')[0] : null;
    if (roomNo && !isListed(roomNo)) return forbidden('This room is not assigned to you.', 'not_allocated');
    const result = apply(body, key);
    if (isFakeReply(result)) return result;
    if (uid) portal.appliedUids.set(uid, (result as { visit?: { id?: number } }).visit?.id ?? null);
    return ok(result);
  };

  const update = (key: string, patch: (visit: Raw) => Raw) => {
    const next = patch(portal.visits[key]);
    portal.visits[key] = next;
    return next;
  };

  server.post(
    '/housekeeping/visits/in',
    (req) =>
      action(req, (body) => {
        const key = `${String(body.room_no)}:${String(body.slot)}`;
        if (portal.visits[key]) return refuse(`A ${String(body.slot)} visit of room ${String(body.room_no)} is already open or completed for today.`);
        portal.nextVisitId += 1;
        const visit = rawVisit({ id: portal.nextVisitId, room_no: String(body.room_no), slot: body.slot as 'morning' | 'evening', in_at: stamp(body) });
        portal.visits[key] = visit;
        return { visit, reopened: false };
      }),
    { idempotency: 'required' },
  );

  const sheetOf = (body: Raw, visit: Raw) => {
    const form = visit.form as Raw;
    const counters: Record<string, number> = {};
    for (const entry of [...portal.catalog.towels, ...portal.catalog.items]) counters[entry.key] = Math.max(0, Number(body[entry.key] ?? 0));
    const flags = { dnd: body.dnd === true, refused: body.refused === true, double_lock: body.double_lock === true, refused_items: body.refused_items === true };
    return { form, counters, flags };
  };

  const saveRoute = (complete: boolean) => (req: FakeRequest) =>
    action(req, (body, key) => {
      if (!key || !portal.visits[key]) return refuse(`There is no ${String(body.slot)} visit of room ${String(body.room_no)} to change.`);
      const current = portal.visits[key];
      const locked = notEditable(current);
      if (locked) return locked;
      const { counters, flags } = sheetOf(body, current);
      const noService = flags.dnd || flags.refused || flags.double_lock;
      // As the portal's saveVisit (becameRefusedItems): the sheet that turns Refused on has its counters and Beddings changed zeroed.
      const becameRefusedItems = flags.refused_items && current.refused_items !== true;
      const state = complete || noService ? 'completed' : (current.state as 'draft' | 'completed');
      const outAt = (current.out_at as string | null) ?? (state === 'completed' ? stamp(body) : null);
      const visit = update(key, () =>
        rawVisit({
          id: current.id as number,
          room_no: current.room_no as string,
          slot: current.service_slot as 'morning' | 'evening',
          state,
          in_at: current.in_at as string | null,
          out_at: outAt,
          flags,
          counters: noService || becameRefusedItems ? {} : counters,
          beddings_change: noService || becameRefusedItems ? false : body.beddings_change === true,
          comment: current.comment as string | null,
        }),
      );
      return { visit };
    });

  server.post('/housekeeping/visits/save', saveRoute(true), { idempotency: 'required' });
  server.post('/housekeeping/visits/autosave', saveRoute(false));

  server.post(
    '/housekeeping/visits/out',
    (req) =>
      action(req, (body, key) => {
        if (!key || !portal.visits[key]) return refuse(`There is no ${String(body.slot)} visit of room ${String(body.room_no)} to change.`);
        const current = portal.visits[key];
        const locked = notEditable(current);
        if (locked) return locked;
        const outAt = stamp(body);
        const visit = update(key, () =>
          rawVisit({
            id: current.id as number,
            room_no: current.room_no as string,
            slot: current.service_slot as 'morning' | 'evening',
            state: current.state as 'draft' | 'completed',
            in_at: current.in_at as string | null,
            out_at: outAt,
            flags: { dnd: current.dnd as boolean, refused: current.refused as boolean, double_lock: current.double_lock as boolean, refused_items: current.refused_items as boolean },
            counters: Object.fromEntries(Object.entries(current.form as Raw).filter(([k, v]) => typeof v === 'number' && !['pax'].includes(k))) as Record<string, number>,
            beddings_change: (current.form as Raw).beddings_change === true,
          }),
        );
        return { visit, out_at: outAt };
      }),
    { idempotency: 'required' },
  );

  server.post(
    '/housekeeping/notes',
    (req) => {
      const body = (req.body ?? {}) as Raw;
      const uid = typeof body.client_uid === 'string' ? body.client_uid : null;
      const roomNo = String(body.room_no);
      if (uid && portal.appliedUids.has(uid)) return created({ note: null, notes: portal.notes[roomNo] ?? [], date: portal.noteDate, duplicate: true });
      if (isStale(body)) return refuse(STALE_SENTENCE, 'stale_action');
      if (!isListed(roomNo)) return forbidden('This room is not assigned to you.', 'not_allocated');
      const text = String(body.body ?? '').trim();
      if (text === '') return refuse('Write a note before adding it.', undefined, { body: ['Write a note before adding it.'] });
      if (GUEST_NAME.test(text)) return refuse(GUEST_NAME_SENTENCE, undefined, { body: [GUEST_NAME_SENTENCE] });
      const note = rawNote(`portal-${(portal.notes[roomNo]?.length ?? 0) + 1}`, text, { time: hhmm(stamp(body)) });
      portal.notes[roomNo] = [...(portal.notes[roomNo] ?? []), note];
      if (uid) portal.appliedUids.set(uid, null);
      return created({ note, notes: portal.notes[roomNo], date: portal.noteDate });
    },
    { idempotency: 'required' },
  );

  return portal;
}
