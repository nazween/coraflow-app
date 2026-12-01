/**
 * The Manage screen (/m/service_charge/manage) through the harness, against the stand-in portal (acceptance 3, 4 and 7): who may open it,
 * the paged month list with who created and updated each, adding a month, changing one, deleting one with a destructive confirmation,
 * the sentence about the notification, what happens to a 422, and that both writes need a connection.
 *
 * SAFETY: every write here goes to the stand-in portal in memory. Nothing can reach a real server, so no real person is ever notified.
 */
import React from 'react';
import * as Haptics from 'expo-haptics';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { apiEvents } from '@/lib/api';
import { resetNetMonitor } from '@/lib/net';
import { apiError, forbidden, notFound, unauthenticated, validationFailed } from '@/testing';

import { ManageScreen } from '../screens/ManageScreen';
import {
  EVERYONE_CAPS,
  MANAGER_CAPS,
  holdNextAnswer,
  openScreen,
  patient,
  quietNativeBits,
  settle,
  type OpenOptions,
} from '../testing/open';
import { PEOPLE, createPortal, type PortalMonth } from '../testing/portal';

patient();

/** The month the form of a new month starts on: the month after the seed months, so it is not recorded yet. */
const ADD_MONTH = '2026-12';
const ADD_MONTH_NAME = 'December 2026';

/**
 * The clock is not faked in this file. "Today" matters for one thing only, the month the form of a new month starts on, so the
 * kit's `currentMonth` answers a fixed month instead. Faking the date a month ahead of the real one does not work here: the
 * harness saves the query cache through a throttle that waits with the clock, and when a test puts the real clock back a
 * waiting save compares the two, asks for a timer of weeks and loops on it (Node turns that timer into one millisecond).
 */
jest.mock('@/features/opskit', () => ({ ...jest.requireActual('@/features/opskit'), currentMonth: () => '2026-12' }));

const SAVE = 'POST /admin/service-charge';
const REMOVE = 'DELETE /admin/service-charge/100';

const row = (id: number) => screen.getByTestId(`service-charge-manage-row-${id}`);
const field = (id: string) => screen.getByTestId(id);
const sheet = () => screen.getByTestId('service-charge-month-sheet');

/**
 * A row holds several texts (the month, the amount, who recorded it, the notes), so a whole-row text match is never exact: the
 * words are looked for as the one text of the row that says them.
 */
const wordsOf = (instance: Parameters<typeof within>[0]) => within(instance);

let restoreNativeBits: () => void = () => undefined;

beforeEach(() => {
  // While the sheet is open the screen behind it is hidden from a screen reader, and so is the toast: the tests look at both.
  configure({ defaultIncludeHiddenElements: true });
  resetNetMonitor();
  restoreNativeBits = quietNativeBits();
});

afterEach(() => {
  restoreNativeBits();
});

/** Opens Manage as a manager (the fixture Admin) and waits for the first page of the list. */
async function openManage(options: OpenOptions = {}) {
  const opened = await openScreen(<ManageScreen />, { session: 'admin', caps: MANAGER_CAPS, ...options });
  await screen.findByTestId('service-charge-manage-list');
  await waitFor(() => expect(row(100)).toBeTruthy());
  return opened;
}

/** Opens the form of the seed month November 2026 from its row. */
async function openNovemberForm() {
  await fireEvent.press(row(100));
  await screen.findByTestId('service-charge-month-sheet');
  await waitFor(() => expect(field('service-charge-amount-field').props.value).toBe('1500.50'));
}

/** Opens the form of a month from its row and waits for its amount. */
async function openMonthForm(id: number, amount: string) {
  await fireEvent.press(row(id));
  await screen.findByTestId('service-charge-month-sheet');
  await waitFor(() => expect(field('service-charge-amount-field').props.value).toBe(amount));
}

/** Presses a button of the question that is asked in an action sheet, by its words. The question is drawn above every sheet. */
async function answer(label: string) {
  const buttons = await screen.findAllByRole('button', { name: label });
  await fireEvent.press(buttons[buttons.length - 1]);
}

/** What the toast says. */
const toastText = () => waitFor(() => expect(screen.getByTestId('toast')).toBeTruthy()).then(() => screen.getByTestId('toast').props.accessibilityLabel as string);

/**
 * Listens for an event the shell reacts to (a session that ended, a forced step), to show that the shell was told. Call it after the
 * screen is rendered: starting the app clears every listener of the API events.
 */
function listenTo(event: Parameters<typeof apiEvents.on>[0]) {
  const heard = jest.fn();
  const stop = apiEvents.on(event, heard);
  return { heard, stop };
}

