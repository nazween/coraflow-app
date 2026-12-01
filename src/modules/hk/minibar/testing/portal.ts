/**
 * A stand-in for the portal's Minibar endpoints (`api-v1/hk-minibar.md`), for the tests of this folder. Tests only: the app never
 * imports it.
 *
 * It keeps the rules a test of the Minibar screens can notice, which are the website's own (`HousekeepingMinibarService`): a saved
 * card is locked until an admin clears it (409 `locked`, with the stored entry in `details`), a save that carries an old version is
 * refused (409 `version_changed`), a refill names every item and has at least one above 0, quantities are whole numbers from 0 to 20,
 * the second refill exists only where an admin opened it, and the auto-save keeps quantities only while their sheet is open. Whoever
 * sent a request is its "by": the harness's made-up fixture people, never a real person.
 *
 * A test changes `portal` (its cards, saved rows, progress) before or between renders, and reads what really ran from the fake
 * server's log (`server.applied(...)`).
 */
import { apiError, ok, type FakeReply, type FakeRequest, type FakeServer } from '@/testing';

export const TEST_DATE = '2026-11-25';

/** The largest quantity of one item. */
export const MAX_QUANTITY = 20;

/** The most a note holds. */
export const NOTES_MAX = 1000;

export const OUTCOMES = ['refill', 'already', 'dnd', 'doublelock', 'refused'] as const;
export type RawOutcome = (typeof OUTCOMES)[number] | 'open';

const OUTCOME_LABELS: Record<RawOutcome, string> = {
  open: 'Ready',
  refill: 'Refilled',
  already: 'Items already there',
  dnd: 'DND',
  doublelock: 'Double Lock',
  refused: 'Refused',
};

export const ITEMS: readonly { key: string; label: string }[] = [
  { key: 'coca_cola', label: 'Coca Cola' },
  { key: 'sprite', label: 'Sprite' },
  { key: 'bitter_lemon', label: 'Bitter Lemon' },
  { key: 'juice_bottle', label: 'Juice Bottle' },
  { key: 'beer', label: 'Beer' },
  { key: 'white_wine', label: 'White Wine' },
  { key: 'red_wine', label: 'Red Wine' },
  { key: 'prosecco', label: 'Prosecco' },
  { key: 'sparkling_wine', label: 'Sparkling Wine' },
  { key: 'haribo', label: 'Haribo' },
  { key: 'healthy_trail_mix', label: 'Healthy Trail Mix' },
  { key: 'mini_bites', label: 'Mini Bites' },
  { key: 'slow_cooked_crisps', label: 'Slow Cooked Crisps' },
  { key: 'diet_coke', label: 'Diet Coke' },
  { key: 'oat_milk', label: 'Oat Milk' },
];

export interface RawCard {
  id: string;
  room_no: string;
  area: string;
  area_label: string | null;
}

export interface RawPerson {
  id: number;
  staff_id: string;
  name: string;
  avatar_url: string | null;
  department: string | null;
}

/** A saved row of the service day, in the website's own keys. */
export interface RawEntry {
  id: number;
  outcome: RawOutcome;
  version: number;
  refill_items: Record<string, number> | null;
  second_open: boolean;
  second_items: Record<string, number> | null;
  second_opened_by: number | null;
  second_opened_at: string | null;
  second_saved_by: number | null;
  second_saved_at: string | null;
  updated_at: string | null;
  updated_by: number | null;
}

export interface RawEvent {
  id: number;
  type: string;
  item_key: string | null;
  quantity: number | null;
  outcome: RawOutcome | null;
  at: string;
  by: RawPerson | null;
}

export interface RawProgress {
  items: Record<string, number> | null;
  second_items: Record<string, number> | null;
  notes: string | null;
  notes_by: RawPerson | null;
  notes_at: string | null;
  updated_at: string | null;
}

export interface MinibarPortal {
  date: string;
  cards: RawCard[];
  /** The item list. Left out, it is the portal's fifteen. */
  items?: readonly { key: string; label: string }[];
  saved: Record<string, RawEntry>;
  /** The newest button event of each card today. */
  latest_events: Record<string, RawEvent>;
  progress: Record<string, RawProgress>;
  people: Record<number, RawPerson>;
}

/** The id of the admin fixture (Test Admin) and of the attendant fixture (Test Employee). */
export const ADMIN_ID = 9001;
export const ATTENDANT_ID = 9004;

