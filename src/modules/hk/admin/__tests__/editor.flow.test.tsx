/**
 * /m/hk/admin/visit/[id] (acceptance 4 and 7): the editor starts from what is stored, sends only the fields that changed, keeps the four
 * outcomes one at a time, shows the server's sentence under the field it refused and what the server kept after a save; Reset service asks
 * for a reason of 3 to 200 characters behind confirm(), is online only, replays a lost answer with the same key, and goes back to the
 * dashboard of the visit's day. Every write is refused without hk.admin, and so is the screen.
 */
import React from 'react';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { invalidateForNotice } from '@/lib/query';
import { apiError, notFound, validationFailed } from '@/testing';

import { hkNoticeKeys } from '../../keys';
import { VisitEditorScreen } from '../screens/VisitEditorScreen';
import { editsOf, VISIT_NOT_FOUND } from '../testing/portal';
import { openAdmin, quietNativeBits } from '../testing/open';

configure({ asyncUtilTimeout: 6000 });

const SAVE = 'PUT /housekeeping/admin/visits/:id';
const RESET = 'POST /housekeeping/admin/visits/:id/reset';

beforeEach(() => {
  resetNetMonitor();
  quietNativeBits();
});
afterEach(() => {
  jest.restoreAllMocks();
});

/** Opens the picker of a time field, types the time in its two boxes and presses Done. */
async function typeTime(testID: string, hh: string, mm: string) {
  await fireEvent.press(screen.getByTestId(`${testID}-box`));
  await fireEvent.press(await screen.findByRole('button', { name: 'Type it' }));
  await fireEvent.changeText(screen.getByLabelText('Hour'), hh);
  await fireEvent.changeText(screen.getByLabelText('Minute'), mm);
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByTestId('time-field-sheet')).toBeNull());
}

/** Opens the picker of a time field and clears it. */
async function clearTime(testID: string) {
  await fireEvent.press(screen.getByTestId(`${testID}-box`));
  await fireEvent.press(await screen.findByRole('button', { name: 'Clear' }));
  await waitFor(() => expect(screen.queryByTestId('time-field-sheet')).toBeNull());
}

const save = () => fireEvent.press(screen.getByRole('button', { name: 'Save' }));

async function askToReset() {
  await fireEvent.press(screen.getByTestId('hk-admin-reset'));
  await screen.findByTestId('hk-admin-reset-sheet');
  await fireEvent.changeText(screen.getByTestId('hk-admin-reset-reason'), 'Logged on the wrong room');
}

