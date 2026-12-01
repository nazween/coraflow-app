/**
 * HOD sign-off and HR review (acceptance 1 to 7): the action bar for each can{}, sign and use_last, send-back
 * validation, already handled, the HR query string, and the PDF cap.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';

import { ApiError } from '@/lib/api';
import { downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { conflict, forbidden, ok, type FakeRequest } from '@/testing';

import { EXPORT_XLSX_MIME } from '../../api';
import {
  NOTE_REQUIRED,
  NOTE_TOO_LONG,
  hrQueryParams,
  noteProblem,
  parseHrList,
  pdfCapSentence,
} from '../api';
import { HrListScreen } from '../screens/HrListScreen';
import { ReviewScreen } from '../screens/ReviewScreen';
import { FAKE_SIGNATURE } from '../../sheets/testing/fakePad';
import { CAPS, HR_CAPS, HOD_CAPS, SYSADMIN_CAPS, openScreen, type OpenOptions, type Opened } from '../../sheets/testing/open';
import { CAN_NONE, EMPLOYEE, NEXT_PERIOD, PERIOD, PREVIOUS_PERIOD, rawSheet } from '../../sheets/testing/portal';

// eslint-disable-next-line @typescript-eslint/no-require-imports
jest.mock('@/features/opskit', () => require('../../sheets/testing/fakePad').withFakePad());
jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));
const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;

configure({ asyncUtilTimeout: 4000 });
jest.setTimeout(20000);

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  download.mockReset();
  download.mockResolvedValue({ shared: true, fileName: 'Attendance sheets.xlsx' });
  (Haptics.notificationAsync as jest.Mock).mockClear();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const SIGN = 'POST /attendance-sheets/:id/sign';
const SEND_BACK = 'POST /attendance-sheets/:id/send-back';
const RETURN = 'POST /attendance-sheets/:id/return';
const HR = 'GET /attendance-sheets/hr';
/** A toast drawn over an open sheet is above it, and hidden from the default accessibility query. */
const HIDDEN = { includeHiddenElements: true } as const;

const ROW = {
  id: 301,
  status: 'approved',
  period: PERIOD,
  owner: EMPLOYEE,
  department: 'Test Kitchen',
  name: 'Test Employee',
  position: 'Test Cook',
  submitted_at: null,
  approved_at: '2026-11-22T10:00:00+05:00',
  return_note: false,
};

function hrPayload(query: FakeRequest['query'], extra: Record<string, unknown> = {}) {
  const period = typeof query.period === 'string' && query.period !== '' ? query.period : PERIOD.key;
  const department = typeof query.department === 'string' && query.department !== '' ? query.department : null;
  const status = typeof query.status === 'string' && query.status !== '' ? query.status : 'approved';
  const periodRow = [PREVIOUS_PERIOD, PERIOD, NEXT_PERIOD].find((item) => item.key === period) ?? PERIOD;
  return {
    filter: { period, department, status },
    periods: [PREVIOUS_PERIOD, PERIOD, NEXT_PERIOD],
    departments: ['Test Bakery', 'Test Kitchen'],
    bulk_pdf_max: 40,
    bulk_pdf_too_big: false,
    rows: [{ ...ROW, period: periodRow, department: department ?? 'Test Kitchen' }],
    ...extra,
  };
}

function openReview(can: Partial<typeof CAN_NONE>, more: Record<string, unknown> = {}, options: OpenOptions = {}): Promise<Opened> {
  const returning = can.return === true && can.sign !== true && can.send_back !== true;
  return openScreen(<ReviewScreen id={301} />, {
    caps: returning ? HR_CAPS : HOD_CAPS,
    ...options,
    portal: {
      sheets: {
        301: rawSheet({
          status: returning || can.return ? 'approved' : 'submitted',
          submitted_at: '2026-11-22T09:00:00+05:00',
          approved_at: returning || can.return ? '2026-11-22T10:00:00+05:00' : null,
          can: { ...CAN_NONE, ...can },
          ...more,
        }),
      },
    },
  });
}

