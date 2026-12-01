/**
 * Analytics, the activity log and settings (task C-APP-AUD-05): mappers, secrets, and the screens.
 */
import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { ok, validationFailed, type FakeRequest } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { auditKeys, auditNoticeKeys } from '../../keys';
import { rawActivity, rawUser, TEST_META } from '../../core/testing/fixtures';
import { MANAGER_CAPS, VIEWER_CAPS, openScreen } from '../../core/testing/open';
import { emailTemplateId } from '../routes';
import { ActivityLogScreen } from '../screens/ActivityLogScreen';
import { AnalyticsScreen } from '../screens/AnalyticsScreen';
import { AuditSettingsScreen } from '../screens/AuditSettingsScreen';
import { EmailTemplateScreen } from '../screens/EmailTemplateScreen';
import { EmailTemplatesScreen } from '../screens/EmailTemplatesScreen';
import { LocationsScreen } from '../screens/LocationsScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SystemSettingsScreen } from '../screens/SystemSettingsScreen';
import { UsersScreen } from '../screens/UsersScreen';
import {
  locationPayload,
  notificationPayload,
  notificationPrefs,
  parseActivityPage,
  parseAnalyticsSummary,
  parseFlaggedItems,
  parseLocationPerformance,
  parseMostUsedItems,
  parseRoles,
  parseScoreTrends,
  parseSectionPerformance,
  parseSettings,
  parseTemplatePerformance,
  settingsPayload,
  settingsSections,
} from '../schemas';

const SUMMARY = {
  days: 30,
  inspections_count: 4,
  avg_score: 81.2,
  open_actions: 2,
  open_issues: 1,
  prev_inspections_count: 3,
  prev_avg_score: 80,
  prev_open_actions: 1,
  actions_by_status: { open: 1, in_progress: 0, completed: 2, overdue: 0 },
};

beforeEach(() => {
  resetToasts();
});

