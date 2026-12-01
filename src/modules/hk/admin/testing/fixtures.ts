/**
 * Made-up answers of the housekeeping admin endpoints (`api-v1/hk-admin.md`), in the shape the portal sends them. For the tests of this
 * module only; the app never imports this file.
 *
 * These are plain builders with no import of the test harness, so an API test that mocks `@/lib/api` itself can use them. Every person is
 * made up: the names start with "Test" and the staff ids are TEST00xx.
 */

export type Raw = Record<string, unknown>;

/** The service day of the stand-in portal. */
export const DAY = '2026-11-24';

/** Made-up people, as `PersonRef` sends them. */
export const PEOPLE = {
  admin: { id: 11, staff_id: 'TEST0011', name: 'Test Admin One', avatar_url: null, department: 'Housekeeping' },
  adminTwo: { id: 12, staff_id: 'TEST0012', name: 'Test Admin Two', avatar_url: null, department: 'Housekeeping' },
  portalAdmin: { id: 31, staff_id: 'TEST0031', name: 'Test Portal Admin', avatar_url: null, department: 'Administration' },
  attendant: { id: 21, staff_id: 'TEST0021', name: 'Test Attendant One', avatar_url: null, department: 'Housekeeping' },
  attendantTwo: { id: 22, staff_id: 'TEST0022', name: 'Test Attendant Two', avatar_url: null, department: 'Housekeeping' },
  minibar: { id: 23, staff_id: 'TEST0023', name: 'Test Minibar One', avatar_url: null, department: 'Housekeeping' },
} as const;

export type Flags = 'dnd' | 'refused' | 'double_lock' | 'refused_items';

/** An ISO 8601 time on the service day, in Maldives time. */
export function at(hhmm: string): string {
  return `${DAY}T${hhmm}:00+05:00`;
}

/** A visit as the admin endpoints send it: `formData()` plus `sort_order`, `can_edit`, `handed_over` and `logged_by`. */
export function visit(input: {
  id: number;
  room_no: string;
  slot?: 'morning' | 'evening';
  state?: 'draft' | 'completed';
  /** "HH:MM" on the service day, or null. */
  in_at?: string | null;
  out_at?: string | null;
  flags?: Partial<Record<Flags, boolean>>;
  counters?: Record<string, number>;
  beddings_change?: boolean;
  pax?: number | null;
  status?: string | null;
  comment?: string | null;
  /** Who logged it; null for "Unknown attendant". */
  attendant?: { id: number; staff_id: string; name: string } | null;
  auto_closed_at?: string | null;
  sent_late?: boolean;
  /** `activity` is only in the editor's copy of the visit. */
  activity?: boolean;
}): Raw {
  const flags = { dnd: false, refused: false, double_lock: false, refused_items: false, ...input.flags };
  const state = input.state ?? 'draft';
  const outcome = flags.refused ? 'refused' : flags.double_lock ? 'double_lock' : flags.dnd ? 'dnd' : flags.refused_items ? 'refused_items' : state === 'completed' ? 'done' : 'in_progress';
  const labels: Record<string, string> = { done: 'Done', in_progress: 'In progress', dnd: 'DND', double_lock: 'Double Lock', refused: 'Service Refused', refused_items: 'Refused' };
  const inAt = input.in_at === undefined ? at('09:00') : input.in_at;
  const outAt = input.out_at ?? null;
  const who = input.attendant === undefined ? PEOPLE.attendant : input.attendant;
  const counters = input.counters ?? {};
  const hhmm = (iso: string | null) => (iso ? iso.slice(11, 16) : '');
  const given: string[] = [
    ...Object.entries(counters)
      .filter(([, qty]) => qty > 0)
      .map(([key, qty]) => `${key.replace(/_/g, ' ')} x${qty}`),
  ];
  if (input.beddings_change) given.push('Beddings changed');

  const raw: Raw = {
    id: input.id,
    room_no: input.room_no,
    state,
    service_slot: input.slot ?? 'morning',
    visit_date: DAY,
    in_at: inAt,
    out_at: outAt,
    status: input.status === undefined ? 'OCC' : input.status,
    ...flags,
    pax: input.pax === undefined ? 2 : input.pax,
    arr_time: null,
    comment: input.comment ?? null,
    auto_closed: input.auto_closed_at != null,
    auto_closed_at: input.auto_closed_at ?? null,
    auto_closed_label: input.auto_closed_at && outcome === 'done' ? `Closed automatically at ${hhmm(input.auto_closed_at)}` : null,
    outcome,
    label: labels[outcome],
    sent_late: input.sent_late ?? false,
    synced_late_at: null,
    sent_late_label: input.sent_late ? 'Sent late (no signal)' : null,
    attendant: who ? who.name : null,
    mine: false,
    can_edit: true,
    sort_order: Number(input.room_no),
    handed_over: given.length > 0 ? given.join(', ') : null,
    logged_by: who,
    form: {
      in_at: hhmm(inAt),
      out_at: hhmm(outAt),
      pax: input.pax === undefined ? 2 : input.pax,
      arr_time: '',
      status: input.status === undefined ? 'OCC' : input.status,
      ...flags,
      comment: input.comment ?? '',
      beddings_change: input.beddings_change ?? false,
      bath_towel: 0,
      hand_towel: 0,
      water_bottle: 0,
      ...counters,
    },
  };
  if (input.activity) {
    raw.activity = {
      note: null,
      closed: outAt ? 'Closed by the attendant' : 'Still open',
      handed_over: { towels: [], items: [], beddings: false },
      duration_label: outAt ? '30 min' : null,
      last_changed_at: inAt,
      last_changed_by: who,
    };
  }
  return raw;
}

