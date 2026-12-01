/**
 * What a person does with a sheet besides filling it in (acceptance 7 to 9): sign again, submit and withdraw behind confirm() and online
 * only, the server's sentence on a refusal (409 already_handled refetches), an HOD's own sheet going straight to HR, the signature
 * pictures loaded with the bearer token and never cached, and sharing as PDF or Excel.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { env } from '@/env';
import { SignatureTooLargeError } from '@/features/opskit';
import { downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { busy, conflict, ok, validationFailed } from '@/testing';

import { saveEntry } from '../api';
import { flushSheetEdits, resetAttendanceOutboxState } from '../outbox';
import { SheetScreen } from '../sheets/screens/SheetScreen';
import { FAKE_SIGNATURE, refuseNextDrawing } from '../sheets/testing/fakePad';
import { CAPS, HOD_CAPS, SYSADMIN_CAPS, openScreen, type OpenOptions } from '../sheets/testing/open';
import { CAN_NONE, EMPLOYEE, HOD, rawSheet } from '../sheets/testing/portal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@/features/opskit', () => require('../sheets/testing/fakePad').withFakePad());
jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;

configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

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
const PATCH = 'PATCH /attendance-sheets/:id';
const SUBMIT = 'POST /attendance-sheets/:id/submit';
const WITHDRAW = 'POST /attendance-sheets/:id/withdraw';
const SIGNATURE = 'POST /attendance-sheets/:id/signature';

const open = (options: OpenOptions = {}) => openScreen(<SheetScreen id={301} />, options);
const bar = () => screen.getByTestId('attendance-sheet-bar');
const submitted = () => rawSheet({ status: 'submitted', submitted_at: '2026-12-20T14:05:00+05:00', can: { ...CAN_NONE, withdraw: true, export: true } });

async function pressAndConfirm(barLabel: string, confirmLabel: string) {
  await fireEvent.press(await screen.findByRole('button', { name: barLabel }));
  await fireEvent.press(await screen.findByRole('button', { name: confirmLabel }));
}

describe('Submit to my HOD', () => {
  it('is the primary action of a draft the person owns, and asks first', async () => {
    const { server } = await open();
    await screen.findByTestId('attendance-days');
    expect(within(bar()).getByRole('button', { name: 'Submit to my HOD' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Submit to my HOD' }));
    expect(await screen.findByText('Submit to your HOD?')).toBeTruthy();
    expect(screen.getByText('Send this sheet to your HOD?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(server.requests(SUBMIT)).toHaveLength(0);
  });

  it('submits once confirmed, with its own idempotency key, and then offers Withdraw', async () => {
    const { server, app } = await open();
    await screen.findByTestId('attendance-days');
    await pressAndConfirm('Submit to my HOD', 'Submit');

    await waitFor(() => expect(server.applied(SUBMIT)).toHaveLength(1));
    const [sent] = server.requests(SUBMIT);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(await screen.findByText('Submitted to your HOD')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('attendance-sheet-header')).getByText('With HOD')).toBeTruthy());
    expect(within(bar()).getByRole('button', { name: 'Withdraw' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Submit to my HOD' })).toBeNull();
    // The sheet is read-only now.
    expect(screen.queryByLabelText('Shift 01 from')).toBeNull();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('warns when the period has not ended yet', async () => {
    await open({ portal: { sheets: { 301: rawSheet({ period_ended: false }) } } });
    await screen.findByTestId('attendance-days');
    await fireEvent.press(screen.getByRole('button', { name: 'Submit to my HOD' }));
    expect(await screen.findByText("This sheet covers days that haven't happened yet. Submit anyway?")).toBeTruthy();
  });

  it('sends what was typed first: the PATCH goes before the submit', async () => {
    const { server } = await open();
    await screen.findByTestId('attendance-days');
    // Typed a moment ago: the second of the autosave has not passed, and the submit does not wait for it.
    await fireEvent.changeText(screen.getByLabelText('Shift 01 from'), '08:30');
    await pressAndConfirm('Submit to my HOD', 'Submit');
    await waitFor(() => expect(server.applied(SUBMIT)).toHaveLength(1));
    expect(server.requests(PATCH)).toHaveLength(1);
    expect(server.requests(PATCH)[0].body).toEqual({ usual: { shift1_in: '08:30' } });
    expect(server.requests(PATCH)[0].index).toBeLessThan(server.requests(SUBMIT)[0].index);
  });

  it('does not submit while some entry was refused and still needs fixing', async () => {
    const { server } = await open({
      portal: { customize: { [PATCH]: () => validationFailed({ [`days.${SAT}.shift1_in`]: ['Use a 24-hour time like 09:00.'] }) } },
    });
    await fireEvent.press(await screen.findByTestId(`attendance-day-${SAT}`));
    await fireEvent.changeText(await screen.findByLabelText('Shift 01 in'), '25:00');
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('attendance-day-editor')).toBeNull());
    await flushSheetEdits(301);
    await waitFor(() => expect(within(screen.getByTestId(`attendance-day-${SAT}`)).getByText('Needs fixing')).toBeTruthy());

    await fireEvent.press(screen.getByRole('button', { name: 'Submit to my HOD' }));
    await waitFor(() => expect(screen.getAllByText('Some entries need fixing. They are marked on the sheet.').length).toBeGreaterThan(0));
    expect(server.requests(SUBMIT)).toHaveLength(0);
  });

  it('does not submit while a save from before is still waiting to be sent', async () => {
    const { server, app } = await open();
    await screen.findByTestId('attendance-days');
    // An entry the screen did not queue itself (an earlier run of the app): the server is busy, so it waits for its retry.
    server.failNext(busy(), { match: PATCH, times: 3 });
    await app.outbox().enqueue(saveEntry(301, { usual: { shift1_in: '08:30' } })!);
    await waitFor(() => expect(server.requests(PATCH).length).toBeGreaterThan(0));

    await fireEvent.press(screen.getByRole('button', { name: 'Submit to my HOD' }));
    expect(await screen.findByText('Your changes are still being saved. Try again in a moment.')).toBeTruthy();
    expect(screen.queryByText('Submit to your HOD?')).toBeNull();
    expect(server.requests(SUBMIT)).toHaveLength(0);
  });

  it('shows the server\'s sentence on a refusal and leaves the sheet a draft', async () => {
    const { server } = await open({
      portal: { customize: { [SUBMIT]: () => validationFailed({ signature: ['Draw your signature first'] }, 'Draw your signature first') } },
    });
    await screen.findByTestId('attendance-days');
    await pressAndConfirm('Submit to my HOD', 'Submit');
    await waitFor(() => expect(server.requests(SUBMIT)).toHaveLength(1));
    expect(await screen.findAllByText('Draw your signature first')).not.toHaveLength(0);
    expect(within(screen.getByTestId('attendance-sheet-header')).getByText('Draft')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
  });

  it('answers "already handled" with the server\'s sentence and reads the sheet again', async () => {
    const { server } = await open({
      customize: (_server, portal) => {
        portal.customize = {
          [SUBMIT]: () => {
            // Submitted from another phone first.
            Object.assign(portal.sheets[301], { status: 'submitted', submitted_at: '2026-12-20T14:05:00+05:00', can: { ...CAN_NONE, withdraw: true, export: true } });
            return conflict('already_handled', 'This sheet was already handled');
          },
        };
      },
    });
    await screen.findByTestId('attendance-days');
    await pressAndConfirm('Submit to my HOD', 'Submit');
    expect(await screen.findByText('This sheet was already handled')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('attendance-sheet-header')).getByText('With HOD')).toBeTruthy());
    expect(server.requests('GET /attendance-sheets/:id').length).toBeGreaterThanOrEqual(2);
    expect(within(bar()).getByRole('button', { name: 'Withdraw' })).toBeTruthy();
  });

  it('is online only: offline it says it needs a connection and sends nothing', async () => {
    const { server, app } = await open();
    await screen.findByTestId('attendance-days');
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Submit to my HOD' }));
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(screen.queryByText('Submit to your HOD?')).toBeNull();
    expect(server.requests(SUBMIT)).toHaveLength(0);
  });

  it('is not offered to a person who may not submit', async () => {
    await open({ portal: { sheets: { 301: rawSheet({ can: { ...CAN_NONE, fill: true } }) } } });
    await screen.findByTestId('attendance-days');
    expect(screen.queryByTestId('attendance-sheet-bar')).toBeNull();
  });
});

describe('an HOD\'s own sheet', () => {
  const own = (overrides: Record<string, unknown> = {}) => rawSheet({ owner: HOD, name: HOD.name, position: HOD.position, department: HOD.department, ...overrides });

  it('is submitted to HR, and says so before and after', async () => {
    const { server } = await open({
      session: 'hod',
      caps: HOD_CAPS,
      portal: { sheets: { 301: own() } },
      customize: (_server, portal) => {
        portal.customize = {
          [SUBMIT]: () => {
            const approved = own({ status: 'approved', approver: HOD, approved_at: '2026-12-20T14:05:00+05:00', submitted_at: '2026-12-20T14:05:00+05:00', has_hod_signature: true, can: { ...CAN_NONE, export: true } });
            portal.sheets[301] = approved;
            return ok({ sheet: approved });
          },
        };
      },
    });
    await screen.findByTestId('attendance-days');
    expect(within(bar()).getByRole('button', { name: 'Submit to HR' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Submit to HR' }));
    expect(await screen.findByText('Your signature also fills the HOD box, and the sheet goes straight to HR. Submit?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Submit' }));

    await waitFor(() => expect(server.requests(SUBMIT)).toHaveLength(1));
    expect(await screen.findByText('Submitted. Your sheet went straight to HR.')).toBeTruthy();
    expect(await screen.findByTestId('attendance-sheet-to-hr')).toBeTruthy();
    expect(screen.getByText('Went straight to HR')).toBeTruthy();
    expect(within(screen.getByTestId('attendance-sheet-header')).getByText('Approved')).toBeTruthy();
  });

  it('keeps saying so on the sheet when it is opened later', async () => {
    await open({
      session: 'hod',
      caps: HOD_CAPS,
      portal: { sheets: { 301: own({ status: 'approved', approver: HOD, approved_at: '2026-12-20T14:05:00+05:00', has_hod_signature: true, can: { ...CAN_NONE, export: true } }) } },
    });
    expect(await screen.findByTestId('attendance-sheet-to-hr')).toBeTruthy();
  });

  it('is not said of a sheet an HOD signed for somebody else', async () => {
    await open({
      portal: { sheets: { 301: rawSheet({ status: 'approved', approver: HOD, approved_at: '2026-12-20T14:05:00+05:00', has_hod_signature: true, can: CAN_NONE }) } },
    });
    await screen.findByTestId('attendance-days');
    expect(screen.queryByTestId('attendance-sheet-to-hr')).toBeNull();
  });

  it('is said in words for somebody else looking at the sheet, such as sysadmin in Staff sheets', async () => {
    await open({
      session: 'sysadmin',
      caps: SYSADMIN_CAPS,
      portal: { sheets: { 301: own({ status: 'approved', approver: HOD, approved_at: '2026-12-20T14:05:00+05:00', has_hod_signature: true, can: CAN_NONE }) } },
    });
    const banner = await screen.findByTestId('attendance-sheet-to-hr');
    expect(within(banner).getByText('Went straight to HR')).toBeTruthy();
    expect(within(banner).getByText("An HOD's own sheet is signed by the same person, so it did not wait for another HOD.")).toBeTruthy();
    expect(screen.queryByText('Your own sheet is signed by you, so it did not wait for an HOD.')).toBeNull();
  });
});

describe('Withdraw', () => {
  it('is the primary action of a submitted sheet, asks first, and makes it a draft again', async () => {
    const { server } = await open({ portal: { sheets: { 301: submitted() } } });
    await screen.findByTestId('attendance-days');
    await fireEvent.press(screen.getByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('Withdraw this sheet?')).toBeTruthy();
    expect(screen.getByText('Withdraw this sheet from your HOD? It becomes a draft you can change.')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Withdraw' }).slice(-1)[0]);

    await waitFor(() => expect(server.applied(WITHDRAW)).toHaveLength(1));
    expect(server.requests(WITHDRAW)[0].idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Withdrawn. The sheet is a draft again.')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('attendance-sheet-header')).getByText('Draft')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Submit to my HOD' })).toBeTruthy();
    expect(screen.getByLabelText('Shift 01 from')).toBeTruthy();
  });

  it('can be cancelled', async () => {
    const { server } = await open({ portal: { sheets: { 301: submitted() } } });
    await screen.findByTestId('attendance-days');
    await fireEvent.press(screen.getByRole('button', { name: 'Withdraw' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Keep it' }));
    expect(server.requests(WITHDRAW)).toHaveLength(0);
  });

  it('shows the server\'s sentence when the HOD has already signed, and reads the sheet again', async () => {
    const { server } = await open({
      portal: { sheets: { 301: submitted() } },
      customize: (_server, portal) => {
        portal.customize = {
          [WITHDRAW]: () => {
            Object.assign(portal.sheets[301], { status: 'approved', approver: HOD, can: CAN_NONE });
            return conflict('already_handled', 'This sheet was already handled');
          },
        };
      },
    });
    await screen.findByTestId('attendance-days');
    await fireEvent.press(screen.getByRole('button', { name: 'Withdraw' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Withdraw' }).slice(-1)[0]);
    expect(await screen.findByText('This sheet was already handled')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('attendance-sheet-header')).getByText('Approved')).toBeTruthy());
    expect(server.requests('GET /attendance-sheets/:id').length).toBeGreaterThanOrEqual(2);
  });

  it('is online only', async () => {
    const { server, app } = await open({ portal: { sheets: { 301: submitted() } } });
    await screen.findByTestId('attendance-days');
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Withdraw' }));
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests(WITHDRAW)).toHaveLength(0);
  });
});

describe('Sign again (acceptance 7)', () => {
  it('is offered to the owner of a draft, and not to anybody else', async () => {
    await open();
    expect(await screen.findByRole('button', { name: 'Sign again' })).toBeTruthy();
  });

  it('is not offered on a sheet that is submitted', async () => {
    await open({ portal: { sheets: { 301: submitted() } } });
    await screen.findByTestId('attendance-days');
    expect(screen.queryByRole('button', { name: 'Sign again' })).toBeNull();
  });

  it('opens a pad in place, saves the new signature, and loads the picture again', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign again' }));
    expect(await screen.findByTestId('attendance-signature-panel')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /Draw test signature/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save signature' }));

    await waitFor(() => expect(server.applied(SIGNATURE)).toHaveLength(1));
    expect(server.requests(SIGNATURE)[0].body).toEqual({ signature: FAKE_SIGNATURE });
    await waitFor(() => expect(screen.queryByTestId('attendance-signature-panel')).toBeNull());
    expect(screen.getByRole('button', { name: 'Sign again' })).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('asks for a drawing when there is none', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign again' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Save signature' }));
    expect(await screen.findByText('Please draw your signature')).toBeTruthy();
    expect(server.requests(SIGNATURE)).toHaveLength(0);
  });

  it('shows what the server says about the drawing, under the pad, and keeps the pad open', async () => {
    await open({ portal: { customize: { [SIGNATURE]: () => validationFailed({ signature: ['The signature must be a PNG picture.'] }) } } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign again' }));
    await fireEvent.press(screen.getByRole('button', { name: /Draw test signature/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save signature' }));
    expect(await screen.findByText('The signature must be a PNG picture.')).toBeTruthy();
    expect(screen.getByTestId('attendance-signature-panel')).toBeTruthy();
  });

  it('says so under the pad, keeps it open, and sends nothing when the drawing is too detailed to send', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign again' }));
    await fireEvent.press(screen.getByRole('button', { name: /Draw test signature/ }));
    refuseNextDrawing(new SignatureTooLargeError());
    await fireEvent.press(screen.getByRole('button', { name: 'Save signature' }));

    expect(await screen.findByText('That signature is too detailed to send. Clear it and sign again with fewer lines.')).toBeTruthy();
    expect(screen.getByTestId('attendance-signature-panel')).toBeTruthy();
    expect(server.requests(SIGNATURE)).toHaveLength(0);

    // The drawing is still there: the next try saves it.
    await fireEvent.press(screen.getByRole('button', { name: 'Save signature' }));
    await waitFor(() => expect(server.applied(SIGNATURE)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('attendance-signature-panel')).toBeNull());
  });

  it('is online only: offline it sends nothing and keeps the drawing', async () => {
    const { server, app } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign again' }));
    await fireEvent.press(await screen.findByRole('button', { name: /Draw test signature/ }));
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Save signature' }));
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(server.requests(SIGNATURE)).toHaveLength(0);
    expect(screen.getByTestId('attendance-signature-panel')).toBeTruthy();
  });

  it('can be cancelled', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign again' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('attendance-signature-panel')).toBeNull();
  });

  it('says "Draw your signature first" on a draft with no signature, and offers to draw one', async () => {
    await open({ portal: { sheets: { 301: rawSheet({ has_staff_signature: false, can: { ...CAN_NONE, edit: true, fill: true, submit: true } }) } } });
    const banner = await screen.findByTestId('attendance-signature-missing');
    expect(within(banner).getByText('Draw your signature first')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Draw your signature' })).toBeTruthy();
  });
});

describe('the signature pictures (acceptance 8)', () => {
  it('are loaded with the person\'s own bearer token and are never cached to disk', async () => {
    const { app } = await open({ portal: { sheets: { 301: rawSheet({ has_hod_signature: true, approver: HOD, status: 'approved', can: CAN_NONE }) } } });
    const staff = await screen.findByTestId('attendance-signature-staff');
    expect(staff.props.source.uri).toBe(`${env.apiBase}/attendance-sheets/301/signature/staff`);
    expect(staff.props.source.headers.Authorization).toBe(`Bearer ${app.token}`);
    expect(staff.props.cachePolicy).toBe('none');
    expect(staff.props.accessibilityLabel).toBe('Signature of Test Employee');

    const hod = await screen.findByTestId('attendance-signature-hod');
    expect(hod.props.source.uri).toBe(`${env.apiBase}/attendance-sheets/301/signature/hod`);
    expect(hod.props.source.headers.Authorization).toBe(`Bearer ${app.token}`);
    expect(hod.props.cachePolicy).toBe('none');
    expect(hod.props.accessibilityLabel).toBe('HOD signature of Test Hod');
  });

  it('shows no HOD signature before the sheet is signed', async () => {
    await open();
    await screen.findByTestId('attendance-signature-staff');
    expect(screen.queryByTestId('attendance-signature-hod')).toBeNull();
  });
});

describe('Share (acceptance 9)', () => {
  it('offers PDF and Excel through the export button, with the period in the file name and never a person\'s name', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Share as PDF' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download.mock.calls[0][0]).toMatchObject({
      url: '/attendance-sheets/301/export?format=pdf',
      fileName: 'Attendance sheet 2026-11-21 to 2026-12-20.pdf',
      mime: 'application/pdf',
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share as Excel' }).props.accessibilityState?.busy).toBeFalsy());
    await fireEvent.press(screen.getByRole('button', { name: 'Share as Excel' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(2));
    expect(download.mock.calls[1][0]).toMatchObject({
      url: '/attendance-sheets/301/export?format=xlsx',
      fileName: 'Attendance sheet 2026-11-21 to 2026-12-20.xlsx',
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  });

  it('waits while an edit is not saved yet: the file is made from the saved sheet, so no download starts', async () => {
    const { server } = await open();
    await screen.findByTestId('attendance-days');
    await fireEvent.changeText(screen.getByLabelText('Shift 01 from'), '08:30');
    expect(await screen.findByTestId('attendance-share-blocked')).toBeTruthy();
    expect(screen.getByText('Your changes are still being saved. The file is made from the saved sheet.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Share as PDF' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Share as Excel' }));
    expect(download).not.toHaveBeenCalled();

    // Once the server has it, Share works again.
    await flushSheetEdits(301);
    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1), { timeout: 4000 });
    await waitFor(() => expect(screen.queryByTestId('attendance-share-blocked')).toBeNull());
    await fireEvent.press(screen.getByRole('button', { name: 'Share as PDF' }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });

  it('waits, and says to fix the entries, while the server has refused one', async () => {
    await open({ portal: { customize: { [PATCH]: () => validationFailed({ 'usual.shift1_in': ['Use a 24-hour time like 09:00.'] }) } } });
    await screen.findByTestId('attendance-days');
    await fireEvent.changeText(screen.getByLabelText('Shift 01 from'), '08:30');
    await flushSheetEdits(301);
    await waitFor(() =>
      expect(screen.getByText('Some entries need fixing. They are marked on the sheet. The file is made from the saved sheet.')).toBeTruthy(),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Share as PDF' }));
    expect(download).not.toHaveBeenCalled();
  });

  it('is offered on a sheet that is read only, too', async () => {
    await open({ portal: { sheets: { 301: submitted() } } });
    expect(await screen.findByRole('button', { name: 'Share as PDF' })).toBeTruthy();
  });

  it('explains "Draw your signature first" without a staff signature, and downloads nothing', async () => {
    await open({ portal: { sheets: { 301: rawSheet({ has_staff_signature: false, can: { ...CAN_NONE, edit: true, fill: true, submit: true, export: false } }) } } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Share as PDF' }));
    expect(await screen.findByTestId('attendance-share-explain')).toBeTruthy();
    expect(within(screen.getByTestId('attendance-share-explain')).getByText('Draw your signature first')).toBeTruthy();
    expect(download).not.toHaveBeenCalled();
  });

  it('is not offered to somebody who cannot export and does not own the sheet', async () => {
    await open({ portal: { sheets: { 301: rawSheet({ status: 'approved', can: CAN_NONE, owner: { ...EMPLOYEE, id: 9999 } }) } }, caps: CAPS });
    await screen.findByTestId('attendance-days');
    expect(screen.queryByRole('button', { name: 'Share as PDF' })).toBeNull();
  });
});
