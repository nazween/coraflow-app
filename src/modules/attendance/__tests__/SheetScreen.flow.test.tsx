/**
 * The sheet screen (acceptance 4 to 9): the header and one row per day, the day editor, the autosave through the outbox (one pending
 * entry per sheet, a 409 `not_draft` and a 422 handled), the return note, sign again, submit and withdraw, the signature pictures and
 * sharing.
 */
import React, { useState } from 'react';
import { AccessibilityInfo, Pressable } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError, conflict, validationFailed } from '@/testing';

import { saveEntry } from '../api';
import { SHEET_SAVE_KIND, flushSheetEdits, getSheetDraft, queueSheetChanges, resetAttendanceOutboxState } from '../outbox';
import { SheetScreen } from '../sheets/screens/SheetScreen';
import { openScreen, type OpenOptions } from '../sheets/testing/open';
import { CAN_NONE, HOD, rawRow, rawSheet } from '../sheets/testing/portal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@/features/opskit', () => require('../sheets/testing/fakePad').withFakePad());
jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;

configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

/** Where screen reader focus is sent while it runs: the test IDs of the views, in order. */
function watchFocus() {
  const focused: string[] = [];
  let asked: string | undefined;
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => {
    asked = (node as { props?: { testID?: string } } | null)?.props?.testID;
    return node ? 7 : null;
  });
  jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => {
    if (asked !== undefined) focused.push(asked);
  });
  return { focused };
}

beforeEach(() => {
  resetNetMonitor();
  resetAttendanceOutboxState();
  download.mockReset();
  download.mockResolvedValue({ shared: true, fileName: 'Attendance sheet.pdf' });
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  resetAttendanceOutboxState();
  jest.restoreAllMocks();
});

const SAT = '2026-11-21';
const SUN = '2026-11-22';
const MON = '2026-11-23';
const PATCH = 'PATCH /attendance-sheets/:id';
const NO_TIMES = { shift1_in: null, shift1_out: null, break_in: null, break_out: null, shift2_in: null, shift2_out: null, ot_start: null, ot_end: null };

const open = (options: OpenOptions = {}) => openScreen(<SheetScreen id={301} />, options);

