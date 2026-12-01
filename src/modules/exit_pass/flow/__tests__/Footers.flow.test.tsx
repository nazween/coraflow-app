/**
 * What part 2 puts in the screens of part 1, and who sees it: the detail's footer (Approve and Reject for an approver, Let through
 * and Stop for the gate), the hub's Approvals and Gate rows, and the Exit passes section of the Inbox. Capability hiding for an
 * Employee, an HOD, the Security account and an Admin.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { apiError } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { PassDetailScreen } from '../../screens/PassDetailScreen';
import { HubScreen } from '../../screens/HubScreen';
import { CAPS, HOD_CAPS } from '../../testing/open';
import { rawPass } from '../../testing/portal';
import { InboxSection } from '../components/InboxSection';
import { markDecided, resetDecisions } from '../decisions';
import { resetFlowOutboxState } from '../outbox';
import { openFlow, pendingPass, readyPass } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetDecisions();
  resetFlowOutboxState();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const GATE_CAPS = ['exit_pass.access', 'exit_pass.menu', 'exit_pass.security'];
const ADMIN_CAPS = [...HOD_CAPS, 'exit_pass.security'];

const bar = () => screen.queryByRole('button', { name: 'Approve exit pass' });
const reject = () => screen.queryByRole('button', { name: 'Reject' });
const letThrough = () => screen.queryByRole('button', { name: 'Let through' });
const stop = () => screen.queryByRole('button', { name: 'Stop' });

describe('the detail footer', () => {
  it('gives an approver Reject and Approve when the pass says can.approve', async () => {
    await openFlow(<PassDetailScreen id={101} />, { session: 'hod', caps: HOD_CAPS, flow: { pending: [pendingPass(101)] } });
    expect(await screen.findByRole('button', { name: 'Approve exit pass' })).toBeTruthy();
    expect(reject()).toBeTruthy();
    expect(letThrough()).toBeNull();
    expect(stop()).toBeNull();
  });

  it('gives the gate Let through and Stop when the pass says can.security_approve, and no approval bar', async () => {
    await openFlow(<PassDetailScreen id={201} />, { session: 'security', shared: true, caps: GATE_CAPS, flow: { gate: [readyPass(201)] } });
    expect(await screen.findByRole('button', { name: 'Let through' })).toBeTruthy();
    expect(stop()).toBeTruthy();
    expect(bar()).toBeNull();
    expect(reject()).toBeNull();
    expect(screen.getByTestId('exit-pass-gate-let-through')).toHaveStyle({ minHeight: 56 });
  });

  it('shows an Employee nothing to decide on their own pass', async () => {
    await openFlow(<PassDetailScreen id={101} />, { session: 'employee', caps: CAPS, flow: { passes: [rawPass({ id: 101 })] } });
    await screen.findByTestId('exit-pass-withdraw');
    expect(bar()).toBeNull();
    expect(reject()).toBeNull();
    expect(letThrough()).toBeNull();
    expect(stop()).toBeNull();
  });

  it('shows nobody a footer for a pass the server does not let them act on, whatever their capabilities', async () => {
    const pass = rawPass({ id: 101, stage: 'approved', can: {} });
    await openFlow(<PassDetailScreen id={101} />, { session: 'admin', caps: ADMIN_CAPS, flow: { passes: [pass] } });
    await screen.findByTestId('exit-pass-detail');
    await screen.findByText('Approved');
    expect(bar()).toBeNull();
    expect(letThrough()).toBeNull();
    expect(stop()).toBeNull();
  });

  it('shows an HOD the approval bar and never the gate\'s buttons, even for an approved pass', async () => {
    await openFlow(<PassDetailScreen id={201} />, { session: 'hod', caps: HOD_CAPS, flow: { passes: [readyPass(201, { can: {} })] } });
    await screen.findByText('Approved');
    expect(bar()).toBeNull();
    expect(letThrough()).toBeNull();
    expect(stop()).toBeNull();
  });

  it('lets the gate stop a person from the detail, with a reason, and closes the detail', async () => {
    const onClose = jest.fn();
    const { server } = await openFlow(<PassDetailScreen id={201} onClose={onClose} />, { session: 'security', shared: true, caps: GATE_CAPS, flow: { gate: [readyPass(201)] } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Stop' }));
    expect(await screen.findByTestId('exit-pass-stop-sheet-confirm')).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: 'Not allowed to leave today' }));
    await fireEvent.press(screen.getByTestId('exit-pass-stop-sheet-confirm'));

    await waitFor(() => expect(server.applied('POST /exit-passes/:id/security/reject')).toHaveLength(1), { timeout: 3000 });
    expect(server.requests('POST /exit-passes/:id/security/reject')[0].body).toEqual({ reason: 'Not allowed to leave today' });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  }, 30000);

  it('lets the gate let a person through from the detail, with no wait, and closes the detail', async () => {
    const onClose = jest.fn();
    const { server } = await openFlow(<PassDetailScreen id={201} onClose={onClose} />, { session: 'security', shared: true, caps: GATE_CAPS, flow: { gate: [readyPass(201)] } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Let through' }));
    await waitFor(() => expect(server.applied('POST /exit-passes/:id/security/approve')).toHaveLength(1), { timeout: 3000 });
    expect(server.requests('POST /exit-passes/:id/security/approve')[0].idempotencyKey).toBeTruthy();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await screen.findByText('Test Cook One is let through')).toBeTruthy();
  }, 30000);

  it('says it is saved on the phone when the gate acts with no connection', async () => {
    const onClose = jest.fn();
    const { app, server } = await openFlow(<PassDetailScreen id={201} onClose={onClose} />, { session: 'security', shared: true, caps: GATE_CAPS, flow: { gate: [readyPass(201)] } });
    await screen.findByRole('button', { name: 'Let through' });
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Let through' }));
    expect(await screen.findByText('Saved on this phone. It will be sent when the connection is back.')).toBeTruthy();
    expect(server.requests('POST /exit-passes/:id/security/approve')).toHaveLength(0);
  }, 30000);

  it('shows no approval bar again for a pass whose decision is still waiting for the server', async () => {
    markDecided(101, 'approve');
    await openFlow(<PassDetailScreen id={101} />, { session: 'hod', caps: HOD_CAPS, flow: { pending: [pendingPass(101)] } });
    await screen.findByTestId('exit-pass-detail');
    await screen.findByText('Waiting for HOD');
    expect(bar()).toBeNull();
  });
});

describe('the hub rows', () => {
  const portal = { pending: [pendingPass(101), pendingPass(102)], gate: [readyPass(201)] };

  it('show an Employee neither Approvals nor Gate', async () => {
    const { server } = await openFlow(<HubScreen />, { session: 'employee', caps: CAPS, flow: portal });
    await screen.findByTestId('exit-pass-new');
    expect(screen.queryByTestId('exit-pass-approvals-row')).toBeNull();
    expect(screen.queryByTestId('exit-pass-gate-row')).toBeNull();
    expect(server.requests('GET /exit-passes/counts')).toHaveLength(0);
  });

  it('show an HOD Approvals with the number that waits, and no Gate', async () => {
    const { app } = await openFlow(<HubScreen />, { session: 'hod', caps: HOD_CAPS, flow: portal });
    const row = await screen.findByTestId('exit-pass-approvals-row');
    await waitFor(() => expect(within(row).getByText('2 waiting for you')).toBeTruthy());
    expect(within(row).getByText('2')).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-gate-row')).toBeNull();
    await fireEvent.press(row);
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/pending');
  });

  it('show the Security account the Gate, and no Approvals', async () => {
    const { app } = await openFlow(<HubScreen />, { session: 'security', shared: true, caps: GATE_CAPS, flow: portal });
    const row = await screen.findByTestId('exit-pass-gate-row');
    await waitFor(() => expect(within(row).getByText('1 ready to go today')).toBeTruthy());
    expect(screen.queryByTestId('exit-pass-approvals-row')).toBeNull();
    await fireEvent.press(row);
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/security-check');
  });

  it('show an Admin both', async () => {
    await openFlow(<HubScreen />, { session: 'admin', caps: ADMIN_CAPS, flow: portal });
    expect(await screen.findByTestId('exit-pass-approvals-row')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-gate-row')).toBeTruthy();
  });

  it('are still rows without a number when the counts cannot be read', async () => {
    await openFlow(<HubScreen />, {
      session: 'hod',
      caps: HOD_CAPS,
      flow: portal,
      customize: (server) => {
        server.get('/exit-passes/counts', apiError('server_error', 'Something went wrong.', 500));
      },
    });
    const row = await screen.findByTestId('exit-pass-approvals-row');
    expect(within(row).getByText('Nothing waits for you')).toBeTruthy();
  });
});

describe('the Inbox section', () => {
  const five = () => [101, 102, 103, 104, 105].map((id) => pendingPass(id));

  it('draws the first three passes that wait and "See all", and no title or count of its own (the Inbox draws those)', async () => {
    const { app } = await openFlow(<InboxSection />, { session: 'hod', caps: HOD_CAPS, flow: { pending: five() } });
    await screen.findByTestId('exit-pass-inbox-row-101');
    expect(screen.getByTestId('exit-pass-inbox-row-102')).toBeTruthy();
    expect(screen.getByTestId('exit-pass-inbox-row-103')).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-inbox-row-104')).toBeNull();
    expect(screen.queryByText('Exit passes')).toBeNull();
    expect(screen.queryByText(/waiting for you/)).toBeNull();

    await fireEvent.press(screen.getByTestId('exit-pass-inbox-row-102'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/102');
    await fireEvent.press(screen.getByRole('button', { name: 'See all' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/pending');
  });

  it('shares the approvals screen\'s unfiltered Pending query, so a notice refreshes both', async () => {
    const { app, server } = await openFlow(<InboxSection />, { session: 'hod', caps: HOD_CAPS, flow: { pending: five() } });
    await screen.findByTestId('exit-pass-inbox-row-101');
    expect(server.requests('GET /exit-passes/approvals')[0].query).toMatchObject({ status: 'pending' });
    expect(app.client.getQueryData(['exit_pass', 'approvals', { status: 'pending' }])).toBeTruthy();
  });

  it('leaves out a pass the person has just decided, and shows the next one in its place', async () => {
    await openFlow(<InboxSection />, { session: 'hod', caps: HOD_CAPS, flow: { pending: five() } });
    await screen.findByTestId('exit-pass-inbox-row-101');
    markDecided(101, 'approve');
    await waitFor(() => expect(screen.queryByTestId('exit-pass-inbox-row-101')).toBeNull());
    expect(screen.getByTestId('exit-pass-inbox-row-104')).toBeTruthy();
  });

  it('says all is caught up when nothing waits', async () => {
    await openFlow(<InboxSection />, { session: 'hod', caps: HOD_CAPS, flow: { pending: [] } });
    expect(await screen.findByTestId('exit-pass-inbox-empty')).toBeTruthy();
    expect(screen.getByText('All caught up')).toBeTruthy();
  });
});