describe('who may manage', () => {
  it('is forbidden for a person without service_charge.manage, and asks the server for nothing', async () => {
    const { server } = await openScreen(<ManageScreen />, { caps: EVERYONE_CAPS });

    expect(await screen.findByTestId('service-charge-manage-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByTestId('service-charge-add')).toBeNull();
    expect(server.requests('/admin/service-charge')).toEqual([]);
  });

  it('is forbidden when the server answers 403, although the person holds the key', async () => {
    await openScreen(<ManageScreen />, { session: 'admin', caps: MANAGER_CAPS, customize: (fake) => void fake.get('/admin/service-charge', () => forbidden()) });

    expect(await screen.findByTestId('service-charge-manage-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-manage-list')).toBeNull();
  });
});

describe('the month list', () => {
  it('lists the months newest first with the amount, the notes, and who created and who last updated each', async () => {
    const { app, server } = await openManage();

    const november = row(100);
    expect(wordsOf(november).getByText('November 2026')).toBeTruthy();
    expect(wordsOf(november).getByText('$1,500.50')).toBeTruthy();
    expect(wordsOf(november).getByText('Paid with the November salary')).toBeTruthy();
    expect(wordsOf(november).getByText('Added by Test Manager One · updated by Test Manager Two, 20 Nov 2026')).toBeTruthy();
    expect(wordsOf(row(99)).getByText('October 2026')).toBeTruthy();
    expect(wordsOf(row(95)).getByText('June 2026')).toBeTruthy();
    expect(screen.getByText('6 months')).toBeTruthy();

    const [page] = server.requests('GET /admin/service-charge');
    expect(page.query).toEqual({ page: '1' });
    expect(page.bearer).toBe(app.token);
    // One page needs no pager.
    expect(screen.queryByTestId('service-charge-pager')).toBeNull();
  });

  it('names who is still known when the other person is no longer at the resort', async () => {
    const months = createPortal().months;
    await openManage({
      portal: {
        months: [
          { ...months[0], created_by: null },
          { ...months[1], updated_by: 'TEST0999' },
          ...months.slice(2),
        ],
      },
    });

    expect(wordsOf(row(100)).getByText('Updated by Test Manager Two, 20 Nov 2026')).toBeTruthy();
    expect(wordsOf(row(100)).queryByText(/^Added by/)).toBeNull();
    expect(wordsOf(row(99)).getByText(/^Added by Test Manager One$/)).toBeTruthy();
    expect(wordsOf(row(99)).queryByText(/updated by/)).toBeNull();
  });

  it('lists the months when a person has a blank name, and leaves that name out of the line', async () => {
    // One month whose maker the server writes with a blank name must not fail the whole page.
    const blank = PEOPLE.admin.staff_id;
    await openManage({ customize: (_fake, portal) => void (portal.people[blank] = { ...portal.people[blank], name: '' }) });

    expect(await screen.findByTestId('service-charge-manage-list')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-manage-error')).toBeNull();
    expect(wordsOf(row(100)).getByText('Updated by Test Manager Two, 20 Nov 2026')).toBeTruthy();
    expect(wordsOf(row(100)).queryByText(/Added by/)).toBeNull();
  });

  it('says so when there are no months yet', async () => {
    await openScreen(<ManageScreen />, { session: 'admin', caps: MANAGER_CAPS, portal: { months: [] } });

    expect(await screen.findByTestId('service-charge-manage-empty')).toBeTruthy();
    expect(screen.getByText('No months yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a month' })).toBeTruthy();
    expect(screen.queryByText(/Page 1 of/)).toBeNull();
  });

  it('pages through the months, twelve to a page', async () => {
    const { server } = await openManage({ portal: { months: fourteenMonths() } });
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(12));
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();
    expect(screen.getByText('14 months')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Next page' }));

    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(2));
    expect(screen.getByText('Page 2 of 2')).toBeTruthy();
    expect(screen.getByText('November 2025')).toBeTruthy();
    expect(screen.getByText('October 2025')).toBeTruthy();
    expect(screen.queryByText('November 2026')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next page' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Previous page' }).props.accessibilityState).toMatchObject({ disabled: false });
    expect(server.requests('GET /admin/service-charge').map((request) => request.query)).toEqual([{ page: '1' }, { page: '2' }]);

    await fireEvent.press(screen.getByRole('button', { name: 'Previous page' }));

    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(12));
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();
  });

  it('shows the page before it when the only month of the last page is deleted, and does not end on the empty list', async () => {
    const { server } = await openManage({ portal: { months: thirteenMonths() } });
    await fireEvent.press(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(1));
    expect(screen.getByText('October 2025')).toBeTruthy();

    await fireEvent.press(row(90));
    await screen.findByTestId('service-charge-month-sheet');
    await fireEvent.press(field('service-charge-delete'));
    await screen.findByTestId('action-sheet');
    await answer('Delete');

    // Twelve months are left, all on the first page. It is read again, as every page is after a write.
    await waitFor(() => expect(server.requests('GET /admin/service-charge').map((request) => request.query)).toEqual([{ page: '1' }, { page: '2' }, { page: '2' }, { page: '1' }]));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(12));
    expect(screen.queryByTestId('service-charge-manage-empty')).toBeNull();
    expect(screen.getByText('12 months')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-pager')).toBeNull();
    expect(screen.queryByText('October 2025')).toBeNull();
  });

  it('shows the error state with Try again when the page cannot be read', async () => {
    const { server } = await openScreen(<ManageScreen />, {
      session: 'admin',
      caps: MANAGER_CAPS,
      customize: (fake) => fake.failNext(apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500), { match: 'GET /admin/service-charge' }),
    });

    expect(await screen.findByTestId('service-charge-manage-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the months")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(row(100)).toBeTruthy());
    expect(server.requests('GET /admin/service-charge')).toHaveLength(2);
  });

  it('keeps the list that was loaded when the connection goes, and says so', async () => {
    const { app } = await openManage();
    await settle(app);

    await app.setOnline(false);

    expect(await screen.findByTestId('service-charge-manage-offline')).toBeTruthy();
    expect(row(100)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a month' }).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('changing a month', () => {
  it('opens the month from its row, with its amount and notes filled in and the month fixed', async () => {
    await openManage();
    await openNovemberForm();

    expect(screen.getByTestId('sheet-panel').props.accessibilityLabel).toBe('Change November 2026');
    // The subtitle is the sheet's own header, above the form.
    expect(screen.getByText('Update the amount or notes for the selected month.')).toBeTruthy();
    expect(field('service-charge-notes-field').props.value).toBe('Paid with the November salary');
    // The month cannot be moved from here: saving another month would leave this one as it is.
    expect(screen.queryByTestId('service-charge-month-stepper')).toBeNull();
    expect(field('service-charge-amount-field').props.accessibilityLabel).toBe('Amount');
    expect(field('service-charge-notes-field').props.accessibilityLabel).toBe('Notes');
  });

  it('saves the amount and the notes, and the list shows the month as it is now', async () => {
    const { app, server, portal } = await openManage();
    await openNovemberForm();

    await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
    await fireEvent.changeText(field('service-charge-notes-field'), 'Changed after the audit');
    await fireEvent.press(field('service-charge-save'));

    expect(await toastText()).toBe('Saved');
    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());
    const [sent] = server.applied(SAVE);
    expect(sent.body).toEqual({ month: '2026-11', amount: 1550.25, notes: 'Changed after the audit' });
    expect(sent.status).toBe(200);
    expect(sent.bearer).toBe(app.token);
    await waitFor(() => expect(wordsOf(row(100)).queryByText('$1,550.25')).not.toBeNull());
    expect(wordsOf(row(100)).getByText('Changed after the audit')).toBeTruthy();
    expect(wordsOf(row(100)).getByText('Added by Test Manager One · updated by Test Admin, 23 Dec 2026')).toBeTruthy();
    expect(portal.notified).toBe(1);
    expect(portal.saves).toBe(1);
  });

  it('sends the same amount with new notes, says "Saved", and leaves it to the server who is told', async () => {
    const { server, portal } = await openManage();
    await openNovemberForm();

    await fireEvent.changeText(field('service-charge-notes-field'), 'Only the note is new');
    await fireEvent.press(field('service-charge-save'));

    expect(await toastText()).toBe('Saved');
    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());
    // One request to the module's write routes, the plain save: the phone sends the amount as it stands and decides nothing about the
    // notification. (The shell may register the phone for push at any moment; that is not a write of this module.)
    const writes = server.requests().filter((request) => request.method !== 'GET' && request.path.startsWith('/admin/service-charge'));
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ method: 'POST', path: '/admin/service-charge', body: { month: '2026-11', amount: 1500.5, notes: 'Only the note is new' }, status: 200 });
    // The server's own rule decided that nobody is told.
    expect(portal.notified).toBe(0);
    expect(portal.saves).toBe(1);
    await waitFor(() => expect(row(100)).toBeTruthy());
    expect(wordsOf(row(100)).getByText('Only the note is new')).toBeTruthy();
  });

  it('states above Save that everyone gets a notification when the amount changes', async () => {
    await openManage();
    await openNovemberForm();

    const order = React.Children.toArray(field('service-charge-month-form').props.children).map(
      (child) => (child as { props?: { testID?: string } })?.props?.testID,
    );
    expect(order.indexOf('service-charge-notify-line')).toBeGreaterThan(-1);
    expect(order.indexOf('service-charge-notify-line')).toBeLessThan(order.indexOf('service-charge-save'));
    expect(field('service-charge-notify-line')).toHaveTextContent('Everyone gets a notification when the amount changes');
    // An icon sits beside the sentence, and the two are read as one line.
    expect(field('service-charge-notify-line').props.accessibilityLabel).toBe('Everyone gets a notification when the amount changes');
  });

  it('plays the success haptic when a month is saved', async () => {
    await openManage();
    await openNovemberForm();
    (Haptics.notificationAsync as jest.Mock).mockClear();

    await fireEvent.changeText(field('service-charge-amount-field'), '1600');
    await fireEvent.press(field('service-charge-save'));

    expect(await toastText()).toBe('Saved');
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Success);
  });

  it("maps the server's 422 fields onto the inputs and keeps the form open", async () => {
    const { server } = await openManage({
      customize: (fake) =>
        void fake.post('/admin/service-charge', () =>
          validationFailed({
            amount: ['The amount may not be greater than 99999999.99.'],
            notes: ['The notes may not be greater than 500 characters.'],
          }),
        ),
    });
    await openNovemberForm();

    await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
    await fireEvent.press(field('service-charge-save'));

    const amountMessage = await screen.findByText('The amount may not be greater than 99999999.99.');
    // The sentence sits under its own input.
    expect(amountMessage.parent?.parent).toBe(field('service-charge-amount-field').parent?.parent);
    expect(screen.getByText('The notes may not be greater than 500 characters.').parent?.parent).toBe(field('service-charge-notes-field').parent?.parent);
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(sheet()).toBeTruthy();
    expect(field('service-charge-amount-field').props.value).toBe('1550.25');
    expect(server.applied(SAVE)).toHaveLength(1);
  });

  it("shows a 422 that names no input of the form as the server's sentence, and keeps what was typed", async () => {
    await openManage({
      customize: (fake) => void fake.post('/admin/service-charge', () => validationFailed({ page: ['The page field is required.'] }, 'Something in the request was not accepted.')),
    });
    await openNovemberForm();

    await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
    await fireEvent.press(field('service-charge-save'));

    expect(await toastText()).toBe('Something in the request was not accepted.');
    expect(field('service-charge-amount-field').props.value).toBe('1550.25');
    expect(sheet()).toBeTruthy();
  });

  it("shows a 422 about the month as the server's sentence: the form has no input to put it under", async () => {
    await openManage({
      customize: (fake) => void fake.post('/admin/service-charge', () => validationFailed({ month: ['The month field must be a valid month.'] }, 'The month was not accepted.')),
    });
    await openNovemberForm();

    await fireEvent.press(field('service-charge-save'));

    expect(await toastText()).toBe('The month was not accepted.');
    expect(sheet()).toBeTruthy();
  });

  it('says nothing and plays no error haptic when the session has ended by the time the save is answered', async () => {
    const { app, server } = await openManage({ customize: (fake) => void fake.post('/admin/service-charge', () => unauthenticated()) });
    const shell = listenTo('auth:expired');
    try {
      await openNovemberForm();
      (Haptics.notificationAsync as jest.Mock).mockClear();

      await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
      await fireEvent.press(field('service-charge-save'));

      // The shell is told once, and it signs the person out: that is where this is shown. The form itself is gone by then.
      await waitFor(() => expect(shell.heard).toHaveBeenCalledTimes(1));
      await settle(app);
      expect(server.applied(SAVE)).toHaveLength(1);
      expect(shell.heard).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('toast')).toBeNull();
      expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    } finally {
      shell.stop();
    }
  });

  it('says nothing and plays no error haptic when the save is answered with a forced step', async () => {
    const { app } = await openManage({ customize: (fake) => void fake.post('/admin/service-charge', () => apiError('new_pin', 'Choose a new PIN to continue.', 409)) });
    const shell = listenTo('auth:forced');
    try {
      await openNovemberForm();
      (Haptics.notificationAsync as jest.Mock).mockClear();

      await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
      await fireEvent.press(field('service-charge-save'));

      await waitFor(() => expect(shell.heard).toHaveBeenCalledTimes(1));
      await settle(app);
      expect(field('service-charge-save').props.accessibilityState).not.toMatchObject({ busy: true });
      expect(screen.queryByTestId('toast')).toBeNull();
      expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    } finally {
      shell.stop();
    }
  });

  it('refuses an amount that is not money before anything is sent', async () => {
    const { server } = await openManage();
    await openNovemberForm();
    await fireEvent.changeText(field('service-charge-amount-field'), 'about fifteen');

    await fireEvent.press(field('service-charge-save'));

    expect(await screen.findByText('Use digits, with a dot and at most two decimals, like 1500 or 1500.50.')).toBeTruthy();
    expect(server.requests(SAVE)).toHaveLength(0);
  });

  it('asks before deleting, deletes only when confirmed, and the row leaves the list', async () => {
    const { server, portal } = await openManage();
    await openNovemberForm();

    await fireEvent.press(field('service-charge-delete'));

    expect(await screen.findByTestId('action-sheet')).toBeTruthy();
    expect(screen.getByTestId('action-sheet').props.accessibilityLabel).toBe('Delete November 2026?');
    expect(screen.getByTestId('action-sheet-action-0').props.accessibilityLabel).toBe('Delete');
    await answer('Cancel');
    await waitFor(() => expect(screen.queryByTestId('action-sheet')).toBeNull());
    expect(server.requests(REMOVE)).toHaveLength(0);
    // Cancel keeps the form open.
    expect(sheet()).toBeTruthy();

    await fireEvent.press(field('service-charge-delete'));
    await screen.findByTestId('action-sheet');
    await answer('Delete');

    expect(await toastText()).toBe('November 2026 deleted');
    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());
    const [sent] = server.applied(REMOVE);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.status).toBe(204);
    await waitFor(() => expect(screen.queryByTestId('service-charge-manage-row-100')).toBeNull());
    expect(screen.getByText('5 months')).toBeTruthy();
    expect(portal.deletes).toBe(1);
    // Deleting tells nobody.
    expect(portal.notified).toBe(0);
  });

  it('says so when the month was already deleted elsewhere, and reads the list again', async () => {
    const { server } = await openManage({ customize: (fake) => void fake.delete('/admin/service-charge/:id', () => notFound()) });
    await openNovemberForm();
    const before = server.requests('GET /admin/service-charge').length;

    await fireEvent.press(field('service-charge-delete'));
    await screen.findByTestId('action-sheet');
    await answer('Delete');

    expect(await toastText()).toBe("We can't find that. It may have been removed.");
    await waitFor(() => expect(server.requests('GET /admin/service-charge').length).toBe(before + 1));
  });

  it('says nothing and plays no error haptic when the session has ended by the time the delete is answered', async () => {
    const { app, server } = await openManage({ customize: (fake) => void fake.delete('/admin/service-charge/:id', () => unauthenticated()) });
    const shell = listenTo('auth:expired');
    try {
      await openNovemberForm();
      await fireEvent.press(field('service-charge-delete'));
      await screen.findByTestId('action-sheet');
      await answer('Delete');
      // The warning that goes with a delete is played before the delete is sent.
      await waitFor(() => expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Warning));
      (Haptics.notificationAsync as jest.Mock).mockClear();

      // The shell is told once, and it signs the person out: that is where this is shown.
      await waitFor(() => expect(shell.heard).toHaveBeenCalledTimes(1));
      await settle(app);
      expect(server.applied(REMOVE)).toHaveLength(1);
      expect(shell.heard).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('toast')).toBeNull();
      expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    } finally {
      shell.stop();
    }
  });

  it('sends nothing for a second press that lands while the save is on its way', async () => {
    let hold: { release: () => void } = { release: () => undefined };
    const { server } = await openManage({
      customize: (fake) => {
        hold = holdNextAnswer(fake, SAVE);
      },
    });
    await openNovemberForm();

    await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
    await fireEvent.press(field('service-charge-save'));
    await fireEvent.press(field('service-charge-save'));

    await waitFor(() => expect(field('service-charge-save').props.accessibilityState).toMatchObject({ busy: true }));
    expect(server.requests(SAVE)).toHaveLength(1);
    // The sheet stays while the save is on its way: its answer closes it, not a form opened since.
    expect(screen.queryByTestId('sheet-close')).toBeNull();

    hold.release();

    expect(await toastText()).toBe('Saved');
    expect(server.requests(SAVE)).toHaveLength(1);
  });

  it('sends a save again with the same key after a lost answer, so nobody is told twice', async () => {
    const { server, portal } = await openManage({ customize: (fake) => void fake.dropResponse({ match: SAVE }) });
    await openNovemberForm();

    await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
    await fireEvent.press(field('service-charge-save'));

    // The server saved it and told everybody; its answer never reached the phone.
    expect(await toastText()).toBe('Check your connection and try again.');
    expect(sheet()).toBeTruthy();
    expect(portal.saves).toBe(1);
    expect(portal.notified).toBe(1);

    await fireEvent.press(field('service-charge-save'));

    expect(await toastText()).toBe('Saved');
    const [first, second] = server.requests(SAVE);
    expect(first.idempotencyKey).toBeTruthy();
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(second.replayed).toBe(true);
    expect(server.applied(SAVE)).toHaveLength(1);
    expect(portal.saves).toBe(1);
    expect(portal.notified).toBe(1);
  });

  it('writes X again after a lost save of X and a save of Y that went through, instead of replaying the first answer', async () => {
    const { server, portal } = await openManage({ customize: (fake) => void fake.dropResponse({ match: SAVE }) });
    await openNovemberForm();

    // X: the server saves it, the answer is lost.
    await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
    await fireEvent.press(field('service-charge-save'));
    expect(await toastText()).toBe('Check your connection and try again.');
    expect(portal.saves).toBe(1);
    // The list behind the sheet is read again, as the save may have gone through: it shows what the server has.
    await waitFor(() => expect(wordsOf(row(100)).getByText('$1,550.25')).toBeTruthy());

    // Y goes through.
    await fireEvent.changeText(field('service-charge-amount-field'), '1560');
    await fireEvent.press(field('service-charge-save'));
    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());
    expect(portal.saves).toBe(2);
    await waitFor(() => expect(wordsOf(row(100)).getByText('$1,560.00')).toBeTruthy());

    // X again, with the same notes: a new write, which the server applies.
    await openMonthForm(100, '1560.00');
    await fireEvent.changeText(field('service-charge-amount-field'), '1550.25');
    await fireEvent.press(field('service-charge-save'));
    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());

    const [first, , third] = server.requests(SAVE);
    expect(third.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(third.replayed).not.toBe(true);
    expect(portal.saves).toBe(3);
    expect(portal.months.find((month) => month.month === '2026-11')?.amount).toBe(1550.25);
    await waitFor(() => expect(wordsOf(row(100)).getByText('$1,550.25')).toBeTruthy());
  });
});

