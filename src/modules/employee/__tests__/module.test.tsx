import fs from 'node:fs';
import path from 'node:path';

import { dehydrate } from '@tanstack/react-query';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { screen, waitFor } from '@testing-library/react-native';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { createFakeServer, renderWithApp } from '@/testing';

import manifest from '../module';
import * as shared from '../shared';
import { HrListScreen } from '../screens/HrListScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { ADMIN_CAPS, HR_CAPS, installEmployeeRoutes, person } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

describe('the manifest', () => {
  const registry = createRegistry([manifest]);

  it('is valid and says what the plan says', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({
      id: 'employee',
      title: 'Employees',
      group: 'people',
      entry: '/m/employee',
      menuCap: 'employee.menu',
      persist: false,
    });
    expect(registry.get('employee')).toBeDefined();
  });

  it('shows in the launcher only to a person who holds employee.menu', () => {
    expect(registry.visibleModules(['employee.menu']).map((m) => m.id)).toEqual(['employee']);
    expect(registry.visibleModules(['employee.access'])).toEqual([]);
  });

  it('is never written to disk', () => {
    expect(registry.noPersistModules()).toContain('employee');
  });

  it("opens the module from the website's employee list links", () => {
    expect(registry.resolveWebUrl('/all/employee/list')).toBe('/m/employee');
    expect(registry.resolveWebUrl('/hod/employee/list')).toBe('/m/employee');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/all/employee/list')).toBe('/m/employee');
  });

  it('registers the status change in the outbox', () => {
    const handler = registry.outboxHandler('employee', 'employee.status');
    expect(handler?.onDone).toBeInstanceOf(Function);
    expect(handler?.onRejected).toBeInstanceOf(Function);
    expect(registry.outboxHandler('employee', 'other')).toBeUndefined();
  });

  it('makes the list, the detail and the head-of-department keys stale on a notice', () => {
    const keys = registry.noticeKeys({ module: 'employee', entity: 'person', id: 501, action: 'updated', version: 7 });
    expect(keys).toEqual([['employee', 'list'], ['employee', 'detail', 501], ['employee', 'hod']]);
  });

  it('makes every detail stale for a notice without an id', () => {
    const keys = registry.noticeKeys({ module: 'employee', entity: 'person', id: null, action: 'deleted', version: 8 });
    expect(keys).toEqual([['employee', 'list'], ['employee', 'detail'], ['employee', 'hod']]);
  });
});

describe('privacy', () => {
  /** What the app would write to disk for this cache. */
  function persisted(client: Parameters<typeof dehydrate>[0], noPersistModules: Iterable<string>) {
    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules, storage: null });
    return dehydrate(client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);
  }

  it('writes no employee query to the persisted cache: the list, the options and one person', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const list = await renderWithApp(<HrListScreen />, { session: 'admin', caps: ADMIN_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Person 01');
    await waitFor(() => expect(list.client.getQueryCache().find({ queryKey: ['employee', 'options'] })?.state.status).toBe('success'));
    await list.unmount();

    const profile = await renderWithApp(<ProfileScreen id="501" />, { session: 'admin', caps: ADMIN_CAPS, server, manifests: [manifest] });
    await screen.findByTestId('profile-name');

    // The cache does hold employee queries ...
    const held = profile.client.getQueryCache().findAll({ queryKey: ['employee'] });
    expect(held.map((query) => query.queryKey[1])).toEqual(expect.arrayContaining(['detail']));
    // ... and none of them reaches the dehydrated state, whether or not the module is on the no-persist list.
    // (A query of another module is written, so the filter is not simply switched off.)
    profile.client.setQueryData(['feed', 'list'], { data: [], meta: {} });
    const ours = (keys: readonly (readonly unknown[])[]) => keys.filter((key) => key[0] === 'feed' || key[0] === 'employee');
    expect(ours(persisted(profile.client, []))).toEqual([['feed', 'list']]);
    expect(ours(persisted(profile.client, createRegistry([manifest]).noPersistModules()))).toEqual([['feed', 'list']]);
  });

  it('keeps the list and the options out of the dehydrated state too', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Person 01');
    await waitFor(() => expect(app.client.getQueryCache().findAll({ queryKey: ['employee', 'list'] }).length).toBeGreaterThan(0));
    expect(persisted(app.client, []).filter((key) => key[0] === 'employee')).toEqual([]);
  });
});

describe('screenshots', () => {
  const screensDir = path.join(__dirname, '..', 'screens');

  it('every screen and sheet of the module blocks screen capture', () => {
    const files = fs.readdirSync(screensDir).filter((name) => name.endsWith('.tsx'));
    expect(files.sort()).toEqual([
      'DeleteEmployeeSheet.tsx',
      'EditEmployeeScreen.tsx',
      'HrListScreen.tsx',
      'NewEmployeeScreen.tsx',
      'ProfileScreen.tsx',
      'ResetPasswordSheet.tsx',
    ]);
    for (const name of files) {
      const source = fs.readFileSync(path.join(screensDir, name), 'utf8');
      // Through the module's own hook, which gives every mounted screen its own key (screenCapture.test.tsx).
      expect(source).toMatch(/useBlockScreenCapture\(\);/);
      expect(source).not.toContain('usePreventScreenCapture');
    }
  });

  it('keeps the route files thin: they only render a screen', () => {
    const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'employee');
    for (const file of ['index.tsx', 'new.tsx', path.join('[id]', 'index.tsx'), path.join('[id]', 'edit.tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(15);
      expect(source).toContain("@/modules/employee/screens/");
    }
  });
});

describe('the routes', () => {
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

  it('has the stack layout and the four HR screens under /m/employee', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of ['m/employee/_layout', 'm/employee/index', 'm/employee/new', 'm/employee/[id]/index', 'm/employee/[id]/edit']) {
      expect(all).toContain(route);
    }
  });
});

describe('shared.ts, which the head-of-department screens import', () => {
  it('exports the parts D-APP-02 reuses', () => {
    for (const name of [
      'EmployeeRow',
      'EmployeeCard',
      'EmployeeForm',
      'DateField',
      'DocumentsGroup',
      'FlagSwitches',
      'FormScroll',
      'buildEmployeeFormSchema',
      'buildCreateBody',
      'buildUpdateBody',
      'detailToFormValues',
      'parseEmployeeList',
      'parseEmployeeDetail',
      'requestStatusChange',
      'STATUS_KIND',
      'employeeKeys',
      'EMPLOYEE_HOD_ROOT',
      'useEmployeeOptions',
      'useDebouncedValue',
      'useRetryKey',
      'isFinalAnswer',
      'useBlockScreenCapture',
      'maldivesToday',
    ]) {
      expect(shared).toHaveProperty(name);
      expect((shared as Record<string, unknown>)[name]).toBeDefined();
    }
  });
});
