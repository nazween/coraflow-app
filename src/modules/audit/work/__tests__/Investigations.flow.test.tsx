/**
 * Investigations through the harness (task C-APP-AUD-03, acceptance 5, 6 and 7): the list with its counted status chips and the filter the
 * phone applies, starting one with the fields of the website's form, moving it one step, editing it, deleting it behind a destructive
 * confirm. Who may write decides what each page offers.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden, validationFailed } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { rawUser } from '../../core/testing/fixtures';
import { ADMIN_CAPS, INSPECTOR_CAPS, MANAGER_CAPS, VIEWER_CAPS } from '../../core/testing/open';
import { InvestigationDetailScreen } from '../screens/InvestigationDetailScreen';
import { InvestigationsScreen } from '../screens/InvestigationsScreen';
import { rawEvidence, rawInvestigation, rawIssue } from '../testing/fixtures';
import { openWork, type OpenWorkOptions } from '../testing/portal';

configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

const rows = () => [
  rawInvestigation(1, { title: 'Why the chiller tripped', severity: 'critical', status: 'in_progress', issue_id: 5, issue_title: 'Test issue 5', root_cause_category: 'Equipment', created_at: '2026-11-20 11:00:00' }),
  rawInvestigation(2, { title: 'Guest slip by the pool', severity: 'high', status: 'open', lead_user_id: null, lead_name: null, created_at: '2026-11-21 11:00:00' }),
  rawInvestigation(3, { title: 'Late breakfast delivery', severity: 'medium', status: 'closed', created_at: '2026-11-19 11:00:00' }),
];

const USERS = [rawUser(7), rawUser(8)];

// A manager by default (the write permission of investigations); the permission tests say otherwise.
const base = (options: OpenWorkOptions): OpenWorkOptions => ({ caps: MANAGER_CAPS, portal: { users: USERS }, ...options });
const openList = (options: OpenWorkOptions = {}) => openWork(<InvestigationsScreen />, base(options));
const openDetail = (id: number, options: OpenWorkOptions = {}) => openWork(<InvestigationDetailScreen id={id} />, base(options));

const rowIds = () => screen.getAllByTestId(/^audit-investigation-\d+$/).map((node) => node.props.testID);

describe('the list', () => {
  it('lists the investigations newest first, each with its issue, its lead, its status and its severity', async () => {
    await openList({ work: { investigations: rows() } });
    expect(await screen.findByTestId('audit-investigation-2')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Investigations' })).toBeTruthy();
    expect(rowIds()).toEqual(['audit-investigation-2', 'audit-investigation-1', 'audit-investigation-3']);
    const first = screen.getByTestId('audit-investigation-1');
    expect(within(first).getByText('Why the chiller tripped')).toBeTruthy();
    expect(within(first).getByText('Test issue 5 · Lead Test Person 7')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-1-status')).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-3-status')).getByText('Closed')).toBeTruthy();
    expect(within(first).getByText('Critical')).toBeTruthy();
    expect(within(first).getByText('Equipment')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-2')).queryByText(/^Lead /)).toBeNull();
  });

  it('reads the list once: the counts of the chips and the rows come from the same answer', async () => {
    const { server } = await openList({ work: { investigations: rows() } });
    await screen.findByTestId('audit-investigation-2');
    await waitFor(() => expect(within(screen.getByTestId('audit-investigations-status-open')).getByText('1')).toBeTruthy());
    expect(within(screen.getByTestId('audit-investigations-status-in_progress')).getByText('1')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigations-status-closed')).getByText('1')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigations-status-review')).getByText('0')).toBeTruthy();
    expect(server.requests('GET /audit/read/get_investigations')).toHaveLength(1);
    expect(server.requests('GET /audit/read/get_investigations')[0].query).toEqual({});
  });

  it('filters by status on the phone, because the server takes no filter', async () => {
    const { server } = await openList({ work: { investigations: rows() } });
    await screen.findByTestId('audit-investigation-2');
    await fireEvent.press(screen.getByTestId('audit-investigations-status-open'));
    await waitFor(() => expect(rowIds()).toEqual(['audit-investigation-2']));
    await fireEvent.press(screen.getByTestId('audit-investigations-status-review'));
    expect(await screen.findByText('No investigations match')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-investigations-status-all'));
    await waitFor(() => expect(rowIds()).toHaveLength(3));
    expect(server.requests('GET /audit/read/get_investigations')).toHaveLength(1);
  });

  it('asks the server again on a pull to refresh, also within the stale time of the first read', async () => {
    const { server, work } = await openList({ work: { investigations: rows() } });
    await screen.findByTestId('audit-investigation-2');
    expect(server.requests('GET /audit/read/get_investigations')).toHaveLength(1);
    // Someone starts one on the website a moment later.
    work.investigations.push(rawInvestigation(4, { title: 'Door left open', status: 'open', created_at: '2026-11-22 11:00:00' }));
    await act(async () => {
      await screen.getByTestId('audit-investigations-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => expect(server.requests('GET /audit/read/get_investigations')).toHaveLength(2));
    expect(await screen.findByTestId('audit-investigation-4')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-4')).getByText('Door left open')).toBeTruthy();
    // The counts of the chips come from the same new answer.
    await waitFor(() => expect(within(screen.getByTestId('audit-investigations-status-open')).getByText('2')).toBeTruthy());
  });

  it('opens an investigation when its row is pressed', async () => {
    const { app } = await openList({ work: { investigations: rows() } });
    await fireEvent.press(await screen.findByTestId('audit-investigation-1'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/investigations/1');
  });
});

describe('start an investigation', () => {
  it('sends the fields of the website\'s form, with the linked issue and the lead', async () => {
    const { server } = await openList({ work: { investigations: [], issues: [rawIssue(5), rawIssue(6, { status: 'resolved' })] } });
    expect(await screen.findByText('No investigations yet')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-investigations-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-investigation-form-title'), 'Why the chiller tripped');
    await fireEvent.press(screen.getByTestId('audit-investigation-form-severity-critical'));

    // The linked issue: a step of the same sheet, with each issue's status under it.
    await fireEvent.press(screen.getByTestId('audit-investigation-form-issue'));
    expect(await screen.findByTestId('audit-investigation-form-issues-option-5')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-form-issues-option-6')).getByText('Resolved')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('audit-investigation-form-issues-search'), 'chiller');
    expect(await screen.findByTestId('audit-investigation-form-issues-none')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('audit-investigation-form-issues-search'), '');
    await fireEvent.press(await screen.findByTestId('audit-investigation-form-issues-option-5'));
    await waitFor(() => expect(within(screen.getByTestId('audit-investigation-form-issue')).getByText('Test issue 5')).toBeTruthy());

    // The lead: the core's picker over the people with an audit role.
    await fireEvent.press(screen.getByTestId('audit-investigation-form-lead'));
    await fireEvent.press(await screen.findByTestId('audit-investigation-form-picker-row-TEST0007'));
    await waitFor(() => expect(within(screen.getByTestId('audit-investigation-form-lead')).getByText('Test Person 7')).toBeTruthy());
    expect(screen.getByTestId('audit-investigation-form-title').props.value).toBe('Why the chiller tripped');

    await fireEvent.changeText(screen.getByTestId('audit-investigation-form-description'), 'Trip at 02:10.');
    await fireEvent.press(screen.getByTestId('audit-investigation-form-root-cause-category-Equipment'));
    await fireEvent.changeText(screen.getByTestId('audit-investigation-form-root-cause'), 'The relay stuck.');
    await fireEvent.changeText(screen.getByTestId('audit-investigation-form-resolution'), 'Relay replaced.');

    await fireEvent.press(screen.getByTestId('audit-investigation-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_investigation')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/save_investigation');
    expect(sent.body).toEqual({
      title: 'Why the chiller tripped',
      severity: 'critical',
      issue_id: 5,
      lead_user_id: 7,
      description: 'Trip at 02:10.',
      root_cause_category: 'Equipment',
      root_cause_description: 'The relay stuck.',
      resolution: 'Relay replaced.',
    });
    expect(sent.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Investigation started'));
    expect(await screen.findByTestId('audit-investigation-1000')).toBeTruthy();
  });

  it('starts one with nothing linked and no lead, as null', async () => {
    const { server } = await openList({ work: { investigations: [] } });
    await screen.findByText('No investigations yet');
    await fireEvent.press(screen.getByTestId('audit-investigations-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-investigation-form-title'), 'Late breakfast delivery');
    await fireEvent.press(screen.getByTestId('audit-investigation-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_investigation')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_investigation')[0].body).toEqual({
      title: 'Late breakfast delivery',
      severity: 'medium',
      issue_id: null,
      lead_user_id: null,
      description: '',
      root_cause_category: null,
      root_cause_description: '',
      resolution: '',
    });
  });

  it('puts the server\'s field message under the input it is about', async () => {
    await openList({
      work: { investigations: [] },
      customize: (_server, portal) => {
        portal.overrides['write:save_investigation'] = validationFailed({ resolution: ['Say what was done.'] });
      },
    });
    await screen.findByText('No investigations yet');
    await fireEvent.press(screen.getByTestId('audit-investigations-new'));
    await fireEvent.changeText(await screen.findByTestId('audit-investigation-form-title'), 'Why the chiller tripped');
    await fireEvent.press(screen.getByTestId('audit-investigation-form-save'));
    expect(await screen.findByText('Say what was done.')).toBeTruthy();
  });
});

describe('the detail', () => {
  const full = () =>
    rawInvestigation(1, {
      title: 'Why the chiller tripped',
      severity: 'critical',
      status: 'open',
      issue_id: 5,
      issue_title: 'Test issue 5',
      description: 'Trip at 02:10.',
      root_cause_category: 'Equipment',
      root_cause_description: 'The relay stuck.',
      resolution: 'Relay replaced.',
    });

  it('shows the investigation: who leads it, the issue, and the three texts of the form', async () => {
    await openDetail(1, { work: { investigations: [full()], evidence: [rawEvidence(8, { investigation_id: 1 })] } });
    expect(await screen.findByLabelText('Lead: Test Person 7')).toBeTruthy();
    expect(screen.getByLabelText('Linked issue: Test issue 5')).toBeTruthy();
    expect(screen.getByText('Trip at 02:10.')).toBeTruthy();
    expect(screen.getByText('The relay stuck.')).toBeTruthy();
    expect(screen.getByText('Relay replaced.')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-pills')).getByText('Open')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-pills')).getByText('Critical')).toBeTruthy();
    expect(within(screen.getByTestId('audit-investigation-evidence-8')).getByText('Test evidence')).toBeTruthy();
  });

  it('moves it one step with the website\'s button: Start sends save_investigation with the next status, the linked issue and the lead', async () => {
    const { server, work } = await openDetail(1, { work: { investigations: [full()] } });
    const step = await screen.findByTestId('audit-investigation-step');
    expect(within(step).getByText('Start')).toBeTruthy();
    await fireEvent.press(step);
    // The two fields as the server last told them, and no other: a form field would write the phone's copy over a newer edit.
    await waitFor(() =>
      expect(server.requests('POST /audit/write/save_investigation')[0]?.body).toEqual({
        id: 1,
        status: 'in_progress',
        issue_id: 5,
        lead_user_id: 7,
      }),
    );
    // The lead and the linked issue are still there afterwards. (The website's own button sends only the id and the status, which
    // empties them on the server.)
    expect(work.investigations[0]).toMatchObject({ id: 1, status: 'in_progress', severity: 'critical', issue_id: 5, lead_user_id: 7, root_cause_category: 'Equipment' });
    await waitFor(() => expect(within(screen.getByTestId('audit-investigation-pills')).getByText('In progress')).toBeTruthy());
    // The page read it again: the next step is the website's next button.
    await waitFor(() => expect(within(screen.getByTestId('audit-investigation-step')).getByText('Submit review')).toBeTruthy());
  });

  it('leaves a field that is null out of the step, and keeps what the investigation holds', async () => {
    const { server, work } = await openDetail(2, { work: { investigations: [rawInvestigation(2, { status: 'in_progress', lead_user_id: null, lead_name: null })] } });
    await fireEvent.press(await screen.findByTestId('audit-investigation-step'));
    await waitFor(() =>
      expect(server.requests('POST /audit/write/save_investigation')[0]?.body).toEqual({
        id: 2,
        status: 'review',
      }),
    );
    expect(work.investigations[0]).toMatchObject({ id: 2, status: 'review', title: 'Test investigation 2', issue_id: null, lead_user_id: null });
  });

  it('asks before Close, and sends nothing when the person cancels', async () => {
    const { server, work } = await openDetail(3, { work: { investigations: [rawInvestigation(3, { status: 'review' })] } });
    const step = await screen.findByTestId('audit-investigation-step');
    expect(within(step).getByText('Close')).toBeTruthy();
    await fireEvent.press(step);
    expect(await screen.findByText('Close this investigation?')).toBeTruthy();
    expect(screen.getByText('A closed investigation cannot be reopened.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests('POST /audit/write/save_investigation')).toHaveLength(0);
    expect(work.investigations[0]).toMatchObject({ id: 3, status: 'review' });
  });

  it('closes the investigation once Close is confirmed: one save_investigation with the status closed', async () => {
    const { server, work } = await openDetail(3, { work: { investigations: [rawInvestigation(3, { status: 'review' })] } });
    await fireEvent.press(await screen.findByTestId('audit-investigation-step'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Close investigation' }));
    await waitFor(() => expect(server.applied('POST /audit/write/save_investigation')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_investigation')).toHaveLength(1);
    expect(server.requests('POST /audit/write/save_investigation')[0].body).toMatchObject({ id: 3, status: 'closed' });
    expect(work.investigations[0]).toMatchObject({ id: 3, status: 'closed' });
    await waitFor(() => expect(within(screen.getByTestId('audit-investigation-pills')).getByText('Closed')).toBeTruthy());
  });

  it('edits the investigation without touching its status', async () => {
    const { server } = await openDetail(1, { work: { investigations: [{ ...full(), status: 'review' }] } });
    await fireEvent.press(await screen.findByTestId('audit-investigation-edit'));
    const title = await screen.findByTestId('audit-investigation-form-title');
    expect(title.props.value).toBe('Why the chiller tripped');
    expect(screen.getByTestId('audit-investigation-form-resolution').props.value).toBe('Relay replaced.');
    await fireEvent.changeText(title, 'Why the chiller tripped, revised');
    await fireEvent.press(screen.getByTestId('audit-investigation-form-save'));
    await waitFor(() => expect(server.applied('POST /audit/write/save_investigation')).toHaveLength(1));
    const body = server.requests('POST /audit/write/save_investigation')[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ id: 1, title: 'Why the chiller tripped, revised', severity: 'critical', issue_id: 5, lead_user_id: 7, root_cause_category: 'Equipment' });
    expect(body).not.toHaveProperty('status');
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Investigation saved'));
  });
});

describe('delete', () => {
  const adminOpen = (options: OpenWorkOptions = {}) => openDetail(1, { caps: ADMIN_CAPS, work: { investigations: [rawInvestigation(1)] }, ...options });

  it('asks first, in a destructive sheet, and sends nothing when the person cancels', async () => {
    const { server } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-investigation-delete'));
    expect(await screen.findByText('Delete this investigation?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(server.requests('POST /audit/write/delete_investigation')).toHaveLength(0);
  });

  it('deletes the investigation once it is confirmed, tells the person, and goes back', async () => {
    const { server, work, app } = await adminOpen();
    await fireEvent.press(await screen.findByTestId('audit-investigation-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.applied('POST /audit/write/delete_investigation')).toHaveLength(1));
    expect(server.requests('POST /audit/write/delete_investigation')[0].body).toEqual({ id: 1 });
    expect(work.investigations).toEqual([]);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Investigation deleted'));
    await waitFor(() => expect((app.router?.back.mock.calls.length ?? 0) + (app.router?.replace.mock.calls.length ?? 0)).toBeGreaterThan(0));
  });

  it('says the person has no access when the server refuses with 403', async () => {
    await adminOpen({
      customize: (_server, portal) => {
        portal.overrides['write:delete_investigation'] = forbidden('Permission denied');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-investigation-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe("You don't have access to do that."));
    expect(screen.getByTestId('audit-investigation-delete')).toBeTruthy();
  });
});

describe('who may write', () => {
  it('a viewer sees the list, with no New button', async () => {
    await openList({ caps: VIEWER_CAPS, work: { investigations: rows() } });
    await screen.findByTestId('audit-investigation-1');
    expect(screen.queryByTestId('audit-investigations-new')).toBeNull();
  });

  it('a viewer sees the page read-only: no step, no Edit, no Delete', async () => {
    await openDetail(1, { caps: VIEWER_CAPS, work: { investigations: [rawInvestigation(1)] } });
    await screen.findByTestId('audit-investigation-pills');
    for (const testID of ['audit-investigation-edit', 'audit-investigation-step', 'audit-investigation-delete']) expect(screen.queryByTestId(testID)).toBeNull();
  });

  it('an inspector holds no permission for investigations: the list has no New button', async () => {
    await openList({ caps: INSPECTOR_CAPS, work: { investigations: rows() } });
    await screen.findByTestId('audit-investigation-1');
    expect(screen.queryByTestId('audit-investigations-new')).toBeNull();
  });

  it('an inspector sees the page read-only: no step, no Edit, no Delete', async () => {
    await openDetail(1, { caps: INSPECTOR_CAPS, work: { investigations: [rawInvestigation(1)] } });
    await screen.findByTestId('audit-investigation-pills');
    for (const testID of ['audit-investigation-edit', 'audit-investigation-step', 'audit-investigation-delete']) expect(screen.queryByTestId(testID)).toBeNull();
  });

  it('a manager gets the New button', async () => {
    await openList({ caps: MANAGER_CAPS, work: { investigations: rows() } });
    await screen.findByTestId('audit-investigation-1');
    expect(screen.getByTestId('audit-investigations-new')).toBeTruthy();
  });

  it('a manager gets the step button and Edit on the page, and no Delete', async () => {
    await openDetail(1, { caps: MANAGER_CAPS, work: { investigations: [rawInvestigation(1)] } });
    await screen.findByTestId('audit-investigation-step');
    expect(screen.getByTestId('audit-investigation-edit')).toBeTruthy();
    expect(screen.queryByTestId('audit-investigation-delete')).toBeNull();
  });

  it('an admin sees Delete on the page', async () => {
    await openDetail(1, { caps: ADMIN_CAPS, work: { investigations: [rawInvestigation(1)] } });
    expect(await screen.findByTestId('audit-investigation-delete')).toBeTruthy();
  });
});