/** Presses Reset in the sheet, then answers the question; `yes` confirms, otherwise it cancels. */
async function confirmReset(yes: boolean) {
  await fireEvent.press(screen.getByTestId('hk-admin-reset-confirm'));
  await fireEvent.press(await screen.findByRole('button', { name: yes ? 'Reset' : 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull());
}

describe('<VisitEditorScreen />', () => {
  it('reads the visit and starts every input from what is stored; Save waits for a change', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />);
    expect(server.requests('GET /housekeeping/admin/visits/501')).toHaveLength(1);
    expect(await screen.findByLabelText('Pax')).toHaveProp('value', '2');
    expect(screen.getByLabelText('Comment')).toHaveProp('value', 'Extra towels by the pool.');
    expect(screen.getByTestId('hk-admin-edit-out_at-box')).toBeTruthy();
    expect(within(screen.getByTestId('hk-admin-edit-out_at-box')).getByText('09:40')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Occupied' })).toBeChecked();
    expect(within(screen.getByTestId('hk-admin-editor-facts')).getByText('Test Attendant One')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('sends only the field that changed', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await fireEvent.changeText(screen.getByLabelText('Pax'), '3');
    await save();
    await waitFor(() => expect(editsOf(server)).toEqual([{ pax: 3 }]));
  });

  it('sends a new time, the arrival time, the room status and the comment', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await typeTime('hk-admin-edit-out_at', '10', '15');
    await typeTime('hk-admin-edit-arr_time', '14', '20');
    await fireEvent.press(screen.getByRole('radio', { name: 'Departure' }));
    await fireEvent.changeText(screen.getByLabelText('Comment'), 'Left early.');
    await save();
    await waitFor(() => expect(editsOf(server)).toEqual([{ status: 'DEP', arr_time: '14:20', out_at: '10:15', comment: 'Left early.' }]));
  });

  it('sends a cleared exit as null, and a cleared comment as null', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await clearTime('hk-admin-edit-out_at');
    await fireEvent.changeText(screen.getByLabelText('Comment'), '');
    await save();
    await waitFor(() => expect(editsOf(server)).toEqual([{ out_at: null, comment: null }]));
  });

  it('keeps the four outcomes one at a time', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await fireEvent.press(screen.getByRole('radio', { name: 'Double lock' }));
    expect(screen.getByRole('radio', { name: 'Double lock' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Service refused' }));
    expect(screen.getByRole('radio', { name: 'Double lock' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Service refused' })).toBeChecked();
    await save();
    await waitFor(() => expect(editsOf(server)).toEqual([{ refused: true }]));
  });

  it('lets a picked outcome be taken off: None sends the stored flag as false', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />, { portal: { visitEdits: { '501': { dnd: true } } } });
    await screen.findByLabelText('Pax');
    expect(screen.getByRole('radio', { name: 'Do not disturb' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'None' }));
    expect(screen.getByRole('radio', { name: 'Do not disturb' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'None' })).toBeChecked();
    await save();
    await waitFor(() => expect(editsOf(server)).toEqual([{ dnd: false }]));
  });

  it('leaves Save off after an outcome is picked and taken off again', async () => {
    await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    expect(screen.getByRole('radio', { name: 'None' })).toBeChecked();
    await fireEvent.press(screen.getByRole('radio', { name: 'Do not disturb' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
    await fireEvent.press(screen.getByRole('radio', { name: 'None' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
  });

  it('sends only what the person changed when a newer answer comes in while they type', async () => {
    const { app, server, portal } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await fireEvent.changeText(screen.getByLabelText('Pax'), '3');

    // Meanwhile the attendant presses Room out and writes a comment: a visit notice reads the editor again.
    portal.visitEdits['501'] = { out_at: '10:30', comment: 'Guest asked for a late service.' };
    await act(async () => {
      await invalidateForNotice(app.client, hkNoticeKeys({ module: 'hk', entity: 'visit', id: 501, action: 'updated', version: 2 }));
    });
    await app.flush();

    // The untouched inputs follow the server; the typed Pax stays.
    await waitFor(() => expect(screen.getByLabelText('Comment')).toHaveProp('value', 'Guest asked for a late service.'));
    expect(within(screen.getByTestId('hk-admin-edit-out_at-box')).getByText('10:30')).toBeTruthy();
    expect(screen.getByLabelText('Pax')).toHaveProp('value', '3');

    await save();
    await waitFor(() => expect(editsOf(server)).toEqual([{ pax: 3 }]));
  });

  it('shows what the server kept after a save, and Save waits again', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await fireEvent.changeText(screen.getByLabelText('Pax'), '3');
    await save();
    await waitFor(() => expect(editsOf(server)).toEqual([{ pax: 3 }]));
    // The save is over once the app says so; only then do the inputs show what the server kept.
    await screen.findByText('Visit saved.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
    expect(screen.getByLabelText('Pax')).toHaveProp('value', '3');
    expect(screen.getByLabelText('Comment')).toHaveProp('value', 'Extra towels by the pool.');
    expect(server.requests(SAVE)).toHaveLength(1);
  });

  it('puts the sentence of a 422 under the field it is about, and sends nothing else', async () => {
    const { server, app } = await openAdmin(<VisitEditorScreen id={501} />, {
      customize: (board) => board.put('/housekeeping/admin/visits/:id', validationFailed({ out_at: ['The exit cannot be before the entry.'] })),
    });
    await screen.findByLabelText('Pax');
    await typeTime('hk-admin-edit-out_at', '08', '00');
    await save();
    expect(await screen.findByText('The exit cannot be before the entry.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    // The save was tried once; nothing else was sent.
    expect(server.requests(SAVE)).toHaveLength(1);
    expect(app.router?.replace).not.toHaveBeenCalled();
  });

  it('says so when the visit is gone', async () => {
    const { app, server } = await openAdmin(<VisitEditorScreen id={999} />);
    expect(server.requests('GET /housekeeping/admin/visits/999')).toHaveLength(1);
    // A 404 is an empty state, not an error (plan section 5.2): asking again cannot bring the visit back, so there is no Try again.
    const gone = await screen.findByTestId('hk-admin-editor-not-found');
    expect(within(gone).getByText('This visit is no longer there')).toBeTruthy();
    expect(within(gone).getByText('It may have been reset.')).toBeTruthy();
    expect(screen.queryByTestId('hk-admin-editor-error')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    // There is nothing to save and nothing to reset.
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByTestId('hk-admin-reset')).toBeNull();

    await fireEvent.press(within(gone).getByRole('button', { name: 'Go back' }));
    // Back where the person came from, or to Home when there is nothing under the screen.
    expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBe(1);
  });

  it('shows the same state when the visit is reset while the editor is open', async () => {
    const { app, server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await fireEvent.changeText(screen.getByLabelText('Pax'), '3');

    // Someone else resets the visit: the notice reads the editor again, and the portal answers 404.
    server.get('/housekeeping/admin/visits/:id', notFound(VISIT_NOT_FOUND));
    await act(async () => {
      await invalidateForNotice(app.client, hkNoticeKeys({ module: 'hk', entity: 'visit', id: 501, action: 'deleted', version: 1 }));
    });
    await app.flush();

    // The form of a visit that is gone is not left on screen, with its Save bar.
    expect(await screen.findByTestId('hk-admin-editor-not-found')).toBeTruthy();
    expect(screen.queryByLabelText('Pax')).toBeNull();
    expect(screen.queryByTestId('hk-admin-editor-bar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('asks the portal for nothing for an id that cannot be a visit', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id="visit-501" />, { settle: false });
    expect(await screen.findByTestId('hk-admin-editor-invalid')).toBeTruthy();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});

describe('Reset service', () => {
  it('waits for a reason of at least 3 characters, asks the question, then resets and goes to the dashboard of that day', async () => {
    const { app, server, portal } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');

    await fireEvent.press(screen.getByTestId('hk-admin-reset'));
    const confirm = await screen.findByTestId('hk-admin-reset-confirm');
    expect(confirm).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('hk-admin-reset-reason'), ' no ');
    expect(await screen.findByText('Give a reason of at least 3 characters.')).toBeTruthy();
    expect(confirm).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId('hk-admin-reset-reason'), 'Logged on the wrong room');
    expect(confirm).toBeEnabled();
    await fireEvent.press(confirm);
    expect(await screen.findByText('Reset the morning service of room 101?')).toBeTruthy();
    // Nothing is sent before the question is answered.
    expect(server.requests(RESET)).toHaveLength(0);

    await fireEvent.press(await screen.findByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(portal.resets).toEqual([{ id: 501, reason: 'Logged on the wrong room', key: expect.any(String) }]));
    await screen.findByText('Service reset. Room 101 can be serviced again.');
    expect(app.router?.replace).toHaveBeenCalledWith('/m/hk/admin?date=2026-11-24');
  });

  it('sends nothing when the person cancels the question', async () => {
    const { server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await askToReset();
    await confirmReset(false);
    expect(server.requests(RESET)).toHaveLength(0);
    // The sheet stays, with the reason, so a slip of the finger costs nothing.
    expect(screen.getByTestId('hk-admin-reset-reason')).toHaveProp('value', 'Logged on the wrong room');
  });

  it('resets the service that was picked when the day has two', async () => {
    const { server, portal } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await fireEvent.press(screen.getByTestId('hk-admin-reset'));
    await screen.findByTestId('hk-admin-reset-sheet');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Evening · In progress' }));
    await fireEvent.changeText(screen.getByTestId('hk-admin-reset-reason'), 'Wrong attendant');
    await fireEvent.press(screen.getByTestId('hk-admin-reset-confirm'));
    expect(await screen.findByText('Reset the evening service of room 101?')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(server.applied(RESET)).toHaveLength(1));
    expect(portal.resets[0].id).toBe(502);
  });

  it('keeps the sheet open and says why when the server cannot reset', async () => {
    const { app } = await openAdmin(<VisitEditorScreen id={501} />, {
      customize: (board) => board.post('/housekeeping/admin/visits/:id/reset', apiError('maintenance', 'Service reset is not available yet.', 503, { reason: 'reset_unavailable' }), { idempotency: 'required' }),
    });
    await screen.findByLabelText('Pax');
    await askToReset();
    await confirmReset(true);
    expect(await screen.findByTestId('hk-admin-reset-error')).toBeTruthy();
    expect(screen.getByText('Service reset is not available yet.')).toBeTruthy();
    // The sheet says it once, itself: there is no toast with the same sentence over it, also not one hidden from accessibility.
    expect(screen.queryByTestId('toast', { includeHiddenElements: true })).toBeNull();
    // The reason is still there, so the person can try again.
    expect(screen.getByTestId('hk-admin-reset-reason')).toHaveProp('value', 'Logged on the wrong room');
    expect(app.router?.replace).not.toHaveBeenCalled();
  });

  it('sends the reset with the same key again when the answer was lost', async () => {
    const { app, server, portal } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    server.dropResponse({ match: RESET });

    await askToReset();
    await confirmReset(true);
    expect(await screen.findByTestId('hk-admin-reset-error')).toBeTruthy();
    expect(portal.resets).toHaveLength(1);

    await confirmReset(true);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/hk/admin?date=2026-11-24'));
    const keys = server.requests(RESET).map((request) => request.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    // The second send was a replay of the first answer: the service was archived once.
    expect(portal.resets).toHaveLength(1);
  });

  it('is online only: offline, Reset and Save are off and say why', async () => {
    const { app, server } = await openAdmin(<VisitEditorScreen id={501} />);
    await screen.findByLabelText('Pax');
    await app.setOnline(false);

    expect(screen.getByTestId('hk-admin-reset')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('hk-admin-reset'));
    expect(screen.queryByTestId('hk-admin-reset-sheet')).toBeNull();
    expect(screen.getByText('Resetting a service needs a connection.')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('Pax'), '3');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText('Changes to a visit need a connection.')).toBeTruthy();
    expect(server.requests(SAVE)).toHaveLength(0);
  });

  it('shows the forbidden state without hk.admin', async () => {
    // A room attendant: every housekeeping right except the admin's.
    const { server } = await openAdmin(<VisitEditorScreen id={501} />, { caps: ['hk.access', 'hk.menu', 'hk.attendant', 'hk.room_service'], settle: false });
    expect(screen.getByTestId('hk-admin-forbidden')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(server.requests(/housekeeping/)).toHaveLength(0);
  });
});