describe('mappers', () => {
  it('reads each analytics answer, including both shapes of most-used counts', () => {
    expect(parseAnalyticsSummary(SUMMARY).inspectionsCount).toBe(4);
    expect(parseAnalyticsSummary(SUMMARY).actionsByStatus).toEqual({ open: 1, inProgress: 0, completed: 2, overdue: 0 });
    expect(parseScoreTrends({ data: [{ label: '22 Nov', avg_score: '80.5', count: 2 }] })).toEqual([{ label: '22 Nov', avgScore: 80.5, count: 2 }]);
    expect(parseTemplatePerformance({ data: [{ name: 'Manager on Duty', avg_score: 90, count: 1 }] })[0]).toMatchObject({ name: 'Manager on Duty', avgScore: 90, count: 1 });
    expect(parseLocationPerformance({ data: [{ name: 'Main kitchen', avg_score: 70, count: 3 }] })[0].name).toBe('Main kitchen');
    expect(parseSectionPerformance({ data: [{ name: 'Opening', count: 2, current_score: 88, previous_score: 80, trend: 'up' }] })[0]).toMatchObject({ currentScore: 88, trend: 'up' });
    expect(parseFlaggedItems({ counts: { total: 1, open: 1 }, items: [{ question: 'Wet floor', status: 'open' }] }).counts.open).toBe(1);
    const dates = ['2026-11-22'];
    expect(parseMostUsedItems({ skipped: false, dates, items: [{ label: 'Lobby glass', total: 3, per_date: [3] }] }).items[0].perDate).toEqual([3]);
    expect(parseMostUsedItems({ skipped: false, dates, items: [{ label: 'Lobby glass', total: 3, per_date: { '2026-11-22': 4 } }] }).items[0].perDate).toEqual([4]);
    expect(parseMostUsedItems({ skipped: true, items: [], dates: [] }).skipped).toBe(true);
  });

  it('lines most-used counts up with distinct days when two inspections share a day', () => {
    const used = parseMostUsedItems({ skipped: false, dates: ['22 Nov', '22 Nov', '23 Nov'], items: [{ label: 'Lobby glass', total: 8, per_date: [5, 3] }] });
    expect(used.dates).toEqual(['22 Nov', '23 Nov']);
    expect(used.items[0].perDate).toEqual([5, 3]);
    const keyed = parseMostUsedItems({ skipped: false, dates: ['22 Nov', '22 Nov', '23 Nov'], items: [{ label: 'Lobby glass', total: 8, per_date: { '22 Nov': 5, '23 Nov': 3 } }] });
    expect(keyed.items[0].perDate).toEqual([5, 3]);
  });

  it('reads a notification flag with no stored row as on, and a stored 0 as off', () => {
    expect(notificationPrefs(parseSettings({ settings: {} }))).toEqual({ inspection_complete: true, action_assigned: true, action_overdue: true, schedule_reminder: true });
    expect(notificationPrefs(parseSettings({ settings: { notif_action_assigned: '0' } }))).toEqual({ inspection_complete: true, action_assigned: false, action_overdue: true, schedule_reminder: true });
  });

  it('shows the server activity page, and a short page is the end', () => {
    const early = rawActivity(1, { created_at: '2026-11-01 09:00:00' });
    const later = rawActivity(2, { created_at: '2026-11-22 09:30:00' });
    const unread = rawActivity(3, { created_at: 'not-a-time' });
    const page = parseActivityPage({ logs: [early, later, unread], page: 1 });
    expect(page.logs.map((row) => row.id)).toEqual([1, 2, 3]);
    expect(parseActivityPage({ logs: Array.from({ length: 49 }, (_, index) => rawActivity(index + 1)), page: 1 }).hasMore).toBe(false);
    expect(parseActivityPage({ logs: Array.from({ length: 50 }, (_, index) => rawActivity(index + 1)), page: 2 }).hasMore).toBe(true);
    expect(parseActivityPage({ logs: [later], page: 1, pages: 3 }).hasMore).toBe(true);
    expect(parseActivityPage({ logs: [later], page: 3, pages: 3 }).hasMore).toBe(false);
    expect(emailTemplateId('new')).toBeNull();
    expect(emailTemplateId('4')).toBe(4);
    expect(emailTemplateId(['12'])).toBe(12);
    expect(emailTemplateId('0')).toBe('missing');
    expect(emailTemplateId('abc')).toBe('missing');
    expect(emailTemplateId(undefined)).toBe('missing');
  });

  it('never keeps a secret, lets a marker win, and omits one the person did not type', () => {
    const map = parseSettings({
      settings: {
        app_name: 'CoraAudit',
        imgbb_api_key: 'leaked-value',
        imgbb_api_key_set: false,
        smtp_password: 'leaked-mail',
        smtp_password_set: true,
      },
    });
    expect(JSON.stringify(map)).not.toContain('leaked-value');
    expect(JSON.stringify(map)).not.toContain('leaked-mail');
    expect(map.values).toEqual({ app_name: 'CoraAudit' });
    expect(map.secrets.imgbb_api_key).toBe(false);
    expect(map.secrets.smtp_password).toBe(true);
    expect(settingsPayload({ app_name: 'House audit', imgbb_api_key: 'leaked-value', imgbb_api_key_set: '1' }, { imgbb_api_key: '   ' }).settings).toEqual({ app_name: 'House audit' });
    expect(settingsPayload({ app_name: 'House audit' }, { imgbb_api_key: 'new-value' }).settings.imgbb_api_key).toBe('new-value');
  });

  it('always sends a parent place, all four notification flags, and the sections a role may see', () => {
    expect(locationPayload({ name: 'Pool deck', sortOrder: '2', parentId: 1, type: 'area', id: 4 })).toEqual({ id: 4, name: 'Pool deck', sort_order: 2, parent_id: 1, type: 'area' });
    expect(locationPayload({ name: 'Pool deck', sortOrder: '', parentId: null, type: null })).toEqual({ name: 'Pool deck', sort_order: 0, parent_id: null });
    expect(notificationPayload({ inspection_complete: true, action_assigned: false, action_overdue: true, schedule_reminder: false })).toEqual({
      inspection_complete: 1,
      action_assigned: 0,
      action_overdue: 1,
      schedule_reminder: 0,
    });
    expect(settingsSections({ access: false, settings: false })).toEqual([]);
    expect(settingsSections({ access: true, settings: false }).map((section) => section.id)).toEqual(['locations', 'audit', 'notifications', 'email']);
    expect(settingsSections({ access: true, settings: true }).map((section) => section.id)).toEqual(['locations', 'audit', 'system', 'notifications', 'users', 'email']);
    const stale = auditNoticeKeys({ module: 'audit', entity: 'settings', id: null, action: 'updated', version: 0 });
    expect(stale).toEqual([auditKeys.settings(), auditKeys.activity()]);
    expect(parseRoles({ roles: [{ name: 'inspector', label: 'Inspector', permissions: ['inspections'], read_only: ['inspections'], editable: false }] }).roles[0]).toMatchObject({ editable: false, readOnly: ['inspections'] });
  });
});

