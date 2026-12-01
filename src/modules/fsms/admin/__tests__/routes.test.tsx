/**
 * The routes of the reports and the settings through the real app: the route files, the boot gate and the navigator, with the
 * module's own manifest installed. It proves that each file under src/app/m/fsms/reports.tsx and src/app/m/fsms/settings is a
 * route that renders its screen, that a route parameter reaches its screen, and what a verifier who is not an FSMS admin sees.
 */
import { act, configure, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { shiftMonth } from '@/features/opskit';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { TEST_MANIFEST as manifest, VERIFIER_CAPS } from '../../board/testing/open';
import { installFsmsRoutes } from '../../board/testing/portal';
import { ADMIN_CAPS } from '../testing/open';
import { installAdminRoutes, type AdminPortal } from '../testing/portal';

configure({ asyncUtilTimeout: 4000 });

beforeEach(() => resetNetMonitor());

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a link does. */
async function go(app: RoutedHarness, href: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(app.pathname()).toBe(href.split('?')[0]);
}

const start = async (caps: string[] = ADMIN_CAPS) => {
  const server = createFakeServer();
  const admin: AdminPortal = installAdminRoutes(server);
  installFsmsRoutes(server);
  const app = await renderApp({ session: 'employee', caps, server, manifests: [manifest] });
  return { app, server, admin };
};

describe.each([
  ['/m/fsms/reports', 'fsms-report-screen', 'fsms-report-tile-temp_log:u7'],
  ['/m/fsms/settings', 'fsms-settings-screen', 'fsms-settings-limits'],
  ['/m/fsms/settings/access', 'fsms-access-screen', 'fsms-person-7003'],
  ['/m/fsms/settings/outlets', 'fsms-outlets-screen', 'fsms-outlet-2'],
  ['/m/fsms/settings/forms', 'fsms-forms-screen', 'fsms-forms-save-button'],
  ['/m/fsms/settings/units', 'fsms-units-screen', 'fsms-units-7'],
  ['/m/fsms/settings/checklist', 'fsms-checklist-screen', 'fsms-checklist-area-21-tick'],
  ['/m/fsms/settings/roster', 'fsms-roster-screen', 'fsms-roster-member-31'],
  ['/m/fsms/settings/service-times', 'fsms-times-screen', 'fsms-times-temp_log'],
  ['/m/fsms/settings/limits', 'fsms-limits-screen', 'fsms-limits-chiller:target'],
])('%s', (href, screenID, contentID) => {
  it('is a route that renders its screen', async () => {
    const { app } = await start();
    await go(app, href);
    expect(await screen.findByTestId(screenID)).toBeTruthy();
    expect(await screen.findByTestId(contentID)).toBeTruthy();
  });
});

describe('what a route passes on', () => {
  it('the report opens on the outlet and the month the route names', async () => {
    const { app, admin } = await start();
    await go(app, `/m/fsms/reports?outlet=3&month=${shiftMonth('2026-11', -1)}`);

    expect(await screen.findByTestId('fsms-report-tile-temp_log:u7')).toBeTruthy();
    expect(admin.queries.report[0]).toMatchObject({ outlet_id: '3', month: shiftMonth('2026-11', -1) });
  });

  it('the forms page opens on the outlet the route names', async () => {
    const { app } = await start();
    await go(app, '/m/fsms/settings/forms?outlet=3');
    expect(await screen.findByRole('radio', { name: 'Test Bakery', checked: true })).toBeTruthy();
  });

  it('the access page opens the sheet of the person the route names', async () => {
    const { app } = await start();
    await go(app, '/m/fsms/settings/access?person=7002');
    expect(await screen.findByText(/1 of \d+ ticked/)).toBeTruthy();
  });
});

describe('a verifier who is not an FSMS admin', () => {
  it('sees the report', async () => {
    const { app } = await start(VERIFIER_CAPS);
    await go(app, '/m/fsms/reports');
    expect(await screen.findByTestId('fsms-report-tile-temp_log:u7')).toBeTruthy();
  });

  it.each([
    ['/m/fsms/settings', 'fsms-settings-forbidden'],
    ['/m/fsms/settings/access', 'fsms-access-forbidden'],
    ['/m/fsms/settings/outlets', 'fsms-outlets-forbidden'],
    ['/m/fsms/settings/forms', 'fsms-forms-forbidden'],
    ['/m/fsms/settings/units', 'fsms-units-forbidden'],
    ['/m/fsms/settings/checklist', 'fsms-checklist-forbidden'],
    ['/m/fsms/settings/roster', 'fsms-roster-forbidden'],
    ['/m/fsms/settings/service-times', 'fsms-times-forbidden'],
    ['/m/fsms/settings/limits', 'fsms-limits-forbidden'],
  ])('gets the forbidden state at %s', async (href, testID) => {
    const { app, admin } = await start(VERIFIER_CAPS);
    await go(app, href);
    expect(await screen.findByTestId(testID)).toBeTruthy();
    expect(admin.reads.settings_get ?? 0).toBe(0);
    expect(admin.reads.access_list ?? 0).toBe(0);
  });
});
