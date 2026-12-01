/**
 * What a housekeeping admin may do with a Minibar card, and who may not: the two admin routes behind confirm(), online only, with
 * the version the screen holds; the same two actions absent for a Minibar attendant; and the forbidden state for a person without the
 * Minibar right.
 *
 * While a sheet is open the testing library hides what is behind it, so a test reads the board after it closes the sheet, and a toast
 * from the toast store (`toastText` in the test kit).
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden } from '@/testing';

import { MINIBAR_ROOT } from '../../keys';
import { MinibarBoardScreen } from '../screens/MinibarBoardScreen';
import { ADMIN_CAPS, button, closeSheet, openCard, openMinibar, quietNativeBits, resetMinibarState, rowId, toastText } from '../testing/open';
import { TEST_DATE, rawEntry } from '../testing/portal';

configure({ asyncUtilTimeout: 8000 });

const CLEAR = 'POST /housekeeping/admin/minibar/:card/clear';
const OPEN_SECOND = 'POST /housekeeping/admin/minibar/:card/second';
const SAVE = 'POST /housekeeping/minibar/:card';

/** The portal's own sentence when a card that is not saved is cleared. */
const NOT_LOCKED_SENTENCE = 'This Minibar is not locked.';

/** The capabilities of a room attendant: housekeeping, but neither the Minibar nor the admin board. */
const ROOM_ATTENDANT_CAPS = ['hk.access', 'hk.menu', 'hk.attendant', 'hk.room_service'];