function queryText(request: FakeRequest, name: string): string | undefined {
  const value = request.query[name];
  return Array.isArray(value) ? value[0] : value;
}

function installAnalytics(portal: { overrides: Record<string, unknown> }, mostUsed?: (templateId: string | undefined) => unknown) {
  portal.overrides['read:get_analytics_summary'] = ok(SUMMARY, TEST_META);
  portal.overrides['read:get_score_trends'] = ok({ data: [] }, TEST_META);
  portal.overrides['read:get_template_performance'] = ok({ data: [{ name: 'Manager on Duty', avg_score: 90, count: 2 }] }, TEST_META);
  portal.overrides['read:get_location_performance'] = ok({ data: [] }, TEST_META);
  portal.overrides['read:get_section_performance'] = ok({ data: [] }, TEST_META);
  portal.overrides['read:get_flagged_items_summary'] = ok({ counts: { total: 0 }, items: [] }, TEST_META);
  portal.overrides['read:get_most_used_items'] = (request: FakeRequest) => ok(mostUsed?.(queryText(request, 'template_id')) ?? { skipped: true, items: [], dates: [] }, TEST_META);
}

describe('analytics', () => {
  it('refuses the screen without audit.analytics', async () => {
    const { server } = await openScreen(<AnalyticsScreen />, { caps: VIEWER_CAPS });
    expect(await screen.findByTestId('audit-analytics-forbidden')).toBeTruthy();
    expect(server.requests('GET /audit/read/get_analytics_summary')).toHaveLength(0);
  });

  it('shows the numbers and a list under a chart, and an empty range instead of an empty chart', async () => {
    const { server } = await openScreen(<AnalyticsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => installAnalytics(portal),
    });
    expect(await screen.findByLabelText(/Inspections: 4/)).toBeTruthy();
    expect(screen.getByLabelText(/Average score: 81.2 percent/)).toBeTruthy();
    expect(screen.getAllByText('Manager on Duty').length).toBeGreaterThan(0);
    expect(screen.getAllByText('90%').length).toBeGreaterThan(0);
    expect(screen.getByText('No scores in this range')).toBeTruthy();
    expect(screen.queryByTestId('audit-analytics-scores-chart')).toBeNull();
    expect(screen.queryByTestId('line-chart')).toBeNull();
    expect(server.requests('GET /audit/read/get_analytics_summary')[0].query.days).toBe('30');
  });

  it('counts most-used items once a template is chosen', async () => {
    await openScreen(<AnalyticsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => installAnalytics(portal, (templateId) => (templateId ? { skipped: false, template_name: 'Manager on Duty', dates: ['2026-11-22'], total_inspections: 2, max_cell: 3, items: [{ label: 'Lobby glass', total: 3, per_date: [3] }] } : { skipped: true, items: [], dates: [] })),
    });
    expect(await screen.findByText('Choose a template')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
    await fireEvent.press(await screen.findByTestId('audit-analytics-template-1'));
    expect((await screen.findAllByText('Lobby glass')).length).toBeGreaterThan(0);
  });

  it('shows a section trend as an icon and a word, with one percent sign', async () => {
    await openScreen(<AnalyticsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        installAnalytics(portal);
        portal.overrides['read:get_section_performance'] = ok({ data: [{ name: 'Opening', count: 2, current_score: 88, previous_score: 80, trend: 'down' }] }, TEST_META);
      },
    });
    expect(await screen.findByLabelText('Opening, 88 percent, Down')).toBeTruthy();
    expect(screen.getByText('Was 80%, Down')).toBeTruthy();
    expect(screen.getAllByText('88%').length).toBeGreaterThan(0);
    expect(screen.queryByText('88%%')).toBeNull();
    expect(screen.getByTestId('icon-alert', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows the first flagged items and expands the rest on request', async () => {
    const items = Array.from({ length: 25 }, (_, index) => ({ answer_id: index + 1, question: `Flagged question ${index + 1}`, status: 'open' }));
    await openScreen(<AnalyticsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        installAnalytics(portal);
        portal.overrides['read:get_flagged_items_summary'] = ok({ counts: { total: 25, open: 25 }, items }, TEST_META);
      },
    });
    expect(await screen.findByText('Flagged question 20')).toBeTruthy();
    expect(screen.queryByText('Flagged question 21')).toBeNull();
    await fireEvent.press(screen.getByTestId('audit-analytics-flagged-all'));
    expect(await screen.findByText('Flagged question 25')).toBeTruthy();
    expect(screen.queryByTestId('audit-analytics-flagged-all')).toBeNull();
  });

  it('shows one offline banner when the phone goes offline with cached data', async () => {
    resetNetMonitor();
    const { app } = await openScreen(<AnalyticsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => installAnalytics(portal),
    });
    expect(await screen.findByLabelText(/Inspections: 4/)).toBeTruthy();
    await app.setOnline(false);
    expect(await screen.findByTestId('audit-analytics-offline')).toBeTruthy();
    expect(screen.queryAllByTestId(/-offline$/)).toHaveLength(1);
    expect(screen.getByLabelText(/Inspections: 4/)).toBeTruthy();
    await app.setOnline(true);
  });
});