/** The morning visit of room 101: the one every editor test opens. */
const ROOM_101_MORNING = { id: 501, room_no: '101', state: 'completed', in_at: at('09:05'), out_at: at('09:40'), counters: { bath_towel: 2 }, beddings_change: true, comment: 'Extra towels by the pool.' } as const;

/** The six visits of the service day: rooms 101 to 104, in the order of the TV board. */
export function visits(): Raw[] {
  return [
    visit(ROOM_101_MORNING),
    visit({ id: 502, room_no: '101', slot: 'evening', in_at: at('18:10') }),
    visit({ id: 503, room_no: '102', state: 'completed', in_at: at('09:20'), out_at: at('10:05'), attendant: PEOPLE.attendantTwo }),
    visit({ id: 504, room_no: '102', slot: 'evening', state: 'completed', in_at: at('18:00'), out_at: at('18:02'), flags: { dnd: true }, attendant: PEOPLE.attendantTwo }),
    visit({ id: 505, room_no: '103', status: 'VAC', pax: 0, in_at: at('10:30') }),
    visit({ id: 506, room_no: '104', status: 'DEP', flags: { refused_items: true }, attendant: PEOPLE.attendantTwo }),
  ];
}

export function summary(overrides: Raw = {}): Raw {
  return { total: 6, completed: 3, in_progress: 2, dnd: 1, double_lock: 0, refused: 0, refused_items: 1, dnd_refused: 2, ...overrides };
}

export function rolloverNotice(overrides: Raw = {}): Raw {
  return { board_date: '2026-11-23', board_label: 'Monday 23 November', reminder_time: '06:00', last_rollover: 'Sunday 22 November 22:41 by Test Admin One', ...overrides };
}

/** GET /housekeeping/admin/dashboard */
export function dashboardJson(overrides: Raw = {}): Raw {
  return { date: DAY, summary: summary(), visits: visits(), rollover_notice: null, ...overrides };
}

/** One note, in the TV box's own key names. */
export function note(id: string, body: string, overrides: Raw = {}): Raw {
  return { id, source: 'portal', authorName: 'Test Attendant One', authorRole: 'attendant', body, at: at('09:12'), time: '09:12', day: null, movedFrom: null, stayStart: null, edited: false, ...overrides };
}

export function roomMinibar(overrides: Raw = {}): Raw {
  return {
    status: null,
    label: null,
    complete: false,
    second: false,
    second_open: false,
    first_total: 0,
    second_total: 0,
    total: 0,
    areas: [{ area: 'main', area_label: 'Main', card: '101', status: null, status_label: null, items: [], first_total: 0, second_open: false, second_items: null, second_total: 0, total: 0, saved_at: null, second_saved_at: null }],
    ...overrides,
  };
}

