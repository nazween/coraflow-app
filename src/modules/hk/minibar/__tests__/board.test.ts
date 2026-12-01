/**
 * How the app reads a Minibar card from the board: its state (the pill on the board), what the sheet holds, the words of the last
 * action, the groups of the board and the sentence under the status. Pure functions: no React.
 */
import { ATTENDANT_ID, HOUSEKEEPING_ADMIN, OTHER_ATTENDANT, fullItems, rawEntry, rawProgress } from '../testing/portal';
import { boardOf, entryOf, eventOf } from '../testing/fixtures';
import {
  CARD_STATES,
  canOpenSecond,
  canReopen,
  cardView,
  eventText,
  groupRooms,
  itemLabels,
  lastActionText,
  noticeFor,
  refillText,
  savedLine,
  secondSavedLine,
  stateOf,
  villaType,
} from '../board';

describe('the state of a card', () => {
  it('has the seven words of the board, each with its icon: a status is never colour alone', () => {
    expect(Object.fromEntries(Object.entries(CARD_STATES).map(([key, look]) => [key, look.label]))).toEqual({
      open: 'Open',
      refilled: 'Refilled',
      already: 'Items already there',
      dnd: 'Do not disturb',
      double_lock: 'Double lock',
      refused: 'Refused',
      second_open: 'Second refill open',
    });
    for (const look of Object.values(CARD_STATES)) expect(look.icon).toBeTruthy();
  });

  it('is Open for a card nobody saved, and for one an admin cleared', () => {
    expect(stateOf(null)).toBe('open');
    expect(stateOf(entryOf(rawEntry({ outcome: 'open', version: 3 })))).toBe('open');
  });

  it('is Refilled for a refill, and Second refill open while the second refill waits to be filled', () => {
    expect(stateOf(entryOf(rawEntry({ outcome: 'refill' })))).toBe('refilled');
    expect(stateOf(entryOf(rawEntry({ outcome: 'refill', second_open: true })))).toBe('second_open');
    // Filled once: the second sheet is locked too, and the card is simply refilled.
    expect(stateOf(entryOf(rawEntry({ outcome: 'refill', second_open: true, second_items: fullItems({ beer: 2 }) })))).toBe('refilled');
  });

  it('is the outcome for each of the four outcomes', () => {
    expect(stateOf(entryOf(rawEntry({ outcome: 'already' })))).toBe('already');
    expect(stateOf(entryOf(rawEntry({ outcome: 'dnd' })))).toBe('dnd');
    expect(stateOf(entryOf(rawEntry({ outcome: 'doublelock' })))).toBe('double_lock');
    expect(stateOf(entryOf(rawEntry({ outcome: 'refused' })))).toBe('refused');
  });
});

