/**
 * The Minibar answers and bodies: what the portal sends is checked before a screen sees it, and what the app sends has the shape the
 * portal reads (`api-v1/hk-minibar.md`).
 */
import { MINIBAR_ROOT } from '../../keys';
import {
  adminBody,
  boardKey,
  cardPath,
  eventBody,
  progressBody,
  saveBody,
  secondBody,
} from '../api';
import {
  NOTES_MAX_LENGTH,
  parseBoard,
  parseEntry,
  parseEventAnswer,
  parseProgressAnswer,
  parseSaveAnswer,
  type MinibarEntry,
} from '../schemas';

const DATE = '2026-11-25';
const AT = '2026-11-25T09:12:00+05:00';

const PERSON = { id: 9004, staff_id: 'TEST0004', name: 'Test Employee', avatar_url: null, department: 'Test Kitchen' };
const OTHER = { id: 9101, staff_id: 'TEST0101', name: 'Test Other Attendant', avatar_url: null, department: 'Housekeeping' };

const ITEMS = [
  { key: 'coca_cola', label: 'Coca Cola' },
  { key: 'sprite', label: 'Sprite' },
  { key: 'beer', label: 'Beer' },
];

function quantities(counts: Record<string, number> = {}): Record<string, number> {
  return Object.fromEntries(ITEMS.map(({ key }) => [key, counts[key] ?? 0]));
}

/** A saved row in the answer's shape. */
function entryJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 7,
    card: '101',
    room_no: '101',
    area: 'main',
    area_label: null,
    outcome: 'refill',
    outcome_label: 'Refilled',
    locked: true,
    version: 1,
    items: quantities({ coca_cola: 2 }),
    total: 2,
    second: { open: false, saved: false, items: null, total: 0, opened_by: null, opened_at: null, saved_by: null, saved_at: null },
    updated_at: AT,
    updated_by: PERSON,
    ...overrides,
  };
}

function boardJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    date: DATE,
    cards: [
      { id: '101', room_no: '101', area: 'main', area_label: null, label: 'Room 101' },
      { id: '111-kids', room_no: '111', area: 'kids', area_label: 'Kids', label: 'Room 111 · Kids' },
    ],
    items: ITEMS,
    saved: { 101: entryJson() },
    latest_events: {
      101: { id: 3, type: 'step', item_key: 'coca_cola', quantity: 2, outcome: null, at: AT, by: PERSON },
      '111-kids': { id: 4, type: 'toggle', item_key: null, quantity: 1, outcome: null, at: AT, by: OTHER },
    },
    progress: { '111-kids': { items: quantities({ sprite: 4 }), second_items: null, notes: 'Left two waters.', notes_by: OTHER, notes_at: AT, updated_at: AT } },
    ...overrides,
  };
}

