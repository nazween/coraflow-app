/**
 * The audit home through the harness (acceptance 4 and 10, and the states of plan 9.6): the four count widgets, the recent inspections with a
 * tab per template family, the schedules that are due, the recent activity and the section menu that follows the capabilities.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { busy, forbidden, ok } from '@/testing';
import { flat } from '@/ui/primitives/testing';

import { AuditHomeScreen } from '../core/AuditHomeScreen';
import { ADMIN_CAPS, INSPECTOR_CAPS, MANAGER_CAPS, VIEWER_CAPS, openScreen, type OpenOptions } from '../core/testing/open';
import { TEST_META, rawActivity, rawInspection, rawSchedule } from '../core/testing/portal';
import { asOfText } from '../core/format';
import { auditKeys } from '../keys';
import { parseDashboard } from '../schemas';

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

const inspections = () => [
  rawInspection(1, { template_id: 1, template_name: 'Manager on Duty', started_at: '2026-11-22 09:30:00' }),
  rawInspection(2, {
    template_id: 2,
    template_name: 'Snagging',
    status: 'completed',
    score: '92.50',
    villa_selection: 'BV',
    started_at: '2026-11-21 10:00:00',
    completed_at: '2026-11-21 11:00:00',
    location_name: 'Beach Villa 101',
  }),
  rawInspection(3, { template_id: 3, template_name: 'Minibar Checklist', status: 'completed', score: 61, started_at: '2026-11-20 08:00:00', completed_at: '2026-11-20 08:40:00' }),
];

const base = (): OpenOptions['portal'] => ({
  inspections: inspections(),
  actions: [
    { id: 1, title: 'Mop the lobby', status: 'open' },
    { id: 2, title: 'Fix the door', status: 'in_progress' },
    { id: 3, title: 'Paint the rail', status: 'completed' },
  ],
  schedules: [
    rawSchedule(1, { title: 'Morning walk', template_id: 1, template_name: 'Manager on Duty', next_due: '2026-11-20 09:00:00', assigned_name: 'Test Inspector' }),
    rawSchedule(2, { title: 'Minibar round', template_id: 3, template_name: 'Minibar Checklist', next_due: '2099-01-01 09:00:00', assigned_name: null }),
  ],
  activity: [
    rawActivity(1, { action: 'inspection_completed', created_at: '2026-11-21 11:00:00' }),
    rawActivity(2, { action: 'template_saved', user_name: 'Test Admin', created_at: '2026-11-20 08:00:00' }),
  ],
});

const open = (options: OpenOptions = {}) => openScreen(<AuditHomeScreen />, { portal: base(), ...options });

/**
 * The shape of the first grey bar of the skeleton inside the element with the testID: how wide, how tall, how round. A skeleton bar is
 * hidden from screen readers (the row says "Loading" as a whole), so the hidden elements are included here.
 */
const leadingShapeOf = (testID: string) => {
  const bar = screen.getAllByTestId('skeleton', { includeHiddenElements: true }).find((candidate) => {
    for (let node = candidate.parent; node; node = node.parent) if (node.props.testID === testID) return true;
    return false;
  });
  const { width, height, borderRadius } = flat(bar?.props.style);
  return { width, height, borderRadius };
};

describe('the count widgets', () => {
  it('shows this month\'s inspections, the average score, the open actions and the active templates', async () => {
    await open();
    expect(await screen.findByLabelText(/^Inspections this month: 3/)).toBeTruthy();
    expect(screen.getByLabelText(/^Average score: 76\.8 percent/)).toBeTruthy();
    // Only the open and in-progress actions count.
    expect(screen.getByLabelText(/^Open actions: 2/)).toBeTruthy();
    // The draft template is not active.
    expect(screen.getByLabelText(/^Active templates: 3/)).toBeTruthy();
  });

  it('says there is no average yet instead of 0%, and 0 for the counts, on a quiet month', async () => {
    await open({ portal: { inspections: [], actions: [], schedules: [], activity: [] } });
    // The value and the caption are different words, so a screen reader does not hear the same sentence twice.
    expect(await screen.findByLabelText(/^Average score: no average yet, no completed inspections yet\.?$/)).toBeTruthy();
    expect(screen.getByLabelText(/^Inspections this month: 0/)).toBeTruthy();
    expect(screen.getByLabelText(/^Open actions: 0/)).toBeTruthy();
    // What the dash means is written under it, for somebody who does not use a screen reader.
    expect(within(screen.getByTestId('audit-widget-score')).getByText('no completed inspections yet')).toBeTruthy();
  });

  it('has a heading over the counts that says how fresh they are', async () => {
    const { app } = await open();
    const heading = await screen.findByTestId('audit-glance-section');
    expect(within(heading).getByRole('header', { name: 'At a glance' })).toBeTruthy();
    // The time is the Maldives clock of the moment the answer was read, not the phone's own zone.
    const read = app.client.getQueryState(auditKeys.dashboard())?.dataUpdatedAt ?? 0;
    expect(within(heading).getByText(/^as of \d\d:\d\d$/)).toBeTruthy();
    expect(within(heading).getByText(/^as of /).props.children).toBe(`as of ${asOfText(read)}`);
  });

  it('keeps saying when the numbers were read while the phone is offline', async () => {
    await open({
      offline: true,
      beforeShow: (app) => {
        app.client.setQueryData(auditKeys.dashboard(), {
          data: parseDashboard({ inspections_this_month: 5, avg_score: 80, open_actions: 1, active_templates: 2, recent_inspections: [], recent_by_template: {}, recent_activity: [] }),
          meta: TEST_META,
        });
      },
    });
    await screen.findByTestId('audit-glance-section');
    expect(within(screen.getByTestId('audit-glance-section')).getByText(/^as of \d\d:\d\d$/)).toBeTruthy();
  });
});

