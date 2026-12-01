import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { getAccessToken } from '@/lib/api';
import { FileError, downloadAndShare } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { gatePassKeys, gatePassListKey } from '../keys';
import manifest from '../module';
import { resetGatePassOutboxState } from '../outbox';
import { DetailScreen } from '../screens/DetailScreen';
import { APPROVER_CAPS, NOT_YOUR_STEP, REQUESTER_CAPS, installGatePassRoutes, pass, pending, wireRow, type GatePassPortal } from '../testing/fixtures';

jest.mock('@/lib/files', () => ({ ...jest.requireActual('@/lib/files'), downloadAndShare: jest.fn() }));

const download = downloadAndShare as jest.MockedFunction<typeof downloadAndShare>;
const manifests = [manifest];
/** The outbox waits five seconds for the Undo window before it sends an approval or a rejection. */
const SENT = { timeout: 12000 };

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetGatePassOutboxState();
});

type App = Awaited<ReturnType<typeof renderWithApp>>;

async function open(server: FakeServer, id: string, caps: string[] = APPROVER_CAPS) {
  return renderWithApp(<DetailScreen id={id} />, { session: 'hod', caps, server, manifests });
}

/** Puts the To approve list in the cache, as it would be after the person looked at the tab. */
function seedApprovals(app: App, portal: GatePassPortal) {
  const rows = portal.passes.filter((p) => portal.approvals.includes(p.id)).map(wireRow);
  app.client.setQueryData(gatePassListKey('approvals'), { pages: [{ data: rows, meta: { next_cursor: null, has_more: false } }], pageParams: [undefined] });
  app.client.setQueryData(gatePassKeys.counts(), { data: portal.approvals.length, meta: {} });
}

function approvalRows(app: App): number[] {
  const data = app.client.getQueryData<{ pages: { data: { id: number }[] }[] }>(gatePassListKey('approvals'));
  return (data?.pages ?? []).flatMap((p) => p.data.map((row) => row.id));
}

