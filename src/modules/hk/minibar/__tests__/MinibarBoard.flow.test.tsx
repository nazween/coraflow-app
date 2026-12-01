/**
 * The Minibar board and the sheet of a card, through the harness against the stand-in portal: the states of the screen, the cards by
 * room with their pill and their last action, the events the website logs, a save through the outbox, the locked and the conflict
 * answers, a save that waits offline, the auto-save of progress and its return, and the second refill.
 *
 * While a sheet is open the testing library hides what is behind it, so a test reads the board after it closes the sheet. A toast is
 * read from the toast store for the same reason (see `toastText` in the test kit).
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { NavigationContext } from 'expo-router/build/react-navigation/core';

import HousekeepingMinibarRoute from '@/app/m/hk/minibar/index';
import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, fakeNotice, fakeSocket, notFound, ok, type ScreenHarness } from '@/testing';

import { MINIBAR_ROOT } from '../../keys';
import { PROGRESS_DEBOUNCE_MS, progressTiming } from '../progress';
import { countLine, matchesSearch, MinibarBoardScreen } from '../screens/MinibarBoardScreen';
import { AT } from '../testing/fixtures';
import { ADMIN_CAPS, button, closeSheet, holdNextAnswer, openCard, openMinibar, press, quietNativeBits, resetMinibarState, rowId } from '../testing/open';
import { HOUSEKEEPING_ADMIN, OTHER_ATTENDANT, TEST_DATE, boardOut, fullItems, rawEntry, rawProgress } from '../testing/portal';

// Jest hoists this above the imports: the app's realtime manager gets the fake client instead of the real library.
jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 8000 });

const BOARD = 'GET /housekeeping/minibar';
const EVENTS = 'POST /housekeeping/minibar/:card/events';
const SAVE = 'POST /housekeeping/minibar/:card';
const SECOND = 'POST /housekeeping/minibar/:card/second';
const PROGRESS = 'PATCH /housekeeping/minibar/:card/progress';

/** The portal's own sentences, as `HousekeepingMinibarService` writes them. */
const LOCKED_SENTENCE = 'This Minibar was already refilled today. A housekeeping admin has to open a second refill or clear it.';
const CONFLICT_SENTENCE = 'This Minibar was changed by someone else. Reload the page before saving.';
const DAY_SENTENCE = 'The service day has changed. Reload the Minibar page before saving.';
const NOTHING_COUNTED_SENTENCE = 'Enter at least one item, or select Items already there.';
const NOTHING_SECOND_SENTENCE = 'Enter at least one item for the second refill.';

beforeEach(() => {
  resetNetMonitor();
  resetMinibarState();
  quietNativeBits();
});
afterEach(() => {
  progressTiming.debounceMs = PROGRESS_DEBOUNCE_MS;
  jest.restoreAllMocks();
});

const statusOf = (card: string) => screen.getByTestId(`${rowId(card)}-status`);
const lastOf = (card: string) => screen.getByTestId(`${rowId(card)}-last`);
const sheet = () => screen.getByTestId('hk-minibar-sheet');
const primary = () => screen.getByTestId('hk-minibar-sheet-bar-primary');
const notesField = () => screen.getByTestId('hk-minibar-notes');

/** The JSON body a logged request carried, typed. */
const bodyOf = (sent: { body: unknown }): Record<string, unknown> => (sent.body ?? {}) as Record<string, unknown>;

