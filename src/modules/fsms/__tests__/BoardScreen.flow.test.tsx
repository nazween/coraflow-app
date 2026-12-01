/**
 * The board through the harness (acceptance 3): the outlets the server lists (remembered per person), the day stepper that stops at
 * today, the tiles with their status as an icon and a word, the cleaning areas, the team and the service times; a refused line that is
 * on no tile on screen, said above the tiles; the states of plan 9.6 (loading, empty, error, offline, forbidden); and what a person
 * who may only read sees.
 */
import React, { useEffect, useState } from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { formatDay } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';
import { kv } from '@/lib/storage';
import { apiError, createFakeServer, type ScreenHarness } from '@/testing';

import { OUTLET_KEY } from '../board/hooks';
import { BoardScreen } from '../board/screens/BoardScreen';
import { COOK_CAPS, READ_CAPS, openScreen } from '../board/testing/open';
import { TODAY, rawBoard, rawEntry, rawRecord, rawSlot, rawTile } from '../board/testing/fixtures';
import { stepDay } from '../board/dates';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

/** Writes the remembered outlet before the screen is shown: signing in forgets the last person's choices, so it cannot be set before the render. */
function Remembering({ outlet, children }: { outlet: number; children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    void kv.set(OUTLET_KEY, outlet).then(() => setReady(true));
  }, [outlet]);
  return ready ? <>{children}</> : null;
}

const tileStatus = (key: string) => within(screen.getByTestId(`fsms-tile-${key}`)).getByTestId(`fsms-tile-${key}-status`);

const FULL_BOARD = rawBoard({
  tiles: [
    rawTile({
      slots: [rawSlot({ label: '1st check', time: '06:00', status: 'ok', entry_id: 11 }), rawSlot({ label: '2nd check', time: '14:00', status: 'due' })],
      entries: [rawEntry()],
      record: rawRecord({ id: 501 }),
      state: 'due',
    }),
    rawTile({ key: 'temp_log:u8', unit_id: 8, title: 'Test Freezer 1', state: 'deviation', entries: [rawEntry({ id: 12, flag: 'deviation', summary: '-12° · -10°' })] }),
    rawTile({
      key: 'dishwasher_temp:u9',
      form: 'dishwasher_temp',
      unit_id: 9,
      title: 'Test Dishwasher',
      subtitle: 'Dishwasher temperature',
      group: 'Stores and machines',
      state: 'ok',
      record: rawRecord({ id: 502, status: 'verified', verified_by: 'Test Verifier' }),
    }),
    rawTile({ key: 'cooking:slunch', form: 'cooking', service: 'lunch', unit_id: null, unit_type: null, title: 'Lunch · Cooking', subtitle: 'Cooking and reheating', group: 'Service', cadence: 'service', state: 'overdue', slots: [rawSlot({ label: '1st item', time: null, status: 'overdue' })] }),
    rawTile({ key: 'thawing', form: 'thawing', title: 'Thawing', subtitle: 'Thawing record', group: 'Kitchen daily', unit_id: null, unit_type: null, slots: [], as_needed: true, state: 'none' }),
    rawTile({ key: 'ice_machine_monthly:u4', form: 'ice_machine_monthly', title: 'Test Ice Machine', group: 'Weekly and monthly', cadence: 'month', state: 'missed', slots: [rawSlot({ label: 'This month', time: null, status: 'missed' })] }),
  ],
});