describe('activity log', () => {
  it('lists who did what, and pages and filters without showing a network address', async () => {
    const { server } = await openScreen(<ActivityLogScreen />, {
      caps: MANAGER_CAPS,
      portal: { users: [rawUser(7)] },
      customize: (_server, portal) => {
        portal.overrides['read:get_activity_log'] = (request: FakeRequest) => {
          const page = Number(queryText(request, 'page') ?? '1');
          const logs = page === 1 ? [rawActivity(1), ...Array.from({ length: 49 }, (_, index) => rawActivity(index + 2))] : [rawActivity(90, { action: 'logout', user_name: 'Test Person 2' })];
          return ok({ logs, page }, TEST_META);
        };
      },
    });
    expect((await screen.findAllByLabelText(/Test Inspector, Inspection started, Inspection 1, Sun 22 Nov, 09:30/)).length).toBeGreaterThan(0);
    expect(screen.queryByText('10.0.0.1')).toBeNull();
    expect(screen.getByTestId('audit-activity-from')).toBeTruthy();
    expect(screen.getByTestId('audit-activity-to')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('audit-activity-next'));
    await screen.findByText('Logout');
    expect(server.requests('GET /audit/read/get_activity_log').some((call) => call.query.page === '2')).toBe(true);
    await fireEvent.press(screen.getByTestId('audit-activity-user'));
    await fireEvent.press(await screen.findByTestId('audit-activity-user-7'));
    await waitFor(() => expect(server.requests('GET /audit/read/get_activity_log').some((call) => call.query.user_id === '7' && call.query.page === '1')).toBe(true));
    await fireEvent.press(screen.getByTestId('audit-activity-action'));
    await fireEvent.press(await screen.findByTestId('audit-activity-action-login'));
    await waitFor(() => expect(server.requests('GET /audit/read/get_activity_log').some((call) => call.query.action_type === 'login')).toBe(true));
  });

  it('returns to the last page that had rows when the next page is empty', async () => {
    const { server } = await openScreen(<ActivityLogScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_activity_log'] = (request: FakeRequest) => {
          const page = Number(queryText(request, 'page') ?? '1');
          const logs = page === 1 ? Array.from({ length: 50 }, (_, index) => rawActivity(index + 1)) : [];
          return ok({ logs, page }, TEST_META);
        };
      },
    });
    await screen.findByTestId('audit-activity-next');
    await fireEvent.press(screen.getByTestId('audit-activity-next'));
    await waitFor(() => expect(server.requests('GET /audit/read/get_activity_log').some((call) => call.query.page === '2')).toBe(true));
    await waitFor(() => {
      expect(screen.getByText('Page 1')).toBeTruthy();
      expect(screen.queryByTestId('audit-activity-next')).toBeNull();
    });
    expect(screen.getAllByLabelText(/Inspection started/).length).toBeGreaterThan(0);
  });

  it('keeps the people list and the log off the disk', async () => {
    const { app } = await openScreen(<ActivityLogScreen />, {
      caps: MANAGER_CAPS,
      portal: { users: [rawUser(7)] },
      customize: (_server, portal) => {
        portal.overrides['read:get_activity_log'] = ok({ logs: [rawActivity(1)], page: 1 }, TEST_META);
      },
    });
    await screen.findAllByLabelText(/Inspection started/);
    await waitFor(() => expect(app.client.getQueryCache().find({ queryKey: auditKeys.users() })?.state.status).toBe('success'));
    expect(app.client.getQueryCache().find({ queryKey: auditKeys.users() })?.meta?.persist).toBe(false);
    const pages = app.client.getQueryCache().findAll({ queryKey: auditKeys.activity() });
    expect(pages.length).toBeGreaterThan(0);
    for (const entry of pages) expect(entry.meta?.persist).toBe(false);
  });

  it('refuses the log without audit.activity_log', async () => {
    await openScreen(<ActivityLogScreen />, { caps: VIEWER_CAPS });
    expect(await screen.findByTestId('audit-activity-forbidden')).toBeTruthy();
  });
});

