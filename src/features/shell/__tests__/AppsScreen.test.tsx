import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import React from 'react';

import { resetAuthForTests, useSessionStore } from '@/lib/auth/session';
import { CapsProvider, createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { kv } from '@/lib/storage';
import { iconInk } from '@/ui/display/testing';
import { flat, themed } from '@/ui/primitives/testing';
import { accentColorsFor, type ColorSchemeName } from '@/ui/theme/color';

import { AppsScreen, roleLabel } from '../AppsScreen';
import { RECENT_APPS_KEY, pushRecent } from '../recentApps';

const mockRouter = { push: jest.fn(), navigate: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const manifests = [
  fakeManifest('exit_pass', { title: 'Exit pass', icon: 'exit', group: 'everyday', order: 10, keywords: ['leave', 'departure'] }),
  fakeManifest('wifi', { title: 'WiFi access', icon: 'wifi', group: 'everyday', order: 20, keywords: ['internet'] }),
  fakeManifest('hk', { title: 'Housekeeping', icon: 'hk', group: 'operations', order: 10, keywords: ['rooms', 'food'] }),
  fakeManifest('city_ledger', { title: 'City ledger', icon: 'coins', group: 'operations', order: 20 }),
  fakeManifest('employee', { title: 'Employees', icon: 'people', group: 'people', order: 10 }),
  fakeManifest('settings', { title: 'Settings', icon: 'gear', group: 'admin', order: 10 }),
  fakeManifest('mystery', { title: 'Mystery', icon: 'not-an-icon', group: 'admin', order: 20 }),
];
const registry = createRegistry(manifests);

const EMPLOYEE_CAPS = ['exit_pass.menu', 'wifi.menu', 'hk.menu'];
const ADMIN_CAPS = manifests.map((m) => m.menuCap);

async function renderApps(capabilities: string[], role: string | null = 'Employee', scheme?: ColorSchemeName) {
  useSessionStore.setState({
    status: 'signedIn',
    me: { user: { id: 1, staff_id: 'TEST0001', name: 'Test Person', role, department: 'Test', position: null, avatar_url: '', email: null, executive_office: false }, capabilities } as never,
  });
  const apps = (
    <CapsProvider capabilities={capabilities}>
      <AppsScreen registry={registry} />
    </CapsProvider>
  );
  await render(scheme ? themed(apps, { scheme }) : apps);
  // The recent list is read from storage.
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  resetAuthForTests();
});

describe('the Apps launcher', () => {
  it('shows only the apps the person may open, in groups: everyday, operations, people, admin', async () => {
    await renderApps(ADMIN_CAPS, 'Admin');
    for (const title of ['Everyday', 'Operations', 'People', 'Admin']) expect(screen.getByText(title)).toBeTruthy();
    for (const id of ['exit_pass', 'wifi', 'hk', 'city_ledger', 'employee', 'settings']) expect(screen.getByTestId(`app-${id}`)).toBeTruthy();

    // Sections come in the registry's group order.
    const headings = screen.getAllByRole('header').map((node) => node.props.children);
    expect(headings.slice(headings.indexOf('Everyday'))).toEqual(['Everyday', 'Operations', 'People', 'Admin']);
  });

  it('hides what the person has no menu key for, and the groups that end up empty', async () => {
    await renderApps(EMPLOYEE_CAPS);
    expect(screen.getByTestId('app-exit_pass')).toBeTruthy();
    expect(screen.getByTestId('app-hk')).toBeTruthy();
    expect(screen.queryByTestId('app-settings')).toBeNull();
    expect(screen.queryByTestId('app-city_ledger')).toBeNull();
    expect(screen.queryByText('People')).toBeNull();
    expect(screen.queryByText('Admin')).toBeNull();
  });

  it('says whose apps these are', async () => {
    await renderApps(EMPLOYEE_CAPS, 'HOD');
    expect(screen.getByText('Showing apps for Head of Department')).toBeTruthy();
  });

  it('turns a role into words', () => {
    expect(roleLabel('Admin')).toBe('Admin');
    expect(roleLabel('HOD')).toBe('Head of Department');
    expect(roleLabel('Employee')).toBe('Employee');
    expect(roleLabel('Security')).toBe('Security');
    expect(roleLabel(null)).toBe('you');
  });

  it('a tile opens the manifest entry, and every tile is a labelled button of at least 44 pt', async () => {
    await renderApps(EMPLOYEE_CAPS);
    const tile = screen.getByTestId('app-exit_pass');
    expect(tile.props.accessibilityLabel).toBe('Exit pass');
    const style = Array.isArray(tile.props.style) ? Object.assign({}, ...tile.props.style.flat(Infinity).filter(Boolean)) : tile.props.style;
    expect(style.minHeight).toBeGreaterThanOrEqual(44);

    await fireEvent.press(tile);
    expect(mockRouter.push).toHaveBeenCalledWith('/m/exit_pass');
  });

  it('a module whose entry is a tab switches to it instead of pushing a screen', async () => {
    const withTab = createRegistry([fakeManifest('home', { title: 'Home', entry: '/(tabs)/home', tab: { slot: 'home', component: () => null } })]);
    useSessionStore.setState({ status: 'signedIn', me: null });
    await render(
      <CapsProvider capabilities={['home.menu']}>
        <AppsScreen registry={withTab} />
      </CapsProvider>,
    );
    await fireEvent.press(screen.getByTestId('app-home'));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(tabs)/home');
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('a manifest with an icon the set does not have still shows a tile', async () => {
    await renderApps(ADMIN_CAPS, 'Admin');
    expect(screen.getByTestId('app-mystery')).toBeTruthy();
  });
});

describe('the search', () => {
  it('filters by title and underlines the match, with a count for screen readers', async () => {
    await renderApps(EMPLOYEE_CAPS);
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'pass');
    expect(screen.getByTestId('app-exit_pass')).toBeTruthy();
    expect(screen.queryByTestId('app-wifi')).toBeNull();
    expect(screen.queryByTestId('app-hk')).toBeNull();
    expect(screen.getByTestId('app-exit_pass-match')).toBeTruthy();
    expect(screen.getByTestId('apps-count').props.children).toBe('1 of 3 apps');
    // The group with no match disappears; the one with a match stays.
    expect(screen.queryByText('Operations')).toBeNull();
    expect(screen.getByText('Everyday')).toBeTruthy();
  });

  it('matches keywords too', async () => {
    await renderApps(EMPLOYEE_CAPS);
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'leave');
    expect(screen.getByTestId('app-exit_pass')).toBeTruthy();
    expect(screen.queryByTestId('app-hk')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'food');
    expect(screen.getByTestId('app-hk')).toBeTruthy();
    expect(screen.queryByTestId('app-exit_pass')).toBeNull();
  });

  it('says so when nothing matches, and offers a way back', async () => {
    await renderApps(EMPLOYEE_CAPS);
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'zzz');
    expect(screen.getByText('No apps match “zzz”')).toBeTruthy();
    expect(screen.getByText(/Some apps only appear for certain roles/)).toBeTruthy();
    expect(screen.queryByTestId('app-exit_pass')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('apps-search'), '');
    expect(screen.getByTestId('app-exit_pass')).toBeTruthy();
    expect(screen.queryByTestId('apps-empty')).toBeNull();
  });

  it('counts the apps in its placeholder', async () => {
    await renderApps(EMPLOYEE_CAPS);
    expect(screen.getByTestId('apps-search').props.placeholder).toBe('Search 3 apps');
  });
});

