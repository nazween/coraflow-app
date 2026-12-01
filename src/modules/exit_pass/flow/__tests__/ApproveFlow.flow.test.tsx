/**
 * Approving and rejecting from the pass's detail, with the approvals list under it (both on screen, as they are in the stack):
 * the row folds away and the count goes down at once; Undo sends nothing; without Undo the decision is sent once, with an
 * Idempotency-Key, after the 5 seconds; a refusal (409) puts the row back and says the server's sentence; a reject needs a reason.
 */
import React, { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { conflict, forbidden } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { HOD_CAPS } from '../../testing/open';
import { PassDetailScreen } from '../../screens/PassDetailScreen';
import { isDecided, resetDecisions } from '../decisions';
import { resetFlowOutboxState } from '../outbox';
import { ApprovalsScreen } from '../screens/ApprovalsScreen';
import { openFlow, pendingPass } from '../testing/portal';

// A loaded machine can be slow to settle an animation or a request: wait longer than the default second.
configure({ asyncUtilTimeout: 4000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

/** The outbox waits five seconds for the Undo window before it sends an approval or a rejection. */
const SENT = { timeout: 12000 };
const HIDDEN = { includeHiddenElements: true };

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

/** The approvals list with one pass's detail open over it. Closing the detail takes it away, as going back does. */
function Both({ id }: { id: number }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <ApprovalsScreen />
      {open ? <PassDetailScreen id={id} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const queue = () => [pendingPass(101), pendingPass(102)];
const open = (flow: Parameters<typeof openFlow>[1] = {}) => openFlow(<Both id={101} />, { session: 'hod', caps: HOD_CAPS, ...flow, flow: { pending: queue(), ...flow.flow } });
const approve = () => screen.findByRole('button', { name: 'Approve exit pass' });

describe('approve', () => {
  it('folds the row away and lowers the count at once, and Undo brings them back: the server never hears of it', async () => {
    const { server } = await open();
    await fireEvent.press(await approve());

    expect(isDecided(101)).toBe(true);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 1' })).toBeTruthy());
    expect(screen.getByTestId('exit-pass-collapse-101', HIDDEN)).toHaveProp('pointerEvents', 'none');
    // The detail closes once the check is drawn, and the toast says what happened.
    await waitFor(() => expect(screen.queryByTestId('exit-pass-detail')).toBeNull());
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(isDecided(101)).toBe(false));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 2' })).toBeTruthy());
    expect(screen.getByTestId('exit-pass-collapse-101')).toHaveProp('pointerEvents', 'auto');

    // Past the 5 s window, nothing was sent.
    await new Promise((resolve) => setTimeout(resolve, 6000));
    expect(server.requests('POST /exit-passes/:id/approve')).toHaveLength(0);
  }, 30000);

  it('sends the approval once, with an Idempotency-Key, after the 5 seconds; the row leaves the list and the pass is in Approved', async () => {
    const { app, server } = await open();
    await fireEvent.press(await approve());
    await waitFor(() => expect(screen.queryByTestId('exit-pass-detail')).toBeNull());
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy();
    // Nothing goes out while the Undo is on offer.
    expect(server.requests('POST /exit-passes/:id/approve')).toHaveLength(0);

    await waitFor(() => expect(server.applied('POST /exit-passes/:id/approve')).toHaveLength(1), SENT);
    const [sent] = server.requests('POST /exit-passes/:id/approve');
    expect(sent.path).toBe('/exit-passes/101/approve');
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();

    // The server's answer ends the decision: the row is gone, the count is the server's, and nothing is sent twice.
    await waitFor(() => expect(isDecided(101)).toBe(false));
    await waitFor(() => expect(screen.queryByTestId('exit-pass-approval-101', HIDDEN)).toBeNull());
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 1' })).toBeTruthy());
    expect(server.requests('POST /exit-passes/:id/approve')).toHaveLength(1);

    await fireEvent.press(screen.getByRole('radio', { name: 'Approved' }));
    const row = await screen.findByTestId('exit-pass-approval-101');
    expect(within(row).getByText('Test Cook One')).toBeTruthy();
    expect(within(screen.getByTestId('exit-pass-approval-status-101')).getByText('Waiting for HR')).toBeTruthy();
  }, 40000);

  it("puts the row back and says the server's sentence when the pass is no longer waiting (409 stale)", async () => {
    const { server, flow } = await open();
    flow.decideReply = conflict('not_pending', 'This pass is no longer waiting for you.', 'stale');
    await fireEvent.press(await approve());
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 1' })).toBeTruthy());

    expect(await screen.findByText('This pass is no longer waiting for you.', undefined, SENT)).toBeTruthy();
    expect(server.requests('POST /exit-passes/:id/approve')).toHaveLength(1);
    await waitFor(() => expect(isDecided(101)).toBe(false));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 2' })).toBeTruthy());
    expect(screen.getByTestId('exit-pass-collapse-101')).toHaveProp('pointerEvents', 'auto');
  }, 40000);

  it('puts the row back and says the sentence when the server refuses it (403)', async () => {
    const { flow } = await open();
    flow.decideReply = forbidden('You cannot approve this pass.');
    await fireEvent.press(await approve());
    expect(await screen.findByText('You cannot approve this pass.', undefined, SENT)).toBeTruthy();
    await waitFor(() => expect(isDecided(101)).toBe(false));
    expect(screen.getByTestId('exit-pass-collapse-101')).toHaveProp('pointerEvents', 'auto');
  }, 40000);
});

describe('reject', () => {
  it('needs a reason first: the button stays off until a chip is chosen, and the chips are the four of the mockup', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Reject' }));
    const confirm = await screen.findByTestId('exit-pass-reject-sheet-confirm');

    for (const reason of ['Short-staffed', 'Clashes with roster', 'Need more detail', 'Other']) {
      expect(screen.getByRole('radio', { name: reason })).toBeTruthy();
    }
    expect(confirm).toBeDisabled();
    expect(screen.getByText('Choose a reason to continue.')).toBeTruthy();
    await fireEvent.press(confirm);
    expect(isDecided(101)).toBe(false);

    await fireEvent.press(screen.getByRole('radio', { name: 'Need more detail' }));
    expect(screen.getByTestId('exit-pass-reject-sheet-confirm')).not.toBeDisabled();
    expect(server.requests('POST /exit-passes/:id/reject')).toHaveLength(0);
  }, 30000);

  it('sends the reason after the 5 seconds, once, and the row folds away at once', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Reject' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Clashes with roster' }));
    await fireEvent.changeText(screen.getByLabelText(/^Note for/), 'Please choose another week.');
    await fireEvent.press(screen.getByTestId('exit-pass-reject-sheet-confirm'));

    expect(isDecided(101)).toBe(true);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 1' })).toBeTruthy());
    await waitFor(() => expect(screen.queryByTestId('exit-pass-detail')).toBeNull());
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeTruthy();
    expect(server.requests('POST /exit-passes/:id/reject')).toHaveLength(0);

    await waitFor(() => expect(server.applied('POST /exit-passes/:id/reject')).toHaveLength(1), SENT);
    const [sent] = server.requests('POST /exit-passes/:id/reject');
    expect(sent.path).toBe('/exit-passes/101/reject');
    expect(sent.body).toEqual({ reason: 'Clashes with roster: Please choose another week.' });
    expect(sent.idempotencyKey).toBeTruthy();

    await waitFor(() => expect(isDecided(101)).toBe(false));
    await fireEvent.press(screen.getByRole('radio', { name: 'Rejected' }));
    expect(await screen.findByTestId('exit-pass-approval-101')).toBeTruthy();
    expect(server.requests('POST /exit-passes/:id/reject')).toHaveLength(1);
  }, 40000);

  it('Undo of a rejection sends nothing', async () => {
    const { server } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Reject' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Short-staffed' }));
    await fireEvent.press(screen.getByTestId('exit-pass-reject-sheet-confirm'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(isDecided(101)).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 6000));
    expect(server.requests('POST /exit-passes/:id/reject')).toHaveLength(0);
  }, 30000);
});
