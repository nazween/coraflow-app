/**
 * The four routes through the real app: the route files under src/app/m/settings/permissions, the boot gate and the
 * navigator. They prove each file is a route that renders its screen, that every one needs settings.access, that the person
 * route reads the id from the URL, and that the list route reads `?select=1`.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import { resetPermissionSelection, usePermissionSelection } from '../selection';
import { ADMIN_CAPS, installPermissionRoutes, people, person } from '../testing/fixtures';

beforeEach(() => resetPermissionSelection());

function server() {
  const fake = createFakeServer();
  installPermissionRoutes(fake, { people: [...people(3), person(4, { name: 'Test Person 04' })] });
  return fake;
}

async function start(caps: string[] = ADMIN_CAPS) {
  const fake = server();
  const app = await renderApp({ session: 'admin', caps, server: fake, manifests: [] });
  await screen.findByTestId('tabs-layout');
  return { app, fake };
}

async function go(app: RoutedHarness, href: string, testId: string, path: string = href.split('?')[0]) {
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testId)).toBeTruthy();
  expect(app.pathname()).toBe(path);
}

describe('the routes', () => {
  it('/m/settings/permissions lists the people', async () => {
    const { app } = await start();
    await go(app, '/m/settings/permissions', 'permissions-screen');

    expect(await screen.findByTestId('person-row-601')).toBeTruthy();
    expect(screen.getByText('Test Person 01')).toBeTruthy();
  });

  it('/m/settings/permissions?select=1 opens in select mode', async () => {
    const { app } = await start();
    await go(app, '/m/settings/permissions?select=1', 'permissions-screen', '/m/settings/permissions');

    expect(await screen.findByText('Select people')).toBeTruthy();
    expect(usePermissionSelection.getState().selecting).toBe(true);
  });

  it('/m/settings/permissions/user/[id] reads the id from the URL and loads that person', async () => {
    const { app, fake } = await start();
    await go(app, '/m/settings/permissions/user/602', 'permissions-person-screen');

    expect(await screen.findByText('Test Person 02')).toBeTruthy();
    expect(fake.requests('GET /admin/permissions/users/:id')[0].path).toBe('/admin/permissions/users/602');
    expect(fake.requests('GET /admin/permissions/users')).toHaveLength(0);
  });

  it('/m/settings/permissions/user/[id] shows the not-found state for an unknown person', async () => {
    const { app } = await start();
    await go(app, '/m/settings/permissions/user/999', 'permissions-person-screen');

    expect(await screen.findByTestId('permissions-person-not-found')).toBeTruthy();
  });

  it('/m/settings/permissions/templates lists the templates', async () => {
    const { app } = await start();
    await go(app, '/m/settings/permissions/templates', 'permissions-templates-screen');

    expect(await screen.findByTestId('template-row-1')).toBeTruthy();
  });

  it('/m/settings/permissions/by-filter shows the steps', async () => {
    const { app } = await start();
    await go(app, '/m/settings/permissions/by-filter', 'permissions-by-filter-screen');

    expect(await screen.findByTestId('by-filter-value')).toBeTruthy();
  });
});

describe('access', () => {
  it.each([
    ['/m/settings/permissions', '/admin/permissions/users'],
    ['/m/settings/permissions/user/601', '/admin/permissions/users/601'],
    ['/m/settings/permissions/templates', '/admin/permissions/templates'],
    ['/m/settings/permissions/by-filter', '/admin/permissions'],
  ])('%s shows "no access" and asks for nothing without settings.access', async (href, path) => {
    const { app, fake } = await start(['employee.menu']);
    await go(app, href, 'permissions-forbidden');

    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(fake.requests().filter((request) => request.path === path)).toHaveLength(0);
  });
});

describe('leaving', () => {
  it('the Back button of a person goes back to the screen it was opened from', async () => {
    const { app } = await start();
    await go(app, '/m/settings/permissions/user/601', 'permissions-person-screen');
    await screen.findByText('Test Person 01');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(screen.queryByTestId('permissions-person-screen')).toBeNull();
    expect(app.pathname()).not.toBe('/m/settings/permissions/user/601');
  });
});
