/**
 * Wave A, the modules joined: the generated list, the registry, the four tabs and the Apps launcher (A-APP-90 acceptance 1
 * and 2; parity row HOME-04).
 *
 *   the six Wave A modules are in the generated list and the registry validates them (unique ids, entries, menu caps, one
 *   module per tab slot); Home, Feed, Inbox and Me are filled from the registry
 *   the Apps tab shows WiFi access and Freedom Menu exactly when `wifi.menu` and `freedom_menu.menu` are granted, and never
 *   a tile for Home, Feed, Inbox or Profile, for every role; a switch turned off (the portal's `mobile_menu` rows) takes
 *   the tile away
 *
 * The working tree already holds modules of later waves, so "exactly the six" is checked on the Wave A set: every Wave A
 * module is listed once, and the registry built from exactly those six is valid on its own.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { act, configure, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { AppsScreen } from '@/features/shell/AppsScreen';
import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { getRegistry, resetRegistryForTests } from '@/lib/modules/installed';
import { modules } from '@/modules/index.gen';
import feed from '@/modules/feed/module';
import freedomMenu from '@/modules/freedom_menu/module';
import home from '@/modules/home/module';
import { installNotifications, row } from '@/modules/notification/testing/server';
import notification from '@/modules/notification/module';
import { installProfileRoutes } from '@/modules/profile/components/portal.testing';
import profile from '@/modules/profile/module';
import { installFeedRoutes, post } from '@/modules/feed/testing/fixtures';
import { installWifiRoutes } from '@/modules/wifi/testing/portal';
import wifi from '@/modules/wifi/module';
import { createFakeServer, meFixture, ok, renderApp, renderWithApp, ROLE_NAMES, type RoleName } from '@/testing';

import homeEmployee from '@/modules/home/__tests__/fixtures/home-employee.json';

configure({ asyncUtilTimeout: 8000 });

/** The six Wave A modules, by id. Nothing is written to disk by a test: a late write of one test must not reach the next. */
const WAVE_A_IDS = ['feed', 'freedom_menu', 'home', 'notification', 'profile', 'wifi'] as const;
const waveA = (): ModuleManifest[] => [home, feed, notification, profile, wifi, freedomMenu].map((manifest) => ({ ...manifest, persist: false }));

describe('the generated module list', () => {
  const source = readFileSync(path.resolve(__dirname, '../../modules/index.gen.ts'), 'utf8');

  it.each(WAVE_A_IDS)('imports %s once, from its own module.ts', (id) => {
    const imports = source.match(new RegExp(`^import \\w+ from './${id}/module';$`, 'gm')) ?? [];
    expect(imports).toHaveLength(1);
  });

  it('exports each Wave A manifest under its own folder name, once', () => {
    const ids = modules.map((manifest) => manifest.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of WAVE_A_IDS) expect(ids.filter((listed) => listed === id)).toEqual([id]);
  });
});