/** A sentence to look for inside a longer text (the testing library joins every text of an element). */
const holding = (sentence: string): RegExp => new RegExp(sentence.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

/** A card's stepper: on the standard sheet, or on the second refill (`second`). The row is found by test id, because a saved card shows both. */
const stepper = (card: string, item: string, second = false) =>
  within(screen.getByTestId(`hk-minibar-${second ? 'second-' : ''}item-${card}-${item}`));

/** What an item's stepper shows ("2"). */
const counted = (card: string, item: string, second = false): string => String(stepper(card, item, second).getByTestId('stepper-value').props.children);

/** The name of an item's "more" button: "One more Beer", or "One more second refill Beer" on the second refill. */
const moreOf = (label: string, second = false): string => `One more ${second ? 'second refill ' : ''}${label}`;

async function count(card: string, item: string, label: string, times = 1, second = false): Promise<void> {
  for (let turn = 0; turn < times; turn += 1) await fireEvent.press(stepper(card, item, second).getByRole('button', { name: moreOf(label, second) }));
}

/** Makes the wait before an auto-save long enough that a few taps on a loaded machine are still one burst. */
function slowTheAutosave(): void {
  progressTiming.debounceMs = 2500;
}

/** A stand-in for the navigator's focus events, which `useLiveQuery` listens to. */
function fakeFocus() {
  const listeners = new Map<string, Set<() => void>>();
  let focused = true;
  const navigation = {
    addListener(event: string, listener: () => void) {
      const set = listeners.get(event) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(event, set);
      return () => set.delete(listener);
    },
    isFocused: () => focused,
  };
  const emit = (event: 'blur' | 'focus') => {
    for (const listener of [...(listeners.get(event) ?? [])]) listener();
  };
  return {
    navigation,
    leave: () => {
      focused = false;
      emit('blur');
    },
    comeBack: () => {
      focused = true;
      emit('focus');
    },
  };
}

async function settle(app: ScreenHarness, ms = 80) {
  for (let turn = 0; turn < 3; turn += 1) await app.flush();
  await new Promise((resolve) => setTimeout(resolve, ms));
  await app.flush();
}

const SETTINGS = { realtime: { versions: true, socket: true, poll_seconds: 30, host: 'relay.test', port: 443, key: 'test-app-key', scheme: 'https' } };

async function goLive(app: ScreenHarness) {
  const socket = fakeSocket(app.me?.user.id ?? 0);
  await waitFor(() => expect(socket.exists).toBe(true));
  await act(async () => {
    socket.connect();
  });
  await waitFor(() => expect(socket.live).toBe(true));
  return socket;
}

describe('the words of the screen', () => {
  it('finds a card by room number, area or kind of villa, and counts what is shown', () => {
    const kids = { id: '111-kids', room_no: '111', area: 'kids', area_label: 'Kids', label: 'Room 111 · Kids' };
    expect(matchesSearch(kids, '')).toBe(true);
    expect(matchesSearch(kids, ' 111 ')).toBe(true);
    expect(matchesSearch(kids, 'kiDS')).toBe(true);
    expect(matchesSearch(kids, 'beach')).toBe(true);
    expect(matchesSearch(kids, 'lagoon')).toBe(false);
    expect(countLine(130, 130)).toBe('130 cards');
    expect(countLine(1, 1)).toBe('1 card');
    expect(countLine(7, 130)).toBe('7 of 130 cards shown');
  });
});

describe('the board', () => {
  it('shows a skeleton while the board loads, then the cards by room', async () => {
    const server = createFakeServer();
    let release: () => void = () => undefined;
    await openMinibar(<MinibarBoardScreen />, {
      settle: false,
      server,
      customize: (custom) => {
        release = holdNextAnswer(custom, BOARD).release;
      },
    });
    expect(await screen.findByTestId('hk-minibar-loading')).toBeTruthy();
    release();
    await screen.findByTestId('hk-minibar-list');
    expect(screen.getByTestId('hk-minibar-group-101')).toBeTruthy();
    expect(screen.getByTestId(rowId('101'))).toBeTruthy();
    expect(screen.getByTestId(rowId('218'))).toBeTruthy();
    // A room with two Minibars: both cards under the room's heading.
    expect(screen.getByTestId('hk-minibar-group-111')).toBeTruthy();
    expect(screen.getByText('Room 111')).toBeTruthy();
    expect(screen.getByTestId(rowId('111-master-bedroom'))).toBeTruthy();
    expect(screen.getByTestId(rowId('111-kids'))).toBeTruthy();
    expect(screen.getByTestId(rowId('111-master-bedroom'))).toHaveTextContent(holding('Master Bedroom · Beach Villa · 0 refill'));
    expect(screen.getByTestId('hk-minibar-count')).toHaveTextContent('7 cards');
  });

  it('gives every card its state pill, and a note its own mark', async () => {
    await openMinibar(<MinibarBoardScreen />, {
      portal: {
        saved: {
          101: rawEntry(),
          102: rawEntry({ id: 8, outcome: 'dnd', refill_items: {} }),
          218: rawEntry({ id: 9, outcome: 'already', refill_items: {} }),
          '888-living-room': rawEntry({ id: 10, second_open: true }),
        },
        progress: { 218: rawProgress({ notes: 'Left two waters' }) },
      },
    });
    await screen.findByTestId('hk-minibar-list');
    expect(statusOf('101')).toHaveTextContent('Refilled');
    expect(statusOf('102')).toHaveTextContent('Do not disturb');
    expect(statusOf('218')).toHaveTextContent('Items already there');
    expect(statusOf('888-living-room')).toHaveTextContent('Second refill open');
    expect(statusOf('888-upstairs')).toHaveTextContent('Open');
    expect(lastOf('101')).toHaveTextContent('Last: No action yet');
    expect(screen.getByTestId(rowId('101'))).toHaveTextContent(holding('Beach Villa · 1 refill'));
    expect(screen.getByTestId(rowId('218'))).toHaveTextContent(holding('No refill'));
    expect(screen.getByTestId(`${rowId('218')}-note`)).toBeTruthy();
    expect(screen.queryByTestId(`${rowId('101')}-note`)).toBeNull();
  });

  it('says what the last action was, by whom and when', async () => {
    await openMinibar(<MinibarBoardScreen />, {
      portal: {
        latest_events: {
          101: { id: 1, type: 'step', item_key: 'beer', quantity: 2, outcome: null, at: AT, by: OTHER_ATTENDANT },
          102: { id: 2, type: 'save', item_key: null, quantity: null, outcome: 'dnd', at: AT, by: HOUSEKEEPING_ADMIN },
        },
      },
    });
    await screen.findByTestId('hk-minibar-list');
    expect(lastOf('101')).toHaveTextContent('Last: Counted Beer: 2 by Test Other Attendant at 09:12');
    expect(lastOf('102')).toHaveTextContent('Last: Saved: Do not disturb by Test Housekeeping Admin at 09:12');
    expect(lastOf('218')).toHaveTextContent('Last: No action yet');
  });

  it('says so when there are no cards', async () => {
    await openMinibar(<MinibarBoardScreen />, { portal: { cards: [] } });
    expect(await screen.findByTestId('hk-minibar-empty')).toBeTruthy();
    expect(screen.getByText('No Minibar cards')).toBeTruthy();
  });

  it('narrows the board to the search, and says when nothing matches', async () => {
    await openMinibar(<MinibarBoardScreen />);
    await screen.findByTestId('hk-minibar-list');
    await fireEvent.changeText(screen.getByTestId('hk-minibar-search'), 'kids');
    await waitFor(() => expect(screen.queryByTestId(rowId('101'))).toBeNull());
    expect(screen.getByTestId(rowId('111-kids'))).toBeTruthy();
    expect(screen.getByTestId('hk-minibar-count')).toHaveTextContent('1 of 7 cards shown');
    await fireEvent.changeText(screen.getByTestId('hk-minibar-search'), 'zzz');
    expect(await screen.findByTestId('hk-minibar-no-match')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('hk-minibar-search'), '');
    await screen.findByTestId(rowId('101'));
  });

  it('shows the error state with Try again, and reads the board again', async () => {
    const { server, portal } = await openMinibar(<MinibarBoardScreen />, { customize: (custom) => custom.get('/housekeeping/minibar', notFound()) });
    expect(await screen.findByTestId('hk-minibar-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the Minibar")).toBeTruthy();
    server.get('/housekeeping/minibar', () => ok(boardOut(portal)));
    await fireEvent.press(button('Try again'));
    expect(await screen.findByTestId('hk-minibar-list')).toBeTruthy();
    expect(server.requests(BOARD).length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the board on screen when the phone goes offline, with the banner', async () => {
    const { app } = await openMinibar(<MinibarBoardScreen />);
    await screen.findByTestId('hk-minibar-list');
    await app.setOnline(false);
    expect(await screen.findByTestId('hk-minibar-offline')).toBeTruthy();
    expect(screen.getByTestId(rowId('101'))).toBeTruthy();
  });

  it('says so, and not an endless skeleton, when the phone is offline and nothing is cached: it loads when the phone is back', async () => {
    const { app } = await openMinibar(<MinibarBoardScreen />);
    await screen.findByTestId('hk-minibar-list');
    await app.setOnline(false);
    // Nothing cached any more: the board query now waits for a connection.
    await act(async () => {
      await app.client.resetQueries({ queryKey: [...MINIBAR_ROOT] });
    });
    expect(await screen.findByTestId('hk-minibar-offline-empty')).toBeTruthy();
    expect(screen.queryByTestId('hk-minibar-loading')).toBeNull();
    expect(screen.queryByTestId('hk-minibar-forbidden')).toBeNull();
    // Back online, the waiting read goes out by itself.
    await app.setOnline(true);
    expect(await screen.findByTestId('hk-minibar-list')).toBeTruthy();
    expect(screen.queryByTestId('hk-minibar-offline-empty')).toBeNull();
  });

  it('is drawn by the route file', async () => {
    await openMinibar(<HousekeepingMinibarRoute />);
    expect(await screen.findByTestId('hk-minibar-list')).toBeTruthy();
  });

  it('reads the board again when the screen comes back into focus', async () => {
    const focus = fakeFocus();
    const { server, app } = await openMinibar(
      <NavigationContext.Provider value={focus.navigation as never}>
        <MinibarBoardScreen />
      </NavigationContext.Provider>,
    );
    await screen.findByTestId('hk-minibar-list');
    await settle(app, 0);
    const before = server.requests(BOARD).length;
    await act(async () => {
      focus.leave();
    });
    await act(async () => {
      focus.comeBack();
    });
    await waitFor(() => expect(server.requests(BOARD).length).toBe(before + 1));
  });

  it('reads the board again on a notice about a Minibar card, and shows what changed on another phone', async () => {
    const { server, portal, app } = await openMinibar(<MinibarBoardScreen />, {
      settings: SETTINGS,
      noJitter: true,
      customize: (custom) => custom.get('/home', ok({ cards: [] })),
    });
    await screen.findByTestId('hk-minibar-list');
    const socket = await goLive(app);
    await settle(app);
    const before = server.requests(BOARD).length;
    expect(statusOf('102')).toHaveTextContent('Open');

    portal.saved['102'] = rawEntry({ id: 30, outcome: 'refused', refill_items: {} });
    socket.emit([fakeNotice('hk', 'minibar', '102', 'saved', 7001)]);

    await waitFor(() => expect(server.requests(BOARD).length).toBe(before + 1));
    await waitFor(() => expect(statusOf('102')).toHaveTextContent('Refused'));
  });
});

describe('what a card logs', () => {
  it('logs the same events as the website: opened, counted, outcome chosen, reset, closed', async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Coca Cola', 2);
    await fireEvent.press(screen.getByTestId('hk-minibar-outcomes-dnd'));
    await fireEvent.press(screen.getByTestId('hk-minibar-sheet-bar-secondary'));
    await waitFor(() => expect(server.applied(EVENTS)).toHaveLength(5));
    await closeSheet();
    await waitFor(() => expect(server.applied(EVENTS)).toHaveLength(6));
    expect(server.applied(EVENTS).map((sent) => sent.body)).toEqual([
      { action: 'toggle', quantity: 1, entry_date: TEST_DATE },
      { action: 'step', item_key: 'coca_cola', quantity: 1, entry_date: TEST_DATE },
      { action: 'step', item_key: 'coca_cola', quantity: 2, entry_date: TEST_DATE },
      { action: 'outcome', outcome: 'dnd', entry_date: TEST_DATE },
      { action: 'reset', entry_date: TEST_DATE },
      { action: 'toggle', quantity: 0, entry_date: TEST_DATE },
    ]);
    for (const sent of server.applied(EVENTS)) {
      expect(sent.path).toBe('/housekeeping/minibar/101/events');
      expect(sent.idempotencyKey).toBeTruthy();
    }
  });

  it('sends the events of a card one after another, so they reach the portal in the order they were tapped', async () => {
    let release: () => void = () => undefined;
    const { app, server } = await openMinibar(<MinibarBoardScreen />, {
      customize: (custom) => {
        // The answer to the card's first event (opened) is held back.
        release = holdNextAnswer(custom, 'POST /housekeeping/minibar/101/events').release;
      },
    });
    await openCard('101');
    await press('One more Beer');
    await settle(app, 300);
    // The first answer is still on its way: the second event waits for it.
    expect(server.applied(EVENTS)).toHaveLength(1);

    release();
    await waitFor(() => expect(server.applied(EVENTS)).toHaveLength(2));
    expect(server.applied(EVENTS).map((sent) => bodyOf(sent).action)).toEqual(['toggle', 'step']);
  });

  it('logs nothing while the phone is offline', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />);
    await app.setOnline(false);
    await openCard('101');
    await press('One more Beer');
    await settle(app, 300);
    expect(server.applied(EVENTS)).toHaveLength(0);
  });

  it('logs nothing for the steppers of the second refill, as the website logs none', async () => {
    slowTheAutosave();
    const { server } = await openMinibar(<MinibarBoardScreen />, { portal: { saved: { 101: rawEntry({ id: 80, second_open: true }) } } });
    await openCard('101');
    await count('101', 'beer', 'Beer', 2, true);
    await waitFor(() => expect(server.applied(PROGRESS).length).toBeGreaterThanOrEqual(1));
    // The card was opened (one toggle) and nothing else: the auto-save is not an event.
    expect(server.applied(EVENTS).map((sent) => bodyOf(sent).action)).toEqual(['toggle']);
  });
});

describe('saving a card', () => {
  it('saves a refill through the outbox with a key, and the card is then locked with what was saved', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Coca Cola', 2);
    await press('One more Beer');
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));
    const [sent] = server.applied(SAVE);
    expect(sent.path).toBe('/housekeeping/minibar/101');
    // A card that was never saved has no version, so none is sent.
    expect(sent.body).toEqual({ outcome: 'refill', items: fullItems({ coca_cola: 2, beer: 1 }), entry_date: TEST_DATE });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.staffId).toBe('TEST0004');

    // It went out as the module's `minibar.save`, under the entry's id.
    await waitFor(async () => expect((await app.outbox().list({ module: 'hk', states: ['done'] })).length).toBe(1));
    const [entry] = await app.outbox().list({ module: 'hk', states: ['done'] });
    expect([entry.kind, entry.id, entry.method]).toEqual(['minibar.save', sent.idempotencyKey, 'POST']);

    // The sheet closed and the card locked, with what was saved and who saved it.
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    await waitFor(() => expect(statusOf('101')).toHaveTextContent('Refilled'));
    expect(lastOf('101')).toHaveTextContent(/^Last: Saved the refill by Test Employee at \d\d:\d\d$/);

    await openCard('101');
    const locked = screen.getByTestId('hk-minibar-sheet-locked');
    // Read only, with the lock icon and the word "Saved". (The icon is decorative, so it is only found with hidden elements included.)
    expect(within(locked).getByTestId('icon-lock', { includeHiddenElements: true })).toBeTruthy();
    expect(within(locked).getAllByText('Saved').length).toBeGreaterThanOrEqual(1);
    expect(locked).toHaveTextContent(holding('Saved by Test Employee at'));
    expect(counted('101', 'coca_cola')).toBe('2');
    expect(counted('101', 'beer')).toBe('1');
    expect(button('One more Coca Cola').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('hk-minibar-outcomes-refill').props.accessibilityState).toMatchObject({ checked: true, disabled: true });
    // Saved is final: there is nothing to save again.
    expect(screen.queryByTestId('hk-minibar-sheet-bar')).toBeNull();
  });

  it('queues the save at once and closes the sheet, without waiting for the auto-save of the last taps', async () => {
    slowTheAutosave();
    let release: () => void = () => undefined;
    const { app, server } = await openMinibar(<MinibarBoardScreen />, {
      customize: (custom) => {
        // A weak signal: the auto-save reaches the portal, but its answer does not come back.
        release = holdNextAnswer(custom, 'PATCH /housekeeping/minibar/101/progress').release;
      },
    });
    try {
      await openCard('101');
      await press('One more Beer');
      await fireEvent.changeText(notesField(), 'Two waters left');
      // Saved within the wait: what is still waiting goes out now, and the save does not wait for its answer.
      await fireEvent.press(primary());
      await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
      await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
      const queued = await app.outbox().list({ module: 'hk', states: ['pending', 'sending', 'done'] });
      expect(queued.map((entry) => [entry.kind, entry.path])).toEqual([['minibar.save', '/housekeeping/minibar/101']]);
      // The save carries its own quantities, whatever became of the auto-save.
      await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));
      expect(server.applied(SAVE)[0].body).toEqual({ outcome: 'refill', items: fullItems({ beer: 1 }), entry_date: TEST_DATE });
    } finally {
      release();
    }
  });

  it('sends the version the card holds when the card has a row', async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />, {
      portal: { saved: { 101: rawEntry({ id: 50, outcome: 'open', version: 3, refill_items: null }) } },
    });
    await openCard('101');
    await press('One more Beer');
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));
    expect(server.applied(SAVE)[0].body).toEqual({ outcome: 'refill', items: fullItems({ beer: 1 }), version: 3, entry_date: TEST_DATE });
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    await waitFor(() => expect(statusOf('101')).toHaveTextContent('Refilled'));
  });

  it('saves an outcome without any quantities', async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('102');
    await fireEvent.press(screen.getByTestId('hk-minibar-outcomes-already'));
    // The four outcomes need no quantities: the steppers are off and Save is on.
    expect(button('One more Beer').props.accessibilityState).toMatchObject({ disabled: true });
    expect(primary().props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));
    expect(server.applied(SAVE)[0].body).toEqual({ outcome: 'already', entry_date: TEST_DATE });
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    await waitFor(() => expect(statusOf('102')).toHaveTextContent('Items already there'));
  });

  it("does not save a refill with nothing counted, and says why in the portal's words", async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    expect(primary()).toHaveTextContent('Nothing to save yet');
    expect(primary().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('hk-minibar-sheet-hint')).toHaveTextContent(NOTHING_COUNTED_SENTENCE);
    await fireEvent.press(primary());
    await press('One more Sprite');
    await press('One less Sprite');
    expect(primary().props.accessibilityState).toMatchObject({ disabled: true });
    await press('One more Sprite');
    await waitFor(() => expect(primary().props.accessibilityState).toMatchObject({ disabled: false }));
    expect(screen.queryByTestId('hk-minibar-sheet-hint')).toBeNull();
    expect(server.applied(SAVE)).toHaveLength(0);
  });

  it('stops at 20 of an item', async () => {
    await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Coca Cola', 21);
    expect(counted('101', 'coca_cola')).toBe('20');
    expect(button('One more Coca Cola').props.accessibilityState).toMatchObject({ disabled: true });
    expect(button('One less Coca Cola').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it("409 locked: says the portal's sentence, shows the card as it is stored with who saved it, and does not try again", async () => {
    const { app, server, portal } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Coca Cola');
    // Another phone saved the card first.
    portal.saved['101'] = rawEntry({ id: 60, refill_items: fullItems({ beer: 4 }), updated_by: OTHER_ATTENDANT.id });
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));

    const banner = await screen.findByTestId(/^hk-minibar-refused-/);
    expect(banner).toHaveTextContent(holding('Room 101 was not saved'));
    expect(banner).toHaveTextContent(holding(LOCKED_SENTENCE));
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    await waitFor(() => expect(statusOf('101')).toHaveTextContent('Refilled'));

    await openCard('101');
    const locked = screen.getByTestId('hk-minibar-sheet-locked');
    expect(locked).toHaveTextContent(holding('Saved by Test Other Attendant at 09:00'));
    expect(counted('101', 'coca_cola')).toBe('0');
    expect(counted('101', 'beer')).toBe('4');
    expect(screen.getByTestId('hk-minibar-sheet-notice')).toHaveTextContent(
      'Refilled. The standard fill is once a day, so refill quantities are locked. A housekeeping admin can open a second refill.',
    );
    await closeSheet();

    // The refused entry is dropped: it is neither retried nor left waiting.
    expect(server.applied(SAVE)).toHaveLength(1);
    await waitFor(async () => expect((await app.outbox().list({ module: 'hk' })).length).toBe(0));
  });

  it('409 conflict: says the card changed, reads the board again and keeps what was typed for another try', async () => {
    const { server, portal } = await openMinibar(<MinibarBoardScreen />, {
      portal: { saved: { 101: rawEntry({ id: 70, outcome: 'open', version: 2, refill_items: null }) } },
    });
    await openCard('101');
    await press('One more Coca Cola', 2);
    // Changed by someone else since the board was read.
    portal.saved['101'].version = 3;
    const reads = server.requests(BOARD).length;
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));

    expect(await screen.findByTestId(/^hk-minibar-refused-/)).toHaveTextContent(holding(CONFLICT_SENTENCE));
    await waitFor(() => expect(server.requests(BOARD).length).toBe(reads + 1));
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    expect(statusOf('101')).toHaveTextContent('Open');

    // The card is open and what was typed is still there: a second Save carries the new version.
    await openCard('101');
    expect(counted('101', 'coca_cola')).toBe('2');
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(2));
    expect(bodyOf(server.applied(SAVE)[0]).version).toBe(2);
    expect(bodyOf(server.applied(SAVE)[1]).version).toBe(3);
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    await waitFor(() => expect(statusOf('101')).toHaveTextContent('Refilled'));
  });

  it("422: shows the portal's sentence as it comes", async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />, {
      customize: (custom) =>
        custom.post('/housekeeping/minibar/:card', apiError('validation_failed', DAY_SENTENCE, 422, { reason: 'service_day_changed' }), {
          idempotency: 'required',
        }),
    });
    await openCard('101');
    await press('One more Beer');
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));
    expect(await screen.findByTestId(/^hk-minibar-refused-/)).toHaveTextContent(holding(DAY_SENTENCE));
  });

  it('a save made offline waits on the phone as minibar.save and locks the card when the phone is back', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Beer');
    await app.setOnline(false);
    await fireEvent.press(primary());
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    expect(server.applied(SAVE)).toHaveLength(0);
    const waiting = await app.outbox().list({ module: 'hk' });
    expect(waiting.map((entry) => [entry.kind, entry.method, entry.path, entry.state])).toEqual([['minibar.save', 'POST', '/housekeeping/minibar/101', 'pending']]);
    expect(waiting[0].body).toEqual({ outcome: 'refill', items: fullItems({ beer: 1 }), entry_date: TEST_DATE });

    await waitFor(() => expect(screen.getByTestId(`${rowId('101')}-pending`)).toHaveTextContent('Not sent yet'));

    // The waiting card says so, and cannot be changed or saved twice.
    await openCard('101');
    expect(screen.getByTestId('hk-minibar-sheet-pending')).toHaveTextContent(holding('Not sent yet'));
    expect(button('One more Beer').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId('hk-minibar-sheet-bar')).toBeNull();
    await closeSheet();

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(SAVE)).toHaveLength(1));
    await waitFor(() => expect(statusOf('101')).toHaveTextContent('Refilled'));
    expect(screen.queryByTestId(`${rowId('101')}-pending`)).toBeNull();
  });
});