function openHr(options: OpenOptions = {}, extra: Record<string, unknown> = {}): Promise<Opened> {
  return openScreen(<HrListScreen />, {
    caps: HR_CAPS,
    session: 'hrHod',
    ...options,
    customize: (server, portal) => {
      options.customize?.(server, portal);
      const previous = portal.customize?.['GET /attendance-sheets/:id'];
      portal.customize = {
        ...portal.customize,
        'GET /attendance-sheets/:id': (request) => {
          if (request.params.id !== 'hr') return previous?.(request);
          return ok(hrPayload(request.query, extra));
        },
      };
    },
  });
}

async function confirmAction() {
  await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
}

describe('parsers', () => {
  it('refuses an empty note, a note past 500 characters, and a bad HR answer', () => {
    expect(noteProblem('  ')).toBe(NOTE_REQUIRED);
    expect(noteProblem('a'.repeat(501))).toBe(NOTE_TOO_LONG);
    expect(noteProblem(' Fix Friday ')).toBeNull();
    expect(pdfCapSentence(12.9)).toBe('One PDF can hold up to 12 sheets. Pick a department, or use Excel.');
    expect(pdfCapSentence(0)).toBe('One PDF can hold up to 40 sheets. Pick a department, or use Excel.');
    expect(pdfCapSentence(40, true)).toBe('One PDF can hold up to 40 sheets. Use Excel.');
    expect(hrQueryParams({ period: '2026-11-21', department: null, status: 'approved' }, true)).toEqual({ period: '2026-11-21' });
    expect(hrQueryParams({ period: '2026-11-21', department: 'Test Bakery', status: 'submitted' }, false)).toEqual({
      period: '2026-11-21',
      department: 'Test Bakery',
    });
    expect(hrQueryParams({ period: '2026-11-21', status: 'all' }, true)).toEqual({ period: '2026-11-21', status: 'all' });
    expect(() => parseHrList(null)).toThrow();
    expect(parseHrList({ filter: {}, periods: [], departments: [''], bulk_pdf_max: 0, rows: [{ id: 'no' }] }).bulk_pdf_max).toBe(40);
  });
});

describe('action bar', () => {
  const cases: { name: string; can: Partial<typeof CAN_NONE>; primary: string | null; secondary: string | null; extra: boolean }[] = [
    { name: 'nothing', can: {}, primary: null, secondary: null, extra: false },
    { name: 'sign', can: { sign: true }, primary: 'Sign', secondary: null, extra: false },
    { name: 'send back', can: { send_back: true }, primary: 'Send back', secondary: null, extra: false },
    { name: 'return', can: { return: true }, primary: 'Return for correction', secondary: null, extra: false },
    { name: 'sign and send back', can: { sign: true, send_back: true }, primary: 'Sign', secondary: 'Send back', extra: false },
    { name: 'sign and return', can: { sign: true, return: true }, primary: 'Sign', secondary: 'Return for correction', extra: false },
    { name: 'send back and return', can: { send_back: true, return: true }, primary: 'Send back', secondary: 'Return for correction', extra: false },
    { name: 'all three', can: { sign: true, send_back: true, return: true }, primary: 'Sign', secondary: 'Send back', extra: true },
  ];

  it.each(cases)('$name', async ({ can, primary, secondary, extra }) => {
    await openReview(can);
    await screen.findByTestId('attendance-sheet-view');
    if (primary === null) {
      expect(screen.queryByTestId('attendance-review-bar')).toBeNull();
      expect(screen.getByTestId('attendance-review-readonly')).toBeTruthy();
      return;
    }
    expect(within(screen.getByTestId('attendance-review-bar-primary')).getByText(primary)).toBeTruthy();
    if (secondary) expect(within(screen.getByTestId('attendance-review-bar-secondary')).getByText(secondary)).toBeTruthy();
    else expect(screen.queryByTestId('attendance-review-bar-secondary')).toBeNull();
    if (extra) expect(screen.getByTestId('attendance-review-extra')).toBeTruthy();
    else expect(screen.queryByTestId('attendance-review-extra')).toBeNull();
  });
});