describe('the board', () => {
  it('reads the cards, the items, the saved rows, the newest events and the typed progress', () => {
    const board = parseBoard(boardJson());

    expect(board.date).toBe(DATE);
    expect(board.cards.map((card) => card.id)).toEqual(['101', '111-kids']);
    expect(board.cards[1]).toMatchObject({ room_no: '111', area: 'kids', area_label: 'Kids', label: 'Room 111 · Kids' });
    expect(board.items).toEqual(ITEMS);
    expect(Object.keys(board.saved)).toEqual(['101']);
    expect(Object.keys(board.latest_events)).toEqual(['101', '111-kids']);
    expect(Object.keys(board.progress)).toEqual(['111-kids']);
  });

  it('gives a card the heading of the page when the server sends none', () => {
    const board = parseBoard(boardJson({ cards: [{ id: '888-upstairs', room_no: '888', area: 'upstairs', area_label: 'Upstairs' }] }));
    expect(board.cards[0].label).toBe('Room 888 · Upstairs');
  });

  it('leaves out a saved row, an event or a progress that makes no sense, and keeps the rest', () => {
    const board = parseBoard(
      boardJson({
        saved: { 101: entryJson(), '111-kids': { outcome: 'refill' } },
        latest_events: { 'nope': 'not an event' },
        progress: { '111-kids': { items: 'nope' }, 101: null },
      }),
    );
    expect(Object.keys(board.saved)).toEqual(['101']);
    expect(board.latest_events).toEqual({});
    // A progress row with nothing usable in it is still a row (the note may come later): it is read as empty.
    expect(Object.keys(board.progress)).toEqual(['111-kids']);
  });

  it('reads an entry: every item of the list is there, a quantity outside 0 to 20 is brought back', () => {
    const entry = parseBoard(boardJson({ saved: { 101: entryJson({ items: { coca_cola: 25, sprite: -3, beer: '4' } }) } })).saved[101] as MinibarEntry;
    expect(entry.items).toEqual(quantities({ coca_cola: 20, beer: 4 }));
    expect(entry).toMatchObject({ id: 7, card: '101', outcome: 'refill', outcome_label: 'Refilled', locked: true, version: 1, total: 2 });
    expect(entry.updated_by).toEqual(PERSON);
    expect(entry.second).toMatchObject({ open: false, saved: false, items: null, total: 0 });
  });

  it('reads a card an admin cleared, and an outcome it does not know reads as open', () => {
    const cleared = parseEntry(entryJson({ outcome: 'open', outcome_label: 'Ready', locked: false, items: quantities(), total: 0, version: 4 }));
    expect(cleared).toMatchObject({ outcome: 'open', locked: false, version: 4 });
    expect(cleared?.items).toEqual(quantities());
    expect(parseEntry(entryJson({ outcome: 'something_new', locked: true }))?.outcome).toBe('open');
  });

  it('reads a second refill that is open, and one that is saved', () => {
    const open = parseEntry(entryJson({ second: { open: true, saved: false, items: null, total: 0, opened_by: OTHER, opened_at: AT, saved_by: null, saved_at: null } }));
    expect(open?.second).toMatchObject({ open: true, saved: false, items: null, opened_by: OTHER, opened_at: AT });
    const saved = parseEntry(entryJson({ second: { open: true, saved: true, items: quantities({ beer: 1 }), total: 1, opened_by: OTHER, opened_at: AT, saved_by: PERSON, saved_at: AT } }));
    expect(saved?.second).toMatchObject({ open: true, saved: true, total: 1, saved_by: PERSON, saved_at: AT });
    expect(saved?.second.items).toEqual(quantities({ beer: 1 }));
  });

  it('reads no entry from nothing (a refusal that carried none)', () => {
    expect(parseEntry(null)).toBeNull();
    expect(parseEntry('nope')).toBeNull();
  });

  it('reads an event: what was tapped, by whom and when', () => {
    const board = parseBoard(boardJson());
    expect(board.latest_events[101]).toEqual({ id: 3, type: 'step', item_key: 'coca_cola', quantity: 2, outcome: null, at: AT, by: PERSON });
    expect(board.latest_events['111-kids']).toMatchObject({ type: 'toggle', quantity: 1, item_key: null, by: OTHER });
  });
});

describe('the answers of the writes', () => {
  it('reads the answer of a save: the entry as it is stored, the version and the two times', () => {
    const answer = parseSaveAnswer({ entry: entryJson({ version: 2 }), version: 2, last_saved_at: AT, last_action_at: AT });
    expect(answer.version).toBe(2);
    expect(answer.entry?.version).toBe(2);
    expect(answer.last_saved_at).toBe(AT);
    expect(answer.last_action_at).toBe(AT);
    // A card that is not a card: the answer has no version.
    expect(parseSaveAnswer({ entry: null, version: null }).version).toBeNull();
  });

  it('reads the answer of an event and of the auto-save', () => {
    const event = parseEventAnswer({ event: { id: 5, type: 'reset', item_key: null, quantity: null, outcome: null, at: AT, by: PERSON }, last_action_at: AT });
    expect(event.event?.type).toBe('reset');
    expect(event.last_action_at).toBe(AT);
    expect(parseProgressAnswer({ saved: ['items', 'notes'], ignored: ['second_items'], at: '09:30' })).toEqual({ saved: ['items', 'notes'], ignored: ['second_items'], at: '09:30' });
    expect(parseProgressAnswer({}).at).toBeNull();
  });
});

