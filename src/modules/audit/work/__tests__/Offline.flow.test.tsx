/**
 * The three pages offline (task C-APP-AUD-03; the offline state of the wave's rules): opened with nothing saved, a page says that the
 * connection is missing, with Try again, instead of loading for ever; opened with what was saved, it shows that under the offline banner.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, screen, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';

import { auditKeys } from '../../keys';
import { ActionDetailScreen } from '../screens/ActionDetailScreen';
import { InvestigationDetailScreen } from '../screens/InvestigationDetailScreen';
import { IssueDetailScreen } from '../screens/IssueDetailScreen';
import { parseActionDetail, parseInvestigation, parseIssueDetail } from '../schemas';
import { rawAction, rawInvestigation, rawIssue } from '../testing/fixtures';
import { openWork } from '../testing/portal';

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

/** What the kit's error card says when there is no connection. */
const CHECK_CONNECTION = 'Check your connection and try again.';

/** What a page with nothing saved says offline: the sentence, Try again, no skeleton, and the app's offline banner. */
async function expectSaysOffline(testID: string): Promise<void> {
  const state = await screen.findByTestId(`${testID}-error`);
  expect(within(state).getByText(CHECK_CONNECTION)).toBeTruthy();
  expect(within(state).getByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(screen.queryByTestId(`${testID}-loading`)).toBeNull();
  // The app's one banner, as on the lists: the page is offline, not broken.
  const banner = screen.getByTestId('audit-offline');
  expect(within(banner).getByText('Offline')).toBeTruthy();
  expect(within(banner).getByText('You can still read what is saved.')).toBeTruthy();
}

describe('a page opened offline, with nothing saved', () => {
  it('an issue page says the connection is missing, and does not load for ever', async () => {
    await openWork(<IssueDetailScreen id={1} />, { offline: true, work: { issues: [rawIssue(1)] } });
    await expectSaysOffline('audit-issue-detail');
    expect(screen.queryByTestId('audit-issue-composer')).toBeNull();
  });

  it('an action page says the same', async () => {
    await openWork(<ActionDetailScreen id={1} />, { offline: true, work: { actions: [rawAction(1)] } });
    await expectSaysOffline('audit-action-detail');
    expect(screen.queryByTestId('audit-action-composer')).toBeNull();
  });

  it('an investigation page says the same', async () => {
    await openWork(<InvestigationDetailScreen id={1} />, { offline: true, work: { investigations: [rawInvestigation(1)] } });
    await expectSaysOffline('audit-investigation-detail');
    expect(screen.queryByTestId('audit-investigation-step')).toBeNull();
  });
});

describe('a page opened offline, with its record saved on the phone', () => {
  it('an issue page shows the saved issue under the offline banner', async () => {
    await openWork(<IssueDetailScreen id={1} />, {
      offline: true,
      work: { issues: [rawIssue(1)] },
      beforeShow: (app) => {
        const saved = parseIssueDetail(rawIssue(1, { title: 'Cold aisle door left open' }));
        if (saved === null) throw new Error('The fixture did not read as an issue');
        app.client.setQueryData(auditKeys.issue(1), { data: saved, meta: { tz: 'Indian/Maldives' } });
      },
    });
    expect(await screen.findByText('Cold aisle door left open')).toBeTruthy();
    expect(within(screen.getByTestId('audit-issue-pills')).getByText('Open')).toBeTruthy();
    expect(within(screen.getByTestId('audit-offline')).getByText('Offline')).toBeTruthy();
    expect(screen.queryByTestId('audit-issue-detail-error')).toBeNull();
    expect(screen.queryByTestId('audit-issue-detail-loading')).toBeNull();
  });

  it('an action page shows the saved action, and for its inspection says the connection is missing instead of loading for ever', async () => {
    await openWork(<ActionDetailScreen id={1} />, {
      offline: true,
      work: { actions: [rawAction(1)] },
      beforeShow: (app) => {
        const saved = parseActionDetail(rawAction(1, { title: 'Replace the pool ladder' }));
        if (saved === null) throw new Error('The fixture did not read as an action');
        // The action is saved; the inspection it came from is not on the phone.
        app.client.setQueryData(auditKeys.action(1), { data: saved, meta: { tz: 'Indian/Maldives' } });
      },
    });
    expect(await screen.findByText('Replace the pool ladder')).toBeTruthy();
    expect(within(screen.getByTestId('audit-offline')).getByText('Offline')).toBeTruthy();
    const inspection = await screen.findByTestId('audit-action-inspection-error');
    expect(within(inspection).getByText(CHECK_CONNECTION)).toBeTruthy();
    expect(screen.queryByTestId('audit-action-inspection-gone')).toBeNull();
  });

  it('an investigation page shows the saved investigation under the offline banner', async () => {
    await openWork(<InvestigationDetailScreen id={1} />, {
      offline: true,
      work: { investigations: [rawInvestigation(1)] },
      beforeShow: (app) => {
        const saved = parseInvestigation(rawInvestigation(1, { title: 'Why the chiller tripped' }));
        if (saved === null) throw new Error('The fixture did not read as an investigation');
        app.client.setQueryData(auditKeys.investigation(1), { data: saved, meta: { tz: 'Indian/Maldives' } });
      },
    });
    expect(await screen.findByText('Why the chiller tripped')).toBeTruthy();
    expect(within(screen.getByTestId('audit-offline')).getByText('Offline')).toBeTruthy();
    expect(screen.queryByTestId('audit-investigation-detail-error')).toBeNull();
  });
});