function left(app: App): boolean {
  return (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length > 0;
}

describe('the detail', () => {
  it('shows the number, the day, where the pass stands, the facts, the items and the six steps of the route', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1, { stage: 'finance' })]);
    await open(server, '11', REQUESTER_CAPS);

    expect(await screen.findByTestId('gate-pass-number')).toHaveTextContent('GP-0001');
    expect(screen.getByTestId('gate-pass-date')).toHaveTextContent('Prepared Fri 20 Nov 2026');
    expect(screen.getByTestId('gate-pass-status')).toHaveTextContent('Waiting for Finance');
    expect(screen.getByTestId('gate-pass-stage-sentence')).toHaveTextContent('Waiting for Finance to approve.');

    const facts = screen.getByTestId('gate-pass-facts');
    expect(within(facts).getByText('PO number')).toBeTruthy();
    expect(within(facts).getByText('PO-7701')).toBeTruthy();
    expect(within(facts).getByText('Test Supplier 01')).toBeTruthy();
    expect(within(facts).getByText('Test Contact 01')).toBeTruthy();
    expect(within(facts).getByText('test01@example.test')).toBeTruthy();
    expect(within(facts).getByText('Test Preparer · Test Store')).toBeTruthy();

    const items = screen.getByTestId('gate-pass-detail-items');
    expect(within(items).getByText('Test Item 01')).toBeTruthy();
    expect(within(items).getByText('2 Box')).toBeTruthy();
    expect(within(items).getByText('1.5 Kg')).toBeTruthy();
    expect(within(items).getByText('Reason 02 · Return by Tue 15 Dec 2026')).toBeTruthy();

    for (const key of ['prepared', 'purchasing', 'finance', 'security', 'receiver', 'items_received']) {
      expect(screen.getByTestId(`route-step-${key}`)).toBeTruthy();
    }
    expect(screen.getByTestId('route-step-purchasing')).toHaveProp('accessibilityLabel', expect.stringContaining('Purchasing & Store: approved by Test Approver 01'));
    expect(screen.getByTestId('route-step-finance')).toHaveProp('accessibilityLabel', expect.stringContaining('Finance: waiting for a decision'));
    expect(screen.getByTestId('route-step-receiver')).toHaveProp('accessibilityLabel', expect.stringContaining('Receiver form: not started yet'));
  });

  it('derives the receiver and items-received steps from the stage', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1, { stage: 'items_received_pending' })]);
    await open(server, '11', REQUESTER_CAPS);

    expect(await screen.findByTestId('route-step-receiver')).toHaveProp('accessibilityLabel', expect.stringContaining('Receiver form: approved by Test Receiver'));
    expect(screen.getByTestId('route-step-items_received')).toHaveProp('accessibilityLabel', expect.stringContaining('waiting for the person receiving the items'));
  });

  it('shows the reason of a rejected pass, with an icon and a word, and no QR button', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1, { stage: 'rejected', rejection_reason: 'Missing paperwork' })]);
    await open(server, '11');

    expect(await screen.findByTestId('gate-pass-rejection')).toHaveTextContent(/Missing paperwork/);
    expect(screen.getByTestId('gate-pass-status')).toHaveTextContent('Rejected');
    expect(screen.queryByTestId('gate-pass-open-qr')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve gate pass' })).toBeNull();
  });

  it('opens the receiver form codes from its button', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1, { stage: 'receiver_pending' })]);
    const app = await open(server, '11');
    await fireEvent.press(await screen.findByRole('button', { name: 'Receiver form codes' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/gate_pass/11/qr');
  });

  it('says so for a pass that is not there (404) and for one the person may not open (403)', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    await open(server, '999');
    expect(await screen.findByTestId('gate-pass-detail-missing')).toBeTruthy();
    expect(screen.getByText("This gate pass isn't available")).toBeTruthy();
  });

  it('drops the cached pass when the server says it is gone (404) on a refresh', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pass(1)]);
    const app = await open(server, '11');
    expect(await screen.findByTestId('gate-pass-number')).toHaveTextContent('GP-0001');

    portal.passes.splice(0, portal.passes.length);
    await app.client.refetchQueries({ queryKey: gatePassKeys.detail(11) });
    expect(await screen.findByTestId('gate-pass-detail-missing')).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-number')).toBeNull();
  });

  it('shows "no access" for a 403, and for a person without gate_pass.access without asking the server', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    server.get('/gate-passes/:id', forbidden());
    await open(server, '11');
    expect(await screen.findByTestId('gate-pass-detail-forbidden')).toBeTruthy();

    const other = createFakeServer();
    installGatePassRoutes(other, [pass(1)]);
    await open(other, '11', ['gate_pass.menu']);
    expect(await screen.findAllByTestId('gate-pass-detail-forbidden')).not.toHaveLength(0);
    expect(other.requests('GET /gate-passes/:id')).toHaveLength(0);
  });
});

describe('capability hiding', () => {
  it('shows the Approve and Reject bar only when the pass says can.approve', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1), pass(2)]);
    await open(server, '11');
    expect(await screen.findByRole('button', { name: 'Approve gate pass' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
    expect(screen.getByTestId('gate-pass-remark-row')).toBeTruthy();
  });

  it('shows no bar and no remark row for a pass the person cannot decide', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1), pass(2)]);
    await open(server, '12');
    await screen.findByTestId('gate-pass-number');
    expect(screen.queryByRole('button', { name: 'Approve gate pass' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.queryByTestId('gate-pass-remark-row')).toBeNull();
  });
});