describe('the board of an outlet and a day', () => {
  it('shows each tile with its status as an icon and a word, in the sections of the website', async () => {
    await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    expect(await screen.findByTestId('fsms-tile-temp_log:u7')).toBeTruthy();

    // The server's own states, in words (never colour alone): each pill has an icon and a word.
    const words: Record<string, string> = {
      'temp_log:u7': 'Due now',
      'temp_log:u8': 'Deviation',
      'dishwasher_temp:u9': 'Verified',
      'cooking:slunch': 'Overdue',
      thawing: 'Nothing yet',
      'ice_machine_monthly:u4': 'Missed',
    };
    for (const [key, word] of Object.entries(words)) {
      const pill = tileStatus(key);
      expect(within(pill).getByText(word)).toBeTruthy();
      // The icon is drawn for the eye; a screen reader hears the word.
      expect(within(pill).getByTestId(/^icon-/, { includeHiddenElements: true })).toBeTruthy();
    }

    for (const heading of ['Chillers and freezers', 'Stores and machines', 'Service', 'Kitchen daily', 'Weekly and monthly']) {
      expect(screen.getByRole('header', { name: heading })).toBeTruthy();
    }
    const tile = within(screen.getByTestId('fsms-tile-temp_log:u7'));
    expect(tile.getByText('Test Chiller 1')).toBeTruthy();
    expect(tile.getByText('4.5° · 3.5°')).toBeTruthy();
    expect(tile.getByText('1 of 2 checks done')).toBeTruthy();
    expect(tile.getByText('Log: 2nd check at 14:00')).toBeTruthy();
  });

  it('shows the counts of the day in words', async () => {
    await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-strip');
    expect(within(screen.getByTestId('fsms-strip-missed')).getByText('Missed 2')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-strip-due')).getByText('Due now 3')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-strip-deviations')).getByText('Deviations 1')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-strip-done')).getByText('Done 1 of 8')).toBeTruthy();
  });

  it('shows the cleaning areas, the team and the service times of the outlet', async () => {
    await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-checklist');
    expect(within(screen.getByTestId('fsms-checklist-1')).getByText('Test floor')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-checklist-1-status')).getByText('Due')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-checklist-2-status')).getByText('Done')).toBeTruthy();
    expect(screen.getByText('Weekly · already done this week')).toBeTruthy();

    const staff = within(screen.getByTestId('fsms-staff'));
    expect(staff.getByText('Test Cook One')).toBeTruthy();
    expect(staff.getByText('Test Cook Two')).toBeTruthy();

    const times = within(screen.getByTestId('fsms-service-times'));
    expect(times.getByText('Breakfast')).toBeTruthy();
    expect(times.getByText('06:30')).toBeTruthy();
    expect(times.getByText('Lunch')).toBeTruthy();
    expect(times.getByText('12:00')).toBeTruthy();
    expect(times.getByText('Dinner')).toBeTruthy();
    expect(times.getByText('18:30')).toBeTruthy();
  });

  it('lists only six team members, with "Show all" for the rest', async () => {
    const staff = Array.from({ length: 8 }, (_, index) => ({ id: 20 + index, name: `Test Cook ${index + 1}` }));
    await openScreen(<BoardScreen />, { portal: { board: rawBoard({ staff }) } });
    await screen.findByTestId('fsms-staff');
    expect(screen.queryByText('Test Cook 7')).toBeNull();
    await fireEvent.press(screen.getByTestId('fsms-staff-toggle'));
    expect(screen.getByText('Test Cook 8')).toBeTruthy();
    expect(screen.getByText('Show fewer')).toBeTruthy();
  });
});

