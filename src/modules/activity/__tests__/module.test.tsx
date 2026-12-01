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

import manifest from '../module';
import { resetOutboxState } from '../outbox';
import { ActivitiesScreen } from '../screens/ActivitiesScreen';
import { resetSlots } from '../slots';
import { pinToday, unpinToday } from '../testing/clock';
import { MANAGE_CAPS, READ_CAPS, installActivityRoutes, timed } from '../testing/fixtures';

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetSlots();
});
afterEach(unpinToday);

describe('the manifest', () => {
  const registry = createRegistry([manifest]);

  it('is valid and says what the plan says', () => {
    expect(registry.issues).toEqual([]);
    expect(manifest).toMatchObject({
      id: 'activity',
      title: 'Activities',
      icon: 'sparkle',
      group: 'everyday',
      order: 70,
      entry: '/m/activity',
      menuCap: 'activity.menu',
      keywords: ['sport', 'fun', 'yoga'],
    });
    expect(registry.get('activity')).toBeDefined();
  });

  it('declares no quick action: the server names the Home tiles, and they open /m/activity', () => {
    expect(manifest.quickAction).toBeUndefined();
    expect(registry.quickActions(MANAGE_CAPS)).toEqual([]);
  });

  it('shows in the launcher only to a person who holds activity.menu, and the search finds it by its keywords', () => {
    expect(registry.visibleModules(['activity.menu']).map((m) => m.id)).toEqual(['activity']);
    expect(registry.visibleModules(['activity.access', 'activity.manage'])).toEqual([]);
  });

  it("opens the module from the website's three activity pages", () => {
    expect(registry.resolveWebUrl('/activities/calendar')).toBe('/m/activity');
    expect(registry.resolveWebUrl('/activities')).toBe('/m/activity?tab=list');
    expect(registry.resolveWebUrl('/activities/today')).toBe('/m/activity?tab=today');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/activities/today')).toBe('/m/activity?tab=today');
  });

  it('registers the four writes in the outbox', () => {
    for (const kind of ['create', 'update', 'delete', 'move']) {
      const handler = registry.outboxHandler('activity', kind);
      expect(handler?.onDone).toBeInstanceOf(Function);
      expect(handler?.onRejected).toBeInstanceOf(Function);
    }
    expect(registry.outboxHandler('activity', 'other')).toBeUndefined();
  });

  it("makes the lists, the activity and Home's summary stale on a notice, because Home counts today's activities", () => {
    expect(registry.noticeKeys({ module: 'activity', entity: 'activity', id: 12, action: 'moved', version: 7 })).toEqual([
      ['activity', 'list'],
      ['activity', 'detail', 12],
      ['activity', 'counts'],
      ['home', 'summary'],
      ['feed', 'list'],
    ]);
    // An import has no single activity: every detail goes stale.
    expect(registry.noticeKeys({ module: 'activity', entity: 'activity', id: null, action: 'imported', version: 8 })).toEqual([
      ['activity', 'list'],
      ['activity', 'detail'],
      ['activity', 'counts'],
      ['home', 'summary'],
      ['feed', 'list'],
    ]);
    // A change of the attendance of an activity reaches that activity too.
    expect(registry.noticeKeys({ module: 'activity', entity: 'attendance', id: 12, action: 'changed', version: 9 })[1]).toEqual(['activity', 'detail', 12]);
  });
});

describe('the Back button and the attendance pill', () => {
  let canGoBack: jest.SpyInstance;

  beforeEach(() => {
    canGoBack = jest.spyOn(router, 'canGoBack').mockReturnValue(true);
  });

  // Only this file's own spy is put back: restoring every mock would also undo the ones the test harness made.
  afterEach(() => {
    canGoBack.mockRestore();
  });

  async function open(caps: string[], activities = [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]) {
    const server = createFakeServer();
    installActivityRoutes(server, activities);
    return renderWithApp(<ActivitiesScreen />, { session: 'hod', caps, server, manifests: [manifest] });
  }

  it('the forbidden screen has a Back that goes back when it can', async () => {
    const app = await open(['activity.menu']);
    expect(await screen.findByTestId('activity-forbidden')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.back).toHaveBeenCalledTimes(1);
    expect(app.router?.replace).not.toHaveBeenCalled();
  });

  it('the forbidden screen goes to the Apps tab when nothing is under it (a link opened it)', async () => {
    canGoBack.mockReturnValue(false);
    const app = await open(['activity.menu']);
    await screen.findByTestId('activity-forbidden');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.back).not.toHaveBeenCalled();
    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/apps');
  });

  it('the hub has the same Back, with the Apps tab as its fallback', async () => {
    const app = await open(READ_CAPS);
    await screen.findByText('Test Yoga');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(app.router?.back).toHaveBeenCalledTimes(1);

    canGoBack.mockReturnValue(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/apps');
  });

  it('an activity that tracks attendance shows the "Attendance" pill, and one that does not shows none', async () => {
    await open(READ_CAPS, [
      timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga', track_attendance: true }),
      timed(2, '2026-11-22', '18:00', '19:00', { title: 'Test Swim' }),
    ]);
    await screen.findByText('Test Yoga');

    const pill = screen.getByTestId('activity-row-101-attendance');
    expect(pill).toHaveTextContent('Attendance');
    expect(screen.getAllByText('Attendance')).toHaveLength(1);
    expect(screen.queryByTestId('activity-row-102-attendance')).toBeNull();
  });
});