describe('the registry', () => {
  it('validates the six Wave A modules on their own, with no issue in strict mode', () => {
    const warnings: string[] = [];
    const registry = createRegistry(waveA(), { strict: true, warn: (message) => warnings.push(message) });
    expect(warnings).toEqual([]);
    expect(
      WAVE_A_IDS.map((id) => registry.get(id)?.id)
    ).toEqual([...WAVE_A_IDS]);
  });

  it('validates every module installed in the build at start-up (the shared registry is built in strict mode under Jest)', () => {
    resetRegistryForTests();
    expect(() => getRegistry()).not.toThrow();
    const installed = getRegistry();
    for (const id of WAVE_A_IDS) expect(installed.has(id)).toBe(true);
  });

  it('gives each tab slot to exactly one Wave A module, and the module\'s own component', () => {
    const registry = createRegistry(waveA(), { strict: true });
    expect(registry.tabComponent('home')).toBe(home.tab?.component);
    expect(registry.tabComponent('feed')).toBe(feed.tab?.component);
    expect(registry.tabComponent('inbox')).toBe(notification.tab?.component);
    expect(registry.tabComponent('me')).toBe(profile.tab?.component);
    expect([home, feed, notification, profile].map((manifest) => manifest.tab?.slot)).toEqual(['home', 'feed', 'inbox', 'me']);
    // The two launcher modules have no tab.
    expect(wifi.tab).toBeUndefined();
    expect(freedomMenu.tab).toBeUndefined();
  });

  it('keeps the four tab modules off the launcher by their own menu key, and gives the two launcher modules a real entry', () => {
    expect([home, feed, notification, profile].map((manifest) => manifest.menuCap)).toEqual(['home.menu', 'feed.menu', 'notification.menu', 'profile.menu']);
    expect([home, feed, notification, profile].map((manifest) => manifest.entry)).toEqual(['/(tabs)/home', '/(tabs)/feed', '/(tabs)/inbox', '/(tabs)/me']);
    expect({ entry: wifi.entry, menuCap: wifi.menuCap }).toEqual({ entry: '/m/wifi', menuCap: 'wifi.menu' });
    expect({ entry: freedomMenu.entry, menuCap: freedomMenu.menuCap }).toEqual({ entry: '/m/freedom_menu', menuCap: 'freedom_menu.menu' });
  });

  it('offers the Inbox one section among the six: Notifications', () => {
    const registry = createRegistry(waveA(), { strict: true });
    expect(registry.inboxSections(['notification.access']).map((section) => section.module)).toEqual(['notification']);
    expect(registry.inboxSections([])).toEqual([]);
  });
});

/**
 * What the portal's capability classes give each role for the six Wave A modules (Home, Feed, Notification, Me, Profile, WiFi
 * and Freedom Menu classes of the portal's `App\Services\Access\Modules`). It is written out here, and not taken from the harness
 * fixtures, because those are samples that grant `feed.menu`, `notification.menu` and `profile.menu`, keys the server never
 * grants. The contract run (`contract.local.test.ts`) reads the real lists back from the local portal.
 */
function serverCaps(role: RoleName, menu: { wifi?: boolean; freedom_menu?: boolean } = {}): string[] {
  const admin = role === 'admin' || role === 'sysadmin';
  const shared = role === 'security' || role === 'sysadmin';
  return [
    'home.access',
    'home.quick_actions',
    ...(admin ? ['home.view_as'] : []),
    'feed.access',
    'feed.react',
    'notification.access',
    'profile.access',
    'profile.edit',
    'me.access',
    ...(shared ? [] : ['me.biometric', 'me.pin', 'me.passkey']),
    'freedom_menu.access',
    ...(menu.freedom_menu === false ? [] : ['freedom_menu.menu']),
    'wifi.access',
    ...(menu.wifi === false ? [] : ['wifi.menu']),
  ];
}

const tiles = () => screen.queryAllByTestId(/^app-[a-z_]+$/).map((node) => String(node.props.testID).replace('app-', ''));

async function openLauncher(role: RoleName, caps: string[]) {
  const registry = createRegistry(waveA(), { strict: true });
  return renderWithApp(<AppsScreen registry={registry} />, { session: role, caps, manifests: waveA() });
}

