/**
 * Access through the harness (task C-APP-AUD-03, acceptance 6 and 7): what a 403 from the server does on the three lists and pages. The
 * app's shell reads `/me` again by itself one second after a 403 (the person's rights may have changed), so these tests look for that read
 * after the refused one, and for the kit's sentence wherever the refusal lands.
 *
 * Who may write (a viewer, an inspector, a manager, an admin) is pinned per page in the flow tests of actions, issues and investigations.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { forbidden } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import type { OpenOptions } from '../../core/testing/open';
import { parseIssueSummary } from '../../schemas';
import { workKeys } from '../keys';
import { ActionDetailScreen } from '../screens/ActionDetailScreen';
import { InvestigationDetailScreen } from '../screens/InvestigationDetailScreen';
import { InvestigationsScreen } from '../screens/InvestigationsScreen';
import { IssueDetailScreen } from '../screens/IssueDetailScreen';
import { IssuesScreen } from '../screens/IssuesScreen';
import { rawAction, rawInvestigation, rawIssue } from '../testing/fixtures';
import { openWork, type OpenedWork } from '../testing/portal';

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

const NO_ACCESS = "You don't have access";
const NO_ACCESS_WRITE = "You don't have access to this.";

/** Makes one read answer 403, as the server does for a person who lost the permission. */
const refuse = (action: string): OpenOptions['portal'] => ({ overrides: { [`read:${action}`]: forbidden('Permission denied') } });

/** Every request the app made so far, in order, as "GET /me". */
const logOf = (server: OpenedWork['server']): string[] => server.requests(() => true).map((call) => `${call.method} ${call.path}`);

/** Waits until the app reads /me again after the first `refused` request. */
async function expectMeReadAgain(server: OpenedWork['server'], refused: string): Promise<void> {
  await waitFor(
    () => {
      const log = logOf(server);
      const at = log.indexOf(refused);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(log.indexOf('GET /me', at + 1)).toBeGreaterThan(at);
    },
    { timeout: 8000 },
  );
}

describe('a 403 from the server', () => {
  it('on a list shows "You don\'t have access", with no Try again, and the app reads /me again', async () => {
    const { server } = await openWork(<IssuesScreen />, { work: { issues: [rawIssue(1)] }, portal: refuse('get_issues') });
    const state = await screen.findByTestId('audit-issues-list-forbidden');
    expect(within(state).getByText(NO_ACCESS)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByTestId('audit-issue-1')).toBeNull();
    await expectMeReadAgain(server, 'GET /audit/read/get_issues');
  });

  it('on an action page shows the same state, and no comment box', async () => {
    const actions = await openWork(<ActionDetailScreen id={1} />, { work: { actions: [rawAction(1)] }, portal: refuse('get_action') });
    expect(within(await screen.findByTestId('audit-action-detail-forbidden')).getByText(NO_ACCESS)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByTestId('audit-action-composer')).toBeNull();
    await expectMeReadAgain(actions.server, 'GET /audit/read/get_action');
  });

  it('on an issue page says the same', async () => {
    const { server } = await openWork(<IssueDetailScreen id={1} />, { work: { issues: [rawIssue(1)] }, portal: refuse('get_issue') });
    expect(within(await screen.findByTestId('audit-issue-detail-forbidden')).getByText(NO_ACCESS)).toBeTruthy();
    expect(screen.queryByTestId('audit-issue-composer')).toBeNull();
    await expectMeReadAgain(server, 'GET /audit/read/get_issue');
  });

  it('on an investigation page says the same', async () => {
    const { server } = await openWork(<InvestigationDetailScreen id={1} />, { work: { investigations: [rawInvestigation(1)] }, portal: refuse('get_investigation') });
    expect(within(await screen.findByTestId('audit-investigation-detail-forbidden')).getByText(NO_ACCESS)).toBeTruthy();
    expect(screen.queryByTestId('audit-investigation-step')).toBeNull();
    await expectMeReadAgain(server, 'GET /audit/read/get_investigation');
  });

  it('on a list takes away the rows that were saved on the phone: a person who lost the right may not keep reading them', async () => {
    await openWork(<IssuesScreen />, {
      work: { issues: [rawIssue(1)] },
      portal: refuse('get_issues'),
      // What an earlier visit left in the phone's cache, put back before the screen shows, older than the cache's fresh spell so the
      // list reads again at once (a paged list keeps its pages).
      beforeShow: (app) => {
        const saved = parseIssueSummary(rawIssue(1));
        if (saved === null) throw new Error('The fixture did not read as an issue');
        // Under the list's own key (the filters are part of it, also when they are "all").
        app.client.setQueryData(workKeys.issueList({ status: 'all', category: 'all' }), { pages: [{ data: [saved], meta: {} }], pageParams: [undefined] }, { updatedAt: Date.now() - 60_000 });
      },
    });
    expect(await screen.findByTestId('audit-issues-list-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('audit-issue-1')).toBeNull();
  });

  it('on a status change says so in a toast, leaves the page as it was, and the app reads /me again', async () => {
    const { server } = await openWork(<ActionDetailScreen id={1} />, {
      work: { actions: [rawAction(1)] },
      customize: (_server, portal) => {
        portal.overrides['write:update_action_status'] = forbidden('Permission denied');
      },
    });
    await fireEvent.press(await screen.findByTestId('audit-action-status'));
    await fireEvent.press(await screen.findByRole('button', { name: 'In progress' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(NO_ACCESS_WRITE));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'In progress' })).toBeNull());
    // The page keeps what the server last said.
    expect(within(screen.getByTestId('audit-action-pills')).getByText('Open')).toBeTruthy();
    await expectMeReadAgain(server, 'POST /audit/write/update_action_status');
  });

  it('on a comment says so in a toast and keeps the words in the box', async () => {
    const { server } = await openWork(<IssueDetailScreen id={1} />, {
      work: { issues: [rawIssue(1)] },
      customize: (_server, portal) => {
        portal.overrides['write:add_issue_comment'] = forbidden('Permission denied');
      },
    });
    await screen.findByTestId('audit-issue-comments');
    await fireEvent.changeText(screen.getByTestId('audit-issue-composer-input'), 'Waiting for the supplier.');
    await fireEvent.press(screen.getByTestId('audit-issue-composer-send'));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(NO_ACCESS_WRITE));
    await waitFor(() => expect(screen.getByTestId('audit-issue-composer-input').props.value).toBe('Waiting for the supplier.'));
    await expectMeReadAgain(server, 'POST /audit/write/add_issue_comment');
  });

  it('on an investigation list is the same state as everywhere', async () => {
    const { server } = await openWork(<InvestigationsScreen />, { work: { investigations: [rawInvestigation(1)] }, portal: refuse('get_investigations') });
    expect(within(await screen.findByTestId('audit-investigations-list-forbidden')).getByText(NO_ACCESS)).toBeTruthy();
    expect(screen.queryByTestId('audit-investigation-1')).toBeNull();
    await expectMeReadAgain(server, 'GET /audit/read/get_investigations');
  });
});
