/**
 * The routes of /m/employee/hod through the real app: the route files, the boot gate and the navigator, with the Employees
 * manifest installed. It proves each file under src/app/m/employee/hod is a route that renders its screen, that `birthdays`
 * is not read as a person's id, that every one of them needs `employee.hod`, and that a push of type `birthday_reminder`
 * (route `/m/employee/hod/birthdays`) opens the birthdays screen.
 */
import fs from 'node:fs';
import path from 'node:path';

import { act, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';

import { openLinkInput } from '@/features/shell/wiring';
import { resolveLink } from '@/lib/links';
import { createRegistry } from '@/lib/modules';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../../module';
import { HOD_CAPS, birthday, installHodRoutes, person } from '../testing/fixtures';

const HOST = 'https://portal.coracoraresorts.com';
const registry = createRegistry([manifest]);

function portal() {
  const server = createFakeServer();
  installHodRoutes(server, [person(1), person(2)], [birthday(1), birthday(2, { in_days: 9, day: 16, month: 12 })]);
  return server;
}

/** The app opens on the Home tab (the boot gate decides that); the screen is pushed on top, as a link or a push does. */
async function openRoute(app: RoutedHarness, href: string, testID: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(href);
}

describe('the route files', () => {
  interface RouteNode {
    route: string;
    children: RouteNode[];
    type: string;
  }
  function names(node: RouteNode, prefix = ''): string[] {
    const here = node.route === '' ? prefix : prefix === '' ? node.route : `${prefix}/${node.route}`;
    const own = node.type === 'route' || node.type === 'layout' ? [node.type === 'layout' ? `${here}/_layout` : here] : [];
    return [...own, ...node.children.flatMap((child) => names(child, here))];
  }

  it('has the five head-of-department routes under /m/employee/hod, next to the HR routes', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of [
      'm/employee/hod/index',
      'm/employee/hod/new',
      'm/employee/hod/birthdays',
      'm/employee/hod/[id]/index',
      'm/employee/hod/[id]/edit',
      // Still there: the HR routes this folder sits beside.
      'm/employee/index',
      'm/employee/[id]/index',
    ]) {
      expect(all).toContain(route);
    }
  });

  it('keeps the route files thin: they only render a screen', () => {
    const routes = path.join(__dirname, '..', '..', '..', '..', 'app', 'm', 'employee', 'hod');
    for (const file of ['index.tsx', 'new.tsx', 'birthdays.tsx', path.join('[id]', 'index.tsx'), path.join('[id]', 'edit.tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(15);
      expect(source).toContain('@/modules/employee/hod/screens/');
    }
  });
});

describe('the routes in the real app', () => {
  it('/m/employee/hod shows the department list', async () => {
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/employee/hod', 'hod-list-screen');
    expect(await screen.findByTestId('employee-row-501')).toBeTruthy();
  });

  it('/m/employee/hod/birthdays shows the birthdays, and is not read as the id of a person', async () => {
    const server = portal();
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server, manifests: [manifest] });
    await openRoute(app, '/m/employee/hod/birthdays', 'birthdays-screen');
    expect(await screen.findByText(/12 December · in 5 days/)).toBeTruthy();
    // `birthdays` was not asked for as a person.
    expect(server.requests('GET /hod/employees/:id').filter((request) => request.path !== '/hod/employees/birthdays')).toHaveLength(0);
    expect(screen.queryByTestId('hod-profile-screen')).toBeNull();
  });

  it('/m/employee/hod/new shows the add form', async () => {
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/employee/hod/new', 'hod-new-screen');
    expect(await screen.findByLabelText('Staff ID')).toBeTruthy();
    expect(screen.getByLabelText('Position')).toBeTruthy();
  });

  it('/m/employee/hod/501 shows the person, read from the head-of-department route', async () => {
    const server = portal();
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server, manifests: [manifest] });
    await openRoute(app, '/m/employee/hod/501', 'hod-profile-screen');
    expect(await screen.findByTestId('profile-name')).toHaveTextContent('Test Person 01');
    expect(server.requests('GET /hod/employees/:id')[0].path).toBe('/hod/employees/501');
    expect(server.requests('GET /hr/employees/:id')).toHaveLength(0);
  });

  it('/m/employee/hod/501/edit shows the edit form for that person', async () => {
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/employee/hod/501/edit', 'hod-edit-screen');
    expect((await screen.findByLabelText('Name')).props.value).toBe('Test Person 01');
    expect(screen.getByLabelText('Position').props.value).toBe('Test Cook');
  });

  it('says "This person is not in your department" at the route of a person of another department', async () => {
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server: portal(), manifests: [manifest] });
    await openRoute(app, '/m/employee/hod/999', 'hod-profile-screen');
    expect(await screen.findByText('This person is not in your department')).toBeTruthy();
  });

  it.each([
    ['/m/employee/hod', 'hod-list-screen'],
    ['/m/employee/hod/birthdays', 'birthdays-screen'],
    ['/m/employee/hod/new', 'hod-new-screen'],
    ['/m/employee/hod/501', 'hod-profile-screen'],
    ['/m/employee/hod/501/edit', 'hod-edit-screen'],
  ])('%s needs employee.hod: without it the screen says "no access" and the server is not asked', async (href, testID) => {
    const server = portal();
    const app = await renderApp({ session: 'employee', caps: ['employee.access'], server, manifests: [manifest] });
    await openRoute(app, href, testID);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(server.requests('GET /hod/employees')).toHaveLength(0);
    expect(server.requests('GET /hod/employees/birthdays')).toHaveLength(0);
    expect(server.requests('GET /hod/employees/:id')).toHaveLength(0);
  });
});