describe('the Apps launcher (HOME-04)', () => {
  describe.each(ROLE_NAMES)('for the %s fixture', (role) => {
    it('shows WiFi access and Freedom Menu, and no tile for Home, Feed, Inbox or Profile', async () => {
      await openLauncher(role, serverCaps(role));

      expect(await screen.findByTestId('app-wifi')).toBeTruthy();
      expect(tiles().sort()).toEqual(['freedom_menu', 'wifi']);
      for (const hidden of ['home', 'feed', 'notification', 'profile']) expect(screen.queryByTestId(`app-${hidden}`)).toBeNull();
      expect(screen.getByText('Everyday')).toBeTruthy();
      expect(screen.getByText('WiFi access')).toBeTruthy();
      expect(screen.getByText('Freedom Menu')).toBeTruthy();
    });

    it('takes the WiFi tile away when wifi.menu is switched off, and keeps Freedom Menu', async () => {
      await openLauncher(role, serverCaps(role, { wifi: false }));

      expect(await screen.findByTestId('app-freedom_menu')).toBeTruthy();
      expect(tiles()).toEqual(['freedom_menu']);
    });

    it('takes the Freedom Menu tile away when freedom_menu.menu is switched off, and keeps WiFi', async () => {
      await openLauncher(role, serverCaps(role, { freedom_menu: false }));

      expect(await screen.findByTestId('app-wifi')).toBeTruthy();
      expect(tiles()).toEqual(['wifi']);
    });

    it('shows no tile at all, and says so, when both switches are off', async () => {
      await openLauncher(role, serverCaps(role, { wifi: false, freedom_menu: false }));

      expect(await screen.findByTestId('apps-none')).toBeTruthy();
      expect(tiles()).toEqual([]);
    });
  });

  it('puts no tile on the launcher for the access keys alone: only the menu key does', async () => {
    // wifi.access and freedom_menu.access are what the screens check; only the menu key puts a tile on the launcher.
    await openLauncher('employee', ['wifi.access', 'freedom_menu.access', 'home.access', 'feed.access']);
    expect(await screen.findByTestId('apps-none')).toBeTruthy();
  });

  it('names the role it is showing apps for', async () => {
    await openLauncher('hod', serverCaps('hod'));
    expect(await screen.findByText('Showing apps for Head of Department')).toBeTruthy();
    expect(meFixture('hod').user.role).toBe('HOD');
  });

  it('opens WiFi and Freedom Menu on their own routes', async () => {
    const app = await openLauncher('employee', serverCaps('employee'));
    await fireEvent.press(await screen.findByTestId('app-wifi'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/wifi');
    await fireEvent.press(screen.getByTestId('app-freedom_menu'));
    expect(app.router?.push).toHaveBeenLastCalledWith('/m/freedom_menu');
  });
});

describe('the four tabs, from the registry, in the whole app', () => {
  function portal() {
    const server = createFakeServer();
    server.get('/home', ok(homeEmployee));
    installFeedRoutes(server, { items: [post(1)] });
    installNotifications(server, [row()]);
    installProfileRoutes(server);
    installWifiRoutes(server);
    return server;
  }

  it('shows Home, Feed, Inbox, Apps and Me, and each tab holds its module (no "Coming soon")', async () => {
    const app = await renderApp({ session: 'employee', caps: serverCaps('employee'), server: portal(), manifests: waveA() });
    await screen.findByTestId('tabs-layout');

    expect(await screen.findByTestId('home-screen')).toBeTruthy();
    expect(screen.getByTestId('tab-home')).toBeTruthy();
    for (const tab of ['feed', 'apps', 'inbox', 'me']) expect(screen.getByTestId(`tab-${tab}`)).toBeTruthy();

    const expected: [string, string][] = [
      ['feed', 'feed-screen'],
      ['inbox', 'inbox-screen'],
      ['me', 'me-screen'],
      ['apps', 'apps-screen'],
    ];
    for (const [tab, testID] of expected) {
      await act(async () => {
        router.navigate(`/${tab}` as never);
      });
      expect(await screen.findByTestId(testID)).toBeTruthy();
      await waitFor(() => expect(app.pathname()).toBe(`/${tab}`));
    }
    expect(screen.queryByText('Coming in this build soon')).toBeNull();
  });

  it('shows WiFi access and Freedom Menu on the Apps tab of the whole app, and nothing for the four tabs', async () => {
    await renderApp({ session: 'employee', caps: serverCaps('employee'), server: portal(), manifests: waveA() });
    await screen.findByTestId('tabs-layout');
    await act(async () => {
      router.navigate('/apps' as never);
    });

    expect(await screen.findByTestId('apps-screen')).toBeTruthy();
    expect(await screen.findByTestId('app-wifi')).toBeTruthy();
    expect(tiles().sort()).toEqual(['freedom_menu', 'wifi']);
  });
});