describe('the auto-save of what is typed', () => {
  it('sends what is typed once the last change is 800 ms old: one auto-save for a burst, with only what changed', async () => {
    slowTheAutosave();
    const { app, server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Coca Cola');
    await press('One more Beer');
    await fireEvent.changeText(notesField(), 'Left two waters');
    expect(server.applied(PROGRESS)).toHaveLength(0);
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    const [sent] = server.applied(PROGRESS);
    expect(sent.path).toBe('/housekeeping/minibar/101/progress');
    expect(sent.method).toBe('PATCH');
    expect(sent.body).toEqual({ items: fullItems({ coca_cola: 1, beer: 1 }), notes: 'Left two waters', entry_date: TEST_DATE });

    await waitFor(() => expect(sheet()).toHaveTextContent(/Saved \d\d:\d\d/));
    // A quiet card sends nothing more.
    await settle(app, 1000);
    expect(server.applied(PROGRESS)).toHaveLength(1);
  });

  it('sends only the note when only the note changed', async () => {
    slowTheAutosave();
    const { server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Beer');
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    await fireEvent.changeText(notesField(), 'Guest asked for still water');
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(2));
    expect(server.applied(PROGRESS)[0].body).toEqual({ items: fullItems({ beer: 1 }), entry_date: TEST_DATE });
    expect(server.applied(PROGRESS)[1].body).toEqual({ notes: 'Guest asked for still water', entry_date: TEST_DATE });
  });

  it('puts back what was typed when the card is opened again', async () => {
    slowTheAutosave();
    const { server } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Coca Cola');
    await press('One more Beer');
    await fireEvent.changeText(notesField(), 'Left two waters');
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    await closeSheet();
    // The card on the board shows what was typed: the refill count and the note.
    expect(screen.getByTestId(rowId('101'))).toHaveTextContent(holding('Beach Villa · 2 refill'));
    expect(screen.getByTestId(`${rowId('101')}-note`)).toBeTruthy();

    await openCard('101');
    expect(counted('101', 'coca_cola')).toBe('1');
    expect(counted('101', 'beer')).toBe('1');
    expect(notesField().props.value).toBe('Left two waters');
  });

  it('starts a card from the progress the portal kept', async () => {
    await openMinibar(<MinibarBoardScreen />, {
      portal: { progress: { 101: rawProgress({ items: fullItems({ sprite: 2 }), notes: 'From another phone' }) } },
    });
    await openCard('101');
    expect(counted('101', 'sprite')).toBe('2');
    expect(notesField().props.value).toBe('From another phone');
    expect(sheet()).toHaveTextContent(holding('Notes and quantities save as you type'));
  });

  it("follows the progress of the portal once its own is saved, when another phone changed it", async () => {
    const { app, server, portal } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await press('One more Beer');
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    await closeSheet();

    portal.progress['101'] = rawProgress({ items: fullItems({ sprite: 5 }), notes: 'Typed on another phone' });
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: [...MINIBAR_ROOT] });
    });
    await waitFor(() => expect(screen.getByTestId(`${rowId('101')}-note`)).toBeTruthy());

    await openCard('101');
    expect(counted('101', 'sprite')).toBe('5');
    expect(counted('101', 'beer')).toBe('0');
    expect(notesField().props.value).toBe('Typed on another phone');
  });

  it('is silent when the portal cannot be reached, and says only that it is not saved yet', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />);
    await app.setOnline(false);
    await openCard('101');
    await press('One more Beer');
    await fireEvent.changeText(notesField(), 'No signal here');
    await settle(app, 1100);
    expect(server.applied(PROGRESS)).toHaveLength(0);
    await waitFor(() => expect(sheet()).toHaveTextContent(holding('Not saved yet. It sends when you are back online.')));
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(screen.queryByTestId(/^hk-minibar-refused-/)).toBeNull();

    // What was typed is kept, and goes out when the phone is back.
    await app.setOnline(true);
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    expect(server.applied(PROGRESS)[0].body).toEqual({ items: fullItems({ beer: 1 }), notes: 'No signal here', entry_date: TEST_DATE });
    await waitFor(() => expect(sheet()).toHaveTextContent(/Saved \d\d:\d\d/));
  });

  it('keeps the note to 1000 characters', async () => {
    await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    expect(notesField().props.maxLength).toBe(1000);
  });

  it("does not take a typed space from under the person when the portal's copy of the note comes back without it", async () => {
    const { app, server, portal } = await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    await fireEvent.changeText(notesField(), 'Left two ');
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    // The portal keeps the note without the space after it.
    expect(portal.progress['101']?.notes).toBe('Left two');

    // The board is read again while the person is still on the note (a notice from another phone, the screen coming back).
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: [...MINIBAR_ROOT] });
    });
    expect(notesField().props.value).toBe('Left two ');

    // The person types on, on the text that is in the field: the next word is a word of its own.
    await fireEvent.changeText(notesField(), `${String(notesField().props.value)}w`);
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(2));
    expect(bodyOf(server.applied(PROGRESS)[1]).notes).toBe('Left two w');
  });

  it('sends what is still waiting when the phone is back online, with the sheet closed', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />);
    await app.setOnline(false);
    await openCard('101');
    await fireEvent.changeText(notesField(), 'Typed in the basement');
    await closeSheet();
    await settle(app, 300);
    // Nothing went out while the sheet was open, and nothing does while there is no signal.
    expect(server.applied(PROGRESS)).toHaveLength(0);

    // The sheet stays closed: the board sends the note by itself when the connection is back.
    await app.setOnline(true);
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    expect(server.applied(PROGRESS)[0].path).toBe('/housekeeping/minibar/101/progress');
    expect(server.applied(PROGRESS)[0].body).toEqual({ notes: 'Typed in the basement', entry_date: TEST_DATE });
  });

  it('keeps the steppers of a saved card off and its note editable', async () => {
    slowTheAutosave();
    const { server } = await openMinibar(<MinibarBoardScreen />, { portal: { saved: { 101: rawEntry() } } });
    await openCard('101');
    expect(button('One more Coca Cola').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('hk-minibar-outcomes-dnd').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(notesField(), 'Note on a saved card');
    await waitFor(() => expect(server.applied(PROGRESS)).toHaveLength(1));
    expect(server.applied(PROGRESS)[0].body).toEqual({ notes: 'Note on a saved card', entry_date: TEST_DATE });
  });
});