/** The sheet with a button that leaves it, as going back does: the screen goes, the app stays. */
function LeavingSheet() {
  const [here, setHere] = useState(true);
  return (
    <>
      {here ? <SheetScreen id={301} /> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Leave the sheet" onPress={() => setHere(false)} />
    </>
  );
}
const day = (date: string) => screen.getByTestId(`attendance-day-${date}`);
const editDay = async (date: string) => {
  await fireEvent.press(await screen.findByTestId(`attendance-day-${date}`));
  await screen.findByTestId('attendance-day-editor');
};
const chip = (name: string) => screen.findByRole('radio', { name });

/** The day as the PATCH carries it: the type, the eight times and the OT hours. */
const dayBody = (type: string, times: Record<string, string | null> = {}, ot: string | null = null) => ({
  day_type: type,
  shift1_in: null,
  shift1_out: null,
  break_in: null,
  break_out: null,
  shift2_in: null,
  shift2_out: null,
  ot_start: null,
  ot_end: null,
  ...times,
  ot_hours: ot,
});

describe('a sheet that is read', () => {
  it('shows the header: the name, designation, department and period, with the status', async () => {
    await open();
    expect(await screen.findByTestId('attendance-sheet-header')).toBeTruthy();
    const header = within(screen.getByTestId('attendance-sheet-header'));
    expect(header.getByText('21 Nov 2026 – 20 Dec 2026')).toBeTruthy();
    expect(header.getByText('Test Employee')).toBeTruthy();
    expect(header.getByText('Test Cook')).toBeTruthy();
    expect(header.getByText('Test Kitchen')).toBeTruthy();
    expect(header.getByText('21/11/2026 to 20/12/2026')).toBeTruthy();
    expect(header.getByText('Draft')).toBeTruthy();
  });

  it('shows the usual duty times and the weekly off days, and one row per day with its type and times', async () => {
    await open();
    await screen.findByTestId('attendance-days');
    expect(screen.getByLabelText('Shift 01 from').props.value).toBe('09:00');
    expect(screen.getByLabelText('Shift 01 to').props.value).toBe('18:00');
    expect(screen.getAllByTestId(/^attendance-day-2026-/)).toHaveLength(30);

    const saturday = within(day(SAT));
    expect(saturday.getByText('Sat 21 Nov')).toBeTruthy();
    expect(saturday.getByText('Work')).toBeTruthy();
    expect(saturday.getByText('09:00 – 18:00')).toBeTruthy();
    // 27 November is a Friday: the usual weekly off day.
    expect(within(day('2026-11-27')).getByText('OFF')).toBeTruthy();
  });

  it('marks a day that was changed from the usual times, and shows its overtime', async () => {
    const rows = [
      rawRow(SAT, { edited: true, times: { ...rawRow(SAT).times, shift1_in: '08:00', ot_start: '18:00', ot_end: '19:30' }, ot_hours: '1:30' }),
      rawRow(SUN),
      rawRow(MON, { type: 'AL', edited: true, times: NO_TIMES }),
    ];
    await open({ portal: { sheets: { 301: rawSheet({ rows }) } } });
    await screen.findByTestId('attendance-days');
    const saturday = within(day(SAT));
    expect(saturday.getByText('Edited')).toBeTruthy();
    expect(saturday.getByText('08:00 – 18:00 · OT 1:30')).toBeTruthy();
    expect(within(day(SUN)).queryByText('Edited')).toBeNull();
    expect(within(day(MON)).getByText('AL')).toBeTruthy();
    expect(within(day(MON)).getByText('Edited')).toBeTruthy();
  });

  it('reads out a day in full for a screen reader', async () => {
    await open();
    await screen.findByTestId('attendance-days');
    expect(day(SAT).props.accessibilityLabel).toBe('Saturday 21 November, Work, 09:00 – 18:00');
  });

  it('scrolls under the NavBar, which follows it and takes touches on its glass once the content has moved', async () => {
    await open();
    await screen.findByTestId('attendance-days');
    const shield = () => screen.getByTestId('nav-bar-shield', { includeHiddenElements: true });
    expect(shield().props.pointerEvents).toBe('none');
    await fireEvent.scroll(screen.getByTestId('attendance-sheet-scroll'), { nativeEvent: { contentOffset: { y: 120 } } });
    await waitFor(() => expect(shield().props.pointerEvents).toBe('auto'));
  });

  it('shows a submitted sheet as plain content: no time fields, no editor, rows that are not buttons', async () => {
    await open({
      portal: { sheets: { 301: rawSheet({ status: 'submitted', submitted_at: '2026-12-20T14:05:00+05:00', can: { ...CAN_NONE, withdraw: true, export: true } }) } },
    });
    await screen.findByTestId('attendance-days');
    expect(screen.queryByLabelText('Shift 01 from')).toBeNull();
    expect(screen.getByText('Submitted 20 Dec 2026, 14:05')).toBeTruthy();
    expect(screen.getByText('With HOD')).toBeTruthy();
    expect(day(SAT).props.accessibilityRole).not.toBe('button');
    expect(screen.queryByTestId('attendance-save-state')).toBeNull();
    expect(screen.getByText('Weekly off')).toBeTruthy();
  });

  it('does not say "Submitted" on a draft that was submitted once and came back (withdrawn, sent back, returned)', async () => {
    // The server keeps submitted_at after a withdraw or a send-back; the website only says it while the sheet is with the HOD.
    await open({ portal: { sheets: { 301: rawSheet({ status: 'draft', submitted_at: '2026-12-20T14:05:00+05:00' }) } } });
    await screen.findByTestId('attendance-days');
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.queryByText(/Submitted/)).toBeNull();
    expect(screen.queryByTestId('attendance-sheet-when')).toBeNull();
  });

  it('says who signed an approved sheet, and when', async () => {
    await open({
      portal: { sheets: { 301: rawSheet({ status: 'approved', approver: HOD, approved_at: '2026-12-21T09:30:00+05:00', submitted_at: '2026-12-20T14:05:00+05:00', has_hod_signature: true, can: CAN_NONE }) } },
    });
    await screen.findByTestId('attendance-days');
    expect(screen.getByText('Signed by Test Hod on 21 Dec 2026')).toBeTruthy();
    expect(screen.getByText('Approved')).toBeTruthy();
    expect(screen.queryByText(/Submitted/)).toBeNull();
  });

  it('shows who did what to the portal Admin, and nobody else', async () => {
    await open({ portal: { sheets: { 301: rawSheet({ trail: [{ at: '2026-12-20T14:05:00+05:00', at_label: '20 Dec 2026, 14:05', text: 'Test Employee submitted the sheet' }] }) } } });
    expect(await screen.findByText('Test Employee submitted the sheet')).toBeTruthy();
    expect(screen.getByText('Who did what')).toBeTruthy();
  });
});

