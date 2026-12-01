/**
 * Change notices through the harness (task C-APP-AUD-03, acceptance 7): the lists and the pages of this task read again on an audit notice
 * of their own entity, the way the relay sends it over the socket, and leave everything else alone. The keys are the core's
 * (`auditNoticeKeys`), so this pins that my screens read under those keys.
 */
import React, { useEffect, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, configure, screen, waitFor, within } from '@testing-library/react-native';
import { useIsRestoring } from '@tanstack/react-query';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, fakeNotice, fakeSocket, renderWithApp, type FakeServer } from '@/testing';

import auditManifest from '../../module';
import { INSPECTOR_CAPS, MANAGER_CAPS } from '../../core/testing/open';
import { installAuditRoutes } from '../../core/testing/portal';
import { ActionDetailScreen } from '../screens/ActionDetailScreen';
import { ActionsScreen } from '../screens/ActionsScreen';
import { InvestigationDetailScreen } from '../screens/InvestigationDetailScreen';
import { InvestigationsScreen } from '../screens/InvestigationsScreen';
import { IssueDetailScreen } from '../screens/IssueDetailScreen';
import { IssuesScreen } from '../screens/IssuesScreen';
import { rawAction, rawInvestigation, rawIssue } from '../testing/fixtures';
import { installWork, type WorkState } from '../testing/portal';

jest.mock('pusher-js/react-native', () => jest.requireActual('@/testing/socket').pusherModule);