describe('a card of the board', () => {
  it('holds the saved quantities of a locked card, whoever typed what since', () => {
    const view = cardView(boardOf({ saved: { 101: rawEntry({ refill_items: fullItems({ coca_cola: 4, beer: 1 }) }) } }), '101', {
      items: fullItems({ sprite: 9 }),
      second_items: {},
      notes: '',
    });
    expect(view.locked).toBe(true);
    expect(view.state).toBe('refilled');
    expect(view.items).toEqual(fullItems({ coca_cola: 4, beer: 1 }));
    expect(view.total).toBe(5);
    expect(view.version).toBe(1);
    expect(refillText(view)).toBe('5 refill');
  });

  it('holds what is typed so far on an open card, over what the portal kept', () => {
    const typed = fullItems({ sprite: 2 });
    const view = cardView(boardOf({ progress: { 101: rawProgress({ items: typed }) } }), '101');
    expect(view.locked).toBe(false);
    expect(view.items).toEqual(typed);
    expect(view.version).toBeNull();
    expect(refillText(view)).toBe('2 refill');
  });

  it('takes what is typed on this phone over the progress of the board', () => {
    const view = cardView(boardOf({ progress: { 101: rawProgress({ items: fullItems({ sprite: 2 }), notes: 'Board note' }) } }), '101', {
      items: fullItems({ beer: 1 }),
      second_items: {},
      notes: 'Typed note',
    });
    expect(view.items).toEqual(fullItems({ beer: 1 }));
    expect(view.notes).toBe('Typed note');
    expect(view.hasNote).toBe(true);
    expect(cardView(boardOf({}), '101').hasNote).toBe(false);
    expect(cardView(boardOf({}), '101').notes).toBe('');
  });

  it('says Items already there with no refill, and both fills of a second refill', () => {
    expect(refillText(cardView(boardOf({ saved: { 101: rawEntry({ outcome: 'already', refill_items: {} }) } }), '101'))).toBe('No refill');
    const second = rawEntry({
      second_open: true,
      second_items: fullItems({ beer: 3 }),
      second_saved_by: ATTENDANT_ID,
      second_saved_at: '2026-11-25T09:05:00+05:00',
    });
    const view = cardView(boardOf({ saved: { 101: second } }), '101');
    expect(view.second).toMatchObject({ open: true, saved: true, total: 3, saved_by: expect.objectContaining({ name: 'Test Employee' }) });
    expect(refillText(view)).toBe('1 refill + 3 = 4');
    expect(savedLine(view)).toBe('Saved by Test Employee at 09:00');
    expect(secondSavedLine(view)).toBe('Second refill saved by Test Employee at 09:05');
    expect(secondSavedLine(cardView(boardOf({ saved: { 101: rawEntry() } }), '101'))).toBe('');
  });

  it('keeps the newest event of the day as the last action', () => {
    const view = cardView(boardOf({ latest_events: { 101: eventOf({ type: 'step', item_key: 'beer', quantity: 2 }, OTHER_ATTENDANT) } }), '101');
    expect(view.lastAction?.by?.name).toBe('Test Other Attendant');
    expect(lastActionText(view)).toBe('Counted Beer: 2 by Test Other Attendant at 09:12');
    expect(lastActionText(cardView(boardOf({}), '101'))).toBe('No action yet');
  });
});

describe('the board by room', () => {
  it('groups the cards of one room, in the order of the board', () => {
    const board = boardOf();
    const groups = groupRooms(board.cards.map((card) => cardView(board, card)));
    expect(groups.map((group) => group.roomNo)).toEqual(['101', '102', '111', '218', '888']);
    expect(groups[2].cards.map((card) => card.card.label)).toEqual(['Room 111 · Master Bedroom', 'Room 111 · Kids']);
    expect(groups[0].cards).toHaveLength(1);
  });

  it('names the kind of villa as the website does', () => {
    expect(villaType('101')).toBe('Beach Villa');
    expect(villaType('218')).toBe('Lagoon Villa');
    expect(villaType('888')).toBe('Two-Bedroom Residence');
  });
});