beforeEach(() => {
  resetNetMonitor();
  resetMinibarState();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

const statusOf = (card: string) => screen.getByTestId(`${rowId(card)}-status`);
const sheetStatus = () => screen.getByTestId('hk-minibar-sheet-status');

/** Says yes to the action sheet that `confirm()` opened, after checking what it offers. */
async function confirm(label: string): Promise<void> {
  const action = await screen.findByTestId('action-sheet-action-0');
  expect(action.props.accessibilityLabel).toBe(label);
  await fireEvent.press(action);
}

describe('a housekeeping admin', () => {
  it('reopens a saved card behind confirm(), calling the admin route with the version the screen holds', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />, { caps: ADMIN_CAPS, portal: { saved: { 101: rawEntry({ version: 2 }) } } });
    await openCard('101');
    expect(button('Reopen card')).toBeTruthy();
    expect(button('Open second refill')).toBeTruthy();
    expect(screen.getByTestId('hk-minibar-sheet-notice')).toHaveTextContent(
      'Refilled. The standard fill is once a day, so refill quantities are locked. Use Open second refill, or Reopen card to do it again.',
    );

    // Cancel: nothing is sent.
    await fireEvent.press(button('Reopen card'));
    expect((await screen.findByTestId('action-sheet-action-0')).props.accessibilityLabel).toBe('Reopen card');
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));
    await waitFor(() => expect(screen.queryByTestId('action-sheet-layer')).toBeNull());
    expect(server.applied(CLEAR)).toHaveLength(0);

    // Confirm: the admin route, with the version and the service day, under a key.
    await fireEvent.press(button('Reopen card'));
    await confirm('Reopen card');
    await waitFor(() => expect(server.applied(CLEAR)).toHaveLength(1));
    const [sent] = server.applied(CLEAR);
    expect(sent.path).toBe('/housekeeping/admin/minibar/101/clear');
    expect(sent.body).toEqual({ version: 2, entry_date: TEST_DATE });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await toastText()).toBe('Card reopened. The attendant can fill it again now.');

    // The card is open again, in the sheet that is still open: it can be filled, and nothing is left to reopen.
    await waitFor(() => expect(sheetStatus()).toHaveTextContent('Open'));
    expect(screen.getByTestId('hk-minibar-sheet-notice')).toHaveTextContent('Counters start at 0. If no refill is needed, choose Items already there.');
    expect(button('One more Coca Cola').props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.queryByRole('button', { name: 'Reopen card' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open second refill' })).toBeNull();
    await closeSheet();
    expect(statusOf('101')).toHaveTextContent('Open');

    // An admin action goes out at once: nothing waited on the phone.
    expect(server.applied(SAVE)).toHaveLength(0);
    expect(await app.outbox().list({ module: 'hk' })).toHaveLength(0);
  });

  it('opens a second refill behind confirm(), and the sheet then holds a second set of steppers', async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />, { caps: ADMIN_CAPS, portal: { saved: { 101: rawEntry() } } });
    await openCard('101');
    await fireEvent.press(button('Open second refill'));
    await confirm('Open second refill');
    await waitFor(() => expect(server.applied(OPEN_SECOND)).toHaveLength(1));
    const [sent] = server.applied(OPEN_SECOND);
    expect(sent.path).toBe('/housekeeping/admin/minibar/101/second');
    expect(sent.body).toEqual({ version: 1, entry_date: TEST_DATE });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await toastText()).toBe('Second refill opened.');

    await waitFor(() => expect(sheetStatus()).toHaveTextContent('Second refill open'));
    const second = screen.getByTestId('hk-minibar-second-101');
    expect(within(second).getByRole('button', { name: 'One more second refill Beer' }).props.accessibilityState).toMatchObject({ disabled: false });
    // Opened once: it cannot be opened again, and the admin can still reopen the card.
    expect(screen.queryByRole('button', { name: 'Open second refill' })).toBeNull();
    expect(button('Reopen card')).toBeTruthy();
    await closeSheet();
    expect(statusOf('101')).toHaveTextContent('Second refill open');
  });

  it('is told "Needs a connection" offline, is asked nothing and sends nothing', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />, { caps: ADMIN_CAPS, portal: { saved: { 101: rawEntry() } } });
    await openCard('101');
    await app.setOnline(false);
    await fireEvent.press(button('Reopen card'));
    expect(await toastText()).toBe('Needs a connection');
    expect(screen.queryByTestId('action-sheet-layer')).toBeNull();
    expect(server.applied(CLEAR)).toHaveLength(0);
    expect(server.applied(OPEN_SECOND)).toHaveLength(0);
    // Nothing waited on the phone either: an admin action never goes through the outbox.
    expect(await app.outbox().list({ module: 'hk' })).toHaveLength(0);
  });

  it("is told what the portal refused, in the portal's words, and can try again", async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />, {
      caps: ADMIN_CAPS,
      portal: { saved: { 101: rawEntry() } },
      customize: (custom) =>
        custom.post('/housekeeping/admin/minibar/:card/clear', apiError('validation_failed', NOT_LOCKED_SENTENCE, 422), { idempotency: 'required' }),
    });
    await openCard('101');
    await fireEvent.press(button('Reopen card'));
    await confirm('Reopen card');
    await waitFor(() => expect(server.applied(CLEAR)).toHaveLength(1));
    expect(await toastText()).toBe(NOT_LOCKED_SENTENCE);
    // Nothing changed: the card is still saved, and the action can be tried again.
    expect(sheetStatus()).toHaveTextContent('Refilled');
    await waitFor(() => expect(button('Reopen card').props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it("409: reads the board again when the card changed, so the next try carries the card's version", async () => {
    const { server, portal } = await openMinibar(<MinibarBoardScreen />, { caps: ADMIN_CAPS, portal: { saved: { 101: rawEntry({ version: 2 }) } } });
    await openCard('101');
    // Changed by someone else since the board was read.
    portal.saved['101'].version = 3;
    const reads = server.requests('GET /housekeeping/minibar').length;
    await fireEvent.press(button('Reopen card'));
    await confirm('Reopen card');
    await waitFor(() => expect(server.applied(CLEAR)).toHaveLength(1));
    expect(await toastText()).toBe('This Minibar was changed by someone else. Reload the page before clearing it.');

    // Nothing was done, and still the board is read again: the sheet holds the card as it is now (the sheet covers the pull to refresh).
    await waitFor(() => expect(server.requests('GET /housekeeping/minibar').length).toBe(reads + 1));
    await waitFor(() => expect(screen.queryByTestId('action-sheet-layer')).toBeNull());
    await waitFor(() => expect(button('Reopen card').props.accessibilityState).toMatchObject({ disabled: false }));

    // So the next try goes through, with the card's new version.
    await fireEvent.press(button('Reopen card'));
    await confirm('Reopen card');
    await waitFor(() => expect(server.applied(CLEAR)).toHaveLength(2));
    expect(server.applied(CLEAR).map((sent) => sent.body)).toEqual([
      { version: 2, entry_date: TEST_DATE },
      { version: 3, entry_date: TEST_DATE },
    ]);
  });

  it('has nothing to reopen or to open on a card nobody saved', async () => {
    await openMinibar(<MinibarBoardScreen />, { caps: ADMIN_CAPS });
    await openCard('101');
    expect(screen.queryByRole('button', { name: 'Reopen card' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open second refill' })).toBeNull();
    // An admin fills a card like anyone else.
    expect(screen.getByTestId('hk-minibar-sheet-bar-primary')).toHaveTextContent('Nothing to save yet');
  });

  it('cannot open a second refill on an outcome other than a refill', async () => {
    await openMinibar(<MinibarBoardScreen />, { caps: ADMIN_CAPS, portal: { saved: { 102: rawEntry({ id: 8, outcome: 'dnd', refill_items: {} }) } } });
    await openCard('102');
    expect(button('Reopen card')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open second refill' })).toBeNull();
  });
});

describe('a Minibar attendant', () => {
  it('never sees Reopen card or Open second refill, on a refill or on an outcome', async () => {
    await openMinibar(<MinibarBoardScreen />, {
      portal: { saved: { 101: rawEntry(), 102: rawEntry({ id: 8, outcome: 'dnd', refill_items: {} }), 218: rawEntry({ id: 9, second_open: true }) } },
    });
    await openCard('101');
    expect(screen.queryByRole('button', { name: 'Reopen card' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open second refill' })).toBeNull();
    expect(screen.queryByTestId('hk-minibar-sheet-bar')).toBeNull();
    expect(screen.getByTestId('hk-minibar-sheet-notice')).toHaveTextContent(
      'Refilled. The standard fill is once a day, so refill quantities are locked. A housekeeping admin can open a second refill.',
    );
    await closeSheet();
    await openCard('102');
    expect(screen.queryByRole('button', { name: 'Reopen card' })).toBeNull();
    await closeSheet();
    // Where an admin opened the second refill, the attendant gets its Save and nothing else.
    await openCard('218');
    expect(screen.queryByRole('button', { name: 'Reopen card' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open second refill' })).toBeNull();
    expect(screen.getByTestId('hk-minibar-sheet-bar-primary')).toHaveTextContent('Nothing to save yet');
  });
});

describe('a person without the Minibar right', () => {
  it('sees the forbidden state when the portal says 403, with no way to try again', async () => {
    const { server } = await openMinibar(<MinibarBoardScreen />, {
      caps: ROOM_ATTENDANT_CAPS,
      customize: (custom) => custom.get('/housekeeping/minibar', forbidden()),
    });
    expect(await screen.findByTestId('hk-minibar-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(button('Go back')).toBeTruthy();
    expect(screen.queryByTestId('hk-minibar-list')).toBeNull();
    expect(screen.queryByTestId('hk-minibar-error')).toBeNull();
    expect(screen.queryByTestId('hk-minibar-search')).toBeNull();
    expect(server.requests('GET /housekeeping/minibar').length).toBeGreaterThanOrEqual(1);
  });

  it('sees the forbidden state when the right is taken away while the board is cached, and the card sheet goes', async () => {
    const { app, server } = await openMinibar(<MinibarBoardScreen />);
    expect(await screen.findByTestId('hk-minibar-list')).toBeTruthy();
    await openCard('101');

    // The Minibar right was withdrawn: the next read of the board is refused, though the board is still in the cache.
    server.get('/housekeeping/minibar', forbidden());
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: [...MINIBAR_ROOT] });
    });
    expect(await screen.findByTestId('hk-minibar-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('hk-minibar-list')).toBeNull();
    // The sheet goes down with the board (it may still be sliding out for a moment).
    await waitFor(() => expect(screen.queryByTestId('hk-minibar-sheet')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