/** The rooms board: nested per room, as the committed backend sends it. */
export function roomsBoardJson(): { date: string; allocation_error: boolean; note_date: string; summary: Raw; rooms: Raw[]; allocation: Raw[] } {
  const [v101m, v101e, v102m, v102e, v103, v104] = visits();
  return {
    date: DAY,
    allocation_error: false,
    note_date: DAY,
    summary: summary(),
    rooms: [
      {
        room_no: '101',
        sort_order: 101,
        info: { status: 'OCC', label: 'Occupied', arrival: null, arrival_date: '2026-11-22', departure_date: '2026-11-27' },
        census: { room: '101', status: 'OCC', adults: 2, children: 1, guest: 'Test Guest' },
        visits: { morning: v101m, evening: v101e },
        notes: [note('1', 'Late checkout approved.'), note('2', 'Guest prefers no turndown before 19:00.')],
        earlier_comment: null,
        minibar: roomMinibar({
          status: 'refilled',
          label: 'Minibar refilled',
          complete: true,
          first_total: 3,
          total: 3,
          areas: [{ area: 'main', area_label: 'Main', card: '101', status: 'refilled', status_label: 'Refilled', items: [{ label: 'Soda', qty: 3 }], first_total: 3, second_open: true, second_items: null, second_total: 0, total: 3, saved_at: '11:05', second_saved_at: null }],
        }),
      },
      {
        room_no: '102',
        sort_order: 102,
        info: { status: 'ARR', label: 'Arrival', arrival: '14:20', arrival_date: DAY, departure_date: '2026-11-28' },
        census: { room: '102', status: 'ARR', adults: 2, children: 0 },
        visits: { morning: v102m, evening: v102e },
        notes: [],
        earlier_comment: 'Needs extra pillows.',
        minibar: roomMinibar(),
      },
      {
        room_no: '103',
        sort_order: 103,
        info: { status: 'VAC', label: 'Vacant', arrival: null, arrival_date: null, departure_date: null },
        census: null,
        visits: { morning: v103, evening: null },
        notes: [note('3', 'Maintenance fixed the shower.')],
        earlier_comment: null,
        minibar: roomMinibar({ status: 'dnd', label: 'DND', areas: [{ area: 'main', area_label: 'Main', card: '103', status: 'dnd', status_label: 'DND', items: [], first_total: 0, second_open: false, second_items: null, second_total: 0, total: 0, saved_at: '11:40', second_saved_at: null }] }),
      },
      {
        room_no: '104',
        sort_order: 104,
        info: { status: 'DEP', label: 'Departure', arrival: null, arrival_date: null, departure_date: DAY },
        census: { room: '104', status: 'DEP', adults: 0, children: 0 },
        visits: { morning: v104, evening: null },
        notes: [],
        earlier_comment: null,
        minibar: roomMinibar({ status: 'already', label: 'Items already there', areas: [{ area: 'main', area_label: 'Main', card: '104', status: 'already', status_label: 'Items already there', items: [], first_total: 0, second_open: false, second_items: null, second_total: 0, total: 0, saved_at: '10:15', second_saved_at: null }] }),
      },
    ],
    allocation: [
      { name: 'Test Attendant One', staff_id: 'TEST0021', area: 'Block A', supervisor: 'Test Admin One', rooms: ['101', '103'] },
      { name: 'Test Attendant Two', staff_id: 'TEST0022', area: 'Block B', supervisor: 'Test Admin One', rooms: ['102', '104'] },
    ],
  };
}

export function gatewayJson(overrides: Raw = {}): Raw {
  return { state: 'connected', label: 'WhatsApp gateway: connected', note: null, ...overrides };
}

/** The rollover reminder card as `GET attendants` carries it (its `gateway` is only what was cached already). */
export function rolloverCard(overrides: Raw = {}): Raw {
  return {
    enabled: false,
    reminder_time: '06:00',
    recipients: [],
    pickable: [
      { ...PEOPLE.admin, role: 'Housekeeping Admin', has_phone: true },
      { ...PEOPLE.adminTwo, role: 'Housekeeping Admin', has_phone: false },
      { ...PEOPLE.portalAdmin, role: 'Portal Admin', has_phone: true },
    ],
    gateway: null,
    last: null,
    ...overrides,
  };
}

export function logCard(overrides: Raw = {}): Raw {
  return {
    enabled: true,
    times: { morning: { reminder: '16:00', cutoff: '17:00' }, evening: { reminder: '21:00', cutoff: '22:00' } },
    recipients: [PEOPLE.admin],
    pickable: [
      { ...PEOPLE.admin, position: 'Housekeeping manager', has_push: true },
      { ...PEOPLE.adminTwo, position: 'Supervisor', has_push: false },
    ],
    last: { log_morning: null, summary_morning: null, log_evening: null, summary_evening: null },
    ...overrides,
  };
}

/** GET /housekeeping/admin/attendants */
export function attendantsJson(overrides: Raw = {}): Raw {
  return {
    attendants: [
      { ...PEOPLE.admin, role: 'housekeeping_admin', role_label: 'Housekeeping Admin', area: null, supervisor: null, rooms: [] },
      { ...PEOPLE.portalAdmin, role: 'portal_admin', role_label: 'Portal Admin', area: null, supervisor: null, rooms: [] },
      { ...PEOPLE.attendant, role: 'attendant', role_label: 'Attendant', area: 'Block A', supervisor: 'Test Admin One', rooms: ['101', '103'] },
      { ...PEOPLE.attendantTwo, role: 'attendant', role_label: 'Attendant', area: 'Block B', supervisor: 'Test Admin One', rooms: ['102', '104'] },
      { ...PEOPLE.minibar, role: 'minibar_attendant', role_label: 'Minibar attendant', area: null, supervisor: null, rooms: [] },
    ],
    allocation_error: false,
    reminder_card: rolloverCard(),
    log_reminder_card: logCard(),
    ...overrides,
  };
}

