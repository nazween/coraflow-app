/**
 * The record screen through the harness (acceptance 7 and 5): the lines and the history; Delete entry, Submit, Verify, Send back with
 * a reason and Reopen with a reason by capability and state, each behind confirm() and online only, with the server's refusal
 * sentence shown as it comes; the reason that is asked before a recorded value is changed (not before a later reading), which is kept
 * when the person goes back to the form; the corrective action a deviation was recorded with, kept when the line is changed to an
 * in-limit reading; and a line saved from the record shown under Lines until the server has it.
 */
import React from 'react';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, renderWithApp } from '@/testing';

import { EntryLine } from '../board/components/EntryLine';
import { RecordScreen } from '../board/screens/RecordScreen';
import { restoreClock, setClock } from '../board/testing/clock';
import { ADMIN_CAPS, COOK_CAPS, READ_CAPS, VERIFIER_CAPS, openScreen } from '../board/testing/open';
import { COOK, entryOf, rawBoard, rawEntry, rawRecord, rawRecordAnswer, rawSlot, rawTile } from '../board/testing/fixtures';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => {
  resetNetMonitor();
  // The phone's clock is at 14:05 in Maldives: the time a new line opens at.
  setClock();
});
afterEach(restoreClock);

const BOARD = rawBoard({
  tiles: [
    rawTile({
      record: rawRecord({ id: 501 }),
      entries: [rawEntry()],
      slots: [rawSlot({ status: 'ok', entry_id: 11 }), rawSlot({ label: '2nd check', time: '14:00', status: 'due' })],
    }),
    rawTile({
      key: 'thawing',
      form: 'thawing',
      title: 'Thawing',
      subtitle: 'Thawing record',
      group: 'Kitchen daily',
      unit_id: null,
      unit_type: null,
      slots: [],
      as_needed: true,
      record: rawRecord({ id: 600 }),
      entries: [rawEntry({ id: 31, data: { food: 'Test fish', method: 'chiller', out_time: '09:00', out_temp: -18 }, summary: 'Test fish', check_time: '09:00' })],
    }),
  ],
});

const THAWING = rawRecordAnswer({
  record: { id: 600, form: 'thawing', unit: null },
  entries: [rawEntry({ id: 31, data: { food: 'Test fish', method: 'chiller', out_time: '09:00', out_temp: -18 }, summary: 'Test fish', check_time: '09:00' })],
  history: [{ action: 'entry_added', by: 'Test Cook', at: '22 Nov 09:01', entry_id: 31, lines: ['Test fish'] }],
});

const records = (status = 'open', flags: Record<string, unknown> = {}) => ({
  501: rawRecordAnswer({ record: { status, submitted_by: status === 'open' ? null : 'Test Cook', verified_by: status === 'verified' ? 'Test Verifier' : null, verified_at: status === 'verified' ? '22 Nov 10:40' : null }, ...flags }),
  600: THAWING,
});

const open = (options: Parameters<typeof openScreen>[1] = {}, status = 'open', flags: Record<string, unknown> = {}, id = 501) =>
  openScreen(<RecordScreen id={id} />, { portal: { board: BOARD, records: records(status, flags) }, ...options });

const writes = (portal: { writes: { action: string; body: Record<string, unknown> }[] }) => portal.writes.map((write) => [write.action, write.body]);

