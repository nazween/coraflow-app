/**
 * The routes of part 2 through the real app: the route files, the boot gate and the navigator, with the module's own manifest
 * installed. It proves each file is a route that renders its screen with the id of the path (and that `manage` and `new` are not
 * taken for the id of an event), that the "Manage" button of the hub reaches the manage list, that the website's events page opens
 * it, and that a person without event.create is told so. The route files stay thin.
 */
import fs from 'node:fs';
import path from 'node:path';
import { act, configure, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { createRegistry } from '@/lib/modules';
import { createFakeServer, renderApp, type RoutedHarness } from '@/testing';

import manifest from '../../module';
import { resetOutboxState } from '../../outbox';
import { setDetailActions, setHubHeaderAction } from '../../slots';
import { DetailActions } from '../components/DetailActions';
import { HubHeaderButtons } from '../components/HubHeaderButtons';
import { resetManageState } from '../outbox';
import { MANAGER_CAPS, createManagePortal, installManageRoutes, managed } from '../testing/portal';

configure({ asyncUtilTimeout: 15000 });

// The saved cache of one test would reach the next one: these tests run with the events left out of it.
const testManifest = { ...manifest, persist: false };

beforeEach(() => {
  resetOutboxState();
  resetManageState();
  setHubHeaderAction(HubHeaderButtons);
  setDetailActions(DetailActions);
});

function portal() {
  const server = createFakeServer();
  installManageRoutes(server, createManagePortal([managed({ id: 1 })]));
  return server;
}

async function open(app: RoutedHarness, href: string, testID: string) {
  await screen.findByTestId('tabs-layout');
  await act(async () => {
    router.push(href as never);
  });
  expect(await screen.findByTestId(testID)).toBeTruthy();
  expect(app.pathname()).toBe(href);
}

describe('the routes of part 2', () => {
  it('opens the manage list from /m/event/manage, and not the detail of an event called "manage"', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGER_CAPS, server: portal(), manifests: [testManifest] });
    await open(app, '/m/event/manage', 'event-manage');
    expect(await screen.findByTestId('event-card-1')).toBeTruthy();
    expect(screen.queryByTestId('event-detail')).toBeNull();
  });

  it('opens the new event form from /m/event/new', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGER_CAPS, server: portal(), manifests: [testManifest] });
    await open(app, '/m/event/new', 'event-form');
    expect(screen.getByRole('button', { name: 'Create event' })).toBeTruthy();
  });

  it('opens the edit form of the event in the path', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGER_CAPS, server: portal(), manifests: [testManifest] });
    await open(app, '/m/event/1/edit', 'event-form');
    expect((await screen.findByLabelText('Name')).props.value).toBe('Beach football');
  });

  it('opens the broadcast screen of the event in the path', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGER_CAPS, server: portal(), manifests: [testManifest] });
    await open(app, '/m/event/1/broadcast', 'event-broadcast');
    expect(await screen.findByTestId('event-broadcast-name')).toHaveTextContent('Beach football');
  });

  it('says it could not find an event whose id in the edit path is not a number', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGER_CAPS, server: portal(), manifests: [testManifest] });
    await open(app, '/m/event/abc/edit', 'event-form-frame');
    expect(await screen.findByTestId('event-form-missing')).toBeTruthy();
  });

  it('reaches the manage list from the Manage button of the hub', async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGER_CAPS, server: portal(), manifests: [testManifest] });
    await open(app, '/m/event', 'event-upcoming');
    await fireEvent.press(await screen.findByTestId('event-manage-button'));
    expect(await screen.findByTestId('event-manage')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event/manage');
  });

  it("opens the manage list from the website's events page", async () => {
    const app = await renderApp({ session: 'hrHod', caps: MANAGER_CAPS, server: portal(), manifests: [testManifest] });
    await screen.findByTestId('tabs-layout');
    const route = createRegistry([testManifest]).resolveWebUrl('/portal/events');
    expect(route).toBe('/m/event/manage');
    await act(async () => {
      router.push(route as never);
    });
    expect(await screen.findByTestId('event-manage')).toBeTruthy();
    expect(app.pathname()).toBe('/m/event/manage');
  });

  it('tells a person without event.create that the manage list is not for them', async () => {
    const server = portal();
    const app = await renderApp({ session: 'employee', caps: ['event.access', 'event.menu'], server, manifests: [testManifest] });
    await open(app, '/m/event/manage', 'event-manage-forbidden-screen');
    expect(server.requests('GET /events')).toHaveLength(0);
  });
});

describe('the route files', () => {
  const routes = path.join(__dirname, '..', '..', '..', '..', 'app', 'm', 'event');
  const files = [path.join('manage', 'index.tsx'), 'new.tsx', path.join('[id]', 'edit.tsx'), path.join('[id]', 'broadcast.tsx')];

  it('are the four of part 2', () => {
    for (const file of files) expect(fs.existsSync(path.join(routes, file))).toBe(true);
  });

  it('are thin: they only render a screen of the module', () => {
    for (const file of files) {
      const source = fs.readFileSync(path.join(routes, file), 'utf8');
      expect(source.split('\n').length).toBeLessThan(16);
      expect(source).toContain('@/modules/event/manage/screens/');
    }
  });
});