describe('the last four opened', () => {
  it('shows the apps opened most recently, first, above the groups, and remembers them', async () => {
    await renderApps(ADMIN_CAPS, 'Admin');
    expect(screen.queryByTestId('apps-recent')).toBeNull();

    for (const id of ['exit_pass', 'wifi', 'hk']) {
      await fireEvent.press(screen.getByTestId(`app-${id}`));
    }
    const recent = screen.getByTestId('apps-recent');
    const ids = within(recent)
      .getAllByTestId(/^recent-[a-z_]+$/)
      .map((node) => node.props.testID);
    expect(ids).toEqual(['recent-hk', 'recent-wifi', 'recent-exit_pass']);

    await act(async () => {
      await Promise.resolve();
    });
    expect(await kv.get(RECENT_APPS_KEY)).toEqual(['hk', 'wifi', 'exit_pass']);
  });

  it('keeps four: a fifth app pushes the oldest out', () => {
    let list: string[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e']) list = pushRecent(list, id);
    expect(list).toEqual(['e', 'd', 'c', 'b']);
    expect(pushRecent(list, 'c')).toEqual(['c', 'e', 'd', 'b']);
  });

  it('reads the saved list at launch, leaves out apps the person can no longer open, and hides it while searching', async () => {
    await kv.set(RECENT_APPS_KEY, ['settings', 'wifi', 'exit_pass']);
    await renderApps(EMPLOYEE_CAPS);
    const ids = within(screen.getByTestId('apps-recent'))
      .getAllByTestId(/^recent-[a-z_]+$/)
      .map((node) => node.props.testID);
    expect(ids).toEqual(['recent-wifi', 'recent-exit_pass']);

    await fireEvent.changeText(screen.getByTestId('apps-search'), 'wifi');
    expect(screen.queryByTestId('apps-recent')).toBeNull();
  });
});

describe('with no app available', () => {
  it('says so instead of showing an empty screen', async () => {
    await renderApps([]);
    expect(screen.getByText('No apps yet')).toBeTruthy();
    expect(screen.queryByTestId('apps-search')).toBeNull();
  });
});

/** The colours a tile drew: the stops of its gradient and the stroke of its glyph. */
function drawn(testID: string, icon: string) {
  const square = screen.getByTestId(testID);
  const gradient = square.children[0] as unknown as { props: { colors: string[] } };
  return { colors: gradient.props.colors, ink: iconInk(icon) };
}

describe.each(['light', 'dark'] as const)('the brand accents in %s', (scheme) => {
  const accents = accentColorsFor(scheme);
  const expected = (name: keyof typeof accents) => ({ colors: [accents[name].from, accents[name].to], ink: accents[name].ink.toUpperCase() });

  it('dresses each tile in the accent of its app, by meaning: passes and access teal, money gold, people coral, the core lagoon', async () => {
    await renderApps(ADMIN_CAPS, 'Admin', scheme);
    expect(drawn('app-exit_pass-icon', 'exit')).toEqual(expected('teal'));
    expect(drawn('app-wifi-icon', 'wifi')).toEqual(expected('teal'));
    expect(drawn('app-city_ledger-icon', 'coins')).toEqual(expected('gold'));
    expect(drawn('app-employee-icon', 'people')).toEqual(expected('coral'));
    expect(drawn('app-hk-icon', 'hk')).toEqual(expected('lagoon'));
    expect(drawn('app-settings-icon', 'gear')).toEqual(expected('lagoon'));
  });

  it('gives a module with no accent of its own the colour of its launcher group, and a dashed circle in it', async () => {
    await renderApps(ADMIN_CAPS, 'Admin', scheme);
    // "mystery" is in the admin group, which falls back to lagoon, and its icon is not in the set.
    expect(drawn('app-mystery-icon', 'circle-dash')).toEqual(expected('lagoon'));
  });

  it('keeps the accent in the Recent row and in the search results', async () => {
    await renderApps(ADMIN_CAPS, 'Admin', scheme);
    await fireEvent.press(screen.getByTestId('app-city_ledger'));
    expect(drawn('recent-city_ledger-icon', 'coins')).toEqual(expected('gold'));
    // Searching hides the Recent row, and the results keep their accents.
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'pass');
    expect(screen.queryByTestId('apps-recent')).toBeNull();
    expect(drawn('app-exit_pass-icon', 'exit')).toEqual(expected('teal'));
  });

  it('still names every tile for a screen reader, and keeps its label in the page text colour', async () => {
    await renderApps(ADMIN_CAPS, 'Admin', scheme);
    for (const [id, title] of [['exit_pass', 'Exit pass'], ['city_ledger', 'City ledger'], ['employee', 'Employees']] as const) {
      expect(screen.getByTestId(`app-${id}`).props.accessibilityLabel).toBe(title);
      expect(screen.getByRole('button', { name: title })).toBeTruthy();
      expect(flat(screen.getByText(title).props.style).color).toBe(scheme === 'light' ? '#000000' : '#FFFFFF');
    }
  });
});