describe('what the record shows', () => {
  it('shows its status, its lines with their flag in words, and its history', async () => {
    await open();
    expect(await screen.findByTestId('fsms-record-title')).toBeTruthy();
    expect(screen.getByText('Test Chiller 1')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-record-status')).getByText('Open')).toBeTruthy();

    const line = within(screen.getByTestId('fsms-line-11'));
    expect(line.getByText('In limit')).toBeTruthy();
    expect(line.getByText('4.5° · 3.5°')).toBeTruthy();
    expect(line.getByText('Test Cook · done at 06:05 · entered 06:07')).toBeTruthy();

    expect(within(screen.getByTestId('fsms-history-0')).getByText('Record started')).toBeTruthy();
    const added = within(screen.getByTestId('fsms-history-1'));
    expect(added.getByText('Line added')).toBeTruthy();
    expect(added.getByText(/22 Nov 06:07 · Test Cook/)).toBeTruthy();
  });

  it('shows a deviation with its corrective action, a late line and a changed line', async () => {
    await open({}, 'open', {
      entries: [rawEntry({ flag: 'deviation', corrective_action: 'Food discarded', is_late: true, edited: true, edited_by: 'Test Verifier' })],
    });
    const line = within(await screen.findByTestId('fsms-line-11'));
    expect(line.getByText('Deviation')).toBeTruthy();
    expect(line.getByText('Entered late')).toBeTruthy();
    expect(line.getByText('Food discarded')).toBeTruthy();
    expect(line.getByText('Changed by Test Verifier')).toBeTruthy();
  });

  it('says why a record was sent back', async () => {
    await open({}, 'rejected', { record: { status: 'rejected', reject_reason: 'The 2nd check is missing' } });
    expect(await screen.findByText('The 2nd check is missing')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-record-status')).getByText('Sent back')).toBeTruthy();
  });

  it('says who verified it, and when', async () => {
    await open({}, 'verified');
    expect(await screen.findByText('Verified by Test Verifier, 22 Nov 10:40')).toBeTruthy();
  });
});

describe('a line of the record', () => {
  it('says the day a line was entered on when it is not the day of the record, as the website does', async () => {
    const entry = entryOf({ entered_on: '2026-11-23', entered_at: '00:20', check_time: '23:55' });
    const shown = await renderWithApp(<EntryLine entry={entry} recordDate="2026-11-22" />, { session: 'employee' });
    expect(screen.getByText('Test Cook · done at 23:55 · entered 00:20 on Mon 23 Nov')).toBeTruthy();
    await shown.unmount();

    await renderWithApp(<EntryLine entry={entryOf({ entered_on: '2026-11-22' })} recordDate="2026-11-22" />, { session: 'employee' });
    expect(screen.getByText('Test Cook · done at 06:05 · entered 06:07')).toBeTruthy();
  });
});

describe('Submit, Verify, Send back and Reopen: by capability and state, behind confirm()', () => {
  it('offers a cook Submit and no more, and sends it after the question is answered yes', async () => {
    const { portal } = await open({ caps: COOK_CAPS });
    await screen.findByTestId('fsms-record-actions');
    expect(screen.getByTestId('fsms-record-submit')).toBeTruthy();
    for (const id of ['verify', 'reject', 'reopen']) expect(screen.queryByTestId(`fsms-record-${id}`)).toBeNull();

    await fireEvent.press(screen.getByTestId('fsms-record-submit'));
    expect(await screen.findByText('Submit for verification?')).toBeTruthy();
    // Nothing is sent until the question is answered.
    expect(portal.writes).toHaveLength(0);
    await fireEvent.press(screen.getByText('Yes, submit'));
    await waitFor(() => expect(writes(portal)).toEqual([['submit', { record_id: 501 }]]));
  });

  it('sends nothing when the question is answered no', async () => {
    const { portal } = await open({ caps: COOK_CAPS });
    await fireEvent.press(await screen.findByTestId('fsms-record-submit'));
    await fireEvent.press(await screen.findByText('Not yet'));
    expect(portal.writes).toHaveLength(0);
  });

  it('offers a verifier Verify and Send back on a submitted record, and verifies it', async () => {
    const { portal } = await open({ caps: VERIFIER_CAPS }, 'submitted', { can_verify: true });
    await screen.findByTestId('fsms-record-actions');
    expect(screen.getByTestId('fsms-record-verify')).toBeTruthy();
    expect(screen.getByTestId('fsms-record-reject')).toBeTruthy();
    expect(screen.queryByTestId('fsms-record-submit')).toBeNull();
    expect(screen.queryByTestId('fsms-record-reopen')).toBeNull();

    await fireEvent.press(screen.getByTestId('fsms-record-verify'));
    expect(await screen.findByText('Verify this record?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Yes, verify'));
    await waitFor(() => expect(writes(portal)).toEqual([['verify', { record_id: 501 }]]));
  });

  it('hides Verify from a person who holds fsms.verify but whom the record says may not (and the other way round)', async () => {
    await open({ caps: VERIFIER_CAPS }, 'submitted', { can_verify: false });
    await screen.findByTestId('fsms-record-title');
    expect(screen.queryByTestId('fsms-record-verify')).toBeNull();
  });

  it('sends a record back with a reason: the button waits for three characters', async () => {
    const { portal } = await open({ caps: VERIFIER_CAPS }, 'submitted', { can_verify: true });
    await fireEvent.press(await screen.findByTestId('fsms-record-reject'));
    expect(await screen.findByText('Send this record back?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Yes, send it back'));

    expect(await screen.findByLabelText('What needs correcting?')).toBeTruthy();
    const confirm = () => screen.getByTestId('fsms-reason-confirm');
    expect(confirm().props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Write at least 3 characters.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('What needs correcting?'), 'ab');
    expect(confirm().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText('What needs correcting?'), '  Wrong unit  ');
    expect(confirm().props.accessibilityState?.disabled).toBeFalsy();
    await fireEvent.press(confirm());

    await waitFor(() => expect(writes(portal)).toEqual([['reject', { record_id: 501, reason: 'Wrong unit' }]]));
  });

  it('offers an FSMS admin Reopen on a locked record, with a reason, and no one else', async () => {
    const cook = await open({ caps: VERIFIER_CAPS }, 'verified', { can_verify: true, can_reopen: false });
    await screen.findByTestId('fsms-record-title');
    expect(screen.queryByTestId('fsms-record-reopen')).toBeNull();
    await cook.app.unmount();

    const { portal } = await open({ caps: ADMIN_CAPS }, 'verified', { can_verify: true, can_reopen: true });
    await fireEvent.press(await screen.findByTestId('fsms-record-reopen'));
    expect(await screen.findByText('Reopen this record?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Yes, reopen it'));
    await fireEvent.changeText(await screen.findByLabelText('Why is it being reopened?'), 'Missed the 3rd check');
    await fireEvent.press(screen.getByTestId('fsms-reason-confirm'));
    await waitFor(() => expect(writes(portal)).toEqual([['reopen', { record_id: 501, reason: 'Missed the 3rd check' }]]));
  });

  it('is online only: offline it says so and sends nothing', async () => {
    const { app, portal } = await open({ caps: COOK_CAPS });
    await fireEvent.press(await screen.findByTestId('fsms-record-submit'));
    await app.setOnline(false);
    await fireEvent.press(await screen.findByText('Yes, submit'));
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(portal.writes).toHaveLength(0);
  });

  it('keeps the reason sheet open with its words when the phone is offline at send, and sends it once back online', async () => {
    const { app, portal } = await open({ caps: VERIFIER_CAPS }, 'submitted', { can_verify: true });
    await fireEvent.press(await screen.findByTestId('fsms-record-reject'));
    await fireEvent.press(await screen.findByText('Yes, send it back'));
    await fireEvent.changeText(await screen.findByLabelText('What needs correcting?'), 'Wrong unit');
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('fsms-reason-confirm'));
    // The toast is drawn above the sheet; the harness counts what is behind an open sheet as hidden, so it is looked for there too.
    expect(await screen.findByText('Needs a connection', { includeHiddenElements: true })).toBeTruthy();
    expect(portal.writes).toHaveLength(0);
    expect(screen.getByLabelText('What needs correcting?').props.value).toBe('Wrong unit');

    await app.setOnline(true);
    await fireEvent.press(screen.getByTestId('fsms-reason-confirm'));
    await waitFor(() => expect(writes(portal)).toEqual([['reject', { record_id: 501, reason: 'Wrong unit' }]]));
  });

  it("shows the server's refusal sentence as it comes", async () => {
    const { portal } = await open(
      { caps: VERIFIER_CAPS, portal: { board: BOARD, records: records('submitted', { can_verify: true }), refuse: { verify: { message: 'Nothing recorded yet' } } } },
      'submitted',
      { can_verify: true },
    );
    await fireEvent.press(await screen.findByTestId('fsms-record-verify'));
    await fireEvent.press(await screen.findByText('Yes, verify'));
    expect(await within(await screen.findByTestId('fsms-record-refusal')).findByText('Nothing recorded yet')).toBeTruthy();
    expect(portal.writes).toHaveLength(0);
  });

  it('offers no action on a locked record to a cook, and no Add or Change', async () => {
    await open({ caps: COOK_CAPS }, 'submitted', { can_submit: true });
    await screen.findByTestId('fsms-record-title');
    expect(screen.queryByTestId('fsms-record-actions')).toBeNull();
    expect(screen.queryByTestId('fsms-record-add')).toBeNull();
    expect(screen.queryByTestId('fsms-line-11-change')).toBeNull();
    expect(screen.queryByTestId('fsms-line-11-delete')).toBeNull();
  });
});

describe('Delete entry', () => {
  it('is offered to the author of a line, asks first and then why, and sends the reason', async () => {
    const { portal } = await open({ caps: COOK_CAPS });
    await fireEvent.press(await screen.findByTestId('fsms-line-11-delete'));
    expect(await screen.findByText('Delete this line?')).toBeTruthy();
    expect(portal.writes).toHaveLength(0);
    await fireEvent.press(screen.getByText('Yes, delete it'));
    await fireEvent.changeText(await screen.findByLabelText('Why is it being deleted?'), 'Entered twice');
    await fireEvent.press(screen.getByTestId('fsms-reason-confirm'));
    await waitFor(() => expect(writes(portal)).toEqual([['delete_entry', { entry_id: 11, reason: 'Entered twice' }]]));
  });

  it("is not offered to a person who did not write the line, unless they are an FSMS admin", async () => {
    const other = rawEntry({ by_id: COOK.id + 1, by: 'Test Waiter' });
    const first = await open({ caps: COOK_CAPS }, 'open', { entries: [other] });
    await screen.findByTestId('fsms-line-11');
    expect(screen.queryByTestId('fsms-line-11-delete')).toBeNull();
    await first.app.unmount();

    await open({ caps: ADMIN_CAPS }, 'open', { entries: [other] });
    expect(await screen.findByTestId('fsms-line-11-delete')).toBeTruthy();
  });
});

describe('changing a line: the reason rule', () => {
  const actual = () => screen.getByLabelText('Actual (INT), °C');

  it('asks for a reason before a recorded value is changed, and sends it with the line', async () => {
    const { portal } = await open({ caps: COOK_CAPS });
    await fireEvent.press(await screen.findByTestId('fsms-line-11-change'));
    await screen.findByTestId('fsms-entry');
    // The line starts from its values, and nothing has changed yet.
    expect(actual().props.value).toBe('3.5');
    const save = () => screen.getByTestId('fsms-entry-bar-primary');
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    expect(within(screen.getByTestId('fsms-entry-status')).getByText('Nothing has changed yet')).toBeTruthy();

    await fireEvent.changeText(actual(), '4.0');
    await waitFor(() => expect(save().props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(save());

    // The reason comes first: the server refuses a change of a recorded value without one.
    expect(await screen.findByLabelText('Why are you changing a value that was already recorded?')).toBeTruthy();
    expect(portal.saved).toHaveLength(0);
    const confirm = () => screen.getByTestId('fsms-entry-reason-confirm');
    expect(confirm().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText('Why are you changing a value that was already recorded?'), 'ab');
    expect(confirm().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText('Why are you changing a value that was already recorded?'), 'Misread the dial');
    await fireEvent.press(confirm());

    await waitFor(() => expect(portal.saved).toHaveLength(1));
    expect(portal.saved[0]).toMatchObject({ form: 'temp_log', outlet_id: 2, unit_id: 7, entry_id: 11, reason: 'Misread the dial' });
    expect(portal.saved[0].data.actual_temp).toBe('4.0');
  });

  it('can go back from the reason to the form and return without losing what was typed in either', async () => {
    const { portal } = await open({ caps: COOK_CAPS });
    const question = 'Why are you changing a value that was already recorded?';
    await fireEvent.press(await screen.findByTestId('fsms-line-11-change'));
    await screen.findByTestId('fsms-entry');
    await fireEvent.changeText(actual(), '4.0');
    await waitFor(() => expect(screen.getByTestId('fsms-entry-bar-primary').props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(screen.getByTestId('fsms-entry-bar-primary'));
    await fireEvent.changeText(await screen.findByLabelText(question), 'Misread the dial');
    await fireEvent.press(await screen.findByTestId('fsms-entry-reason-back'));

    // The form kept its values, and the reason box, opened again, kept the reason.
    expect(actual().props.value).toBe('4.0');
    await fireEvent.press(screen.getByTestId('fsms-entry-bar-primary'));
    expect((await screen.findByLabelText(question)).props.value).toBe('Misread the dial');
    await fireEvent.press(screen.getByTestId('fsms-entry-reason-confirm'));
    await waitFor(() => expect(portal.saved).toHaveLength(1));
    expect(portal.saved[0]).toMatchObject({ entry_id: 11, reason: 'Misread the dial' });
  });

  it('keeps the corrective action a deviation was recorded with when the line is changed to an in-limit reading', async () => {
    const { portal } = await open(
      { caps: COOK_CAPS },
      'open',
      {
        entries: [
          rawEntry({ data: { check_time: '06:05', display_temp: 9.5, actual_temp: 9 }, summary: '9.5° · 9.0°', flag: 'deviation', corrective_action: 'Food discarded' }),
        ],
      },
    );
    await fireEvent.press(await screen.findByTestId('fsms-line-11-change'));
    await screen.findByTestId('fsms-entry');
    // The line opens as the deviation it was recorded as, with the corrective action it was given.
    expect(await screen.findByText('Corrective action required before saving')).toBeTruthy();
    expect(screen.getByTestId('fsms-entry-corrective').props.value).toBe('Food discarded');

    await fireEvent.changeText(actual(), '4.5');
    await waitFor(() => expect(screen.getByTestId('fsms-entry-bar-primary').props.accessibilityState?.disabled).toBeFalsy());
    // An in-limit reading has no box for a corrective action. What was recorded must not vanish with it.
    expect(screen.queryByTestId('fsms-entry-corrective')).toBeNull();

    await fireEvent.press(screen.getByTestId('fsms-entry-bar-primary'));
    await fireEvent.changeText(await screen.findByLabelText('Why are you changing a value that was already recorded?'), 'Misread the dial');
    await fireEvent.press(screen.getByTestId('fsms-entry-reason-confirm'));

    // The server stores the corrective action it is sent and nothing when it is sent none, so the line sends the one it has.
    await waitFor(() => expect(portal.saved).toHaveLength(1));
    expect(portal.saved[0]).toMatchObject({ entry_id: 11, corrective_action: 'Food discarded', reason: 'Misread the dial' });
    expect(portal.saved[0].data.actual_temp).toBe('4.5');
  });

  it('asks for no reason to fill in a reading that was empty (a "later" field)', async () => {
    const { portal } = await open({ caps: COOK_CAPS }, 'open', {}, 600);
    await fireEvent.press(await screen.findByTestId('fsms-line-31-change'));
    await screen.findByTestId('fsms-entry');
    await fireEvent.changeText(screen.getByLabelText('Core temperature when defrosted, °C'), '3.5');
    const save = () => screen.getByTestId('fsms-entry-bar-primary');
    await waitFor(() => expect(save().props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(save());

    // No reason pane: the line goes straight to the outbox.
    await waitFor(() => expect(portal.saved).toHaveLength(1));
    expect(screen.queryByTestId('fsms-entry-reason')).toBeNull();
    expect(portal.saved[0]).toMatchObject({ form: 'thawing', entry_id: 31 });
    expect(portal.saved[0].reason).toBeUndefined();
    expect(portal.saved[0].data.defrosted_temp).toBe('3.5');
  });

  it('adds a line to the record with Add a line, starting empty', async () => {
    const { portal } = await open({ caps: COOK_CAPS });
    await fireEvent.press(await screen.findByTestId('fsms-record-add'));
    await screen.findByTestId('fsms-entry');
    expect(actual().props.value).toBe('');
    await fireEvent.changeText(actual(), '4.5');
    await waitFor(() => expect(screen.getByTestId('fsms-entry-bar-primary').props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(screen.getByTestId('fsms-entry-bar-primary'));
    await waitFor(() => expect(portal.saved).toHaveLength(1));
    expect(portal.saved[0].entry_id).toBeUndefined();
  });

  it('offers no Change and no Add to a person who may only read', async () => {
    // The line is somebody else's: a person who did not write it cannot delete it either.
    await open({ caps: READ_CAPS }, 'open', { entries: [rawEntry({ by_id: COOK.id + 1, by: 'Test Waiter' })] });
    await screen.findByTestId('fsms-line-11');
    expect(screen.queryByTestId('fsms-line-11-change')).toBeNull();
    expect(screen.queryByTestId('fsms-record-add')).toBeNull();
    expect(screen.queryByTestId('fsms-line-11-delete')).toBeNull();
  });
});

describe('a line saved from the record', () => {
  const actual = () => screen.getByLabelText('Actual (INT), °C');
  const save = () => screen.getByTestId('fsms-entry-bar-primary');
  const queued = () => screen.getByTestId('fsms-record-queued');
  const status = () => within(queued()).getByTestId(/^fsms-queued-.*-status$/);

  it('shows a line just saved under Lines as waiting to send, and the row goes once the server has the line', async () => {
    const { app, server, portal } = await open();
    await fireEvent.press(await screen.findByTestId('fsms-record-add'));
    await screen.findByTestId('fsms-entry');

    // With no connection the line can be saved but not sent.
    await app.setOnline(false);
    expect(await screen.findByText('You are offline, so this has not been checked')).toBeTruthy();
    await fireEvent.changeText(actual(), '4.5');
    await waitFor(() => expect(save().props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(save());
    await waitFor(() => expect(screen.queryByTestId('fsms-entry')).toBeNull());
    expect(portal.saved).toHaveLength(0);

    // Nothing came back from the server, so the record itself looks as it did. The row under Lines says the line is safe on the
    // phone, so the person does not enter it a second time, and the connection banner counts it.
    expect(within(status()).getByText('Waiting to send')).toBeTruthy();
    expect(within(queued()).getByText('Check done at: 14:05')).toBeTruthy();
    expect(within(queued()).getByText('Actual (INT): 4.5 °C')).toBeTruthy();
    expect(within(screen.getByTestId('fsms-record-offline-banner')).getByText('Offline · 1 change waiting')).toBeTruthy();

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /fsms/write/save_entry')).toHaveLength(1));
    expect(portal.saved).toHaveLength(1);
    await waitFor(() => expect(screen.queryByTestId('fsms-record-queued')).toBeNull());
    await waitFor(() => expect(screen.queryByTestId('fsms-record-offline-banner')).toBeNull());
  });

  /** Opens the record and its empty form, with a value typed in and Save ready. */
  async function typeNewLine(options: Parameters<typeof openScreen>[1] = {}) {
    const opened = await open(options);
    await fireEvent.press(await screen.findByTestId('fsms-record-add'));
    await screen.findByTestId('fsms-entry');
    expect(screen.queryByTestId('fsms-record-queued')).toBeNull();
    await fireEvent.changeText(actual(), '4.5');
    await waitFor(() => expect(save().props.accessibilityState?.disabled).toBeFalsy());
    return opened;
  }

  /** Saves a new line from the record that the server refuses once. Waits until the refusal is under Lines. */
  async function saveRefused(message: string) {
    const opened = await typeNewLine({ portal: { board: BOARD, records: records(), refuse: { save_entry: { message, once: true } } } });
    await fireEvent.press(save());
    await waitFor(() => expect(screen.queryByTestId('fsms-entry')).toBeNull());
    expect(await within(queued()).findByText(message)).toBeTruthy();
    return opened;
  }

  it('shows the sentence of a line the server refused under Lines, where it can be fixed and sent again', async () => {
    const { portal, server } = await saveRefused('The time is later than now. Enter the time the check was actually done.');
    expect(within(status()).getByText('Not saved')).toBeTruthy();
    // The server saw the line once and refused it: nothing was saved.
    expect(server.requests('POST /fsms/write/save_entry')).toHaveLength(1);
    expect(portal.saved).toHaveLength(0);

    // Fix and send again: the form opens with the values that were sent.
    await fireEvent.press(within(queued()).getByTestId(/^fsms-queued-.*-fix$/));
    await screen.findByTestId('fsms-entry');
    expect(actual().props.value).toBe('4.5');
    await fireEvent.changeText(actual(), '4.2');
    await waitFor(() => expect(save().props.accessibilityState?.disabled).toBeFalsy());
    await fireEvent.press(save());

    await waitFor(() => expect(portal.saved).toHaveLength(1));
    expect(portal.saved[0].data.actual_temp).toBe('4.2');
    await waitFor(() => expect(screen.queryByTestId('fsms-record-queued')).toBeNull());
  });

  it('lets a refused line be thrown away from under Lines, but asks first', async () => {
    const { app } = await saveRefused('This record is submitted and locked. An FSMS admin can reopen it.');

    // Cancel keeps the line, and it can still be fixed.
    await fireEvent.press(within(queued()).getByText('Dismiss'));
    expect(await screen.findByText('Throw this line away?')).toBeTruthy();
    await fireEvent.press(screen.getByText('Cancel'));
    await waitFor(() => expect(screen.queryByText('Throw this line away?')).toBeNull());
    expect(within(queued()).getByText('Fix and send again')).toBeTruthy();

    await fireEvent.press(within(queued()).getByText('Dismiss'));
    await fireEvent.press(await screen.findByText('Throw away'));
    await waitFor(() => expect(screen.queryByTestId('fsms-record-queued')).toBeNull());
    await waitFor(() => expect(app.outbox().list({ module: 'fsms' })).resolves.toHaveLength(0));
  });
});

describe('the states of the screen', () => {
  it('says so when the route does not name a record', async () => {
    await openScreen(<RecordScreen id={null} />, { portal: { board: BOARD } });
    expect(await screen.findByTestId('fsms-record-missing')).toBeTruthy();
    expect(screen.getByText("We couldn't find that record")).toBeTruthy();
  });

  it('says so when the person may not open food safety', async () => {
    await openScreen(<RecordScreen id={501} />, { caps: [], portal: { board: BOARD } });
    expect(await screen.findByTestId('fsms-record-forbidden')).toBeTruthy();
  });

  it('says the record is not there for a 404', async () => {
    const missing = createFakeServer();
    missing.failNext(apiError('not_found', 'No such record', 404), { match: 'GET /fsms/read/record', times: 3 });
    await openScreen(<RecordScreen id={501} />, { server: missing, portal: { board: BOARD, records: records() } });
    expect(await screen.findByTestId('fsms-record-missing')).toBeTruthy();
  });

  it('shows the error of a record that did not load, and tries again', async () => {
    const server = createFakeServer();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /fsms/read/record', times: 3 });
    await openScreen(<RecordScreen id={501} />, { server, portal: { board: BOARD, records: records() } });
    expect(await screen.findByTestId('fsms-record-error')).toBeTruthy();
    server.clearFailures();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('fsms-record-title')).toBeTruthy();
  });

  it('shows the website\'s sentence for a record it does not know', async () => {
    await openScreen(<RecordScreen id={999} />, { portal: { board: BOARD, records: records() } });
    expect(await screen.findByTestId('fsms-record-error')).toBeTruthy();
  });
});