describe('the words', () => {
  const board = boardOf();
  const LABELS = itemLabels(board.items);

  it('say what each kind of event was', () => {
    expect(eventText(eventOf({ type: 'toggle', quantity: 1 }), LABELS)).toBe('Opened the card');
    expect(eventText(eventOf({ type: 'toggle', quantity: 0 }), LABELS)).toBe('Closed the card');
    expect(eventText(eventOf({ type: 'step', item_key: 'coca_cola', quantity: 3 }), LABELS)).toBe('Counted Coca Cola: 3');
    expect(eventText(eventOf({ type: 'input', item_key: 'beer', quantity: 1 }), LABELS)).toBe('Set Beer: 1');
    expect(eventText(eventOf({ type: 'reset' }), LABELS)).toBe('Reset to 0');
    expect(eventText(eventOf({ type: 'outcome', outcome: 'dnd' }), LABELS)).toBe('Chose Do not disturb');
    expect(eventText(eventOf({ type: 'save', outcome: 'refill' }), LABELS)).toBe('Saved the refill');
    expect(eventText(eventOf({ type: 'save', outcome: 'already' }), LABELS)).toBe('Saved: Items already there');
    expect(eventText(eventOf({ type: 'clear' }), LABELS)).toBe('Reopened the card');
    expect(eventText(eventOf({ type: 'second_open' }), LABELS)).toBe('Opened the second refill');
    expect(eventText(eventOf({ type: 'refill2' }), LABELS)).toBe('Saved the second refill');
    expect(eventText(eventOf({ type: 'something_new' }), LABELS)).toBe('Did something');
    expect(eventText(eventOf({ type: 'step', item_key: 'not_an_item', quantity: 2 }), LABELS)).toBe('Counted 2');
  });

  it('say on a locked card that it is locked and who can change it', () => {
    const refilled = cardView(boardOf({ saved: { 101: rawEntry() } }), '101');
    expect(noticeFor(refilled, { admin: false })).toBe(
      'Refilled. The standard fill is once a day, so refill quantities are locked. A housekeeping admin can open a second refill.',
    );
    expect(noticeFor(refilled, { admin: true })).toBe(
      'Refilled. The standard fill is once a day, so refill quantities are locked. Use Open second refill, or Reopen card to do it again.',
    );
    const dnd = cardView(boardOf({ saved: { 101: rawEntry({ outcome: 'dnd' }) } }), '101');
    expect(noticeFor(dnd, { admin: false })).toBe('Do not disturb saved. Refill quantities are locked. A housekeeping admin can reopen it.');
    expect(noticeFor(dnd, { admin: true })).toBe('Do not disturb saved. Refill quantities are locked. Use Reopen card to start again.');
  });

  it('say on an open card how to start, and on a card with a second refill what is open', () => {
    expect(noticeFor(cardView(board, '101'), { admin: false })).toBe('Counters start at 0. If no refill is needed, choose Items already there.');
    const open = cardView(boardOf({ saved: { 101: rawEntry({ second_open: true }) } }), '101');
    expect(noticeFor(open, { admin: false })).toBe('Refilled. The second refill is open below. Refill quantities are locked.');
    const done = cardView(boardOf({ saved: { 101: rawEntry({ second_open: true, second_items: fullItems({ beer: 1 }) }) } }), '101');
    expect(noticeFor(done, { admin: false })).toBe('Refilled, and the second refill is saved. Refill quantities are locked. A housekeeping admin can reopen it.');
  });

  it('say who saved a card, when the portal says so', () => {
    const view = cardView(boardOf({ saved: { 101: rawEntry({ updated_by: HOUSEKEEPING_ADMIN.id }) } }), '101', undefined);
    expect(savedLine(view)).toBe('Saved by Test Housekeeping Admin at 09:00');
    expect(savedLine(cardView(board, '101'))).toBe('');
  });
});

describe('what an admin may do with a card', () => {
  it('reopen a locked card, and open a second refill on a refill that has none', () => {
    const board = boardOf();
    const open = cardView(board, '101');
    expect(canReopen(open)).toBe(false);
    expect(canOpenSecond(open)).toBe(false);

    const refilled = cardView(boardOf({ saved: { 101: rawEntry() } }), '101');
    expect(canReopen(refilled)).toBe(true);
    expect(canOpenSecond(refilled)).toBe(true);

    const secondOpen = cardView(boardOf({ saved: { 101: rawEntry({ second_open: true }) } }), '101');
    expect(canReopen(secondOpen)).toBe(true);
    expect(canOpenSecond(secondOpen)).toBe(false);

    const dnd = cardView(boardOf({ saved: { 101: rawEntry({ outcome: 'dnd' }) } }), '101');
    expect(canReopen(dnd)).toBe(true);
    expect(canOpenSecond(dnd)).toBe(false);

    const cleared = cardView(boardOf({ saved: { 101: rawEntry({ outcome: 'open' }) } }), '101');
    expect(canReopen(cleared)).toBe(false);
  });
});