describe('adding a month', () => {
  async function openAddForm() {
    await fireEvent.press(field('service-charge-add'));
    await screen.findByTestId('service-charge-month-sheet');
    await screen.findByTestId('service-charge-month-stepper');
  }

  /** Presses the stepper's previous arrow `times` times: every press moves the form one month back. */
  async function stepBack(times: number) {
    for (let step = 0; step < times; step += 1) await fireEvent.press(field('service-charge-month-stepper-previous'));
  }

  /** The caption the stepper gives a month, or null when it gives none. */
  const captionOf = (name: string) => {
    const middle = screen.getByTestId('service-charge-month-stepper-middle');
    const spoken = middle.props.accessibilityLabel as string;
    return spoken.startsWith(`${name}, `) ? spoken.slice(name.length + 2) : null;
  };

  it('opens on this month with a month stepper, an empty amount and notes, and no way to delete', async () => {
    const { server } = await openManage();
    await openAddForm();

    expect(screen.getByTestId('sheet-panel').props.accessibilityLabel).toBe('Add a month');
    expect(screen.getByText('Add or update the monthly service charge for staff.')).toBeTruthy();
    expect(screen.getByLabelText(`${ADD_MONTH_NAME}, Not recorded yet`)).toBeTruthy();
    expect(field('service-charge-amount-field').props.value).toBe('');
    expect(field('service-charge-notes-field').props.value).toBe('');
    expect(screen.queryByTestId('service-charge-delete')).toBeNull();
    expect(screen.queryByTestId('service-charge-existing-hint')).toBeNull();
    expect(server.requests(SAVE)).toHaveLength(0);
  });

  it('adds the month, the server answers 201, and the list shows it first', async () => {
    const { server, portal } = await openManage();
    await openAddForm();

    await fireEvent.changeText(field('service-charge-amount-field'), '1600');
    await fireEvent.changeText(field('service-charge-notes-field'), 'Paid before the holidays');
    await fireEvent.press(field('service-charge-save'));

    expect(await toastText()).toBe('Saved');
    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());
    const [sent] = server.applied(SAVE);
    expect(sent).toMatchObject({ body: { month: ADD_MONTH, amount: 1600, notes: 'Paid before the holidays' }, status: 201, staffId: 'TEST0001' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.months.find((month) => month.month === ADD_MONTH)).toMatchObject({ created_by: 'TEST0001', updated_by: 'TEST0001' });

    await waitFor(() => expect(wordsOf(screen.getAllByTestId(/^service-charge-manage-row-/)[0]).queryByText(ADD_MONTH_NAME)).not.toBeNull());
    const first = screen.getAllByTestId(/^service-charge-manage-row-/)[0];
    expect(wordsOf(first).getByText('$1,600.00')).toBeTruthy();
    expect(wordsOf(first).getByText('Added and updated by Test Admin, 23 Dec 2026')).toBeTruthy();
    expect(wordsOf(first).getByText('Paid before the holidays')).toBeTruthy();
    expect(screen.getByText('7 months')).toBeTruthy();
    expect(portal.notified).toBe(1);
  });

  it('steps onto a recorded month: its amount and notes are filled in, it says saving replaces them, and the month can be deleted', async () => {
    // Only November is recorded, so the stepper goes from December (not recorded) onto it and on to October (not recorded).
    const { server } = await openManage({ portal: { months: createPortal().months.slice(0, 1) } });
    await openAddForm();
    await fireEvent.changeText(field('service-charge-amount-field'), '999');

    await fireEvent.press(field('service-charge-month-stepper-previous'));

    expect(await screen.findByTestId('service-charge-existing-hint')).toHaveTextContent('November 2026 already has an amount. Saving replaces it.');
    expect(screen.getByLabelText('November 2026, Already recorded')).toBeTruthy();
    // The form follows the month: it now shows November, not what was typed for December.
    expect(field('service-charge-amount-field').props.value).toBe('1500.50');
    expect(field('service-charge-notes-field').props.value).toBe('Paid with the November salary');
    expect(field('service-charge-delete')).toBeTruthy();
    expect(server.requests(SAVE)).toHaveLength(0);

    await fireEvent.press(field('service-charge-month-stepper-previous'));

    await waitFor(() => expect(screen.queryByTestId('service-charge-existing-hint')).toBeNull());
    expect(screen.queryByTestId('service-charge-delete')).toBeNull();
    expect(field('service-charge-amount-field').props.value).toBe('');
    // Below the only recorded month, and the only page is loaded: proven not recorded.
    expect(screen.getByLabelText('October 2026, Not recorded yet')).toBeTruthy();
    expect(screen.queryByTestId('service-charge-may-be-recorded-hint')).toBeNull();
  });

  it('does not call a month "not recorded" when it may be on a page that was never opened', async () => {
    // Fourteen months on two pages. Only the first is loaded when the form opens; the second holds November and October 2025.
    const { server } = await openManage({ portal: { months: fourteenMonths() } });
    await openAddForm();

    // Newer than every recorded month: the first page alone proves that it is not recorded.
    expect(captionOf(ADD_MONTH_NAME)).toBe('Not recorded yet');
    expect(screen.queryByTestId('service-charge-may-be-recorded-hint')).toBeNull();

    // Twelve steps back land on December 2025, the oldest month of the first page.
    await stepBack(12);
    expect(captionOf('December 2025')).toBe('Already recorded');

    // The thirteenth lands on November 2025. It is recorded, on a page that was never opened: the form cannot know, so it says
    // so instead of "Not recorded yet", and says that saving replaces the month.
    await stepBack(1);
    expect(field('service-charge-month-stepper-label')).toHaveTextContent('November 2025');
    expect(captionOf('November 2025')).toBeNull();
    expect(screen.queryByTestId('service-charge-month-stepper-caption')).toBeNull();
    expect(field('service-charge-may-be-recorded-hint')).toHaveTextContent('November 2025 may already have an amount. Saving replaces it.');
    expect(field('service-charge-amount-field').props.value).toBe('');
    expect(screen.queryByTestId('service-charge-existing-hint')).toBeNull();
    expect(screen.queryByTestId('service-charge-delete')).toBeNull();
    // Stepping reads nothing: the second page was not asked for behind the person's back.
    expect(server.requests('GET /admin/service-charge').map((request) => request.query)).toEqual([{ page: '1' }]);
  });

  it('knows a month of another page once that page was opened, and proves a month below every recorded one', async () => {
    // Fourteen months on two pages; both are read before the form opens.
    await openManage({ portal: { months: fourteenMonths() } });
    await fireEvent.press(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(2));
    await fireEvent.press(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(12));
    await openAddForm();

    await stepBack(13);
    expect(await screen.findByTestId('service-charge-existing-hint')).toHaveTextContent('November 2025 already has an amount. Saving replaces it.');
    expect(captionOf('November 2025')).toBe('Already recorded');
    expect(field('service-charge-delete')).toBeTruthy();

    // Two more steps land below every recorded month. With every page loaded that proves the month is not recorded.
    await stepBack(2);
    expect(field('service-charge-month-stepper-label')).toHaveTextContent('September 2025');
    expect(captionOf('September 2025')).toBe('Not recorded yet');
    expect(screen.queryByTestId('service-charge-may-be-recorded-hint')).toBeNull();
    expect(screen.queryByTestId('service-charge-existing-hint')).toBeNull();
  });

  it('does not call the month it just added "not recorded" when the first page it was proven on is out of date', async () => {
    // Fourteen months on two pages. The manager is on the second page; the first was loaded when the screen opened.
    const { server } = await openManage({ portal: { months: fourteenMonths() } });
    await fireEvent.press(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(2));

    await openAddForm();
    expect(captionOf(ADD_MONTH_NAME)).toBe('Not recorded yet');
    await fireEvent.changeText(field('service-charge-amount-field'), '1600');
    await fireEvent.press(field('service-charge-save'));
    expect(await toastText()).toBe('Saved');
    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());
    // Only the page on screen is read again; the first page keeps its old rows, without December.
    await waitFor(() => expect(server.requests('GET /admin/service-charge').map((request) => request.query)).toEqual([{ page: '1' }, { page: '2' }, { page: '2' }]));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(3));

    await openAddForm();

    expect(field('service-charge-month-stepper-label')).toHaveTextContent(ADD_MONTH_NAME);
    expect(captionOf(ADD_MONTH_NAME)).not.toBe('Not recorded yet');
    expect(field('service-charge-may-be-recorded-hint')).toHaveTextContent(`${ADD_MONTH_NAME} may already have an amount. Saving replaces it.`);
  });

  it('takes notes of at most 500 characters, the most the server takes, and digits for the amount', async () => {
    await openManage();
    await openAddForm();

    expect(field('service-charge-notes-field').props.maxLength).toBe(500);
    expect(field('service-charge-amount-field').props.keyboardType).toBe('decimal-pad');
    expect(field('service-charge-amount-field').props.autoCapitalize).toBe('none');
    expect(within(sheet()).getByText('Up to 500 characters.')).toBeTruthy();
  });

  it('shows the currency of the amounts before the amount field', async () => {
    await openManage();
    await openAddForm();

    expect(within(field('service-charge-amount-field').parent ?? sheet()).getByText('$')).toBeTruthy();
  });
});