const CARDS: RawCard[] = [
  { id: '101', room_no: '101', area: 'main', area_label: null },
  { id: '102', room_no: '102', area: 'main', area_label: null },
  { id: '111-master-bedroom', room_no: '111', area: 'master_bedroom', area_label: 'Master Bedroom' },
  { id: '111-kids', room_no: '111', area: 'kids', area_label: 'Kids' },
  { id: '218', room_no: '218', area: 'main', area_label: null },
  { id: '888-living-room', room_no: '888', area: 'living_room', area_label: 'Living Room' },
  { id: '888-upstairs', room_no: '888', area: 'upstairs', area_label: 'Upstairs' },
];

/** The made-up people a test can name as "by": a second attendant and a housekeeping admin. */
export const OTHER_ATTENDANT: RawPerson = { id: 9101, staff_id: 'TEST0101', name: 'Test Other Attendant', avatar_url: null, department: 'Housekeeping' };
export const HOUSEKEEPING_ADMIN: RawPerson = { id: 9102, staff_id: 'TEST0102', name: 'Test Housekeeping Admin', avatar_url: null, department: 'Housekeeping' };

// ---------------------------------------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------------------------------------

/** Every item of the list with its quantity (0 where none is given). */
export function fullItems(counts: Record<string, number> = {}): Record<string, number> {
  return Object.fromEntries(ITEMS.map(({ key }) => [key, counts[key] ?? 0]));
}

export function totalOf(counts: Record<string, number> | null | undefined): number {
  return Object.values(counts ?? {}).reduce((sum, value) => sum + value, 0);
}

let nextRowId = 100;
/** A saved row. By default a refill of one Coca Cola, saved at 09:00 by the attendant. */
export function rawEntry(overrides: Partial<RawEntry> = {}): RawEntry {
  nextRowId += 1;
  return {
    id: nextRowId,
    outcome: 'refill',
    version: 1,
    refill_items: fullItems({ coca_cola: 1 }),
    second_open: false,
    second_items: null,
    second_opened_by: null,
    second_opened_at: null,
    second_saved_by: null,
    second_saved_at: null,
    updated_at: '2026-11-25T09:00:00+05:00',
    updated_by: ATTENDANT_ID,
    ...overrides,
  };
}

export function rawProgress(overrides: Partial<RawProgress> = {}): RawProgress {
  return {
    items: null,
    second_items: null,
    notes: null,
    notes_by: null,
    notes_at: null,
    updated_at: '2026-11-25T09:10:00+05:00',
    ...overrides,
  };
}

export function createPortal(overrides: Partial<MinibarPortal> = {}): MinibarPortal {
  return {
    date: TEST_DATE,
    cards: CARDS.map((card) => ({ ...card })),
    saved: {},
    latest_events: {},
    progress: {},
    people: {
      [ATTENDANT_ID]: { id: ATTENDANT_ID, staff_id: 'TEST0004', name: 'Test Employee', avatar_url: null, department: 'Test Kitchen' },
      [OTHER_ATTENDANT.id]: { ...OTHER_ATTENDANT },
      [HOUSEKEEPING_ADMIN.id]: { ...HOUSEKEEPING_ADMIN },
    },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------------------
// The shapes of the v1 answers
// ---------------------------------------------------------------------------------------------------------

function personOf(request: FakeRequest): RawPerson | null {
  const user = request.user?.me.user;
  if (!user) return null;
  return { id: user.id, staff_id: user.staff_id, name: user.name, avatar_url: user.avatar_url ?? null, department: user.department ?? null };
}

function person(portal: MinibarPortal, id: number | null): RawPerson | null {
  return id === null ? null : (portal.people[id] ?? null);
}

/** A sheet in the answer's shape: every item of the list, each 0 to 20. */
function sheet(portal: MinibarPortal, counts: Record<string, number> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { key } of portal.items ?? ITEMS) {
    const value = counts?.[key];
    out[key] = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(MAX_QUANTITY, Math.trunc(value))) : 0;
  }
  return out;
}

