import fs from 'node:fs';
import path from 'node:path';

import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { getRoutes } from 'expo-router/build/getRoutes';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';

import { createRegistry } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderApp, renderWithApp, type FakeServer } from '@/testing';

import manifest from '../../module';
import { resetOutboxState } from '../../outbox';
import { ActivityDetailScreen } from '../../screens/ActivityDetailScreen';
import { resetSlots } from '../../slots';
import { pinToday, unpinToday } from '../../testing/clock';
import { installActivityRoutes, timed } from '../../testing/fixtures';
import { ImportHeaderAction } from '../components/ImportHeaderAction';
import { registerExtras } from '../register';
import { MANAGE_CAPS, READ_CAPS, installAttendanceRoutes, installImportRoutes } from '../testing/fixtures';

beforeEach(() => {
  pinToday();
  resetNetMonitor();
  resetOutboxState();
  resetSlots();
});
afterEach(unpinToday);

describe('the manifest', () => {
  const registry = createRegistry([manifest]);

  it('is still valid, with the four writes of part 1 and the two of part 2 in the outbox', () => {
    expect(registry.issues).toEqual([]);
    for (const kind of ['create', 'update', 'delete', 'move', 'attendance_add', 'attendance_remove']) {
      const handler = registry.outboxHandler('activity', kind);
      expect(handler?.onDone).toBeInstanceOf(Function);
      expect(handler?.onRejected).toBeInstanceOf(Function);
    }
    expect(registry.outboxHandler('activity', 'import')).toBeUndefined();
  });

  it("makes the attendance list of the activity stale on a notice about its attendance, on top of part 1's keys", () => {
    const keys = registry.noticeKeys({ module: 'activity', entity: 'attendance', id: 12, action: 'changed', version: 9 });
    expect(keys).toEqual([
      ['activity', 'list'],
      ['activity', 'detail', 12],
      ['activity', 'counts'],
      ['home', 'summary'],
      ['feed', 'list'],
      ['activity', 'detail', 12, 'attendance'],
    ]);
    // A notice about the activity itself adds nothing of part 2's.
    expect(registry.noticeKeys({ module: 'activity', entity: 'activity', id: 12, action: 'moved', version: 10 })).toHaveLength(5);
  });

  it("opens the import screen from the website's bulk page, and keeps the three links of part 1", () => {
    expect(registry.resolveWebUrl('/activities/bulk')).toBe('/m/activity/import');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/activities/bulk')).toBe('/m/activity/import');
    expect(registry.resolveWebUrl('/activities/today')).toBe('/m/activity?tab=today');
    expect(registry.resolveWebUrl('/activities')).toBe('/m/activity?tab=list');
    expect(registry.resolveWebUrl('/activities/calendar')).toBe('/m/activity');
  });
});

describe('the detail of an activity', () => {
  async function detail(server: FakeServer, id = '101') {
    return renderWithApp(<ActivityDetailScreen id={id} />, { session: 'hod', caps: MANAGE_CAPS, server, manifests: [manifest] });
  }

  it('gets the "Attendance" row once part 2 has registered, when the activity tracks attendance', async () => {
    registerExtras();
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:00', '10:00', { track_attendance: true })]);
    const app = await detail(server);
    const open = await screen.findByTestId('activity-attendance-open');
    expect(open).toHaveTextContent(/Attendance/);
    expect(screen.getByText('0 people marked present')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Attendance, 0 people marked present' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/activity/101/attendance');
  });

  it('has no such row for an activity that does not track attendance, nor before part 2 has registered', async () => {
    registerExtras();
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24'), timed(2, '2026-11-24', '09:00', '10:00', { track_attendance: true })]);
    await detail(server, '101');
    await screen.findByTestId('activity-detail-title');
    expect(screen.queryByTestId('activity-attendance-card')).toBeNull();
  });

  it('shows the row to an employee too: everybody who can open the activity can read who was there', async () => {
    registerExtras();
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:00', '10:00', { track_attendance: true })], { manage: false });
    await renderWithApp(<ActivityDetailScreen id="101" />, { session: 'employee', caps: READ_CAPS, server, manifests: [manifest] });
    expect(await screen.findByTestId('activity-attendance-open')).toBeTruthy();
  });

  it('draws nothing when part 2 is taken away again', async () => {
    registerExtras();
    resetSlots();
    const server = createFakeServer();
    installActivityRoutes(server, [timed(1, '2026-11-24', '09:00', '10:00', { track_attendance: true })]);
    await detail(server);
    await screen.findByTestId('activity-detail-title');
    expect(screen.queryByTestId('activity-attendance-card')).toBeNull();
  });
});

describe('the Import header action', () => {
  it('opens the import screen, for a person with activity.manage', async () => {
    const server = createFakeServer();
    const app = await renderWithApp(<ImportHeaderAction />, { session: 'hod', caps: MANAGE_CAPS, server, manifests: [manifest] });
    await fireEvent.press(await screen.findByRole('button', { name: 'Import' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/activity/import');
  });

  it('draws nothing for a person without it', async () => {
    const server = createFakeServer();
    await renderWithApp(<ImportHeaderAction />, { session: 'employee', caps: READ_CAPS, server, manifests: [manifest] });
    expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
    expect(screen.queryByTestId('activity-import-open')).toBeNull();
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', '..', 'app', 'm', 'activity');

  it('are thin: they only render a screen of the module', () => {
    for (const file of ['import.tsx', path.join('[id]', 'attendance.tsx')]) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(16);
      expect(source).toContain('@/modules/activity/extras/screens/');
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

  it('make the two routes of part 2 next to the ones of part 1', () => {
    const root = getRoutes(getMockContext('./src/app'), { ignoreEntryPoints: true, ignoreRequireErrors: false, platform: 'ios' }) as unknown as RouteNode;
    const all = names(root);
    for (const route of ['m/activity/import', 'm/activity/[id]/attendance', 'm/activity/[id]/index', 'm/activity/index']) {
      expect(all).toContain(route);
    }
  });
});

describe('through the real app', () => {
  async function launch(caps: string[]) {
    const server = createFakeServer();
    installAttendanceRoutes(server, { participants: [] });
    installImportRoutes(server);
    installActivityRoutes(server, [timed(1, '2026-11-22', '08:00', '12:00', { track_attendance: true })]);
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

  it('opens /m/activity/import on the import screen (the fixed path wins over [id]) and the attendance of an activity from its route file', async () => {
    await launch(MANAGE_CAPS);
    await visit('/m/activity/import', 'activity-import-screen');
    expect(await screen.findByTestId('activity-import-columns')).toBeTruthy();
    await visit('/m/activity/101/attendance', 'activity-attendance-screen');
    expect(await screen.findByTestId('activity-attendance-empty')).toBeTruthy();
    // The detail of the same activity still opens from its own route.
    await visit('/m/activity/101', 'activity-detail-screen');
    expect(await screen.findByTestId('activity-detail-title')).toBeTruthy();
  });
});