describe('without a connection', () => {
  it('keeps Add a month, Save and Delete for when there is a connection, and says why', async () => {
    const { app, server } = await openManage();
    await settle(app);

    await app.setOnline(false);

    expect(await screen.findByTestId('service-charge-manage-offline')).toBeTruthy();
    expect(field('service-charge-add').props.accessibilityState).toMatchObject({ disabled: true });

    await app.setOnline(true);
    await waitFor(() => expect(field('service-charge-add').props.accessibilityState).not.toMatchObject({ disabled: true }));
    await openNovemberForm();
    await settle(app);

    await app.setOnline(false);

    expect(await screen.findByTestId('service-charge-needs-connection')).toBeTruthy();
    expect(field('service-charge-save').props.accessibilityState).toMatchObject({ disabled: true });
    expect(field('service-charge-delete').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(field('service-charge-save'));
    await fireEvent.press(field('service-charge-delete'));

    expect(server.requests(SAVE)).toHaveLength(0);
    expect(server.requests(REMOVE)).toHaveLength(0);
    expect(screen.queryByTestId('action-sheet')).toBeNull();
  });
});

describe('the pager without a connection', () => {
  it('turns only to a page that was loaded, so the label and the rows always name the same page', async () => {
    const { app } = await openManage({ portal: { months: fourteenMonths() } });
    await settle(app);

    await app.setOnline(false);
    await screen.findByTestId('service-charge-manage-offline');

    // The second page was never loaded: there is nothing to turn to.
    expect(screen.getByRole('button', { name: 'Next page' }).props.accessibilityState).toMatchObject({ disabled: true });

    await app.setOnline(true);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' }).props.accessibilityState).toMatchObject({ disabled: false }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(2));
    await fireEvent.press(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(12));
    await settle(app);

    await app.setOnline(false);
    await screen.findByTestId('service-charge-manage-offline');

    // Now it was: the pager turns to it and shows it as it was loaded.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' }).props.accessibilityState).toMatchObject({ disabled: false }));
    await fireEvent.press(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.getAllByTestId(/^service-charge-manage-row-/)).toHaveLength(2));
    expect(screen.getByText('Page 2 of 2')).toBeTruthy();
  });
});