describe('the outcome chosen on a card', () => {
  it('is still chosen when the card is opened again without saving', async () => {
    await openMinibar(<MinibarBoardScreen />);
    await openCard('102');
    await fireEvent.press(screen.getByTestId('hk-minibar-outcomes-already'));
    await closeSheet();
    await openCard('102');
    expect(screen.getByTestId('hk-minibar-outcomes-already').props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(screen.getByTestId('hk-minibar-outcomes-refill').props.accessibilityState).toMatchObject({ checked: false, disabled: false });
    // The choice counts: this outcome needs no quantities, and Save is on.
    expect(button('One more Beer').props.accessibilityState).toMatchObject({ disabled: true });
    expect(primary()).toHaveTextContent('Save');
  });

  it('is back at Refill once an admin reopened the card', async () => {
    const { app, server, portal } = await openMinibar(<MinibarBoardScreen />, { caps: ADMIN_CAPS });
    await openCard('101');
    await fireEvent.press(screen.getByTestId('hk-minibar-outcomes-dnd'));
    await closeSheet();
    // Another phone saved the card meanwhile: its saved outcome is the one shown.
    portal.saved['101'] = rawEntry({ id: 60 });
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: [...MINIBAR_ROOT] });
    });
    await openCard('101');
    expect(screen.getByTestId('hk-minibar-outcomes-refill').props.accessibilityState).toMatchObject({ checked: true, disabled: true });

    // Reopened by an admin: the sheet starts over, as on a card nobody filled, and not on the choice made before.
    await fireEvent.press(button('Reopen card'));
    await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
    await waitFor(() => expect(server.applied('POST /housekeeping/admin/minibar/:card/clear')).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId('hk-minibar-outcomes-refill').props.accessibilityState).toMatchObject({ checked: true, disabled: false }));
    expect(screen.getByTestId('hk-minibar-outcomes-dnd').props.accessibilityState).toMatchObject({ checked: false, disabled: false });
  });
});