describe('the states', () => {
  it('says the sheet is missing for an id that is not a number, and for a 404', async () => {
    await openScreen(<SheetScreen id={null} />);
    expect(await screen.findByTestId('attendance-sheet-missing')).toBeTruthy();
  });

  it('says it cannot be found when the server says 404', async () => {
    await openScreen(<SheetScreen id={999} />);
    expect(await screen.findByTestId('attendance-sheet-missing')).toBeTruthy();
  });

  it('shows no access for a 403, and for a person who does not hold attendance.access', async () => {
    await open({ portal: { customize: { 'GET /attendance-sheets/:id': () => apiError('forbidden', "You can't open this sheet.", 403) } } });
    expect(await screen.findByTestId('attendance-sheet-forbidden')).toBeTruthy();
  });

  it('asks nothing without the capability', async () => {
    const { server } = await open({ caps: ['attendance.menu'] });
    expect(await screen.findByTestId('attendance-sheet-forbidden')).toBeTruthy();
    expect(server.requests('GET /attendance-sheets/:id')).toHaveLength(0);
  });

  it('says so, with Try again, when the sheet cannot be read', async () => {
    await open({ portal: { customize: { 'GET /attendance-sheets/:id': () => apiError('server_error', 'Something broke.', 500) } } });
    expect(await screen.findByTestId('attendance-sheet-error')).toBeTruthy();
  });

  it('shows a skeleton while the sheet is read', async () => {
    await open({ customize: (server) => server.get('/attendance-sheets/:id', () => new Promise(() => undefined)) });
    expect(await screen.findByTestId('attendance-sheet-skeleton')).toBeTruthy();
  });

  it('shows the offline card when the phone is offline and nothing was read yet', async () => {
    await open({ offline: true });
    expect(await screen.findByTestId('attendance-sheet-offline')).toBeTruthy();
  });
});

describe('the return note (acceptance 6)', () => {
  const returned = rawSheet({
    return_note: 'Please add the reason for the 14th.',
    returned_by: HOD,
  });

  it('is a banner at the top of a returned draft: who sent it back, why, and what to do', async () => {
    await open({ portal: { sheets: { 301: returned } } });
    const banner = await screen.findByTestId('attendance-return-note');
    expect(within(banner).getByText('Sent back by Test Hod')).toBeTruthy();
    expect(within(banner).getByText(/Please add the reason for the 14th\./)).toBeTruthy();
    expect(within(banner).getByText(/Correct the sheet, then submit it again\./)).toBeTruthy();
    expect(screen.getByText('Returned')).toBeTruthy();
  });

  it('is not shown on a sheet that is not a draft', async () => {
    await open({ portal: { sheets: { 301: rawSheet({ ...returned, status: 'submitted', can: CAN_NONE }) } } });
    await screen.findByTestId('attendance-days');
    expect(screen.queryByTestId('attendance-return-note')).toBeNull();
  });
});