describe('the bodies', () => {
  it('a refill names every item of the list, the service day and the version', () => {
    expect(saveBody({ outcome: 'refill', items: quantities({ coca_cola: 2 }), date: DATE, version: 3, itemKeys: ITEMS.map((item) => item.key) })).toEqual({
      outcome: 'refill',
      items: quantities({ coca_cola: 2 }),
      entry_date: DATE,
      version: 3,
    });
  });

  it('an outcome other than a refill needs no quantities, and a first save sends no version', () => {
    expect(saveBody({ outcome: 'dnd', items: quantities({ coca_cola: 2 }), date: DATE, version: null, itemKeys: ITEMS.map((item) => item.key) })).toEqual({
      outcome: 'dnd',
      entry_date: DATE,
    });
  });

  it('the second refill names every item and always the version', () => {
    expect(secondBody({ items: quantities({ beer: 1 }), date: DATE, version: 2, itemKeys: ITEMS.map((item) => item.key) })).toEqual({
      items: quantities({ beer: 1 }),
      version: 2,
      entry_date: DATE,
    });
  });

  it('an event says what was tapped, and only that', () => {
    expect(eventBody({ action: 'toggle', quantity: 1 }, DATE)).toEqual({ action: 'toggle', quantity: 1, entry_date: DATE });
    expect(eventBody({ action: 'step', itemKey: 'coca_cola', quantity: 3 }, DATE)).toEqual({ action: 'step', item_key: 'coca_cola', quantity: 3, entry_date: DATE });
    expect(eventBody({ action: 'reset' }, DATE)).toEqual({ action: 'reset', entry_date: DATE });
    expect(eventBody({ action: 'outcome', outcome: 'dnd' }, DATE)).toEqual({ action: 'outcome', outcome: 'dnd', entry_date: DATE });
  });

  it('the auto-save sends only what changed, and at least one of the three', () => {
    const itemKeys = ITEMS.map((item) => item.key);
    expect(progressBody({ items: quantities({ beer: 2 }), notes: 'Note.' }, DATE, itemKeys)).toEqual({ items: quantities({ beer: 2 }), notes: 'Note.', entry_date: DATE });
    expect(progressBody({ second_items: quantities() }, DATE, itemKeys)).toEqual({ second_items: quantities(), entry_date: DATE });
    expect(progressBody({ notes: '' }, DATE, itemKeys)).toEqual({ notes: '', entry_date: DATE });
    expect(() => progressBody({}, DATE, itemKeys)).toThrow();
  });

  it('the two admin routes take the version the screen holds and the service day', () => {
    expect(adminBody(5, DATE)).toEqual({ version: 5, entry_date: DATE });
  });

  it('the notes are limited to what the portal takes', () => {
    expect(NOTES_MAX_LENGTH).toBe(1000);
  });
});

describe('the paths and the key', () => {
  it('addresses a card by its id, with the area, in every route', () => {
    expect(cardPath('101', 'save')).toBe('/housekeeping/minibar/101');
    expect(cardPath('111-master-bedroom', 'second')).toBe('/housekeeping/minibar/111-master-bedroom/second');
    expect(cardPath('111-master-bedroom', 'events')).toBe('/housekeeping/minibar/111-master-bedroom/events');
    expect(cardPath('111-master-bedroom', 'progress')).toBe('/housekeeping/minibar/111-master-bedroom/progress');
    expect(cardPath('218', 'clear')).toBe('/housekeeping/admin/minibar/218/clear');
    expect(cardPath('218', 'open-second')).toBe('/housekeeping/admin/minibar/218/second');
  });

  it('keeps the board under the Minibar root, where the manifest and the outbox handlers find it', () => {
    expect(boardKey.slice(0, 2)).toEqual([...MINIBAR_ROOT]);
    expect([...MINIBAR_ROOT]).toEqual(['hk', 'minibar']);
  });
});