function entryOut(portal: MinibarPortal, card: RawCard, row: RawEntry): Record<string, unknown> {
  const secondOpen = row.outcome === 'refill' && row.second_open;
  const secondItems = secondOpen && row.second_items !== null ? sheet(portal, row.second_items) : null;
  const items = sheet(portal, row.refill_items);
  return {
    id: row.id,
    card: card.id,
    room_no: card.room_no,
    area: card.area,
    area_label: card.area_label,
    outcome: row.outcome,
    outcome_label: OUTCOME_LABELS[row.outcome] ?? row.outcome,
    locked: row.outcome !== 'open',
    version: row.version,
    items,
    total: totalOf(items),
    second: {
      open: secondOpen,
      saved: secondItems !== null,
      items: secondItems,
      total: totalOf(secondItems),
      opened_by: secondOpen ? person(portal, row.second_opened_by) : null,
      opened_at: secondOpen ? row.second_opened_at : null,
      saved_by: secondItems !== null ? person(portal, row.second_saved_by) : null,
      saved_at: secondItems !== null ? row.second_saved_at : null,
    },
    updated_at: row.updated_at,
    updated_by: person(portal, row.updated_by),
  };
}

function eventOut(event: RawEvent): Record<string, unknown> {
  return { ...event };
}

function progressOut(portal: MinibarPortal, row: RawProgress): Record<string, unknown> {
  return {
    items: row.items === null ? null : sheet(portal, row.items),
    second_items: row.second_items === null ? null : sheet(portal, row.second_items),
    notes: row.notes,
    notes_by: row.notes_by,
    notes_at: row.notes_at,
    updated_at: row.updated_at,
  };
}

/** What `GET /housekeeping/minibar` answers: the board of the service day. */
export function boardOut(portal: MinibarPortal): Record<string, unknown> {
  const cards = portal.cards.map((card) => ({
    ...card,
    label: card.area_label === null ? `Room ${card.room_no}` : `Room ${card.room_no} · ${card.area_label}`,
  }));
  return {
    date: portal.date,
    cards,
    items: portal.items ?? ITEMS,
    saved: Object.fromEntries(portal.cards.filter((card) => portal.saved[card.id]).map((card) => [card.id, entryOut(portal, card, portal.saved[card.id])])),
    latest_events: Object.fromEntries(portal.cards.filter((card) => portal.latest_events[card.id]).map((card) => [card.id, eventOut(portal.latest_events[card.id])])),
    progress: Object.fromEntries(portal.cards.filter((card) => portal.progress[card.id]).map((card) => [card.id, progressOut(portal, portal.progress[card.id])])),
  };
}

// ---------------------------------------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------------------------------------

/** The resort clock of the stand-in: it moves one second per stored row, from 09:30. */
let clock = Date.parse(`${TEST_DATE}T09:30:00+05:00`);

/** The Maldives are five hours ahead of UTC. */
const RESORT_OFFSET_MS = 5 * 60 * 60 * 1000;

function tick(): string {
  clock += 1000;
  // The resort's own wall-clock time, written with its offset (as `ServiceDay::iso` does).
  return `${new Date(clock + RESORT_OFFSET_MS).toISOString().slice(0, 19)}+05:00`;
}