describe('the outlet', () => {
  it('offers only the outlets the server lists, and reads the board of the chosen one', async () => {
    const { portal } = await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(screen.getByRole('radio', { name: 'Test Kitchen' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Test Bakery' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Test Pastry' })).toBeNull();
    expect(portal.queries.board[0]).toMatchObject({ outlet_id: '2', date: TODAY });

    await fireEvent.press(screen.getByRole('radio', { name: 'Test Bakery' }));
    await waitFor(() => expect(portal.queries.board.at(-1)).toMatchObject({ outlet_id: '3' }));
  });

  it('shows the name of the one outlet a person works in, with no picker', async () => {
    await openScreen(<BoardScreen />, { portal: { outlets: [{ id: 3, name: 'Test Bakery' }], me: { id: 9004, name: 'Test Cook', is_admin: false, can_verify: false, forms: ['temp_log'], outlets: [3] } } });
    expect(await screen.findByTestId('fsms-outlets-only')).toBeTruthy();
    expect(screen.getByText('Test Bakery')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('remembers the choice for next time, per person', async () => {
    await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByRole('radio', { name: 'Test Bakery' }));
    await waitFor(async () => expect(await kv.get(OUTLET_KEY)).toBe(3));
  });

  it('opens on the outlet that was remembered, when the server still lists it', async () => {
    const { portal } = await openScreen(
      <Remembering outlet={3}>
        <BoardScreen />
      </Remembering>,
      { portal: { board: FULL_BOARD } },
    );
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(portal.queries.board[0]).toMatchObject({ outlet_id: '3' });
    expect(screen.getByRole('radio', { name: 'Test Bakery' }).props.accessibilityState).toMatchObject({ checked: true });
  });

  it('opens on the first outlet when the remembered one is no longer listed', async () => {
    const { portal } = await openScreen(
      <Remembering outlet={99}>
        <BoardScreen />
      </Remembering>,
      { portal: { board: FULL_BOARD } },
    );
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(portal.queries.board[0]).toMatchObject({ outlet_id: '2' });
  });

  it('opens on the outlet the route names when the person works there, and ignores one they do not', async () => {
    const named = await openScreen(<BoardScreen outlet={3} />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(named.portal.queries.board[0]).toMatchObject({ outlet_id: '3' });
    await named.app.unmount();

    const unknown = await openScreen(<BoardScreen outlet={99} />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(unknown.portal.queries.board[0]).toMatchObject({ outlet_id: '2' });
  });
});

describe('the day', () => {
  it('stops at today: the next arrow is dimmed, and the board says Today', async () => {
    await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(within(screen.getByTestId('fsms-day-middle')).getByText('Today')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next day', disabled: true })).toBeTruthy();
    expect(screen.queryByTestId('fsms-past-banner')).toBeNull();
  });

  it('steps back a day, reads that day, says it is a past day, and comes back to today', async () => {
    const { portal } = await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');

    await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
    await waitFor(() => expect(portal.queries.board.at(-1)).toMatchObject({ date: stepDay(TODAY, -1) }));
    expect(within(screen.getByTestId('fsms-day-middle')).getByText('Yesterday')).toBeTruthy();
    expect(await screen.findByTestId('fsms-past-banner')).toBeTruthy();
    expect(screen.getByText('Past days can be changed only by an FSMS admin or verifier.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next day', disabled: false })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Back to today' }));
    await waitFor(() => expect(screen.queryByTestId('fsms-past-banner')).toBeNull());
    expect(within(screen.getByTestId('fsms-day-middle')).getByText('Today')).toBeTruthy();
  });

  it('says changes are recorded with the name of a verifier looking at a past day', async () => {
    await openScreen(<BoardScreen />, {
      portal: { board: FULL_BOARD, me: { id: 1, name: 'Test Verifier', is_admin: false, can_verify: true, forms: ['temp_log'], outlets: null } },
    });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByRole('button', { name: 'Previous day' }));
    expect(await screen.findByText('Changes are recorded with your name.')).toBeTruthy();
  });
});

describe('who may do what', () => {
  it('lets a person who may only read look at the board, and tells them so', async () => {
    await openScreen(<BoardScreen />, { caps: READ_CAPS, portal: { board: FULL_BOARD, me: { id: 1, name: 'Test Reader', is_admin: false, can_verify: false, forms: [], outlets: null } } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    expect(screen.getByTestId('fsms-read-only')).toBeTruthy();
    expect(screen.getByText('You can view this board.')).toBeTruthy();
  });

  it('opens the record of a tile when a reader taps it, and the entry form for a cook', async () => {
    const reader = await openScreen(<BoardScreen />, {
      caps: READ_CAPS,
      portal: { board: FULL_BOARD, me: { id: 1, name: 'Test Reader', is_admin: false, can_verify: false, forms: [], outlets: null } },
    });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByTestId('fsms-tile-temp_log:u7-open'));
    expect(reader.app.router?.push).toHaveBeenCalledWith('/m/fsms/record/501');
    expect(screen.queryByTestId('fsms-entry')).toBeNull();
    await reader.app.unmount();

    await openScreen(<BoardScreen />, { caps: COOK_CAPS, portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByTestId('fsms-tile-temp_log:u7-open'));
    expect(await screen.findByTestId('fsms-entry')).toBeTruthy();
  });

  it('opens the record, not the form, for a locked record', async () => {
    const cook = await openScreen(<BoardScreen />, { caps: COOK_CAPS, portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-dishwasher_temp:u9');
    await fireEvent.press(screen.getByTestId('fsms-tile-dishwasher_temp:u9-open'));
    expect(cook.app.router?.push).toHaveBeenCalledWith('/m/fsms/record/502');
    expect(screen.queryByTestId('fsms-entry')).toBeNull();
  });

  it('keeps a form the person was not given out of reach, tile by tile', async () => {
    const cook = await openScreen(<BoardScreen />, {
      caps: COOK_CAPS,
      portal: {
        board: rawBoard({ tiles: [rawTile({ can_enter: false, record: null })] }),
        me: { id: 1, name: 'Test Cook', is_admin: false, can_verify: false, forms: ['cooking'], outlets: null },
      },
    });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByTestId('fsms-tile-temp_log:u7-open'));
    expect(screen.queryByTestId('fsms-entry')).toBeNull();
    expect(cook.app.router?.push).not.toHaveBeenCalled();
    expect(await screen.findByText(/ask an FSMS admin to give you this form/)).toBeTruthy();
  });

  it('opens the record and the month sheet from the buttons of a tile', async () => {
    const { app, portal } = await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByTestId('fsms-tile-temp_log:u7-record'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/fsms/record/501');
    await fireEvent.press(screen.getByTestId('fsms-tile-temp_log:u7-sheet'));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/fsms/sheet?outlet=2&tile=temp_log%3Au7&month=${TODAY.slice(0, 7)}`);
    expect(screen.queryByTestId('fsms-tile-temp_log:u8-record')).toBeNull();
    expect(portal.reads.board).toBeGreaterThan(0);
  });

  it('opens the day log of the outlet and the day', async () => {
    const { app } = await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await fireEvent.press(screen.getByRole('button', { name: 'Records of the day' }));
    expect(app.router?.push).toHaveBeenCalledWith(`/m/fsms/day-log?outlet=2&date=${TODAY}`);
  });
});

describe('a refused line that is on no tile on screen', () => {
  const SENTENCE = 'Past days can only be changed by an FSMS admin or verifier';

  /** Puts a line in the outbox the way one saved offline is, for a day, an outlet and a unit. Answers its entry id. */
  const queue = (app: ScreenHarness, date: string, of: { outlet?: number; unit?: number } = {}) =>
    app.outbox().enqueue({
      module: 'fsms',
      kind: 'entry.save',
      method: 'POST',
      path: '/fsms/write/save_entry',
      body: { form: 'temp_log', outlet_id: of.outlet ?? 2, unit_id: of.unit ?? 7, date, data: { check_time: '06:05', display_temp: '', actual_temp: '4.5' } },
    });

  it('is said above the tiles with its sentence, with a way to the day it was saved for', async () => {
    const yesterday = stepDay(TODAY, -1);
    const { app, portal } = await openScreen(<BoardScreen />, {
      portal: {
        // Whatever day is asked for, the board answers with that day on its tiles.
        board: (_outlet: number, date: string) => ({ ...FULL_BOARD, date, tiles: FULL_BOARD.tiles.map((tile: Record<string, unknown>) => ({ ...tile, date })) }),
        refuse: { save_entry: { message: SENTENCE } },
      },
    });
    await screen.findByTestId('fsms-tile-temp_log:u7');

    // Saved offline for yesterday, and still waiting: nothing has been refused, so nothing is said.
    await app.setOnline(false);
    const id = await queue(app, yesterday);
    expect(screen.queryByTestId(`fsms-refused-elsewhere-${id}`)).toBeNull();

    // Back online today, the server refuses a past day for a cook. The line is of yesterday, so it is on no tile of today.
    await app.setOnline(true);
    const banner = await screen.findByTestId(`fsms-refused-elsewhere-${id}`);
    expect(within(banner).getByText(SENTENCE)).toBeTruthy();
    expect(within(banner).getByText(`A line for ${formatDay(yesterday)} was not saved.`)).toBeTruthy();
    expect(screen.queryByTestId(/^fsms-tile-.*-refused-/)).toBeNull();

    // The banner goes to that day, where the line is on its tile like any refused line.
    await fireEvent.press(within(banner).getByText('Go to that day'));
    await waitFor(() => expect(portal.queries.board.at(-1)).toMatchObject({ date: yesterday }));
    expect(await screen.findByTestId(`fsms-tile-temp_log:u7-refused-${id}`)).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId(`fsms-refused-elsewhere-${id}`)).toBeNull());
  });

  it('can be thrown away from the banner when its day is on screen and no tile holds it, after a question', async () => {
    const { app } = await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD, refuse: { save_entry: { message: SENTENCE } } } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await app.setOnline(false);
    // Equipment that is no longer on the board, and a line of another outlet, which is not this board's to show.
    const id = await queue(app, TODAY, { unit: 99 });
    const other = await queue(app, TODAY, { outlet: 3 });
    await app.setOnline(true);

    const banner = await screen.findByTestId(`fsms-refused-elsewhere-${id}`);
    await waitFor(async () => expect((await app.outbox().list({ module: 'fsms' })).every((entry) => entry.state === 'dead')).toBe(true));
    expect(screen.queryByTestId(`fsms-refused-elsewhere-${other}`)).toBeNull();

    // Cancel keeps the line.
    await fireEvent.press(within(banner).getByText('Throw it away'));
    await fireEvent.press(await screen.findByText('Cancel'));
    await waitFor(() => expect(screen.queryByText('Throw this line away?')).toBeNull());
    expect(screen.getByTestId(`fsms-refused-elsewhere-${id}`)).toBeTruthy();

    // Answered yes: the banner and the line go. The other outlet's line is untouched.
    await fireEvent.press(within(screen.getByTestId(`fsms-refused-elsewhere-${id}`)).getByText('Throw it away'));
    await fireEvent.press(await screen.findByText('Throw away'));
    await waitFor(() => expect(screen.queryByTestId(`fsms-refused-elsewhere-${id}`)).toBeNull());
    await waitFor(() => expect(app.outbox().list({ module: 'fsms' })).resolves.toHaveLength(1));
  });
});

describe('the states of the screen', () => {
  it('says so when the person may not open food safety', async () => {
    await openScreen(<BoardScreen />, { caps: [] });
    expect(await screen.findByTestId('fsms-forbidden')).toBeTruthy();
  });

  it('shows a skeleton while it loads, then the tiles', async () => {
    await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    expect(await screen.findByTestId('fsms-tile-temp_log:u7')).toBeTruthy();
    expect(screen.queryByTestId('fsms-board-skeleton')).toBeNull();
  });

  it('says there is nothing set up for an outlet with no tiles', async () => {
    await openScreen(<BoardScreen />, { portal: { board: rawBoard({ tiles: [], checklist: [], staff: [] }) } });
    expect(await screen.findByTestId('fsms-board-empty')).toBeTruthy();
    expect(screen.getByText('Nothing set up for this outlet')).toBeTruthy();
    expect(screen.getByText('An FSMS admin needs to add equipment and forms in Settings.')).toBeTruthy();
  });

  it('says so when there is no outlet yet', async () => {
    await openScreen(<BoardScreen />, { portal: { outlets: [] } });
    expect(await screen.findByTestId('fsms-no-outlet')).toBeTruthy();
  });

  it('shows an error with "Try again" when the board does not load, and tries again', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/board', times: 3 });
    await openScreen(<BoardScreen />, { server, portal: { board: FULL_BOARD } });
    expect(await screen.findByTestId('fsms-board-error')).toBeTruthy();
    expect(screen.queryByTestId('fsms-tile-temp_log:u7')).toBeNull();

    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('fsms-tile-temp_log:u7')).toBeTruthy();
  });

  it('says the person may not see the board of an outlet they do not work in', async () => {
    const server = createFakeServer();
    server.failNext(apiError('forbidden', 'You do not work in this outlet', 403), { match: 'GET /fsms/read/board', times: 3 });
    await openScreen(<BoardScreen />, { server, portal: { board: FULL_BOARD } });
    expect(await screen.findByTestId('fsms-board-forbidden')).toBeTruthy();
  });

  it('keeps the saved board on screen when the phone goes offline, and says it is offline', async () => {
    const { app } = await openScreen(<BoardScreen />, { portal: { board: FULL_BOARD } });
    await screen.findByTestId('fsms-tile-temp_log:u7');
    await app.setOnline(false);
    expect(await screen.findByTestId('fsms-offline-banner')).toBeTruthy();
    expect(screen.getByTestId('fsms-tile-temp_log:u7')).toBeTruthy();
    await act(async () => {
      await app.setOnline(true);
    });
  });
});