/** GET /housekeeping/admin/visits/{id}: the editor of the morning visit of room 101. */
export function editorJson(overrides: Raw = {}): Raw {
  return {
    visit: visit({ ...ROOM_101_MORNING, activity: true }),
    form: { status: 'OCC', pax: 2, arr_time: '', in_at: '09:05', out_at: '09:40', dnd: false, refused: false, double_lock: false, refused_items: false, comment: 'Extra towels by the pool.' },
    minibar: { entries: [], notes: [], events: [] },
    recent: [],
    slots: {
      morning: { id: 501, service_slot: 'morning', outcome: 'done', label: 'Done', attendant: 'Test Attendant One', in_at: at('09:05'), handed_over: 'Bath towel x2, Beddings changed' },
      evening: { id: 502, service_slot: 'evening', outcome: 'in_progress', label: 'In progress', attendant: 'Test Attendant One', in_at: at('18:10'), handed_over: null },
    },
    reset_targets: [
      { id: 501, slot: 'morning', label: 'Morning', outcome_label: 'Done', current: false },
      { id: 502, slot: 'evening', label: 'Evening', outcome_label: 'In progress', current: true },
    ],
    reset_selected: 501,
    reset_note: null,
    ...overrides,
  };
}

export const ROOM_STATE_LABELS = { logged: 'Logged', open: 'In progress', never: 'Never logged', auto: 'Closed automatically' } as const;

/** GET /housekeeping/admin/log-status: eight rooms over four attendants, the one with the most rooms not logged first. */
export function logStatusJson(overrides: Raw = {}): Raw {
  return {
    date: DAY,
    slot: 'morning',
    cutoff: '17:00',
    is_final: false,
    status: {
      counts: { logged: 4, open: 2, never: 1, auto: 1, total: 8 },
      attendants: [
        { id: null, staff_id: null, name: 'Test Board Attendant', rooms: [{ room_no: '105', state: 'never', visit_id: null }, { room_no: '106', state: 'auto', visit_id: 516 }], logged: 0, total: 2 },
        { id: 22, staff_id: 'TEST0022', name: 'Test Attendant Two', rooms: [{ room_no: '104', state: 'open', visit_id: 506 }, { room_no: '102', state: 'logged', visit_id: 503 }], logged: 1, total: 2 },
        { id: 21, staff_id: 'TEST0021', name: 'Test Attendant One', rooms: [{ room_no: '103', state: 'open', visit_id: 505 }, { room_no: '101', state: 'logged', visit_id: 501 }], logged: 1, total: 2 },
        { id: 24, staff_id: 'TEST0024', name: 'Test Attendant Four', rooms: [{ room_no: '107', state: 'logged', visit_id: 517 }, { room_no: '108', state: 'logged', visit_id: 518 }], logged: 2, total: 2 },
      ],
    },
    ...overrides,
  };
}

export const COMMAND_URL = 'http://hk-command.test/reports';

/** GET /housekeeping/admin/reports */
export function housekeepingReportJson(overrides: Raw = {}): Raw {
  return {
    moved: true,
    command_url: COMMAND_URL,
    report: {
      days: [{ date: DAY, done: 12, dnd: 2, double_lock: 1, service_refused: 0, refused: 1, towels: { bath_towel: 20, hand_towel: 8 }, items: { water_bottle: 14 } }],
      days_listed: true,
      totals: { done: 12, dnd: 2, double_lock: 1, service_refused: 0, refused: 1, towels: { bath_towel: 20, hand_towel: 8 }, items: { water_bottle: 14 } },
      attendants: [
        { id: 21, staff_id: 'TEST0021', name: 'Test Attendant One', done: 8 },
        { id: 22, staff_id: 'TEST0022', name: 'Test Attendant Two', done: 4 },
      ],
      labels: { bath_towel: 'Bath towel', hand_towel: 'Hand towel', water_bottle: 'Water bottle' },
    },
    ...overrides,
  };
}

/** GET /housekeeping/admin/minibar/reports. The item maps are keyed by the item key; only `second_list` carries labels. */
export function minibarReportJson(overrides: Raw = {}): Raw {
  return {
    moved: true,
    command_url: COMMAND_URL,
    report: {
      from: DAY,
      to: DAY,
      room: null,
      items: { soda: 9, chips: 4 },
      rooms: [
        { id: '101', label: 'Room 101', items: { soda: 3, chips: 1 }, total: 4, first_total: 3, second_total: 1, second_refills: 1 },
        { id: '102', label: 'Room 102', items: { soda: 6, chips: 3 }, total: 9, first_total: 9, second_total: 0, second_refills: 0 },
      ],
      total: 13,
      first_total: 12,
      second_total: 1,
      second_refills: 1,
      second_list: [{ date: DAY, id: '101', label: 'Room 101', items: { Chips: 1 }, total: 1, by: 'Test Attendant One', at: '21:10' }],
    },
    ...overrides,
  };
}