describe('settings', () => {
  it('shows sections from the permissions, and says mail is managed on the website', async () => {
    await openScreen(<SettingsScreen />, { caps: VIEWER_CAPS });
    expect(await screen.findByRole('button', { name: 'Locations' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Audit settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notification preferences' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Email templates' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'System settings' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Users and roles' })).toBeNull();
    expect(screen.getByText('Mail server settings are managed on the website')).toBeTruthy();
  });

  it('adds, renames and deletes a location, and maps a 422 onto the name', async () => {
    const { server, portal } = await openScreen(<LocationsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['write:save_location'] = () => ok({ id: 9 });
        portal.overrides['write:delete_location'] = () => ok({});
      },
    });
    await screen.findByText('Main kitchen');
    await fireEvent.press(screen.getByLabelText('Add location'));
    await fireEvent.changeText(await screen.findByTestId('audit-location-name'), 'Pool deck');
    await fireEvent.press(screen.getByTestId('audit-location-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_location')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_location')[0].body).toEqual({ name: 'Pool deck', sort_order: 0, parent_id: null });

    await fireEvent.press(screen.getByTestId('audit-location-1'));
    await fireEvent.changeText(screen.getByTestId('audit-location-name'), 'Main kitchen east');
    await fireEvent.press(screen.getByTestId('audit-location-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_location')).toHaveLength(2));
    expect(server.requests('POST /audit/write/save_location')[1].body).toMatchObject({ id: 1, name: 'Main kitchen east', parent_id: null, type: 'area', sort_order: 1 });

    await fireEvent.press(screen.getByTestId('audit-location-1'));
    await fireEvent.press(screen.getByTestId('audit-location-delete'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(server.requests('POST /audit/write/delete_location')[0].body).toEqual({ id: 1 }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Location deleted'));

    portal.overrides['write:save_location'] = validationFailed({ name: ['Enter a different name.'] });
    await waitFor(() => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });
    await fireEvent.changeText(await screen.findByTestId('audit-location-name'), 'Pool deck');
    await fireEvent.press(screen.getByTestId('audit-location-save'));
    expect(await screen.findByText('Enter a different name.')).toBeTruthy();
  });

  it('does not save a location while the phone is offline', async () => {
    resetNetMonitor();
    const { server, app } = await openScreen(<LocationsScreen />, { caps: MANAGER_CAPS });
    await screen.findByText('Main kitchen');
    await fireEvent.press(screen.getByLabelText('Add location'));
    await fireEvent.changeText(await screen.findByTestId('audit-location-name'), 'Pool deck');
    await app.setOnline(false);
    resetToasts();
    await fireEvent.press(screen.getByTestId('audit-location-save'));
    await app.flush();
    expect(toastStore.get().current?.message).toBe('Needs a connection');
    expect(server.requests('POST /audit/write/save_location')).toHaveLength(0);
    await app.setOnline(true);
  });

  it('saves audit settings without echoing a secret, and puts a 422 on the field', async () => {
    const { server } = await openScreen(<AuditSettingsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_settings'] = ok({
          settings: {
            app_name: 'CoraAudit',
            score_display: 'percentage',
            default_action_priority: 'medium',
            imgbb_api_key: 'leaked-value',
            imgbb_api_key_set: true,
            smtp_password: 'leaked-mail',
            smtp_password_set: true,
            smtp_host: 'mail.example.test',
          },
        }, TEST_META);
        portal.overrides['write:save_settings'] = validationFailed({ 'settings.app_name': ['Enter an app name.'] });
      },
    });
    const name = await screen.findByTestId('audit-settings-app_name');
    expect(screen.queryByText('leaked-value')).toBeNull();
    expect(screen.queryByText('leaked-mail')).toBeNull();
    expect(screen.queryByText('mail.example.test')).toBeNull();
    expect(screen.getByText(/Set\. Leave this empty/)).toBeTruthy();
    await fireEvent.changeText(name, 'House audit');
    await fireEvent.press(screen.getByTestId('audit-settings-save'));
    expect(await screen.findByText('Enter an app name.')).toBeTruthy();
    const body = server.requests('POST /audit/write/save_settings')[0].body as { settings: Record<string, string> };
    expect(body.settings.app_name).toBe('House audit');
    expect(body.settings).not.toHaveProperty('imgbb_api_key');
    expect(body.settings).not.toHaveProperty('smtp_password');
    expect(JSON.stringify(body)).not.toContain('leaked');
  });

  it('saves a secret only after one is typed', async () => {
    const { server } = await openScreen(<AuditSettingsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_settings'] = ok({ settings: { app_name: 'CoraAudit', imgbb_api_key_set: false } }, TEST_META);
        portal.overrides['write:save_settings'] = () => ok({});
      },
    });
    await screen.findByTestId('audit-settings-app_name');
    await fireEvent.changeText(screen.getByTestId('audit-settings-imgbb_api_key'), 'new-value');
    await fireEvent.press(screen.getByTestId('audit-settings-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_settings')).toHaveLength(1));
    const body = server.requests('POST /audit/write/save_settings')[0].body as { settings: Record<string, string> };
    expect(body.settings.imgbb_api_key).toBe('new-value');
  });

  it('saves the two system fields and hides the screen without audit.settings', async () => {
    await openScreen(<SystemSettingsScreen />, { caps: VIEWER_CAPS });
    expect(await screen.findByTestId('audit-system-forbidden')).toBeTruthy();

    const { server } = await openScreen(<SystemSettingsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_system_settings'] = ok({ settings: { company_name: 'Test Resort', scoring_method: 'percentage', smtp_password: 'leaked-mail' } }, TEST_META);
        portal.overrides['write:save_system_settings'] = () => ok({});
      },
    });
    const company = await screen.findByTestId('audit-system-company');
    expect(screen.queryByText('leaked-mail')).toBeNull();
    await fireEvent.changeText(company, 'North resort');
    await fireEvent.press(screen.getByRole('radio', { name: 'Points' }));
    await fireEvent.press(screen.getByTestId('audit-system-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_system_settings')[0].body).toEqual({ company_name: 'North resort', scoring_method: 'points' }));
  });

  it('shows a 422 on the scoring method under the control', async () => {
    await openScreen(<SystemSettingsScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_system_settings'] = ok({ settings: { company_name: 'Test Resort', scoring_method: 'percentage' } }, TEST_META);
        portal.overrides['write:save_system_settings'] = validationFailed({ scoring_method: ['Choose a scoring method.'] });
      },
    });
    await screen.findByTestId('audit-system-company');
    await fireEvent.press(screen.getByTestId('audit-system-save'));
    expect(await screen.findByText('Choose a scoring method.')).toBeTruthy();
    expect(toastStore.get().current).toBeNull();
  });

  it('saves every notification flag when one switch flips', async () => {
    const { server } = await openScreen(<NotificationsScreen />, {
      caps: VIEWER_CAPS,
      customize: (_server, portal) => {
        let settings = {
          notif_inspection_complete: '1',
          notif_action_assigned: '0',
          notif_action_overdue: '1',
          notif_schedule_reminder: '0',
        };
        portal.overrides['read:get_settings'] = () => ok({ settings }, TEST_META);
        portal.overrides['write:save_notification_prefs'] = (request: FakeRequest) => {
          const body = request.body as Record<string, number>;
          settings = {
            notif_inspection_complete: String(body.inspection_complete),
            notif_action_assigned: String(body.action_assigned),
            notif_action_overdue: String(body.action_overdue),
            notif_schedule_reminder: String(body.schedule_reminder),
          };
          return ok({});
        };
      },
    });
    expect(await screen.findByText('These preferences apply to every audit user.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('switch', { name: 'Email when an inspection is completed' }));
    await waitFor(() => expect(server.requests('POST /audit/write/save_notification_prefs')[0].body).toEqual({
      inspection_complete: 0,
      action_assigned: 0,
      action_overdue: 1,
      schedule_reminder: 0,
    }));
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('reads missing flags as on, so flipping one switch keeps the other three on', async () => {
    const { server } = await openScreen(<NotificationsScreen />, {
      caps: VIEWER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_settings'] = ok({ settings: { app_name: 'CoraAudit' } }, TEST_META);
        portal.overrides['write:save_notification_prefs'] = () => ok({});
      },
    });
    const first = await screen.findByRole('switch', { name: 'Email when an inspection is completed' });
    await fireEvent.press(first);
    await waitFor(() => expect(server.requests('POST /audit/write/save_notification_prefs')[0].body).toEqual({
      inspection_complete: 0,
      action_assigned: 1,
      action_overdue: 1,
      schedule_reminder: 1,
    }));
  });

  it('lists users and roles without a staff id, and refuses a viewer', async () => {
    await openScreen(<UsersScreen />, { caps: VIEWER_CAPS });
    expect(await screen.findByTestId('audit-users-forbidden')).toBeTruthy();
    const { server } = await openScreen(<UsersScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_portal_users'] = ok({ users: [rawUser(7)] }, TEST_META);
        portal.overrides['read:get_roles'] = ok({
          roles: [{ name: 'inspector', label: 'Inspector', description: 'Records inspections', permissions: ['inspections', 'templates'], read_only: ['templates'], editable: false }],
        }, TEST_META);
      },
    });
    expect(await screen.findByText('Test Person 7')).toBeTruthy();
    expect(screen.queryByText('TEST0007')).toBeNull();
    expect(screen.getByText(/Templates \(read only\)/)).toBeTruthy();
    expect(screen.getByText(/System role/)).toBeTruthy();
    expect(server.requests('POST /audit/write/save_settings')).toHaveLength(0);
  });

  it('keeps the portal user list off the disk', async () => {
    const { app } = await openScreen(<UsersScreen />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_portal_users'] = ok({ users: [rawUser(7)] }, TEST_META);
        portal.overrides['read:get_roles'] = ok({ roles: [] }, TEST_META);
      },
    });
    expect(await screen.findByText('Test Person 7')).toBeTruthy();
    expect(app.client.getQueryCache().find({ queryKey: auditKeys.settings('portal_users') })?.meta?.persist).toBe(false);
  });

  it('edits an email template, maps a 422, and lets a viewer read the list only', async () => {
    await openScreen(<EmailTemplatesScreen />, {
      caps: VIEWER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_email_templates'] = ok({ templates: [{ id: 4, template_id: 1, name: 'Report ready', recipients: 'desk@example.test', subject: 'Ready', body: 'Hello', template_name: 'Manager on Duty' }] }, TEST_META);
      },
    });
    expect(await screen.findByText('Report ready')).toBeTruthy();
    expect(screen.queryByLabelText('Add email template')).toBeNull();

    const { server } = await openScreen(<EmailTemplateScreen id={4} />, {
      caps: MANAGER_CAPS,
      customize: (_server, portal) => {
        portal.overrides['read:get_email_template'] = ok({ template: { id: 4, template_id: 1, name: 'Report ready', recipients: 'desk@example.test', subject: 'Ready', body: 'Hello {location}', template_name: 'Manager on Duty' } }, TEST_META);
        portal.overrides['write:save_email_template'] = (request: FakeRequest) => ((request.body as { name?: string }).name === 'Nope' ? validationFailed({ name: ['That name is already used.'] }) : ok({ id: 4 }));
      },
    });
    expect((await screen.findByTestId('audit-email-body')).props.value).toContain('{location}');
    expect(screen.getByText(/Placeholders:/)).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('audit-email-name'), 'Nope');
    await fireEvent.press(screen.getByTestId('audit-email-save'));
    expect(await screen.findByText('That name is already used.')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('audit-email-name'), 'Report sent');
    await fireEvent.press(screen.getByTestId('audit-email-save'));
    await waitFor(() => expect(server.requests('POST /audit/write/save_email_template').some((call) => (call.body as { name?: string }).name === 'Report sent')).toBe(true));
    const sent = server.requests('POST /audit/write/save_email_template').at(-1)?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ id: 4, template_id: 1, name: 'Report sent', subject: 'Ready' });
  });

  it('shows not found for a bad email template id and does not request id 0', async () => {
    const { server } = await openScreen(<EmailTemplateScreen id="missing" />, { caps: MANAGER_CAPS });
    expect(await screen.findByTestId('audit-email-missing')).toBeTruthy();
    expect(screen.getByText('Email template not found')).toBeTruthy();
    expect(server.requests('GET /audit/read/get_email_template')).toHaveLength(0);
    expect(server.requests('GET /audit/read/get_email_templates')).toHaveLength(0);
  });
});