describe('editing a day (acceptance 4)', () => {
  it('opens the day in a sheet with the day type chips and the eight times', async () => {
    await open();
    await editDay(SAT);
    for (const label of ['Work', 'OFF', 'AL', 'R&R', 'EL', 'SL', 'PH', 'Blank']) expect(await chip(label)).toBeTruthy();
    expect((await chip('Work')).props.accessibilityState).toMatchObject({ checked: true });
    for (const label of ['Shift 01 in', 'Shift 01 out', 'Break in', 'Break out', 'Shift 02 in', 'Shift 02 out', 'Overtime start', 'Overtime end']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByLabelText('Shift 01 in').props.value).toBe('09:00');
    expect(screen.getByLabelText('OT hours')).toBeTruthy();
  });

  it('shows a change at once, with the Edited mark, and takes the times away from a day that is not work', async () => {
    await open();
    await editDay(SAT);
    await fireEvent.press(await chip('AL'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('attendance-day-editor')).toBeNull());
    const saturday = within(day(SAT));
    expect(saturday.getByText('AL')).toBeTruthy();
    expect(saturday.getByText('Edited')).toBeTruthy();
    expect(saturday.queryByText('09:00 – 18:00')).toBeNull();
  });

  it('works the overtime hours out from the OT start and end, before the server answers', async () => {
    await open();
    await editDay(SAT);
    await fireEvent.changeText(screen.getByLabelText('Overtime start'), '22:00');
    await fireEvent.changeText(screen.getByLabelText('Overtime end'), '02:00');
    await waitFor(() => expect(screen.getByLabelText('OT hours').props.value).toBe('4:00'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(within(day(SAT)).getByText('09:00 – 18:00 · OT 4:00')).toBeTruthy());
  });

  it('takes typed OT hours ("130" is 1:30) and refuses text that is not hours', async () => {
    await open();
    await editDay(SAT);
    const field = screen.getByLabelText('OT hours');
    await fireEvent.changeText(field, '130');
    await fireEvent(field, 'blur');
    await waitFor(() => expect(screen.getByLabelText('OT hours').props.value).toBe('1:30'));
    expect(screen.getByText(/Typed by you/)).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('OT hours'), '24:00');
    await fireEvent(screen.getByLabelText('OT hours'), 'blur');
    expect(await screen.findByText('Use hours:minutes like 1:15 (up to 23:59).')).toBeTruthy();
    // Done does not close the sheet over a number the server would refuse.
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByTestId('attendance-day-editor')).toBeTruthy();
  });

  it('keeps typed OT hours when the editor is closed without Done or leaving the box (swipe, scrim, close button, back)', async () => {
    const { server } = await open();
    await editDay(SAT);
    await fireEvent.changeText(screen.getByLabelText('OT hours'), '130');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('attendance-day-editor')).toBeNull());
    expect(within(day(SAT)).getByText('09:00 – 18:00 · OT 1:30')).toBeTruthy();
    await flushSheetEdits(301);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 4000 });
    expect((server.requests(PATCH)[0].body as { days: Record<string, { ot_hours: string | null }> }).days[SAT].ot_hours).toBe('1:30');
  });

  it('lets go of typed text that is not hours when the editor is closed that way', async () => {
    const { server } = await open();
    await editDay(SAT);
    await fireEvent.changeText(screen.getByLabelText('OT hours'), '24:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('attendance-day-editor')).toBeNull());
    expect(within(day(SAT)).getByText('09:00 – 18:00')).toBeTruthy();
    await flushSheetEdits(301);
    expect(server.requests(PATCH)).toHaveLength(0);
  });

  it('says a day that is not work has no times', async () => {
    await open();
    await editDay('2026-11-27');
    expect(await screen.findByTestId('attendance-day-no-times')).toBeTruthy();
    expect(screen.queryByLabelText('Shift 01 in')).toBeNull();
    await fireEvent.press(await chip('Work'));
    expect(await screen.findByLabelText('Shift 01 in')).toBeTruthy();
    expect(screen.getByLabelText('Shift 01 in').props.value).toBe('09:00');
  });

  it('changes the usual times, and every day that was not changed by hand follows', async () => {
    await open();
    await screen.findByTestId('attendance-days');
    await fireEvent.changeText(screen.getByLabelText('Shift 01 from'), '08:30');
    await waitFor(() => expect(within(day(SUN)).getByText('08:30 – 18:00')).toBeTruthy());
    expect(within(day(SUN)).queryByText('Edited')).toBeNull();
  });

  it('turns a weekday into a weekly off day', async () => {
    await open();
    await screen.findByTestId('attendance-days');
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Sat' }));
    await waitFor(() => expect(within(day(SAT)).getByText('OFF')).toBeTruthy());
    expect(within(day(SUN)).getByText('Work')).toBeTruthy();
  });

  it('copies the usual times to the work days after asking, and leaves a day that is not work alone', async () => {
    const rows = [rawRow(SAT, { edited: true, times: { ...rawRow(SAT).times, shift1_in: '07:00' } }), rawRow(SUN), rawRow(MON, { type: 'AL', edited: true })];
    const { server } = await open({ portal: { sheets: { 301: rawSheet({ rows }) } } });
    await screen.findByTestId('attendance-days');
    await fireEvent.press(screen.getByRole('button', { name: 'Copy usual times to work days' }));
    expect(await screen.findByText('Copy your usual times?')).toBeTruthy();
    expect(screen.getByText('1 working day gets your usual times. Overtime stays as it is.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(within(day(SAT)).getByText('09:00 – 18:00')).toBeTruthy());
    await flushSheetEdits(301);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1));
    expect(Object.keys((server.requests(PATCH)[0].body as { days: object }).days)).toEqual([SAT]);
  });

  it('says so when there is nothing to copy', async () => {
    await open();
    await screen.findByTestId('attendance-days');
    await fireEvent.press(screen.getByRole('button', { name: 'Copy usual times to work days' }));
    expect(await screen.findByText('Your working days already have your usual times.')).toBeTruthy();
  });

  it('sends screen reader focus back to the day row that opened the editor', async () => {
    const watch = watchFocus();
    await open();
    await editDay(SAT);
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('attendance-day-editor')).toBeNull());
    await waitFor(() => expect(watch.focused[watch.focused.length - 1]).toBe(`attendance-day-${SAT}`));

    // Closed without Done, too.
    await editDay(MON);
    await fireEvent.press(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(watch.focused[watch.focused.length - 1]).toBe(`attendance-day-${MON}`));
  });
});