describe('leaving the form and the screen', () => {
  it('closes the form when the person dismisses it, and has saved nothing', async () => {
    const { server } = await openManage();
    await fireEvent.press(field('service-charge-add'));
    await screen.findByTestId('service-charge-month-sheet');

    await fireEvent.press(screen.getByTestId('sheet-close'));

    await waitFor(() => expect(screen.queryByTestId('service-charge-month-sheet')).toBeNull());
    expect(server.requests(SAVE)).toHaveLength(0);
  });

  it('goes back through the Back button', async () => {
    const { app } = await openManage();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Stand-in rows
// ---------------------------------------------------------------------------------------------------------------

/** Months older than the seed ones, counting back from October 2025: eight of them at the most. */
function olderMonths(count: number): PortalMonth[] {
  const months = createPortal().months;
  const names = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05'];
  return names.slice(0, count).map((month, index) => ({ ...months[5], id: 90 - index, month, amount: 1100 + index }));
}

/** Fourteen months, October 2025 to November 2026: more than one page of twelve. */
function fourteenMonths(): PortalMonth[] {
  return [...createPortal().months, ...olderMonths(8)];
}

/** Thirteen months, October 2025 to November 2026: a second page of one month. */
function thirteenMonths(): PortalMonth[] {
  return [...createPortal().months, ...olderMonths(7)];
}