describe('approve', () => {
  it('shows the pass leaving the list at once, and the Undo cancels it: the server never hears of it', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1), pending(2)]);
    const app = await open(server, '11');
    seedApprovals(app, portal);
    await screen.findByTestId('gate-pass-number');

    await fireEvent.press(screen.getByRole('button', { name: 'Approve gate pass' }));
    expect(approvalRows(app)).toEqual([12]);
    expect(app.client.getQueryData<{ data: number }>(gatePassKeys.counts())?.data).toBe(1);

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(approvalRows(app)).toEqual([11, 12]));
    expect(app.client.getQueryData<{ data: number }>(gatePassKeys.counts())?.data).toBe(2);

    // Past the 5 s window, nothing was sent.
    await new Promise((resolve) => setTimeout(resolve, 6000));
    expect(server.requests('POST /gate-passes/:id/approve')).toHaveLength(0);
  }, 30000);

  it('sends the approval with the remark after the Undo window, closes the screen, and refreshes what waits', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1), pending(2)]);
    const app = await open(server, '11');
    seedApprovals(app, portal);
    await screen.findByTestId('gate-pass-number');

    await fireEvent.press(screen.getByTestId('gate-pass-remark-row'));
    await fireEvent.changeText(await screen.findByLabelText('Remark (optional)'), 'Checked against the delivery note');
    await fireEvent.press(screen.getByRole('button', { name: 'Save remark' }));
    expect(await screen.findByText('Checked against the delivery note')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Approve gate pass' }));
    await waitFor(() => expect(left(app)).toBe(true), { timeout: 3000 });
    expect(server.requests('POST /gate-passes/:id/approve')).toHaveLength(0);

    await waitFor(() => expect(server.applied('POST /gate-passes/:id/approve')).toHaveLength(1), SENT);
    const [sent] = server.requests('POST /gate-passes/:id/approve');
    expect(sent.path).toBe('/gate-passes/11/approve');
    expect(sent.body).toEqual({ remarks: 'Checked against the delivery note' });
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    // The server's answer (the pass in full) is in the detail cache, and the list came back from the server.
    await waitFor(() => expect(app.client.getQueryData<{ data: { stage: string } }>(gatePassKeys.detail(11))?.data.stage).toBe('finance'));
    await waitFor(() => expect(approvalRows(app)).toEqual([12]));
  }, 30000);

  it('sends no remarks key when none was written', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pending(1)]);
    await open(server, '11');
    await fireEvent.press(await screen.findByRole('button', { name: 'Approve gate pass' }));
    await waitFor(() => expect(server.applied('POST /gate-passes/:id/approve')).toHaveLength(1), SENT);
    expect(server.requests('POST /gate-passes/:id/approve')[0].body).toEqual({});
  }, 30000);

  it('puts the row back and shows the server\'s sentence when the step is not the person\'s (409 not_your_step)', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1), pending(2)]);
    portal.decisionReply = NOT_YOUR_STEP;
    const app = await open(server, '11');
    seedApprovals(app, portal);
    await screen.findByTestId('gate-pass-number');

    await fireEvent.press(screen.getByRole('button', { name: 'Approve gate pass' }));
    expect(approvalRows(app)).toEqual([12]);

    expect(await screen.findByText('This gate pass is not waiting for your approval.', undefined, SENT)).toBeTruthy();
    await waitFor(() => expect(approvalRows(app)).toEqual([11, 12]));
    expect(app.client.getQueryData<{ data: { can: { approve: boolean } } }>(gatePassKeys.detail(11))?.data.can.approve).toBe(true);
  }, 30000);

  it('puts the row back and shows the sentence when the person already approved a step (403)', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1)]);
    portal.decisionReply = forbidden('You have already approved a step of this gate pass.', 'already_approved');
    const app = await open(server, '11');
    seedApprovals(app, portal);
    await screen.findByTestId('gate-pass-number');

    await fireEvent.press(screen.getByRole('button', { name: 'Approve gate pass' }));
    expect(await screen.findByText('You have already approved a step of this gate pass.', undefined, SENT)).toBeTruthy();
    await waitFor(() => expect(approvalRows(app)).toEqual([11]));
  }, 30000);
});