describe('the second refill', () => {
  it('shows a second set of steppers where an admin opened it, and saves it through minibar.second with the version', async () => {
    slowTheAutosave();
    const { app, server } = await openMinibar(<MinibarBoardScreen />, { portal: { saved: { 101: rawEntry({ id: 80, second_open: true }) } } });
    expect(await screen.findByTestId(`${rowId('101')}-status`)).toHaveTextContent('Second refill open');
    await openCard('101');
    // The standard fill is locked; the second sheet is open. A screen reader tells the two apart: the second refill's steppers say so.
    expect(stepper('101', 'beer').getByRole('button', { name: 'One more Beer' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(stepper('101', 'beer').queryByRole('button', { name: 'One more second refill Beer' })).toBeNull();
    expect(stepper('101', 'beer', true).getByRole('button', { name: 'One more second refill Beer' }).props.accessibilityState).toMatchObject({ disabled: false });
    expect(stepper('101', 'beer', true).getByRole('button', { name: 'One less second refill Beer' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(stepper('101', 'beer', true).queryByRole('button', { name: 'One more Beer' })).toBeNull();
    expect(screen.getByTestId('hk-minibar-sheet-notice')).toHaveTextContent('Refilled. The second refill is open below. Refill quantities are locked.');
    expect(primary()).toHaveTextContent('Nothing to save yet');
    expect(screen.getByTestId('hk-minibar-sheet-hint')).toHaveTextContent(NOTHING_SECOND_SENTENCE);

    await count('101', 'beer', 'Beer', 2, true);
    await waitFor(() => expect(primary()).toHaveTextContent('Save second refill'));
    await fireEvent.press(primary());
    await waitFor(() => expect(server.applied(SECOND)).toHaveLength(1));
    const [sent] = server.applied(SECOND);
    expect(sent.path).toBe('/housekeeping/minibar/101/second');
    expect(sent.body).toEqual({ items: fullItems({ beer: 2 }), version: 1, entry_date: TEST_DATE });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(server.applied(SAVE)).toHaveLength(0);

    await waitFor(async () =>
      expect((await app.outbox().list({ module: 'hk', states: ['done'] })).map((entry) => entry.kind)).toEqual(['minibar.second']),
    );
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    await waitFor(() => expect(statusOf('101')).toHaveTextContent('Refilled'));
    expect(screen.getByTestId(rowId('101'))).toHaveTextContent(holding('1 refill + 2 = 3'));
    expect(lastOf('101')).toHaveTextContent(/^Last: Saved the second refill by Test Employee at \d\d:\d\d$/);

    // Filled once: the second sheet is locked too.
    await openCard('101');
    expect(screen.getByTestId('hk-minibar-second-101')).toHaveTextContent(/Second refill savedSaved by Test Employee at \d\d:\d\d/);
    expect(counted('101', 'beer', true)).toBe('2');
    expect(stepper('101', 'beer', true).getByRole('button', { name: 'One more second refill Beer' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId('hk-minibar-sheet-bar')).toBeNull();
  });

  it('has no second sheet on a card where nobody opened one', async () => {
    await openMinibar(<MinibarBoardScreen />);
    await openCard('101');
    expect(screen.queryByTestId('hk-minibar-second-101')).toBeNull();
  });

  it('waits offline as minibar.second and goes out when the phone is back', async () => {
    slowTheAutosave();
    const { app, server } = await openMinibar(<MinibarBoardScreen />, { portal: { saved: { 101: rawEntry({ id: 80, second_open: true }) } } });
    await openCard('101');
    await count('101', 'beer', 'Beer', 1, true);
    await app.setOnline(false);
    await fireEvent.press(primary());
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    const waiting = await app.outbox().list({ module: 'hk' });
    expect(waiting.map((entry) => [entry.kind, entry.path])).toEqual([['minibar.second', '/housekeeping/minibar/101/second']]);
    await app.setOnline(true);
    await waitFor(() => expect(server.applied(SECOND)).toHaveLength(1));
    await waitFor(() => expect(statusOf('101')).toHaveTextContent('Refilled'));
  });
});