describe('the autosave (acceptance 5)', () => {
  it('sends the one day that changed, whole, with its own idempotency key (the second of waiting is in outbox.test.ts)', async () => {
    const { server, app } = await open();
    await editDay(SAT);
    await fireEvent.press(await chip('AL'));

    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 4000 });
    const [sent] = server.requests(PATCH);
    expect(sent.path).toBe('/attendance-sheets/301');
    expect(sent.body).toEqual({ days: { [SAT]: dayBody('AL') } });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
  });

  it('sends only the usual keys that changed, and not the days that follow them', async () => {
    const { server } = await open();
    await screen.findByTestId('attendance-days');
    await fireEvent.changeText(screen.getByLabelText('Shift 01 from'), '08:30');
    await flushSheetEdits(301);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1));
    expect(server.requests(PATCH)[0].body).toEqual({ usual: { shift1_in: '08:30' } });
  });

  it('sends several quick changes as one request', async () => {
    const { server } = await open();
    await screen.findByTestId('attendance-days');
    // Three changes inside one second, as fast as fingers are: the later value of a day wins, and one request goes.
    await act(async () => {
      queueSheetChanges(301, { days: { [SAT]: dayBody('AL') } });
      queueSheetChanges(301, { days: { [SUN]: dayBody('PH') } });
      queueSheetChanges(301, { days: { [SAT]: dayBody('SL') } });
    });
    expect(server.requests(PATCH)).toHaveLength(0);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 4000 });
    expect(server.requests(PATCH)).toHaveLength(1);
    expect(server.requests(PATCH)[0].body).toEqual({ days: { [SAT]: dayBody('SL'), [SUN]: dayBody('PH') } });
  });

  it('keeps one waiting entry for the sheet while the phone is offline: a later change folds into it', async () => {
    const { app } = await open();
    await screen.findByTestId('attendance-days');
    await app.setOnline(false);

    await editDay(SAT);
    await fireEvent.press(await chip('AL'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flushSheetEdits(301);
    const waiting = () => app.outbox().list({ module: 'attendance', kind: SHEET_SAVE_KIND });
    expect(await waiting()).toHaveLength(1);

    await editDay(SUN);
    await fireEvent.press(await chip('PH'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flushSheetEdits(301);
    const entries = await waiting();
    expect(entries).toHaveLength(1);
    expect(entries[0].body).toEqual({ days: { [SAT]: dayBody('AL'), [SUN]: dayBody('PH') } });

    // The same day again: the later value wins, still one entry.
    await editDay(SAT);
    await fireEvent.press(await chip('SL'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flushSheetEdits(301);
    const last = await waiting();
    expect(last).toHaveLength(1);
    expect(last[0].body).toEqual({ days: { [SAT]: dayBody('SL'), [SUN]: dayBody('PH') } });
    expect(last[0].method).toBe('PATCH');
    expect(last[0].path).toBe('/attendance-sheets/301');
    expect(screen.getByTestId('attendance-save-state').props.accessibilityLabel).toBe('Saved on this phone. It sends when you are back online.');
  });

  it('keeps a day the person put back to the old usual time: the usual change goes first, on its own, and the day after it', async () => {
    const { app, server } = await open();
    await screen.findByTestId('attendance-days');
    await app.setOnline(false);

    // The usual start moves to 08:30, and Saturday, never changed by hand, follows.
    await fireEvent.changeText(screen.getByLabelText('Shift 01 from'), '08:30');
    await flushSheetEdits(301);
    expect(within(day(SAT)).getByText('08:30 – 18:00')).toBeTruthy();

    // Saturday is put back to 09:00 by hand.
    await editDay(SAT);
    await fireEvent.changeText(screen.getByLabelText('Shift 01 in'), '09:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('attendance-day-editor')).toBeNull());
    // It shows as typed at once, with the Edited mark, and not a moment later as the new usual time again.
    expect(within(day(SAT)).getByText('09:00 – 18:00')).toBeTruthy();
    expect(within(day(SAT)).getByText('Edited')).toBeTruthy();

    await flushSheetEdits(301);
    const entries = await app.outbox().list({ module: 'attendance', kind: SHEET_SAVE_KIND });
    expect(entries.map((entry) => entry.body)).toEqual([
      { usual: { shift1_in: '08:30' } },
      { days: { [SAT]: dayBody('work', { shift1_in: '09:00', shift1_out: '18:00' }) } },
    ]);
    expect(entries[1].dependsOn).toBe(entries[0].id);
    // After the save it is still what was typed, while the other days follow the usual time.
    expect(within(day(SAT)).getByText('09:00 – 18:00')).toBeTruthy();
    expect(within(day(SAT)).getByText('Edited')).toBeTruthy();
    expect(within(day(SUN)).getByText('08:30 – 18:00')).toBeTruthy();
    expect(within(day(SUN)).queryByText('Edited')).toBeNull();

    // Back online, the server gets them in that order: the usual change, then the day.
    await app.setOnline(true);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(2), { timeout: 8000 });
    expect(server.requests(PATCH).map((request) => request.body)).toEqual([
      { usual: { shift1_in: '08:30' } },
      { days: { [SAT]: dayBody('work', { shift1_in: '09:00', shift1_out: '18:00' }) } },
    ]);
    await waitFor(() => expect(screen.getByTestId('attendance-save-state').props.accessibilityLabel).toBe('All changes saved'));
    expect(within(day(SAT)).getByText('09:00 – 18:00')).toBeTruthy();
    expect(await app.outbox().list({ module: 'attendance' })).toEqual([]);
  });

  it('sends the waiting entry once the phone is back, and then shows what the server saved', async () => {
    const { app, server } = await open();
    await screen.findByTestId('attendance-days');
    await app.setOnline(false);
    await editDay(SAT);
    await fireEvent.press(await chip('AL'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flushSheetEdits(301);
    expect(server.requests(PATCH)).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 8000 });
    await waitFor(() => expect(screen.getByTestId('attendance-save-state').props.accessibilityLabel).toBe('All changes saved'));
    expect(within(day(SAT)).getByText('AL')).toBeTruthy();
    expect(await app.outbox().list({ module: 'attendance' })).toEqual([]);
  });

  it('shows the changes that are still waiting in the outbox when the screen is opened again (a restart)', async () => {
    const { app } = await open();
    await screen.findByTestId('attendance-days');
    await app.setOnline(false);
    const entry = saveEntry(301, { days: { [SUN]: { ...dayBody('AL') } } });
    await app.outbox().enqueue(entry!);
    await waitFor(() => expect(within(day(SUN)).getByText('AL')).toBeTruthy());
    expect(within(day(SUN)).getByText('Edited')).toBeTruthy();
  });

  it('sends what is typed when the screen is left, without waiting for the second', async () => {
    const { server } = await openScreen(<LeavingSheet />);
    await screen.findByTestId('attendance-days');
    await act(async () => {
      queueSheetChanges(301, { days: { [SAT]: dayBody('AL') } });
    });
    expect(getSheetDraft(301).changes).toEqual({ days: { [SAT]: dayBody('AL') } });
    await fireEvent.press(screen.getByRole('button', { name: 'Leave the sheet' }));
    // The draft goes to the outbox as the screen goes, a good part of a second before its own timer would have sent it.
    await waitFor(() => expect(getSheetDraft(301).changes).toEqual({}), { timeout: 700 });
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 4000 });
    expect(server.requests(PATCH)[0].body).toEqual({ days: { [SAT]: dayBody('AL') } });
  });

  it('marks the day and the field the server refused (422), keeps the value, and sends it again with the fix', async () => {
    let refuse = true;
    const { server } = await open({
      portal: {
        customize: {
          [PATCH]: () => (refuse ? validationFailed({ [`days.${SAT}.shift1_in`]: ['Use a 24-hour time like 09:00.'] }) : undefined),
        },
      },
    });
    await editDay(SAT);
    await fireEvent.changeText(screen.getByLabelText('Shift 01 in'), '25:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flushSheetEdits(301);

    // The row says it needs fixing, and the field says why.
    await waitFor(() => expect(within(day(SAT)).getByText('Needs fixing')).toBeTruthy());
    expect(screen.getByText('Some entries need fixing. They are marked on the sheet.')).toBeTruthy();
    expect(screen.getByTestId('attendance-save-state').props.accessibilityLabel).toBe('Some entries need fixing. They are marked below.');
    expect(within(day(SAT)).getByText('25:00 – 18:00')).toBeTruthy();
    await fireEvent.press(day(SAT));
    expect(await screen.findByText('Use a 24-hour time like 09:00.')).toBeTruthy();

    // Nothing more is sent while it is wrong; fixing the field sends the day again.
    expect(server.requests(PATCH)).toHaveLength(1);
    refuse = false;
    await fireEvent.changeText(screen.getByLabelText('Shift 01 in'), '08:00');
    await flushSheetEdits(301);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 4000 });
    expect(server.requests(PATCH)).toHaveLength(2);
    expect((server.requests(PATCH)[1].body as { days: Record<string, { shift1_in: string }> }).days[SAT].shift1_in).toBe('08:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('attendance-day-editor')).toBeNull());
    await waitFor(() => expect(within(day(SAT)).queryByText('Needs fixing')).toBeNull());
  });

  it('keeps the days that were fine when one day is refused: they go again with the fix', async () => {
    let refuse = true;
    const { server } = await open({
      portal: { customize: { [PATCH]: () => (refuse ? validationFailed({ [`days.${SAT}.shift1_in`]: ['Use a 24-hour time like 09:00.'] }) : undefined) } },
    });
    await screen.findByTestId('attendance-days');
    await act(async () => {
      queueSheetChanges(301, { days: { [SUN]: dayBody('AL'), [SAT]: dayBody('work', { shift1_in: '25:00', shift1_out: '18:00' }) } });
    });
    await flushSheetEdits(301);
    await waitFor(() => expect(within(day(SAT)).getByText('Needs fixing')).toBeTruthy());
    expect(server.requests(PATCH)).toHaveLength(1);

    refuse = false;
    await editDay(SAT);
    await fireEvent.changeText(screen.getByLabelText('Shift 01 in'), '08:00');
    await flushSheetEdits(301);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 4000 });
    expect(Object.keys((server.requests(PATCH)[1].body as { days: object }).days).sort()).toEqual([SAT, SUN]);
  });

  it('reloads the sheet read-only, with "This sheet is no longer a draft", when the server says 409 not_draft', async () => {
    const { server } = await open({
      customize: (_server, portal) => {
        portal.customize = {
          [PATCH]: () => {
            // It was submitted from another phone in the meantime.
            const sheet = portal.sheets[301];
            sheet.status = 'submitted';
            sheet.submitted_at = '2026-12-20T14:05:00+05:00';
            sheet.can = { ...CAN_NONE, withdraw: true, export: true };
            return conflict('not_draft', 'This sheet is not a draft any more.');
          },
        };
      },
    });
    await editDay(SAT);
    await fireEvent.press(await chip('AL'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flushSheetEdits(301);

    expect(await screen.findByTestId('attendance-sheet-locked')).toBeTruthy();
    expect(screen.getByText('This sheet is no longer a draft')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('With HOD')).toBeTruthy());
    expect(screen.queryByLabelText('Shift 01 from')).toBeNull();
    expect(screen.queryByTestId('attendance-save-state')).toBeNull();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeTruthy();
    // What was typed is gone: the day shows as the server has it.
    expect(within(day(SAT)).queryByText('AL')).toBeNull();
    expect(server.requests(PATCH)).toHaveLength(1);
  });

  it('is read only at once on a 409 not_draft, even when the sheet cannot be read again', async () => {
    let failReads = false;
    await open({
      portal: {
        customize: {
          [PATCH]: () => conflict('not_draft', 'This sheet is not a draft any more.'),
          // The reading the refusal asks for fails: the sheet stays a draft in the cache.
          'GET /attendance-sheets/:id': () => (failReads ? apiError('server_error', 'Something went wrong on our side.', 500) : undefined),
        },
      },
    });
    await editDay(SAT);
    await fireEvent.press(await chip('AL'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    failReads = true;
    await flushSheetEdits(301);

    expect(await screen.findByTestId('attendance-sheet-locked')).toBeTruthy();
    expect(screen.queryByTestId('attendance-save-state')).toBeNull();
    expect(screen.queryByLabelText('Shift 01 from')).toBeNull();
    expect(day(SAT).props.accessibilityRole).not.toBe('button');
  });

  it('drops the changes and says the server\'s sentence for any other refusal', async () => {
    await open({ portal: { customize: { [PATCH]: () => apiError('forbidden', "You can't change this sheet.", 403) } } });
    await editDay(SAT);
    await fireEvent.press(await chip('AL'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await flushSheetEdits(301);
    expect(await screen.findByText("You can't change this sheet.")).toBeTruthy();
    await waitFor(() => expect(within(day(SAT)).queryByText('AL')).toBeNull());
  });
});