function refused(message: string, reason?: string): FakeReply {
  return apiError('validation_failed', message, 422, reason ? { reason } : {});
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cardOf(portal: MinibarPortal, request: FakeRequest): RawCard | null {
  return portal.cards.find((card) => card.id === request.params.card) ?? null;
}

function lockedSentence(outcome: RawOutcome): string {
  return outcome === 'refill'
    ? 'This Minibar was already refilled today. A housekeeping admin has to open a second refill or clear it.'
    : `This Minibar is locked (${OUTCOME_LABELS[outcome]}). A housekeeping admin has to clear it before it can be changed.`;
}

const VERSION_CHANGED = 'This Minibar was changed by someone else. Reload the page before saving.';

/** The `version` of a body: a whole number, null when the body has none, or "invalid". */
function versionOf(body: Record<string, unknown>): number | null | 'invalid' {
  const value = body.version;
  if (value === undefined || value === null) return null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 'invalid';
}

function logEvent(portal: MinibarPortal, request: FakeRequest, card: RawCard, event: Omit<RawEvent, 'id' | 'at' | 'by'>): RawEvent {
  const by = personOf(request);
  if (by) portal.people[by.id] = by;
  const stored: RawEvent = { id: clock, ...event, at: tick(), by };
  portal.latest_events[card.id] = stored;
  return stored;
}

function touch(portal: MinibarPortal, request: FakeRequest, row: RawEntry): void {
  const by = personOf(request);
  if (by) portal.people[by.id] = by;
  row.updated_by = by?.id ?? null;
  row.updated_at = tick();
}

/** The service day of a write: the portal's, unless the body names another one. */
function dayOf(portal: MinibarPortal, body: Record<string, unknown>): string | null {
  const day = body.entry_date;
  if (day === undefined || day === null) return portal.date;
  return typeof day === 'string' ? day : null;
}

function save(portal: MinibarPortal, request: FakeRequest): FakeReply {
  const card = cardOf(portal, request);
  if (!card) return refused('Unknown Minibar room or area.', 'unknown_card');
  const body = isRecord(request.body) ? request.body : {};
  const outcome = typeof body.outcome === 'string' ? body.outcome : 'refill';
  if (!(OUTCOMES as readonly string[]).includes(outcome)) return refused('Unknown Minibar outcome.');

  let quantities: Record<string, number>;
  if (outcome !== 'refill') {
    quantities = sheet(portal, null);
  } else {
    if (!isRecord(body.items)) return refused('Minibar items must be an object.');
    for (const { key } of portal.items ?? ITEMS) {
      if (!(key in body.items)) return refused('Every Minibar item needs a quantity.');
      const value = body.items[key];
      if (typeof value !== 'number' || !Number.isInteger(value)) return refused('Minibar quantities must be whole numbers.');
      if (value < 0 || value > MAX_QUANTITY) return refused('Minibar quantities must be between 0 and 20.');
    }
    quantities = sheet(portal, body.items as Record<string, number>);
    if (totalOf(quantities) < 1) return refused('Enter at least one item, or select Items already there.');
  }

  const day = dayOf(portal, body);
  if (day !== portal.date) return refused('The service day has changed. Reload the Minibar page before saving.', 'service_day_changed');

  const existing = portal.saved[card.id];
  if (existing && existing.outcome !== 'open') {
    return apiError('conflict', lockedSentence(existing.outcome), 409, { reason: 'locked', details: { entry: entryOut(portal, card, existing), version: existing.version } });
  }
  const version = versionOf(body);
  if (version === 'invalid') return refused('The Minibar record version is invalid. Reload the page.');
  if ((existing?.version ?? null) !== version) return apiError('conflict', VERSION_CHANGED, 409, { reason: 'version_changed' });

  // A card that was never saved gets its row with the first save (version 1).
  let row = existing;
  if (!row) {
    nextRowId += 1;
    row = {
      id: nextRowId,
      outcome: 'open',
      version: 0,
      refill_items: null,
      second_open: false,
      second_items: null,
      second_opened_by: null,
      second_opened_at: null,
      second_saved_by: null,
      second_saved_at: null,
      updated_at: null,
      updated_by: null,
    };
  }
  row.outcome = outcome as RawOutcome;
  row.refill_items = outcome === 'refill' ? { ...quantities } : sheet(portal, null);
  row.version += 1;
  touch(portal, request, row);
  portal.saved[card.id] = row;

  const event = logEvent(portal, request, card, { type: 'save', item_key: null, quantity: null, outcome: outcome as RawOutcome });
  // What was typed on the card is the card itself now: the draft of the standard fill is dropped, the note stays.
  const draft = portal.progress[card.id];
  if (draft) draft.items = null;

  return ok({ entry: entryOut(portal, card, row), version: row.version, last_saved_at: row.updated_at, last_action_at: event.at });
}

function event(portal: MinibarPortal, request: FakeRequest): FakeReply {
  const card = cardOf(portal, request);
  if (!card) return refused('Unknown Minibar room or area.', 'unknown_card');
  const body = isRecord(request.body) ? request.body : {};
  const action = typeof body.action === 'string' ? body.action : '';
  if (!['outcome', 'step', 'input', 'reset', 'save', 'toggle'].includes(action)) return refused('Unknown Minibar button action.');

  let itemKey: string | null = null;
  let quantity: number | null = null;
  let outcome: RawOutcome | null = null;
  if (action === 'step' || action === 'input') {
    if (typeof body.item_key !== 'string' || !(portal.items ?? ITEMS).some((item) => item.key === body.item_key)) return refused('Unknown Minibar item.');
    const value = body.quantity;
    if (typeof value !== 'number' || !Number.isInteger(value)) return refused('Minibar quantities must be whole numbers.');
    if (value < 0 || value > MAX_QUANTITY) return refused('Minibar quantities must be between 0 and 20.');
    itemKey = body.item_key;
    quantity = value;
  }
  if (action === 'toggle') {
    if (body.quantity !== 0 && body.quantity !== 1) return refused('The Minibar open or closed state is invalid.');
    quantity = body.quantity;
  }
  if (action === 'outcome') {
    const value = body.outcome;
    if (typeof value !== 'string' || !(OUTCOMES as readonly string[]).includes(value)) return refused('Unknown Minibar outcome.');
    outcome = value as RawOutcome;
  }
  if (dayOf(portal, body) !== portal.date) return refused('The service day has changed. Reload the Minibar page before saving.', 'service_day_changed');

  const stored = logEvent(portal, request, card, { type: action, item_key: itemKey, quantity, outcome });
  return ok({ event: eventOut(stored), last_action_at: stored.at });
}

function progress(portal: MinibarPortal, request: FakeRequest): FakeReply {
  const card = cardOf(portal, request);
  if (!card) return refused('Unknown Minibar room or area.', 'unknown_card');
  const body = isRecord(request.body) ? request.body : {};
  if (dayOf(portal, body) !== portal.date) return refused('The service day has changed. Reload the Minibar page before saving.', 'service_day_changed');

  const changes: Record<string, unknown> = {};
  if ('items' in body) {
    if (!isRecord(body.items)) return refused('Minibar items must be an object.');
    changes.items = sheet(portal, body.items as Record<string, number>);
  }
  if ('second_items' in body) {
    if (!isRecord(body.second_items)) return refused('Minibar items must be an object.');
    changes.second_items = sheet(portal, body.second_items as Record<string, number>);
  }
  if ('notes' in body) {
    if (body.notes !== null && typeof body.notes !== 'string') return refused('The notes must be text.');
    if (typeof body.notes === 'string' && body.notes.length > NOTES_MAX) return refused(`A note can be up to ${NOTES_MAX} characters.`);
    changes.notes = typeof body.notes === 'string' ? body.notes.trim() : null;
  }
  if (Object.keys(changes).length === 0) return refused('Nothing to save.');

  const entryRow = portal.saved[card.id];
  const row: RawProgress = portal.progress[card.id] ?? rawProgress();
  const saved: string[] = [];
  const ignored: string[] = [];
  if ('items' in changes) {
    if (entryRow && entryRow.outcome !== 'open') ignored.push('items');
    else {
      row.items = totalOf(changes.items as Record<string, number>) > 0 ? (changes.items as Record<string, number>) : null;
      saved.push('items');
    }
  }
  if ('second_items' in changes) {
    if (entryRow && entryRow.outcome === 'refill' && entryRow.second_open && entryRow.second_items === null) {
      row.second_items = totalOf(changes.second_items as Record<string, number>) > 0 ? (changes.second_items as Record<string, number>) : null;
      saved.push('second_items');
    } else ignored.push('second_items');
  }
  if ('notes' in changes) {
    if (row.notes !== changes.notes) {
      row.notes = changes.notes as string | null;
      row.notes_by = personOf(request);
      row.notes_at = tick();
    }
    saved.push('notes');
  }
  row.updated_at = tick();
  portal.progress[card.id] = row;
  const at = row.updated_at.slice(11, 16);
  return ok({ saved, ignored, at });
}

function saveSecond(portal: MinibarPortal, request: FakeRequest): FakeReply {
  const card = cardOf(portal, request);
  if (!card) return refused('Unknown Minibar room or area.', 'unknown_card');
  const body = isRecord(request.body) ? request.body : {};
  if (!isRecord(body.items)) return refused('Minibar items must be an object.');
  for (const { key } of portal.items ?? ITEMS) {
    if (!(key in body.items)) return refused('Every Minibar item needs a quantity.');
    const value = body.items[key];
    if (typeof value !== 'number' || !Number.isInteger(value)) return refused('Minibar quantities must be whole numbers.');
    if (value < 0 || value > MAX_QUANTITY) return refused('Minibar quantities must be between 0 and 20.');
  }
  const quantities = sheet(portal, body.items as Record<string, number>);
  if (totalOf(quantities) < 1) return refused('Enter at least one item for the second refill.');

  const row = portal.saved[card.id];
  if (!row || row.outcome !== 'refill' || !row.second_open) {
    return refused('No second refill is open for this Minibar. Ask a housekeeping admin to open it.');
  }
  if (row.second_items !== null) {
    return apiError('conflict', 'The second refill was already saved. A housekeeping admin has to clear this Minibar to change it.', 409, {
      reason: 'locked',
      details: { entry: entryOut(portal, card, row), version: row.version },
    });
  }
  const version = versionOf(body);
  if (version === null) return refused('The Minibar record version is missing. Reload the page.');
  if (version === 'invalid' || row.version !== version) return apiError('conflict', VERSION_CHANGED, 409, { reason: 'version_changed' });
  if (dayOf(portal, body) !== portal.date) return refused('The service day has changed. Reload the Minibar page before saving.', 'service_day_changed');

  row.second_items = { ...quantities };
  row.second_saved_by = personOf(request)?.id ?? null;
  row.second_saved_at = tick();
  row.version += 1;
  touch(portal, request, row);
  const draft = portal.progress[card.id];
  if (draft) draft.second_items = null;
  const event = logEvent(portal, request, card, { type: 'refill2', item_key: null, quantity: null, outcome: null });
  return ok({ entry: entryOut(portal, card, row), version: row.version, last_saved_at: row.updated_at, last_action_at: event.at });
}

function adminClear(portal: MinibarPortal, request: FakeRequest): FakeReply {
  const card = cardOf(portal, request);
  if (!card) return refused('Unknown Minibar room or area.', 'unknown_card');
  const body = isRecord(request.body) ? request.body : {};
  const row = portal.saved[card.id];
  if (!row || row.outcome === 'open') return refused('This Minibar is not locked.');
  const version = versionOf(body);
  if (version === 'invalid' || row.version !== version) {
    return apiError('conflict', 'This Minibar was changed by someone else. Reload the page before clearing it.', 409, { reason: 'version_changed' });
  }
  if (dayOf(portal, body) !== portal.date) return refused('The service day has changed. Reload the Minibar page before saving.', 'service_day_changed');

  row.outcome = 'open';
  row.refill_items = sheet(portal, null);
  row.second_open = false;
  row.second_items = null;
  row.second_opened_by = null;
  row.second_opened_at = null;
  row.second_saved_by = null;
  row.second_saved_at = null;
  row.version += 1;
  touch(portal, request, row);
  const event = logEvent(portal, request, card, { type: 'clear', item_key: null, quantity: null, outcome: null });
  return ok({ entry: entryOut(portal, card, row), version: row.version, last_saved_at: row.updated_at, last_action_at: event.at });
}

function adminSecond(portal: MinibarPortal, request: FakeRequest): FakeReply {
  const card = cardOf(portal, request);
  if (!card) return refused('Unknown Minibar room or area.', 'unknown_card');
  const body = isRecord(request.body) ? request.body : {};
  const row = portal.saved[card.id];
  if (!row || row.outcome !== 'refill') return refused('A second refill can only be opened on a Minibar that was refilled today.');
  if (row.second_open) return refused('The second refill is already open.');
  const version = versionOf(body);
  if (version === 'invalid' || row.version !== version) {
    return apiError('conflict', 'This Minibar was changed by someone else. Reload the page before opening the second refill.', 409, { reason: 'version_changed' });
  }
  if (dayOf(portal, body) !== portal.date) return refused('The service day has changed. Reload the Minibar page before saving.', 'service_day_changed');

  row.second_open = true;
  row.second_opened_by = personOf(request)?.id ?? null;
  row.second_opened_at = tick();
  row.version += 1;
  touch(portal, request, row);
  const event = logEvent(portal, request, card, { type: 'second_open', item_key: null, quantity: null, outcome: null });
  return ok({ entry: entryOut(portal, card, row), version: row.version, last_saved_at: row.updated_at, last_action_at: event.at });
}

// ---------------------------------------------------------------------------------------------------------
// Installing
// ---------------------------------------------------------------------------------------------------------

/** A route handler for one stand-in rule: it hands the portal and the request to the rule and answers what it says. */
function replyOf(run: (portal: MinibarPortal, request: FakeRequest) => FakeReply, portal: MinibarPortal): (request: FakeRequest) => FakeReply {
  return (request) => run(portal, request);
}

/** Adds the Minibar routes to a fake server and answers the portal they read and change. */
export function installMinibarRoutes(server: FakeServer, overrides: Partial<MinibarPortal> = {}): MinibarPortal {
  const portal = createPortal(overrides);
  server.get('/housekeeping/minibar', () => ok(boardOut(portal)));
  server.post('/housekeeping/minibar/:card', replyOf(save, portal), { idempotency: 'required' });
  server.post('/housekeeping/minibar/:card/events', replyOf(event, portal), { idempotency: 'required' });
  server.patch('/housekeeping/minibar/:card/progress', replyOf(progress, portal));
  server.post('/housekeeping/minibar/:card/second', replyOf(saveSecond, portal), { idempotency: 'required' });
  server.post('/housekeeping/admin/minibar/:card/clear', replyOf(adminClear, portal), { idempotency: 'required' });
  server.post('/housekeeping/admin/minibar/:card/second', replyOf(adminSecond, portal), { idempotency: 'required' });
  return portal;
}