describe('reject', () => {
  it('needs a reason first, offers the four chips, and sends the reason after the Undo window', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1), pending(2)]);
    const app = await open(server, '11');
    seedApprovals(app, portal);
    await screen.findByTestId('gate-pass-number');

    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    for (const chip of ['Wrong items', 'Missing paperwork', 'Not authorised', 'Other']) {
      expect(await screen.findByRole('radio', { name: chip })).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: 'Reject gate pass' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Missing paperwork' }));
    await fireEvent.changeText(screen.getByLabelText('Note (optional)'), 'No delivery note');
    await fireEvent.press(screen.getByRole('button', { name: 'Reject gate pass' }));

    expect(approvalRows(app)).toEqual([12]);
    expect(left(app)).toBe(true);
    expect(server.requests('POST /gate-passes/:id/reject')).toHaveLength(0);

    await waitFor(() => expect(server.applied('POST /gate-passes/:id/reject')).toHaveLength(1), SENT);
    const [sent] = server.requests('POST /gate-passes/:id/reject');
    expect(sent.body).toEqual({ reason: 'Missing paperwork: No delivery note' });
    expect(sent.bearer).toBe(app.token);
    await waitFor(() => expect(app.client.getQueryData<{ data: { stage: string } }>(gatePassKeys.detail(11))?.data.stage).toBe('rejected'));
  }, 30000);

  it('cuts a long note so the reason sent is at most 500 characters, as the server takes', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1)]);
    const app = await open(server, '11');
    seedApprovals(app, portal);
    await screen.findByTestId('gate-pass-number');

    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Other' }));
    await fireEvent.changeText(screen.getByLabelText('Note (optional)'), 'x'.repeat(700));
    await fireEvent.press(screen.getByRole('button', { name: 'Reject gate pass' }));

    await waitFor(() => expect(server.applied('POST /gate-passes/:id/reject')).toHaveLength(1), SENT);
    const [sent] = server.requests('POST /gate-passes/:id/reject');
    const reason = (sent.body as { reason: string }).reason;
    expect(reason.length).toBe(500);
    expect(reason.startsWith('Other: xxx')).toBe(true);
  }, 30000);

  it('is not sent when it is undone', async () => {
    const server = createFakeServer();
    const portal = installGatePassRoutes(server, [pending(1)]);
    const app = await open(server, '11');
    seedApprovals(app, portal);
    await screen.findByTestId('gate-pass-number');

    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Wrong items' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reject gate pass' }));
    expect(approvalRows(app)).toEqual([]);

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(approvalRows(app)).toEqual([11]));
    await new Promise((resolve) => setTimeout(resolve, 6000));
    expect(server.requests('POST /gate-passes/:id/reject')).toHaveLength(0);
  }, 30000);
});

describe('Share PDF', () => {
  beforeEach(() => {
    download.mockReset();
    download.mockResolvedValue({ shared: true, fileName: 'GatePass-GP-0001.pdf' });
  });

  it('calls the download helper with the bearer route, the file name and the PDF type', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    await open(server, '11');
    await fireEvent.press(await screen.findByRole('button', { name: 'Share PDF' }));

    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(download).toHaveBeenCalledWith(
      expect.objectContaining({ url: '/gate-passes/11/pdf', fileName: 'GatePass-GP-0001.pdf', mime: 'application/pdf', getToken: getAccessToken }),
    );
  });

  it('needs a connection: offline it says so and downloads nothing', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    const app = await open(server, '11');
    await screen.findByTestId('gate-pass-number');
    await app.setOnline(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Share PDF' }));
    expect(await screen.findByText('Needs a connection')).toBeTruthy();
    expect(download).not.toHaveBeenCalled();
  });

  it('shows the server\'s sentence when the PDF is refused, and a plain one when the phone cannot share', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    await open(server, '11');

    download.mockRejectedValueOnce(new FileError({ status: 404, code: 'not_found', message: 'That gate pass has no PDF.' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Share PDF' }));
    expect(await screen.findByText('That gate pass has no PDF.')).toBeTruthy();

    resetToasts();
    download.mockResolvedValueOnce({ shared: false, fileName: 'GatePass-GP-0001.pdf' });
    await fireEvent.press(screen.getByRole('button', { name: 'Share PDF' }));
    expect(await screen.findByText("This phone can't share files.")).toBeTruthy();
  });

  it('shows a plain sentence for a network failure', async () => {
    const server = createFakeServer();
    installGatePassRoutes(server, [pass(1)]);
    await open(server, '11');
    download.mockRejectedValueOnce(new FileError({ status: 0, code: 'network', message: 'Network request failed' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Share PDF' }));
    expect(await screen.findByText("We couldn't get the PDF. Try again.")).toBeTruthy();
  });
});