describe('recent inspections', () => {
  it('has a tab per template family the server returns, starting with All', async () => {
    await open();
    const tabs = await screen.findByTestId('audit-recent-tabs');
    for (const label of ['All inspections', 'Manager on Duty inspections', 'Snagging inspections', 'Minibar checklist inspections']) {
      expect(within(tabs).getByRole('radio', { name: label })).toBeTruthy();
    }
  });

  it('lists every recent inspection under All, with a status pill and a score', async () => {
    await open();
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
    expect(screen.getByTestId('audit-inspection-2')).toBeTruthy();
    expect(within(screen.getByTestId('audit-inspection-status-1')).getByText('In progress')).toBeTruthy();
    expect(within(screen.getByTestId('audit-inspection-status-2')).getByText('Completed')).toBeTruthy();
    // 92.5 is shown as a whole percentage; an inspection with no score yet has no score pill.
    expect(within(screen.getByTestId('audit-inspection-score-2')).getByText('93%')).toBeTruthy();
    expect(within(screen.getByTestId('audit-inspection-score-3')).getByText('61%')).toBeTruthy();
    expect(screen.queryByTestId('audit-inspection-score-1')).toBeNull();
  });

  it('shows who, where and which villa under a Snagging inspection', async () => {
    await open();
    const row = await screen.findByTestId('audit-inspection-2');
    expect(within(row).getByText('Test Inspector · Beach Villa 101 · Beach Villa')).toBeTruthy();
    expect(within(row).getByText('Completed Sat 21 Nov')).toBeTruthy();
  });

  it('narrows to one family when its tab is pressed', async () => {
    await open();
    await screen.findByTestId('audit-inspection-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'Snagging inspections' }));
    expect(await screen.findByTestId('audit-inspection-2')).toBeTruthy();
    expect(screen.queryByTestId('audit-inspection-1')).toBeNull();
    expect(screen.queryByTestId('audit-inspection-3')).toBeNull();
  });

  it('says so under a tab with nothing in it, and points at the button that starts one', async () => {
    await open({ portal: { ...base(), inspections: [rawInspection(1, { template_name: 'Manager on Duty' })] } });
    await screen.findByTestId('audit-inspection-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'Minibar checklist inspections' }));
    expect(await screen.findByTestId('audit-recent-empty')).toBeTruthy();
    expect(screen.getByText('Use New inspection above to start one.')).toBeTruthy();
  });

  it('does not point at a button that a viewer does not have', async () => {
    await open({ caps: VIEWER_CAPS, portal: { ...base(), inspections: [] } });
    expect(await screen.findByTestId('audit-recent-empty')).toBeTruthy();
    expect(screen.getByText('Inspections that are started show up here.')).toBeTruthy();
  });

  it('opens the runner for one in progress and the report for a completed one', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('audit-inspection-1'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/run/1');
    await fireEvent.press(screen.getByTestId('audit-inspection-2'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/report/2');
  });

  it('opens the full list on the template of the tab', async () => {
    const { app } = await open();
    await screen.findByTestId('audit-inspection-1');
    await fireEvent.press(screen.getByRole('radio', { name: 'Snagging inspections' }));
    await fireEvent.press(screen.getByRole('button', { name: 'See all inspections' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/inspections?template=Snagging');
    await fireEvent.press(screen.getByRole('radio', { name: 'All inspections' }));
    await fireEvent.press(screen.getByRole('button', { name: 'See all inspections' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/inspections');
  });

  it('opens on the tab the route names', async () => {
    await openScreen(<AuditHomeScreen tab="minibar_checklist" />, { portal: base() });
    expect(await screen.findByTestId('audit-inspection-3')).toBeTruthy();
    expect(screen.queryByTestId('audit-inspection-1')).toBeNull();
  });

  it('shows only the five latest of a long list', async () => {
    const many = Array.from({ length: 8 }, (_, i) => rawInspection(i + 1, { started_at: `2026-11-1${i} 09:00:00` }));
    await open({ portal: { ...base(), inspections: many } });
    await screen.findByTestId('audit-inspection-8');
    expect(screen.queryByTestId('audit-inspection-2')).toBeNull();
  });
});

describe('coming up', () => {
  it('lists the schedules that are due, with the person and the time, and Overdue on one that is late', async () => {
    await open();
    const late = await screen.findByTestId('audit-upcoming-1');
    expect(within(late).getByText('Morning walk')).toBeTruthy();
    expect(within(late).getByText('Test Inspector · Due Fri 20 Nov, 09:00')).toBeTruthy();
    expect(within(late).getByText('Overdue')).toBeTruthy();
    const ahead = screen.getByTestId('audit-upcoming-2');
    expect(within(ahead).getByText('Not assigned · Due Thu 1 Jan, 09:00')).toBeTruthy();
    expect(within(ahead).queryByText('Overdue')).toBeNull();
  });

  it('says so when nothing is due', async () => {
    await open({ portal: { ...base(), schedules: [] } });
    expect(await screen.findByTestId('audit-upcoming-empty')).toBeTruthy();
  });

  it('starts that inspection for a person who may record inspections: the sheet opens with the template chosen', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('audit-upcoming-1'));
    const row = await screen.findByTestId('audit-new-template-1');
    expect(row.props.accessibilityState).toMatchObject({ checked: true });
  });

  it('opens the schedules for a person who may not', async () => {
    const { app } = await open({ caps: VIEWER_CAPS });
    await fireEvent.press(await screen.findByTestId('audit-upcoming-1'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/schedules');
  });
});

describe('recent activity', () => {
  const many = (): OpenOptions['portal'] => ({
    ...base(),
    activity: Array.from({ length: 7 }, (_, i) => rawActivity(i + 1, { action: 'issue_saved', created_at: `2026-11-1${i + 1} 08:00:00` })),
  });

  it('writes each row as a sentence with its time', async () => {
    await open();
    const first = await screen.findByTestId('audit-activity-1');
    expect(within(first).getByText('Test Inspector completed an inspection')).toBeTruthy();
    expect(within(first).getByText('Sat 21 Nov, 11:00')).toBeTruthy();
    expect(within(screen.getByTestId('audit-activity-2')).getByText('Test Admin saved a template')).toBeTruthy();
  });

  it('shows the five latest and, for a person who may read the log, a way to the rest', async () => {
    const { app } = await open({ portal: many(), caps: MANAGER_CAPS });
    expect(await screen.findByTestId('audit-activity-1')).toBeTruthy();
    expect(screen.queryByTestId('audit-activity-6')).toBeNull();
    // The two ways on this screen are named apart, so a screen reader does not meet two buttons called the same.
    await fireEvent.press(screen.getByRole('button', { name: 'See all activity' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/activity_log');
  });

  it('offers no way into the log to a person without audit.activity_log', async () => {
    await open({ portal: many() });
    await screen.findByTestId('audit-activity-1');
    expect(screen.getByRole('button', { name: 'See all inspections' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all activity' })).toBeNull();
  });

  it('shows no way into the log when everything is already on screen', async () => {
    await open({ caps: MANAGER_CAPS });
    await screen.findByTestId('audit-activity-1');
    expect(screen.getByRole('button', { name: 'See all inspections' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all activity' })).toBeNull();
  });

  it('says so when there is none', async () => {
    await open({ portal: { ...base(), activity: [] } });
    expect(await screen.findByTestId('audit-activity-empty')).toBeTruthy();
  });
});

describe('the section menu', () => {
  const ALL = ['templates', 'inspections', 'actions', 'issues', 'investigations', 'schedules', 'analytics', 'assets', 'training', 'activity_log', 'settings'];
  /** The pages whose row is in the menu. */
  const titles = async (caps: string[]) => {
    await open({ caps });
    await screen.findByTestId('audit-menu');
    return ALL.filter((key) => screen.queryByTestId(`audit-menu-${key}`) !== null);
  };

  it('lists only the open pages for a viewer', async () => {
    expect(await titles(VIEWER_CAPS)).toEqual(['inspections', 'actions', 'issues', 'investigations', 'schedules', 'assets', 'training']);
  });

  it('adds Templates, Analytics, Activity log and Settings for a manager', async () => {
    expect(await titles(MANAGER_CAPS)).toEqual(ALL);
  });

  it('adds one page at a time with its own capability', async () => {
    expect(await titles([...INSPECTOR_CAPS, 'audit.analytics'])).toEqual(['inspections', 'actions', 'issues', 'investigations', 'schedules', 'analytics', 'assets', 'training']);
  });

  it('opens a page when its row is pressed', async () => {
    const { app } = await open({ caps: ADMIN_CAPS });
    await fireEvent.press(await screen.findByTestId('audit-menu-analytics'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/analytics');
    await fireEvent.press(screen.getByTestId('audit-menu-activity_log'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/activity_log');
  });
});

describe('who may start an inspection', () => {
  it('shows one New inspection button, under the counts, to a person with audit.inspections', async () => {
    await open();
    expect(await screen.findByTestId('audit-home-start')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'New inspection' })).toHaveLength(1);
  });

  it('opens the New inspection sheet from that button', async () => {
    await open();
    await fireEvent.press(await screen.findByTestId('audit-home-start'));
    expect(await screen.findByTestId('audit-new-template-1')).toBeTruthy();
  });

  it('shows no such button to a viewer', async () => {
    await open({ caps: VIEWER_CAPS });
    await screen.findByTestId('audit-inspection-1');
    expect(screen.queryByTestId('audit-home-start')).toBeNull();
    expect(screen.queryByRole('button', { name: 'New inspection' })).toBeNull();
  });

  it('opens the search from the bar', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Search CoraAudit' }));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/search');
  });
});

describe('the states', () => {
  it('shows skeletons with the widgets loading while the first answer is on its way', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({
      customize: (_server, portal) => {
        portal.overrides['read:dashboard_stats'] = async () => {
          await gate;
          return ok({ inspections_this_month: 1 }, TEST_META);
        };
      },
    });
    expect(await screen.findByTestId('audit-recent-loading')).toBeTruthy();
    expect(screen.getByLabelText(/^Inspections this month: loading/)).toBeTruthy();
    // The rows carry the kit's 36 pt rounded square of a row icon, so the skeleton shows that and not a person's 44 pt circle.
    expect(leadingShapeOf('audit-recent-loading')).toEqual({ width: 36, height: 36, borderRadius: 11 });
    release();
    await waitFor(() => expect(screen.queryByTestId('audit-recent-loading')).toBeNull());
  });

  it('offers Try again when the dashboard cannot be read, and recovers', async () => {
    const { server } = await open({
      customize: (s) => {
        s.failNext(busy(), { match: 'GET /audit/read/dashboard_stats', times: 6 });
      },
    });
    const error = await screen.findByTestId('audit-recent-error', undefined, { timeout: 20000 });
    expect(within(error).getByText("Couldn't load the inspections")).toBeTruthy();
    expect(screen.getByLabelText(/^Inspections this month: couldn't load/)).toBeTruthy();
    server.clearFailures();
    await fireEvent.press(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
  });

  it('keeps what is saved on screen when the phone is offline, under the offline banner', async () => {
    await open({
      offline: true,
      beforeShow: (app) => {
        app.client.setQueryData(auditKeys.dashboard(), {
          data: parseDashboard({ inspections_this_month: 5, avg_score: 80, open_actions: 1, active_templates: 2, recent_inspections: inspections(), recent_by_template: {}, recent_activity: [] }),
          meta: TEST_META,
        });
      },
    });
    expect(await screen.findByTestId('audit-inspection-1')).toBeTruthy();
    expect(screen.getByLabelText(/^Inspections this month: 5/)).toBeTruthy();
    expect(screen.getByTestId('audit-offline')).toBeTruthy();
  });

  it('says it cannot load, rather than showing a skeleton for ever, when offline with nothing saved', async () => {
    await open({ offline: true });
    expect(await screen.findByTestId('audit-recent-error')).toBeTruthy();
  });

  it('shows "You don\'t have access" when the server says 403', async () => {
    await open({
      customize: (_server, portal) => {
        portal.overrides['read:dashboard_stats'] = forbidden();
      },
    });
    expect(await screen.findByTestId('audit-home-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('audit-menu')).toBeNull();
  });

  it('shows the same without audit.access, and asks the server nothing', async () => {
    const { server } = await open({ caps: ['audit.menu'] });
    expect(await screen.findByTestId('audit-home-forbidden')).toBeTruthy();
    expect(server.requests('GET /audit/read/dashboard_stats')).toHaveLength(0);
  });
});

describe('the average score widget', () => {
  it('opens the analytics for a person who holds audit.analytics, and does nothing for one who does not', async () => {
    const { app } = await open({ caps: MANAGER_CAPS });
    await fireEvent.press(await screen.findByLabelText(/^Average score: 76\.8 percent/));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/audit/analytics');
  });

  it('is not a button without audit.analytics', async () => {
    await open({ caps: INSPECTOR_CAPS });
    const widget = await screen.findByTestId('audit-widget-score');
    expect(widget.props.accessibilityRole).not.toBe('button');
  });
});