describe('the birthday push (deep link)', () => {
  const deps = (caps: readonly string[]) => ({ resolveWebUrl: registry.resolveWebUrl, can: (cap: string) => caps.includes(cap) });
  const BIRTHDAYS = { route: '/m/employee/hod/birthdays' };

  it('resolveLink opens the birthdays screen for a push with the route the server sends', () => {
    expect(resolveLink({ route: '/m/employee/hod/birthdays', type: 'birthday_reminder', notification_id: '77' }, deps(HOD_CAPS))).toEqual(BIRTHDAYS);
    expect(resolveLink({ route: '/m/employee/hod/birthdays' }, deps(HOD_CAPS))).toEqual(BIRTHDAYS);
  });

  it('resolveLink opens it from the other forms of the same link', () => {
    expect(resolveLink({ url: '/m/employee/hod/birthdays' }, deps(HOD_CAPS))).toEqual(BIRTHDAYS);
    expect(resolveLink(`${HOST}/a/m/employee/hod/birthdays`, deps(HOD_CAPS))).toEqual(BIRTHDAYS);
    expect(resolveLink('coraflow://m/employee/hod/birthdays', deps(HOD_CAPS))).toEqual(BIRTHDAYS);
    expect(resolveLink('/m/employee/hod/birthdays', deps(HOD_CAPS))).toEqual(BIRTHDAYS);
  });

  it('resolveLink sends a person without employee.access to the inbox, with the notification id', () => {
    expect(resolveLink({ route: '/m/employee/hod/birthdays', notification_id: '77' }, deps(['me.access']))).toEqual({
      fallback: 'inbox',
      notificationId: '77',
    });
  });

  it('opens the birthdays screen in the real app when the push is tapped', async () => {
    const server = portal();
    const app = await renderApp({ session: 'hod', caps: HOD_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    let outcome: string | undefined;
    await act(async () => {
      outcome = openLinkInput({ route: '/m/employee/hod/birthdays', type: 'birthday_reminder', notification_id: '77' }, { router });
    });
    expect(outcome).toBe('opened');
    expect(await screen.findByTestId('birthdays-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/m/employee/hod/birthdays');
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
  });
});