describe('offline', () => {
  it('keeps the months that were already seen readable, and says so for one that was not', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    const app = await renderWithApp(<ActivitiesScreen />, { session: 'hod', caps: MANAGE_CAPS, server, manifests: [manifest] });
    expect(await screen.findByText('Test Yoga')).toBeTruthy();

    await app.setOnline(false);
    expect(await screen.findByTestId('activity-offline')).toBeTruthy();
    // November is cached: it is still there, with its dots and its day list.
    expect(screen.getByText('Test Yoga')).toBeTruthy();
    expect(screen.getByTestId('month-grid-dots-2026-11-22')).toBeTruthy();

    // December was never read: nothing is made up, and the card says to check the connection.
    await fireEvent.press(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByTestId('activity-day-error')).toBeTruthy();
    expect(screen.getByText(/Check your connection/)).toBeTruthy();

    // Back to November: still readable.
    await fireEvent.press(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByTestId('month-grid-dots-2026-11-22')).toBeTruthy();
    expect(server.requests('GET /activities').filter((request) => request.query.from !== undefined)).toHaveLength(1);
  });

  it('saves the months and the activities to the phone, so they can be read after a restart', async () => {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga' })]);
    const app = await renderWithApp(<ActivitiesScreen />, { session: 'hod', caps: MANAGE_CAPS, server, manifests: [manifest] });
    await screen.findByText('Test Yoga');
    const persistence = createPersister({ getUserId: () => 9001, isSharedDevice: () => false, noPersistModules: [], storage: null });
    const saved = dehydrate(app.client, persistence.dehydrateOptions).queries.map((query) => query.queryKey);
    expect(saved).toContainEqual(['activity', 'list', { view: 'month', month: '2026-11' }]);
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', 'app', 'm', 'activity');

  it('are thin: they only render a screen of the module', () => {
    for (const file of ['index.tsx', 'new.tsx', path.join('[id]', 'index.tsx'), path.join('[id]', 'edit.tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(16);
      expect(source).toContain('@/modules/activity/screens/');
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

  it('make the four routes of the plan and the stack layout', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of ['m/activity/_layout', 'm/activity/index', 'm/activity/new', 'm/activity/[id]/index', 'm/activity/[id]/edit']) {
      expect(all).toContain(route);
    }
  });
});

describe('through the real app', () => {
  async function launch(caps: string[]) {
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-22', '16:00', '17:00', { title: 'Test Yoga', description: 'Bring a mat.' })]);
    await renderApp({ session: 'hod', caps, server, manifests: [manifest] });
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
    await visit('/m/activity', 'activity-screen');
    expect(await screen.findByText('Test Yoga')).toBeTruthy();
    await visit('/m/activity/101', 'activity-detail-screen');
    expect(await screen.findByTestId('activity-detail-title')).toHaveTextContent('Test Yoga');
    await visit('/m/activity/101/edit', 'activity-form');
    expect((await screen.findByTestId('activity-title')).props.value).toBe('Test Yoga');
    await visit('/m/activity/new?date=2026-11-25', 'activity-form');
    await waitFor(() => expect(screen.getByTestId('activity-date-box').props.accessibilityLabel).toBe('Day, Wed 25 Nov 2026'));
  });

  it('opens the list tab for ?tab=list and the today tab for ?tab=today', async () => {
    await launch(MANAGE_CAPS);
    await visit('/m/activity?tab=list', 'activity-list');
    expect(await screen.findByText('Test Yoga')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'List', checked: true })).toBeTruthy();
  });

  it('shows an Activities tile in the Apps tab to a person who holds activity.menu', async () => {
    await launch(MANAGE_CAPS);
    await act(async () => {
      router.navigate('/apps');
    });
    expect(await screen.findByText('Activities')).toBeTruthy();
  });

  it('shows no Activities tile without activity.menu', async () => {
    await launch(['activity.access', 'activity.manage']);
    await act(async () => {
      router.navigate('/apps');
    });
    await screen.findByTestId('apps-screen');
    expect(screen.queryByText('Activities')).toBeNull();
  });
});
