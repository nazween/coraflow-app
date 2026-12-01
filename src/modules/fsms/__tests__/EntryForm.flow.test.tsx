/**
 * The entry form through the board (acceptance 4 to 6 and 9): the form built from the server's definition (a new line opens at the
 * phone's clock, never at the time the board was last read), the live check 400 ms after the last key (limits, flags and blocking
 * messages inline, Save off while a blocking message stands), a corrective action for a deviation, Save through the outbox (kind
 * entry.save: "Waiting to send" on the tile, sent once after a reconnect, sent once after a lost answer), a refusal shown on the tile
 * with its sentence while the line stays editable, a refused line thrown away only after a question is answered yes, and no Save for a
 * person who may only read.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, renderWithApp } from '@/testing';

import { EntryFormSheet } from '../board/components/EntryFormSheet';
import { BoardScreen } from '../board/screens/BoardScreen';
import { restoreClock, setClock } from '../board/testing/clock';
import { COOK_CAPS, READ_CAPS, openScreen } from '../board/testing/open';
import { FORMS, TODAY, decodeInput, rawBoard, rawSlot, rawTile } from '../board/testing/fixtures';
import { parseBoard, parseBootstrap } from '../schemas';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  // The phone's clock is at 14:05 in Maldives: the time a new line opens at.
  setClock();
});
afterEach(restoreClock);

const BOARD = rawBoard({
  tiles: [
    rawTile({ slots: [rawSlot({ label: '1st check', time: '06:00', status: 'overdue' }), rawSlot({ label: '2nd check', time: '14:00', status: 'due' })], state: 'overdue' }),
  ],
});

const TILE = 'fsms-tile-temp_log:u7';
const save = () => screen.getByTestId('fsms-entry-bar-primary');
const saveIsOff = () => expect(save().props.accessibilityState).toMatchObject({ disabled: true });
const saveIsOn = () => expect(save().props.accessibilityState?.disabled).toBeFalsy();
const actual = () => screen.getByLabelText('Actual (INT), °C');
const type = (text: string) => fireEvent.changeText(actual(), text);

async function openForm(options: Parameters<typeof openScreen>[1] = {}) {
  const opened = await openScreen(<BoardScreen />, { portal: { board: BOARD }, ...options });
  await screen.findByTestId(TILE);
  await fireEvent.press(screen.getByTestId(`${TILE}-open`));
  await screen.findByTestId('fsms-entry');
  return opened;
}

describe('the form is built from the definition of the server', () => {
  it('shows the title, the check it is for, the rule and every field, with the current time of the resort', async () => {
    await openForm();
    expect(screen.getByText('Chiller / freezer temperature')).toBeTruthy();
    expect(screen.getByText(/Test Chiller 1 · 1st check · 06:00/)).toBeTruthy();
    expect(screen.getByText('Chillers: target below 5°C, operational limit 8°C.')).toBeTruthy();
    // The check the form is for is the first one still open: overdue or due now. The time is the phone's clock, 14:05.
    expect(screen.getByLabelText('Check done at, 14:05')).toBeTruthy();
    expect(screen.getByLabelText('Display (EXT), °C')).toBeTruthy();
    expect(actual()).toBeTruthy();
    expect(screen.getByText('Optional')).toBeTruthy();
  });

  it("takes the time from the phone's clock as the form opens, not from the board's answer, and reads the clock again at each opening", async () => {
    // The board was last read at 06:00. A board left open all morning must not stamp a line saved at 14:05 with 06:00.
    await openScreen(<BoardScreen />, { portal: { board: { ...BOARD, now: '06:00' } } });
    await screen.findByTestId(TILE);
    await fireEvent.press(screen.getByTestId(`${TILE}-open`));
    await screen.findByTestId('fsms-entry');
    expect(screen.getByLabelText('Check done at, 14:05')).toBeTruthy();

    // Closed, then opened again later: the clock is read afresh.
    await fireEvent.press(screen.getByTestId('fsms-entry-bar-secondary'));
    await waitFor(() => expect(screen.queryByTestId('fsms-entry')).toBeNull());
    setClock('15:40');
    await fireEvent.press(screen.getByTestId(`${TILE}-open`));
    await screen.findByTestId('fsms-entry');
    expect(screen.getByLabelText('Check done at, 15:40')).toBeTruthy();
  });

  it('keeps Save off until what is required is filled, and says what is missing', async () => {
    await openForm();
    saveIsOff();
    expect(within(screen.getByTestId('fsms-entry-status')).getByText('Fill in actual (int)')).toBeTruthy();
  });

  it('says a number is not a number, and keeps Save off', async () => {
    await openForm();
    await type('-');
    expect(await screen.findByText('Actual (INT) must be a number')).toBeTruthy();
    saveIsOff();
    await type('-70');
    expect(await screen.findByText('Actual (INT): that value is not possible')).toBeTruthy();
  });
});

describe('the live check', () => {
  it('asks the server 400 ms after the last key, once, with the values typed, and shows its verdict inline', async () => {
    const { portal } = await openForm();
    await type('4');
    await type('4.');
    await type('4.5');
    // Nothing is asked while the person is still typing.
    expect(portal.reads.evaluate ?? 0).toBe(0);

    await waitFor(() => expect(portal.reads.evaluate).toBe(1));
    const [query] = portal.queries.evaluate;
    expect(query).toMatchObject({ form: 'temp_log', outlet_id: '2', unit_id: '7', date: TODAY });
    expect(decodeInput(query.input).data).toEqual({ check_time: '14:05', display_temp: '', actual_temp: '4.5' });
    await waitFor(() => expect(within(screen.getByTestId('fsms-entry-status')).getByText('In limit')).toBeTruthy());
    saveIsOn();
    expect(portal.reads.evaluate).toBe(1);
  });

  it('shows a reading outside the target as a warning and lets it be saved', async () => {
    await openForm();
    await type('6');
    expect(await screen.findByText('Outside the target but inside the limit')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-entry-status')).getByText('Outside target')).toBeTruthy();
    saveIsOn();
  });

  it('asks for a corrective action on a deviation, with its explanation, and keeps Save off until it is written', async () => {
    const { portal, server } = await openForm();
    await type('9');
    expect(await screen.findByText('Corrective action required before saving')).toBeTruthy();
    expect(screen.getByText('Actual 9°C is above the operational limit of 8°C')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-entry-status')).getByText('Deviation')).toBeTruthy();
    saveIsOff();

    await fireEvent.changeText(screen.getByTestId('fsms-entry-corrective'), 'abc');
    saveIsOff();
    // One tap on a quick answer instead of typing with wet hands; it is added after what was typed.
    await fireEvent.press(screen.getByTestId('fsms-entry-quick-0'));
    saveIsOn();
    await fireEvent.press(save());

    await waitFor(() => expect(server.applied('POST /fsms/write/save_entry')).toHaveLength(1));
    expect(portal.saved[0]).toMatchObject({ form: 'temp_log', corrective_action: 'abc. Informed the manager, maintenance called' });
    expect(portal.saved[0].data.actual_temp).toBe('9');
  });

  it('shows a blocking message in the form and keeps Save off while it stands', async () => {
    const { portal } = await openForm({
      portal: {
        board: BOARD,
        evaluate: (data) => (data.actual_temp === '4' ? { flag: 'ok', messages: [], blocking: 'Enter the ice point reading.' } : { flag: 'ok', messages: [], blocking: null }),
      },
    });
    await type('4');
    expect(await screen.findByText('Enter the ice point reading.')).toBeTruthy();
    saveIsOff();

    await type('4.5');
    // The old verdict is not about the new values: it goes at once, and Save waits for the new one.
    await waitFor(() => expect(screen.queryByText('Enter the ice point reading.')).toBeNull());
    await waitFor(saveIsOn);
    expect(portal.reads.evaluate).toBe(2);
  });

  it('shows the sentence of the server when it refuses to check, and keeps Save off', async () => {
    const { server } = await openForm();
    server.failNext(apiError('validation_failed', 'Unknown equipment for this outlet', 422), { match: 'GET /fsms/read/evaluate', times: 3 });
    await type('4.5');
    expect(await screen.findByText('Unknown equipment for this outlet')).toBeTruthy();
    saveIsOff();
  });
});

describe('Save goes through the outbox', () => {
  it('sends the line once, with the form, the outlet, the unit, the day and the values, and an idempotency key', async () => {
    const { portal, server, app } = await openForm();
    await type('4.5');
    await waitFor(saveIsOn);
    await fireEvent.press(save());

    await waitFor(() => expect(server.applied('POST /fsms/write/save_entry')).toHaveLength(1));
    expect(portal.saved).toEqual([
      { form: 'temp_log', outlet_id: 2, unit_id: 7, date: TODAY, data: { check_time: '14:05', display_temp: '', actual_temp: '4.5' } },
    ]);
    const [sent] = server.requests('POST /fsms/write/save_entry');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    // The sheet closes once the line is safe on the phone.
    await waitFor(() => expect(screen.queryByTestId('fsms-entry')).toBeNull());
  });

  it('shows "Waiting to send" on the tile until the line is sent, and sends it once after a reconnect', async () => {
    const { app, server, portal } = await openForm();
    await app.setOnline(false);
    expect(await screen.findByTestId('fsms-entry-unchecked')).toBeTruthy();
    expect(screen.getByText('You are offline, so this has not been checked')).toBeTruthy();

    await type('4.5');
    // Offline there is no verdict, and the line may still be saved: the server checks it when it is sent.
    await waitFor(saveIsOn);
    await fireEvent.press(save());

    expect(await screen.findByTestId(`${TILE}-waiting`)).toBeTruthy();
    expect(within(screen.getByTestId(`${TILE}-waiting`)).getByText('Waiting to send')).toBeTruthy();
    expect(await app.outbox().pendingCount()).toBe(1);
    expect(server.applied('POST /fsms/write/save_entry')).toHaveLength(0);
    expect(portal.reads.evaluate ?? 0).toBe(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /fsms/write/save_entry')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId(`${TILE}-waiting`)).toBeNull());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    expect(server.applied('POST /fsms/write/save_entry')).toHaveLength(1);
    expect(portal.saved).toHaveLength(1);
    expect(await app.outbox().pendingCount()).toBe(0);
  });

  it('sends a line once even when the answer is lost: the retry carries the same key and the server replays', async () => {
    const { server, portal } = await openForm();
    await type('4.5');
    await waitFor(saveIsOn);
    server.dropResponse({ match: 'POST /fsms/write/save_entry' });
    await fireEvent.press(save());

    await waitFor(() => expect(server.requests('POST /fsms/write/save_entry').length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
    const [first, second] = server.requests('POST /fsms/write/save_entry');
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(server.applied('POST /fsms/write/save_entry')).toHaveLength(1);
    expect(portal.saved).toHaveLength(1);
  });

  it('shows the sentence of a 422 on the tile, and the line stays editable: fix it and send it again', async () => {
    const { portal, server } = await openForm({
      portal: { board: BOARD, refuse: { save_entry: { message: 'The time is later than now. Enter the time the check was actually done.', once: true } } },
    });
    await type('4.5');
    await waitFor(saveIsOn);
    await fireEvent.press(save());

    const refused = await screen.findByTestId(/^fsms-tile-temp_log:u7-refused-/);
    expect(within(refused).getByText('The time is later than now. Enter the time the check was actually done.')).toBeTruthy();
    expect(within(refused).getByText(/still editable/)).toBeTruthy();
    expect(screen.queryByTestId(`${TILE}-waiting`)).toBeNull();
    // The server saw the line and refused it: nothing was saved.
    expect(server.requests('POST /fsms/write/save_entry')).toHaveLength(1);
    expect(portal.saved).toHaveLength(0);

    // "Fix and send again" opens the form with the values that were sent.
    await fireEvent.press(within(refused).getByText('Fix and send again'));
    await screen.findByTestId('fsms-entry');
    expect(actual().props.value).toBe('4.5');
    await type('4.2');
    await waitFor(saveIsOn);
    await fireEvent.press(save());

    await waitFor(() => expect(portal.saved).toHaveLength(1));
    expect(server.requests('POST /fsms/write/save_entry')).toHaveLength(2);
    expect(portal.saved[0].data.actual_temp).toBe('4.2');
    // The refused entry is forgotten once the new one is saved.
    await waitFor(() => expect(screen.queryByTestId(/^fsms-tile-temp_log:u7-refused-/)).toBeNull());
  });

  it('lets a refused line be thrown away, but asks first: Cancel keeps it', async () => {
    const { app } = await openForm({ portal: { board: BOARD, refuse: { save_entry: { message: 'This record is submitted and locked. An FSMS admin can reopen it.', once: true } } } });
    await type('4.5');
    await waitFor(saveIsOn);
    await fireEvent.press(save());
    const refused = await screen.findByTestId(/^fsms-tile-temp_log:u7-refused-/);
    expect(within(refused).getByText('This record is submitted and locked. An FSMS admin can reopen it.')).toBeTruthy();

    // What was typed is lost for good, so one tap is not enough. A mistap on Cancel keeps the line, and it can still be fixed.
    await fireEvent.press(within(refused).getByText('Dismiss'));
    expect(await screen.findByText('Throw this line away?')).toBeTruthy();
    expect(screen.getByText('What you typed will be lost.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Cancel'));
    await waitFor(() => expect(screen.queryByText('Throw this line away?')).toBeNull());
    const kept = screen.getByTestId(/^fsms-tile-temp_log:u7-refused-/);
    expect(within(kept).getByText('Fix and send again')).toBeTruthy();
    expect(await app.outbox().list({ module: 'fsms' })).toHaveLength(1);

    // Answered yes: the line goes.
    await fireEvent.press(within(kept).getByText('Dismiss'));
    await fireEvent.press(await screen.findByText('Throw away'));
    await waitFor(() => expect(screen.queryByTestId(/^fsms-tile-temp_log:u7-refused-/)).toBeNull());
    await waitFor(() => expect(app.outbox().list({ module: 'fsms' })).resolves.toHaveLength(0));
  });
});

describe('a person who may only read', () => {
  const bootstrap = parseBootstrap({
    me: { id: 1, name: 'Test Reader', is_admin: false, can_verify: false, forms: [], outlets: null },
    outlets: [],
    forms: FORMS,
    unit_types: [],
    services: [],
    today: TODAY,
  });
  const board = parseBoard(BOARD);

  it('sees the form with no Save and no Cancel, and is told why', async () => {
    const tile = board?.tiles[0] as NonNullable<typeof board>['tiles'][number];
    await renderWithApp(
      <EntryFormSheet
        visible
        onClose={() => {}}
        target={{ tile, form: (bootstrap?.forms ?? {}).temp_log }}
        outletId={2}
        date={TODAY}
        today={TODAY}
        staff={[]}
        checklist={[]}
        canSave={false}
      />,
      { session: 'employee', caps: READ_CAPS },
    );
    expect(await screen.findByTestId('fsms-entry')).toBeTruthy();
    expect(screen.getByText('You can look at this form but not fill it in.')).toBeTruthy();
    expect(screen.queryByTestId('fsms-entry-bar')).toBeNull();
    expect(screen.queryByTestId('fsms-entry-bar-primary')).toBeNull();
    expect(screen.queryByText('Save')).toBeNull();
    // Nothing is asked of the server either.
    expect(screen.queryByTestId('fsms-entry-status')).toBeNull();
  });

  it('is never offered the form by a tile', async () => {
    await openScreen(<BoardScreen />, { caps: READ_CAPS, portal: { board: BOARD, me: { id: 1, name: 'Test Reader', is_admin: false, can_verify: false, forms: [], outlets: null } } });
    await screen.findByTestId(TILE);
    expect(screen.queryByText('Save')).toBeNull();
    expect(COOK_CAPS).toContain('fsms.enter');
  });
});
