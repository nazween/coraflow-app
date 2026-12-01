/**
 * The approvals screen (the mockup's phone 5): the title and the sub line, the Pending / Approved / Rejected control with the
 * server's unfiltered count, the hint worded for the person's step, 84 pt rows that open the pass, "All caught up", a row that folds
 * away while its decision waits, and the filter sheet that only a queue spanning several departments gets.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { todayYmd } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';
import { resetToasts } from '@/ui/overlays/toast';

import { pickDate } from '../../testing/actions';
import { CAPS, HOD_CAPS } from '../../testing/open';
import { clearDecided, markDecided, resetDecisions } from '../decisions';
import { HINT_ADMIN, HINT_HOD, HINT_HR } from '../look';
import { resetFlowOutboxState } from '../outbox';
import { ApprovalsScreen } from '../screens/ApprovalsScreen';
import { openFlow, pendingPass } from '../testing/portal';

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

const queue = () => [pendingPass(101), pendingPass(102), pendingPass(103, { leave_type: 'Off Day', transfer_mode: 'Seaplane/Domestic', departure_date: '2026-11-25' })];
const open = (options: Parameters<typeof openFlow>[1] = {}) => openFlow(<ApprovalsScreen />, { session: 'hod', caps: HOD_CAPS, ...options });

describe('the screen', () => {
  it('shows the title, the sub line, the control with the count, the hint and the passes as rows', async () => {
    await open({ flow: { pending: queue() } });
    const first = await screen.findByTestId('exit-pass-approval-101');

    expect(screen.getAllByText('Exit passes').length).toBeGreaterThan(0);
    expect((await screen.findAllByText('3 waiting for you · Test Kitchen')).length).toBeGreaterThan(0);
    expect(screen.getByRole('radio', { name: 'Pending, 3' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Approved' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Rejected' })).toBeTruthy();
    expect(screen.getByTestId('exit-pass-approvals-hint')).toHaveTextContent(HINT_HOD);

    expect(within(first).getByText('Test Cook One')).toBeTruthy();
    expect(within(first).getByText('Test Kitchen · Test Cook')).toBeTruthy();
    expect(within(first).getByText(/24 Nov/)).toBeTruthy();
    expect(within(first).getByText('Annual Leave')).toBeTruthy();
    // Every row is at least 84 pt high and is a button.
    expect(first).toHaveStyle({ minHeight: 84 });
    expect(first).toHaveProp('accessibilityRole', 'button');
    expect(screen.getByTestId('exit-pass-approval-103')).toBeTruthy();
  });

  it('opens the pass from its row', async () => {
    const { app } = await open({ flow: { pending: queue() } });
    await fireEvent.press(await screen.findByTestId('exit-pass-approval-102'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/102');
  });

  it('says "All caught up" when nothing waits, and 0 in the sub line', async () => {
    await open({ flow: { pending: [] } });
    expect(await screen.findByTestId('exit-pass-approvals-list-empty')).toBeTruthy();
    expect(screen.getByText('All caught up')).toBeTruthy();
    expect(screen.getByText('New exit passes from your team will appear here.')).toBeTruthy();
    expect((await screen.findAllByText('0 waiting for you · Test Kitchen')).length).toBeGreaterThan(0);
  });

  it('shows the Approved and the Rejected lists, each pass with where it stands', async () => {
    const { server } = await open({
      flow: {
        pending: [pendingPass(101)],
        approved: [pendingPass(111, { stage: 'hr_pending', can: {} })],
        rejected: [pendingPass(121, { stage: 'rejected', can: {} })],
      },
    });
    await screen.findByTestId('exit-pass-approval-101');

    await fireEvent.press(screen.getByRole('radio', { name: 'Approved' }));
    const approved = await screen.findByTestId('exit-pass-approval-111');
    expect(within(screen.getByTestId('exit-pass-approval-status-111')).getByText('Waiting for HR')).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-approval-101')).toBeNull();
    expect(approved).toBeTruthy();
    expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).toMatchObject({ status: 'approved' });

    await fireEvent.press(screen.getByRole('radio', { name: 'Rejected' }));
    await screen.findByTestId('exit-pass-approval-121');
    expect(within(screen.getByTestId('exit-pass-approval-status-121')).getByText('Rejected')).toBeTruthy();
    expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).toMatchObject({ status: 'rejected' });
    // The Pending count is the server's own whichever list is shown.
    expect(screen.getByRole('radio', { name: 'Pending, 1' })).toBeTruthy();
  });

  it('words the hint for the step: an HOD, the HR head and an Admin', async () => {
    await open({ session: 'hrHod', flow: { pending: queue() } });
    expect(await screen.findByTestId('exit-pass-approvals-hint')).toHaveTextContent(HINT_HR);
  });

  it('words the hint for an Admin, who sees every step', async () => {
    await open({ session: 'admin', flow: { pending: queue() } });
    expect(await screen.findByTestId('exit-pass-approvals-hint')).toHaveTextContent(HINT_ADMIN);
  });

  it('is forbidden to a person without exit_pass.approve, and asks the server for nothing', async () => {
    const { server } = await open({ session: 'employee', caps: CAPS, flow: { pending: queue() } });
    expect(await screen.findByTestId('exit-pass-approvals-forbidden')).toBeTruthy();
    expect(server.requests('GET /exit-passes/approvals')).toHaveLength(0);
  });
});

describe('a decision that waits for the server', () => {
  it('folds the row away and lowers the count, and Undo brings both back', async () => {
    await open({ flow: { pending: queue() } });
    await screen.findByTestId('exit-pass-approval-101');
    expect(screen.getByRole('radio', { name: 'Pending, 3' })).toBeTruthy();

    markDecided(101, 'approve');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 2' })).toBeTruthy());
    expect((await screen.findAllByText('2 waiting for you · Test Kitchen')).length).toBeGreaterThan(0);
    // The row is folded: it takes no touches and a screen reader skips it.
    const hidden = { includeHiddenElements: true };
    await waitFor(() => expect(screen.getByTestId('exit-pass-collapse-101', hidden)).toHaveProp('pointerEvents', 'none'));
    expect(screen.getByTestId('exit-pass-collapse-101', hidden)).toHaveProp('accessibilityElementsHidden', true);
    expect(screen.getByTestId('exit-pass-collapse-102')).toHaveProp('pointerEvents', 'auto');

    clearDecided(101);
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Pending, 3' })).toBeTruthy());
    expect(screen.getByTestId('exit-pass-collapse-101')).toHaveProp('pointerEvents', 'auto');
    expect(screen.getByTestId('exit-pass-collapse-101')).toHaveProp('accessibilityElementsHidden', false);
  });

  it('says "All caught up" once every pass of the list is decided', async () => {
    await open({ flow: { pending: [pendingPass(101), pendingPass(102)] } });
    await screen.findByTestId('exit-pass-approval-101');
    expect(screen.queryByTestId('exit-pass-approvals-all-decided')).toBeNull();

    markDecided(101, 'approve');
    markDecided(102, 'reject');
    expect(await screen.findByTestId('exit-pass-approvals-all-decided')).toBeTruthy();
    expect(screen.getAllByText('All caught up').length).toBeGreaterThan(0);
  });
});

describe('the filter', () => {
  it('is not offered to a head of department whose queue is one department (no button, no search)', async () => {
    await open({ flow: { pending: queue(), departments: ['Test Kitchen'] } });
    await screen.findByTestId('exit-pass-approval-101');
    expect(screen.queryByTestId('exit-pass-approvals-filter')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
    expect(screen.queryByTestId('exit-pass-approvals-search')).toBeNull();
  });

  it('is not offered while the departments are not known (a server that sends none)', async () => {
    await open({ flow: { pending: queue(), departments: [] } });
    await screen.findByTestId('exit-pass-approval-101');
    expect(screen.queryByTestId('exit-pass-approvals-filter')).toBeNull();
  });

  it('is offered to a queue of several departments, and a chosen department and day reach the request; the count is not narrowed', async () => {
    const { server } = await open({
      session: 'hrHod',
      flow: { pending: queue(), departments: ['Test Kitchen', 'Test Restaurant', 'Test Front Office'] },
    });
    await screen.findByTestId('exit-pass-approval-101');
    expect(screen.getByRole('radio', { name: 'Pending, 3' })).toBeTruthy();
    expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).not.toHaveProperty('department');

    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    // The sheet lists the departments of the queue, the transport and leave choices of the form, and the two days.
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Test Kitchen' }));
    expect(screen.getByRole('checkbox', { name: 'Test Restaurant' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Test Front Office' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Seaplane / Domestic' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Business Trip' })).toBeTruthy();
    await pickDate('exit-pass-filter-leaving-box', todayYmd());
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));

    await waitFor(() => {
      const query = server.requests('GET /exit-passes/approvals').at(-1)?.query;
      expect(query).toMatchObject({ status: 'pending', department: ['Test Kitchen'], departure_date: todayYmd() });
    });
    expect(await screen.findByRole('button', { name: 'Filter (2)' })).toBeTruthy();
    // The count of the control stays the unfiltered number of the server.
    expect(screen.getByRole('radio', { name: 'Pending, 3' })).toBeTruthy();
  });

  it('sends transport and leave type, and several departments as department[]', async () => {
    const { server } = await open({ session: 'hrHod', flow: { pending: queue(), departments: ['Test Kitchen', 'Test Restaurant', 'Test Front Office'] } });
    await screen.findByTestId('exit-pass-approval-101');
    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Test Restaurant' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Test Front Office' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Seaplane / Domestic' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Off Day' }));
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));

    await waitFor(() =>
      expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).toMatchObject({
        department: ['Test Front Office', 'Test Restaurant'],
        transfer_mode: 'Seaplane/Domestic',
        leave_type: 'Off Day',
      }),
    );
    // Only the pass that matches both is listed.
    await waitFor(() => expect(screen.queryByTestId('exit-pass-approval-101')).toBeNull());
    expect(screen.getByTestId('exit-pass-approval-103')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Filter (3)' })).toBeTruthy();
  });

  it('clears: "Clear" takes the department and the day out of the list and of the next request', async () => {
    const { app, server } = await open({ session: 'hrHod', flow: { pending: queue(), departments: ['Test Kitchen', 'Test Restaurant'] } });
    await screen.findByTestId('exit-pass-approval-101');
    expect(screen.queryByTestId('exit-pass-approvals-clear')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Test Kitchen' }));
    await pickDate('exit-pass-filter-leaving-box', todayYmd());
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));
    await waitFor(() => expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).toMatchObject({ department: ['Test Kitchen'], departure_date: todayYmd() }));

    // Only the pass of the chosen department is listed (the day filter is today, which no pass leaves on).
    await waitFor(() => expect(screen.queryByTestId('exit-pass-approval-102')).toBeNull());

    await fireEvent.press(await screen.findByTestId('exit-pass-approvals-clear'));
    // The list is the unfiltered one again (the answer of the first request is still fresh, so it is not asked for twice), and
    // nothing of the filters is on the screen or in the next request.
    expect(await screen.findByTestId('exit-pass-approval-102')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Filter' })).toBeTruthy();
    expect(screen.queryByTestId('exit-pass-approvals-clear')).toBeNull();
    await app.client.invalidateQueries({ queryKey: ['exit_pass', 'approvals'] });
    await waitFor(() => {
      const query = server.requests('GET /exit-passes/approvals').at(-1)?.query ?? {};
      expect(query).toMatchObject({ status: 'pending' });
      expect(query).not.toHaveProperty('department');
      expect(query).not.toHaveProperty('departure_date');
    });
  });

  it('keeps the count and "Clear" on a list of one department while a filter chosen on another list narrows it', async () => {
    // The real server sends the departments of the queue for the status asked: two among the approved, one among the pending.
    const { app, server } = await open({
      session: 'hrHod',
      flow: {
        pending: [pendingPass(101)],
        approved: [pendingPass(111, { stage: 'hr_pending', can: {} }), pendingPass(112, { stage: 'hr_pending', can: {} })],
        departments: ['Test Kitchen'],
        departmentsByStatus: { approved: ['Test Kitchen', 'Test Restaurant'] },
      },
    });
    await waitFor(() => expect(server.requests('GET /exit-passes/approvals')).toHaveLength(1));
    await screen.findByTestId('exit-pass-approval-101');
    // A plain one-department list with nothing narrowing it: no button.
    await waitFor(() => expect(screen.queryByTestId('exit-pass-approvals-filter')).toBeNull());

    await fireEvent.press(screen.getByRole('radio', { name: 'Approved' }));
    await screen.findByTestId('exit-pass-approval-111');
    await fireEvent.press(await screen.findByRole('button', { name: 'Filter' }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: 'Test Restaurant' }));
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));
    await waitFor(() => expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).toMatchObject({ status: 'approved', department: ['Test Restaurant'] }));

    // Back on Pending, whose queue is one department: the filter still narrows the list, so the count and "Clear" stay.
    await fireEvent.press(screen.getByRole('radio', { name: 'Pending, 1' }));
    await waitFor(() => expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).toMatchObject({ status: 'pending', department: ['Test Restaurant'] }));
    await waitFor(() => expect(screen.queryByTestId('exit-pass-approval-111')).toBeNull());
    expect(await screen.findByRole('button', { name: 'Filter (1)' })).toBeTruthy();
    expect(screen.getByTestId('exit-pass-approvals-search')).toBeTruthy();
    // The chosen department is still in the sheet, so it can be unticked there too.
    await fireEvent.press(screen.getByRole('button', { name: 'Filter (1)' }));
    expect(await screen.findByRole('checkbox', { name: 'Test Restaurant' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('exit-pass-filter-apply'));

    await fireEvent.press(await screen.findByTestId('exit-pass-approvals-clear'));
    expect(await screen.findByTestId('exit-pass-approval-101')).toBeTruthy();
    // Nothing narrows the one-department list any more: the search and the button go, and the next request has no department.
    await waitFor(() => expect(screen.queryByTestId('exit-pass-approvals-filter')).toBeNull());
    expect(screen.queryByTestId('exit-pass-approvals-search')).toBeNull();
    await app.client.invalidateQueries({ queryKey: ['exit_pass', 'approvals'] });
    await waitFor(() => {
      const query = server.requests('GET /exit-passes/approvals').at(-1)?.query ?? {};
      expect(query).toMatchObject({ status: 'pending' });
      expect(query).not.toHaveProperty('department');
    });
    expect(await screen.findByTestId('exit-pass-approval-101')).toBeTruthy();
  });

  it('searches by name, staff ID or pass number', async () => {
    const { server } = await open({ session: 'hrHod', flow: { pending: queue(), departments: ['Test Kitchen', 'Test Restaurant'] } });
    await screen.findByTestId('exit-pass-approval-101');
    await fireEvent.changeText(screen.getByLabelText('Search passes'), 'Waiter');
    await waitFor(() => expect(server.requests('GET /exit-passes/approvals').at(-1)?.query).toMatchObject({ q: 'Waiter' }));
    await waitFor(() => expect(screen.queryByTestId('exit-pass-approval-101')).toBeNull());
    // The traveller of pass 102 is Test Waiter Two. Pass 101 can go while the list still shows its skeleton, so wait for 102
    // instead of expecting it in the same instant.
    expect(await screen.findByTestId('exit-pass-approval-102')).toBeTruthy();
  });
});