configure({ asyncUtilTimeout: 15000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

beforeEach(() => {
  resetNetMonitor();
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

/**
 * The same gate the core's `openScreen` uses: the screen is held back until the saved query cache is restored, and what was restored for
 * this module is dropped, so one test never shows the saved data of the test before. It is written out here because the realtime switch
 * (`noJitter`) is an option of the harness itself that the core's helper does not pass on.
 */
const gate = {
  open: false,
  restoring: true,
  listeners: new Set<() => void>(),
  subscribe(listener: () => void) {
    gate.listeners.add(listener);
    return () => {
      gate.listeners.delete(listener);
    };
  },
  release() {
    gate.open = true;
    for (const listener of [...gate.listeners]) listener();
  },
};

function Late({ children }: { children: ReactNode }) {
  const open = useSyncExternalStore(gate.subscribe, () => gate.open, () => gate.open);
  const restoring = useIsRestoring();
  useEffect(() => {
    gate.restoring = restoring;
  }, [restoring]);
  return open ? <>{children}</> : null;
}

interface Live {
  server: FakeServer;
  work: WorkState;
  socket: ReturnType<typeof fakeSocket>;
}

/** How many times the app read one gateway action. */
const reads = (server: FakeServer, action: string): number => server.requests(`GET /audit/read/${action}`).length;

/** Opens one screen with the relay's socket live, as a manager (so every page offers everything) unless `caps` says otherwise. */
async function openLive(element: ReactElement, work: Partial<WorkState> = {}, caps: readonly string[] = MANAGER_CAPS): Promise<Live> {
  const server = createFakeServer();
  const portal = installAuditRoutes(server, {});
  const state = installWork(server, portal, work);

  gate.open = false;
  gate.restoring = true;
  const app = await renderWithApp(<Late>{element}</Late>, {
    session: 'employee',
    caps,
    server,
    manifests: [auditManifest],
    settings: { realtime: { versions: true, socket: true, host: 'relay.test', key: 'k' } },
    noJitter: true,
  });
  await waitFor(() => {
    if (gate.restoring) throw new Error('The saved query cache is still being restored');
  });
  app.client.removeQueries({ queryKey: [auditManifest.id] });
  await act(async () => {
    gate.release();
  });
  await app.flush();
  const socket = fakeSocket(app.me?.user.id ?? 0);
  socket.connect();
  await waitFor(() => expect(socket.live).toBe(true));
  return { server, work: state, socket };
}

describe('the lists read again on a notice of their entity', () => {
  it('actions: a notice about one action makes the list read again and show what changed', async () => {
    const { server, work, socket } = await openLive(<ActionsScreen />, { actions: [rawAction(1), rawAction(2)] });
    await screen.findByTestId('audit-action-1');
    const before = reads(server, 'get_actions');

    work.actions[0].title = 'Replace the pool ladder, today';
    socket.emit([fakeNotice('audit', 'action', 1, 'updated')]);

    expect(await screen.findByText('Replace the pool ladder, today')).toBeTruthy();
    await waitFor(() => expect(reads(server, 'get_actions')).toBe(before + 1));
  });

  it('issues: a notice about an issue makes the list read again', async () => {
    const { server, work, socket } = await openLive(<IssuesScreen />, { issues: [rawIssue(1)] });
    await screen.findByTestId('audit-issue-1');
    const before = reads(server, 'get_issues');

    work.issues.push(rawIssue(2, { title: 'Wet floor by the pool' }));
    socket.emit([fakeNotice('audit', 'issue', 2, 'created')]);

    expect(await screen.findByTestId('audit-issue-2')).toBeTruthy();
    await waitFor(() => expect(reads(server, 'get_issues')).toBe(before + 1));
  });

  it('investigations: a notice makes the list read again, once for the rows and the counts of the chips', async () => {
    const { server, work, socket } = await openLive(<InvestigationsScreen />, { investigations: [rawInvestigation(1)] });
    await screen.findByTestId('audit-investigation-1');
    const before = reads(server, 'get_investigations');

    work.investigations.push(rawInvestigation(2, { title: 'Guest slip by the pool' }));
    socket.emit([fakeNotice('audit', 'investigation', 2, 'updated')]);

    expect(await screen.findByTestId('audit-investigation-2')).toBeTruthy();
    // One answer serves the rows and the chips: Open went from 1 to 2.
    await waitFor(() => expect(within(screen.getByTestId('audit-investigations-status-open')).getByText('2')).toBeTruthy());
    await waitFor(() => expect(reads(server, 'get_investigations')).toBe(before + 1));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(reads(server, 'get_investigations')).toBe(before + 1);
  });

  it('leaves the other lists alone: a notice about an action does not make the issues list read again', async () => {
    const { server, socket } = await openLive(<IssuesScreen />, { issues: [rawIssue(1)], actions: [rawAction(1)] });
    await screen.findByTestId('audit-issue-1');
    const before = reads(server, 'get_issues');
    socket.emit([fakeNotice('audit', 'action', 1, 'updated')]);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(reads(server, 'get_issues')).toBe(before);
  });

  it('reads again on a notice with no id, which means the whole list changed', async () => {
    const { work, socket } = await openLive(<ActionsScreen />, { actions: [rawAction(1)] });
    await screen.findByTestId('audit-action-1');
    work.actions.push(rawAction(2, { title: 'Log the fridge temperatures' }));
    socket.emit([fakeNotice('audit', 'action', null, 'updated')]);
    expect(await screen.findByTestId('audit-action-2')).toBeTruthy();
  });
});

describe('the pages read again on a notice about their record', () => {
  it('an action page shows a change another phone made to the action', async () => {
    const { server, work, socket } = await openLive(<ActionDetailScreen id={1} />, { actions: [rawAction(1)] });
    await screen.findByTestId('audit-action-pills');
    const before = reads(server, 'get_action');

    work.actions[0].status = 'completed';
    work.actions[0].completed_at = '2026-11-25 09:00:00';
    socket.emit([fakeNotice('audit', 'action', 1, 'updated')]);

    await waitFor(() => expect(within(screen.getByTestId('audit-action-pills')).getByText('Completed')).toBeTruthy());
    expect(reads(server, 'get_action')).toBe(before + 1);
  });

  it('an action page shows a comment another phone added', async () => {
    const { work, socket } = await openLive(<ActionDetailScreen id={1} />, {
      actions: [rawAction(1)],
      actionComments: [{ id: 8, action_id: 1, user_id: 7, comment: 'Ordered the part', created_at: '2026-11-25 09:00:00', user_name: 'Test Person 7' }],
    });
    expect(await screen.findByText('Ordered the part')).toBeTruthy();
    work.actionComments.push({ id: 9, action_id: 1, user_id: 8, comment: 'It has arrived', created_at: '2026-11-25 09:30:00', user_name: 'Test Person 8' });
    socket.emit([fakeNotice('audit', 'action', 1, 'updated')]);
    expect(await screen.findByText('It has arrived')).toBeTruthy();
  });

  it('an action page reads its history again on a notice about that action, and on no other audit notice', async () => {
    const changed = (id: number, status: string, at: string) => ({ id, user_id: 7, user_name: 'Test Person 7', action: 'action_status_changed', resource_type: 'action', resource_id: 1, details_json: JSON.stringify({ status }), created_at: at });
    const { server, work, socket } = await openLive(<ActionDetailScreen id={1} />, { actions: [rawAction(1)], activity: [changed(12, 'in_progress', '2026-11-25 09:00:00')] });
    expect(await screen.findByText('Status changed to In progress')).toBeTruthy();
    const before = reads(server, 'get_activity_log');

    // Other phones work on an inspection, on an issue and on another action: the log is not read again for this page.
    socket.emit([fakeNotice('audit', 'inspection', 31, 'updated')]);
    socket.emit([fakeNotice('audit', 'issue', 5, 'updated')]);
    socket.emit([fakeNotice('audit', 'action', 2, 'updated')]);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(reads(server, 'get_activity_log')).toBe(before);

    // This action changes: the page reads it, and its history, again.
    work.activity.unshift(changed(13, 'completed', '2026-11-25 09:30:00'));
    socket.emit([fakeNotice('audit', 'action', 1, 'updated')]);
    expect(await screen.findByText('Status changed to Completed')).toBeTruthy();
    await waitFor(() => expect(reads(server, 'get_activity_log')).toBe(before + 1));
  });

  it('an issue page shows a change another phone made to the issue', async () => {
    const { server, work, socket } = await openLive(<IssueDetailScreen id={1} />, { issues: [rawIssue(1)] });
    await screen.findByTestId('audit-issue-pills');
    const before = reads(server, 'get_issue');

    work.issues[0].status = 'resolved';
    socket.emit([fakeNotice('audit', 'issue', 1, 'updated')]);

    await waitFor(() => expect(within(screen.getByTestId('audit-issue-pills')).getByText('Resolved')).toBeTruthy());
    expect(reads(server, 'get_issue')).toBe(before + 1);
  });

  it('an investigation page shows a change another phone made to the investigation', async () => {
    const { server, work, socket } = await openLive(<InvestigationDetailScreen id={1} />, { investigations: [rawInvestigation(1)] });
    await screen.findByTestId('audit-investigation-pills');
    const before = reads(server, 'get_investigation');

    work.investigations[0].status = 'closed';
    socket.emit([fakeNotice('audit', 'investigation', 1, 'updated')]);

    await waitFor(() => expect(within(screen.getByTestId('audit-investigation-pills')).getByText('Closed')).toBeTruthy());
    expect(reads(server, 'get_investigation')).toBe(before + 1);
  });

  it('a notice about another entity leaves the page alone', async () => {
    const { server, socket } = await openLive(<ActionDetailScreen id={1} />, { actions: [rawAction(1)] });
    await screen.findByTestId('audit-action-pills');
    const before = reads(server, 'get_action');
    socket.emit([fakeNotice('audit', 'issue', 5, 'updated')]);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(reads(server, 'get_action')).toBe(before);
  });

  it('keeps working for an inspector, who may write actions and issues but not investigations', async () => {
    const { work, socket } = await openLive(<IssuesScreen />, { issues: [rawIssue(1)] }, INSPECTOR_CAPS);
    await screen.findByTestId('audit-issue-1');
    work.issues[0].title = 'Wet floor by the pool, mopped';
    socket.emit([fakeNotice('audit', 'issue', 1, 'updated')]);
    expect(await screen.findByText('Wet floor by the pool, mopped')).toBeTruthy();
  });
});