describe('sign', () => {
  function allowSign(server: Opened['server'], answer: (request: FakeRequest) => ReturnType<typeof ok>) {
    server.post('/attendance-sheets/:id/sign', answer, { idempotency: 'required' });
  }

  it('posts a drawn signature and says the sheet is with HR', async () => {
    const { server, app } = await openReview({ sign: true, send_back: true });
    allowSign(server, (request) => {
      expect(request.body).toEqual({ signature: FAKE_SIGNATURE });
      return ok({
        sheet: rawSheet({ status: 'approved', can: { ...CAN_NONE }, has_hod_signature: true, approved_at: '2026-11-22T10:00:00+05:00' }),
      });
    });
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign' }));
    expect(screen.queryByTestId('attendance-review-use-last')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Draw test signature, Your signature as HOD' }));
    await fireEvent.press(screen.getByTestId('attendance-review-sign-submit'));
    expect(await screen.findByText('Sign this sheet?')).toBeTruthy();
    expect(screen.getByText('Signing sends the sheet to HR.')).toBeTruthy();
    await confirmAction();

    await waitFor(() => expect(server.applied(SIGN)).toHaveLength(1));
    expect(server.requests(SIGN)[0].idempotencyKey).toBeTruthy();
    expect(server.requests(SIGN)[0].bearer).toBe(app.token);
    expect(await screen.findByText('Signed. The sheet is now with HR.')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
  });

  it('posts use_last when the person already has a signature', async () => {
    const { server } = await openReview({ sign: true }, { has_last_hod_signature: true });
    allowSign(server, (request) => {
      expect(request.body).toEqual({ use_last: true });
      return ok({ sheet: rawSheet({ status: 'approved', can: { ...CAN_NONE }, has_hod_signature: true }) });
    });
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign' }));
    await fireEvent.press(screen.getByTestId('attendance-review-use-last'));
    expect(await screen.findByText('Your last signature is used, and the sheet goes to HR.')).toBeTruthy();
    await confirmAction();
    await waitFor(() => expect(server.applied(SIGN)).toHaveLength(1));
    expect(await screen.findByText('Signed. The sheet is now with HR.')).toBeTruthy();
  });

  it('does not ask to sign an empty pad, and does nothing while offline', async () => {
    const { server, app } = await openReview({ sign: true });
    allowSign(server, () => ok({ sheet: rawSheet({ status: 'approved', can: { ...CAN_NONE } }) }));
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign' }));
    await fireEvent.press(screen.getByTestId('attendance-review-sign-submit'));
    expect(await screen.findByText('Please draw your signature')).toBeTruthy();
    expect(screen.queryByText('Sign this sheet?')).toBeNull();
    expect(server.requests(SIGN)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Draw test signature, Your signature as HOD' }));
    await app.setOnline(false);
    await fireEvent.press(screen.getByTestId('attendance-review-sign-submit'));
    expect(await screen.findByText('Needs a connection', HIDDEN)).toBeTruthy();
    expect(screen.queryByText('Sign this sheet?')).toBeNull();
    expect(server.requests(SIGN)).toHaveLength(0);
  });

  it('says someone already handled it and reads the sheet again', async () => {
    const { server } = await openReview({ sign: true });
    allowSign(server, () => conflict('already_handled', 'This sheet was already handled'));
    await screen.findByTestId('attendance-sheet-view');
    const before = server.requests('GET /attendance-sheets/:id').length;
    await fireEvent.press(screen.getByRole('button', { name: 'Sign' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Draw test signature, Your signature as HOD' }));
    await fireEvent.press(screen.getByTestId('attendance-review-sign-submit'));
    await confirmAction();
    expect(await screen.findByText('Someone already handled this sheet', HIDDEN)).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /attendance-sheets/:id').length).toBeGreaterThan(before));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('error');
    // The sign sheet closes, so no Sign or "Use my last signature" stays live over a sheet that is already handled.
    await waitFor(() => expect(screen.queryByTestId('attendance-review-sign', HIDDEN)).toBeNull());
  });

  it('says you have no access when the server refuses the write', async () => {
    const { server } = await openReview({ sign: true });
    allowSign(server, () => forbidden());
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Draw test signature, Your signature as HOD' }));
    await fireEvent.press(screen.getByTestId('attendance-review-sign-submit'));
    await confirmAction();
    expect(await screen.findByText("You don't have access", HIDDEN)).toBeTruthy();
    expect(screen.queryByText("You don't have access to this.", HIDDEN)).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('attendance-review-sign', HIDDEN)).toBeNull());
  });

  it('keeps the same idempotency key when a sign is tried again after a lost answer', async () => {
    const { server } = await openReview({ sign: true });
    allowSign(server, () => ok({ sheet: rawSheet({ status: 'approved', can: { ...CAN_NONE }, has_hod_signature: true }) }));
    server.dropResponse({ match: SIGN, times: 1 });
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Draw test signature, Your signature as HOD' }));
    await fireEvent.press(screen.getByTestId('attendance-review-sign-submit'));
    await confirmAction();
    await waitFor(() => expect(server.requests(SIGN)).toHaveLength(1));
    // The answer was lost: the sign sheet stays open for another try.
    expect(await screen.findByTestId('attendance-review-sign-submit')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('attendance-review-sign-submit'));
    await confirmAction();
    await waitFor(() => expect(server.requests(SIGN)).toHaveLength(2));
    const [first, second] = server.requests(SIGN);
    expect(first.idempotencyKey).toBeTruthy();
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(await screen.findByText('Signed. The sheet is now with HR.')).toBeTruthy();
  });
});

describe('send back and return', () => {
  it('requires a note and then sends the trimmed note', async () => {
    const { server, app } = await openReview({ send_back: true });
    server.post(
      '/attendance-sheets/:id/send-back',
      (request) => {
        expect(request.body).toEqual({ note: 'Fix Friday' });
        return ok({ sheet: { id: 301, status: 'draft', period: PERIOD, return_note: true, name: 'Test Employee' } });
      },
      { idempotency: 'required' },
    );
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Send back' }));
    await fireEvent.press(screen.getByTestId('attendance-review-note-submit'));
    expect(await screen.findByText(NOTE_REQUIRED)).toBeTruthy();
    expect(screen.queryByText('Send this sheet back?')).toBeNull();
    expect(server.requests(SEND_BACK)).toHaveLength(0);

    await fireEvent.changeText(screen.getByLabelText('Note for the staff member'), '  Fix Friday  ');
    await fireEvent.press(screen.getByTestId('attendance-review-note-submit'));
    expect(await screen.findByText('Send this sheet back?')).toBeTruthy();
    await confirmAction();
    await waitFor(() => expect(server.applied(SEND_BACK)).toHaveLength(1));
    expect(server.requests(SEND_BACK)[0].idempotencyKey).toBeTruthy();
    // Said in a toast, which the app-wide host keeps on screen after this screen has gone.
    expect(within(await screen.findByTestId('toast', HIDDEN)).getByText('Sent back. The sheet is a draft again.', HIDDEN)).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('warning');
    await waitFor(() => {
      const backed = (app.router?.back.mock.calls.length ?? 0) > 0;
      const replaced = app.router?.replace.mock.calls.some((call) => call[0] === '/m/attendance') ?? false;
      expect(backed || replaced).toBe(true);
    });
  });

  it('returns for correction and leaves for the HR list when there is no history', async () => {
    const { server, app } = await openReview({ return: true });
    server.post('/attendance-sheets/:id/return', () => ok({ sheet: { id: 301, status: 'draft', period: PERIOD, return_note: true } }), {
      idempotency: 'required',
    });
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Return for correction' }));
    await fireEvent.changeText(screen.getByLabelText('Note for the staff member'), 'Hours on the 22nd');
    await fireEvent.press(screen.getByTestId('attendance-review-note-submit'));
    expect(await screen.findByText('Return this sheet?')).toBeTruthy();
    await confirmAction();
    await waitFor(() => expect(server.applied(RETURN)).toHaveLength(1));
    expect(server.requests(RETURN)[0].body).toEqual({ note: 'Hours on the 22nd' });
    expect(within(await screen.findByTestId('toast', HIDDEN)).getByText('Returned for correction.', HIDDEN)).toBeTruthy();
    await waitFor(() => {
      const backed = (app.router?.back.mock.calls.length ?? 0) > 0;
      const replaced = app.router?.replace.mock.calls.some((call) => call[0] === '/m/attendance/hr') ?? false;
      expect(backed || replaced).toBe(true);
    });
  });
});

describe('send back problems', () => {
  it('refuses a note past 500 characters before it asks', async () => {
    const { server } = await openReview({ send_back: true });
    await screen.findByTestId('attendance-sheet-view');
    await fireEvent.press(screen.getByRole('button', { name: 'Send back' }));
    await fireEvent.changeText(screen.getByLabelText('Note for the staff member'), 'a'.repeat(501));
    await fireEvent.press(screen.getByTestId('attendance-review-note-submit'));
    expect(await screen.findByText(NOTE_TOO_LONG)).toBeTruthy();
    expect(screen.queryByText('Send this sheet back?')).toBeNull();
    expect(server.requests(SEND_BACK)).toHaveLength(0);
  });

  it('closes the note sheet and reads the sheet again when someone already handled it', async () => {
    const { server } = await openReview({ send_back: true });
    server.post('/attendance-sheets/:id/send-back', () => conflict('already_handled', 'This sheet was already handled'), {
      idempotency: 'required',
    });
    await screen.findByTestId('attendance-sheet-view');
    const before = server.requests('GET /attendance-sheets/:id').length;
    await fireEvent.press(screen.getByRole('button', { name: 'Send back' }));
    await fireEvent.changeText(screen.getByLabelText('Note for the staff member'), 'Fix Friday');
    await fireEvent.press(screen.getByTestId('attendance-review-note-submit'));
    await confirmAction();
    expect(await screen.findByText('Someone already handled this sheet', HIDDEN)).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /attendance-sheets/:id').length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByTestId('attendance-review-note', HIDDEN)).toBeNull());
  });
});

describe('who can open it', () => {
  it('shows the sheet with nothing to do when the server allows neither sign nor return', async () => {
    await openReview({});
    expect(await screen.findByText('You can read this sheet. There is nothing for you to sign or return.')).toBeTruthy();
    expect(screen.getByText('Test Employee')).toBeTruthy();
    expect(screen.queryByTestId('attendance-review-bar')).toBeNull();
  });

  it('shows no access when the server refuses the sheet', async () => {
    await openReview({}, {}, { customize: (_server, portal) => {
      portal.customize = { 'GET /attendance-sheets/:id': () => forbidden() };
    } });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('attendance-sheet-view')).toBeNull();
  });

  it('says the sheet is missing when the route id is not a number', async () => {
    await openScreen(<ReviewScreen id={null} />, { caps: HOD_CAPS });
    expect(await screen.findByText("We couldn't find that sheet")).toBeTruthy();
  });
});

describe('HR list', () => {
  it('needs attendance.hr and does not ask until the person has it', async () => {
    const { server } = await openScreen(<HrListScreen />, { caps: CAPS });
    expect(await screen.findByText("You don't have access")).toBeTruthy();
    expect(server.requests(HR)).toHaveLength(0);
  });

  it('turns period, department and, for sysadmin, status into the query string', async () => {
    const { server } = await openHr({ caps: SYSADMIN_CAPS, session: 'sysadmin' });
    await screen.findByTestId('attendance-hr-row-301');
    expect(screen.getAllByText('All sheets').length).toBeGreaterThan(0);
    expect(server.requests(HR).some((request) => Object.keys(request.query).length === 0)).toBe(true);

    await fireEvent.press(screen.getByTestId('attendance-hr-period-picker'));
    await fireEvent.press(await screen.findByRole('radio', { name: NEXT_PERIOD.label }));
    await waitFor(() => {
      expect(server.requests(HR).some((request) => request.query.period === NEXT_PERIOD.key && request.query.department === undefined)).toBe(true);
    });
    await waitFor(() => expect(screen.queryByTestId('attendance-hr-periods', HIDDEN)).toBeNull());
    await waitFor(() => expect(screen.getByTestId('attendance-hr-period-picker')).toHaveTextContent(NEXT_PERIOD.label, { exact: false }));
    await fireEvent.press(screen.getByTestId('attendance-hr-department-picker'));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Test Bakery' }));
    await waitFor(() => {
      expect(
        server.requests(HR).some((request) => request.query.period === NEXT_PERIOD.key && request.query.department === 'Test Bakery' && request.query.status === undefined),
      ).toBe(true);
    });
    await waitFor(() => expect(screen.queryByTestId('attendance-hr-departments', HIDDEN)).toBeNull());
    await fireEvent.press(await screen.findByRole('radio', { name: 'Submitted' }));
    await waitFor(() => {
      expect(
        server.requests(HR).some(
          (request) => request.query.period === NEXT_PERIOD.key && request.query.department === 'Test Bakery' && request.query.status === 'submitted',
        ),
      ).toBe(true);
    });
  });

  it('hides the status filter from someone who is not sysadmin', async () => {
    await openHr();
    await screen.findByTestId('attendance-hr-row-301');
    expect(screen.getAllByText('Approved sheets').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('attendance-hr-status')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Submitted' })).toBeNull();
  });

  it('opens a row on the review route', async () => {
    const { app } = await openHr();
    await fireEvent.press(await screen.findByTestId('attendance-hr-row-301'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/attendance/review/301');
  });

  it('exports with the current filter and shows the server\'s sentence for a refused export', async () => {
    const { server } = await openHr();
    await screen.findByTestId('attendance-hr-row-301');
    await fireEvent.press(screen.getByTestId('attendance-hr-excel-button'));
    await waitFor(() => expect(download).toHaveBeenCalled());
    const sent = download.mock.calls[0][0];
    expect(sent.url).toContain('/attendance-sheets/hr/export?');
    expect(sent.url).toContain('format=xlsx');
    expect(sent.url).toContain(`period=${encodeURIComponent(PERIOD.key)}`);
    expect(sent.url).not.toContain('department=');
    expect(sent.fileName).toBe(`Attendance sheets ${PERIOD.key}.xlsx`);
    expect(sent.mime).toBe(EXPORT_XLSX_MIME);
    expect(server.requests(HR).length).toBeGreaterThan(0);

    download.mockRejectedValueOnce(
      new ApiError({ status: 422, code: 'validation_failed', message: 'No approved sheets for this filter.' }),
    );
    await fireEvent.press(screen.getByTestId('attendance-hr-excel-button'));
    expect(await screen.findByText('No approved sheets for this filter.', HIDDEN)).toBeTruthy();
  });

  it('turns the exports off while the list for a new filter is loading', async () => {
    const { server } = await openHr();
    await screen.findByTestId('attendance-hr-row-301');
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The HR list is answered by the sheet route (its id is "hr"): this replaces it with one that holds the new period.
    server.get('/attendance-sheets/:id', async (request) => {
      if (request.query.period === NEXT_PERIOD.key) await gate;
      return ok(hrPayload(request.query));
    });
    await fireEvent.press(screen.getByTestId('attendance-hr-period-picker'));
    await fireEvent.press(await screen.findByRole('radio', { name: NEXT_PERIOD.label }));
    await waitFor(() => expect(server.requests(HR).some((request) => request.query.period === NEXT_PERIOD.key)).toBe(true));

    expect(screen.getByTestId('attendance-hr-excel-button').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('attendance-hr-pdf-button').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('attendance-hr-count').props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByText('Loading the sheets for this filter.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('attendance-hr-excel-button'));
    expect(download).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(screen.getByTestId('attendance-hr-excel-button').props.accessibilityState?.disabled).not.toBe(true));
    await fireEvent.press(screen.getByTestId('attendance-hr-excel-button'));
    await waitFor(() => expect(download).toHaveBeenCalled());
    expect(download.mock.calls[0][0].url).toContain(`period=${encodeURIComponent(NEXT_PERIOD.key)}`);
  });

  it('disables PDF and says how many sheets one PDF can hold', async () => {
    await openHr({}, { bulk_pdf_too_big: true, bulk_pdf_max: 12 });
    await screen.findByTestId('attendance-hr-row-301');
    expect(screen.getByText('One PDF can hold up to 12 sheets. Pick a department, or use Excel.')).toBeTruthy();
    expect(screen.getByTestId('attendance-hr-pdf-button').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('attendance-hr-excel-button').props.accessibilityState?.disabled).not.toBe(true);
  });

  it('has nothing to export when the filter matches no sheets', async () => {
    await openHr({}, { rows: [] });
    expect(await screen.findByText('No approved sheets for this filter')).toBeTruthy();
    expect(screen.queryByTestId('attendance-hr-excel')).toBeNull();
    expect(screen.queryByTestId('attendance-hr-pdf')).toBeNull();
  });
});
