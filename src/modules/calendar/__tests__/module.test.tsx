import fs from 'node:fs';
import path from 'node:path';

import { dehydrate } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { createPersister } from '@/lib/query';
import { createFakeServer, renderApp, renderWithApp } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import manifest from '../module';
import { requestCreate, resetOutboxState } from '../outbox';
import { buildBody, emptyFormValues } from '../schemas';
import { CalendarScreen } from '../screens/CalendarScreen';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, READ_CAPS, entry, installCalendarRoutes } from '../testing/fixtures';

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetToasts();
});
afterEach(unpinToday);

describe('the manifest', () => {
  const registry = createRegistry([manifest]);

  it('is valid and says what the plan says', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({
      id: 'calendar',
      title: 'Calendar',
      icon: 'cal',
      group: 'everyday',
      order: 80,
      entry: '/m/calendar',
      menuCap: 'calendar.menu',
      keywords: ['schedule', 'dates', 'resort'],
    });
    expect(registry.get('calendar')).toBeDefined();
  });

  it('declares no quick action: the server names the Home tiles', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(registry.quickActions(MANAGE_CAPS)).toEqual([]);
  });

  it('shows in the launcher only to a person who holds calendar.menu', () => {
    expect(registry.visibleModules(['calendar.menu']).map((m) => m.id)).toEqual(['calendar']);
    expect(registry.visibleModules(['calendar.access', 'calendar.manage'])).toEqual([]);
  });

  it("opens the module from the website's calendar and calendar management pages", () => {
    expect(registry.resolveWebUrl('/portal/calendar')).toBe('/m/calendar');
    expect(registry.resolveWebUrl('/portal/calendar/manage')).toBe('/m/calendar');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/portal/calendar/manage')).toBe('/m/calendar');
  });

  it('registers the three writes in the outbox', () => {
    for (const kind of ['create', 'update', 'delete']) {
      const handler = registry.outboxHandler('calendar', kind);
      expect(handler?.onDone).toBeInstanceOf(Function);
      expect(handler?.onRejected).toBeInstanceOf(Function);
    }
    expect(registry.outboxHandler('calendar', 'other')).toBeUndefined();
  });

  it('makes every cached month stale on a notice, and leaves the Inbox counts and Home alone', () => {
    expect(registry.noticeKeys({ module: 'calendar', entity: 'entry', id: 12, action: 'updated', version: 7 })).toEqual([
      ['calendar', 'list'],
      ['calendar', 'detail', 12],
      ['calendar', 'counts'],
    ]);
  });

  it('keeps its months on the phone: it is not a module that must stay off the disk', () => {
    expect(registry.noPersistModules()).toEqual([]);
  });
});

describe('offline', () => {
  it('keeps the months that were already seen readable, and says so for one that was not', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    const app = await renderWithApp(<CalendarScreen />, { session: 'employee', caps: READ_CAPS, server, manifests: [manifest] });
    expect(await screen.findByText('Test Yoga Night')).toBeTruthy();

    await app.setOnline(false);
    expect(await screen.findByTestId('calendar-offline')).toBeTruthy();
    // November is cached: it is still there, with its dots and its day list.
    expect(screen.getByText('Test Yoga Night')).toBeTruthy();
    expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy();

    // December was never read: nothing is made up, and the card says to check the connection.
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByTestId('calendar-day-error')).toBeTruthy();
    expect(screen.getByText(/Check your connection/)).toBeTruthy();

    // Back to November: still readable, and nothing more was asked of the server.
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByTestId('month-grid-dots-2026-11-22')).toBeTruthy();
    expect(server.requests('GET /calendar').filter((request) => request.query.from !== undefined)).toHaveLength(1);
  });

  it('saves the months to the phone, so they can be read after a restart', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })]);
    const app = await renderWithApp(<CalendarScreen />, { session: 'employee', caps: READ_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Yoga Night');
    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules: [], storage: null });
    const saved = dehydrate(app.client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);
    expect(saved).toContainEqual(['calendar', 'list', { view: 'month', month: '2026-11' }]);
  });

  it('queues an add made with no connection and shows it at once, and sends it when the phone is back', async () => {
    const server = createFakeServer();
    installCalendarRoutes(server, []);
    const app = await renderWithApp(<CalendarScreen />, { session: 'hrHod', caps: MANAGE_CAPS, server, manifests: [manifest] });
    await screen.findByText('Nothing is planned on this day.');
    await app.setOnline(false);

    await act(async () => {
      await requestCreate({
        client: app.client,
        body: buildBody({ ...emptyFormValues('2026-11-22'), title: 'Test Quiz', description: 'Test description.', location: 'Test Hall' }),
      });
    });
    expect(await screen.findByText('Test Quiz')).toBeTruthy();
    expect(screen.getByText('Waiting to send')).toBeTruthy();
    expect(screen.getByText(/1 change/)).toBeTruthy();
    expect(server.requests('POST /calendar')).toHaveLength(0);

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /calendar')).toHaveLength(1));
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'calendar');

  it('are thin: they only render a screen of the module', () => {
    for (const file of ['index.tsx', 'new.tsx', path.join('[id]', 'edit.tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(16);
      expect(source).toContain('@/modules/calendar/screens/');
    }
  });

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

  it('make the three routes of the plan and the stack layout', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of ['m/calendar/_layout', 'm/calendar/index', 'm/calendar/new', 'm/calendar/[id]/edit']) {
      expect(all).toContain(route);
    }
  });
});

describe('through the real app', () => {
  async function launch(caps: string[], session: 'hrHod' | 'employee' = 'hrHod') {
    const server = createFakeServer();
    installCalendarRoutes(server, [entry(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga Night' })], { manage: caps.includes('calendar.manage') });
    await renderApp({ session, caps, server, manifests: [manifest] });
    await screen.findByTestId('tabs-layout');
    return server;
  }

  async function visit(route: string, testID: string) {
    await act(async () => {
      router.push(route as never);
    });
    expect(await screen.findByTestId(testID)).toBeTruthy();
  }

  it('opens every screen of the module from its route file', async () => {
    await launch(MANAGE_CAPS);
    await visit('/m/calendar', 'calendar-screen');
    expect(await screen.findByText('Test Yoga Night')).toBeTruthy();
    await visit('/m/calendar/101/edit', 'calendar-form');
    expect((await screen.findByTestId('calendar-title')).props.value).toBe('Test Yoga Night');
    await visit('/m/calendar/new?date=2026-11-25', 'calendar-form');
    await waitFor(() => expect(screen.getByTestId('calendar-starts-box').props.accessibilityLabel).toBe('Starts, Wed 25 Nov 2026, 09:00'));
  });

  it('shows a Calendar tile in the Apps tab to a person who holds calendar.menu', async () => {
    await launch(MANAGE_CAPS);
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByText('Calendar')).toBeTruthy();
  });

  it('shows no Calendar tile without calendar.menu', async () => {
    await launch(['calendar.access', 'calendar.manage']);
    await act(async () => {
      router.navigate('/apps');
    });
    await screen.findByTestId('apps-screen');
    expect(screen.queryByText('Calendar')).toBeNull();
  });

  it('gives an Employee the calendar to read but no Add button, through the real app', async () => {
    await launch(READ_CAPS, 'employee');
    await visit('/m/calendar', 'calendar-screen');
    expect(await screen.findByText('Test Yoga Night')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
  });
});
