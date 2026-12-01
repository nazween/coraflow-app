/**
 * The harness itself: what a module author gets from `renderWithApp` and `renderApp`. If these pass, a screen test that
 * follows `src/testing/README.md` starts from a known, clean phone.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import React, { useEffect } from 'react';
import { AppState, Pressable, Text } from 'react-native';

import { api } from '@/lib/api';
import { getSession, getSessionToken, useMe, useSessionStatus } from '@/lib/auth';
import { useCan } from '@/lib/modules';
import { getRegistry } from '@/lib/modules/installed';
import { fakeManifest } from '@/lib/modules/testing';
import { keys, useApiQuery } from '@/lib/query';
import { stored } from '@/lib/storage';

import { ROLE_NAMES, createFakeServer, fixtures, meFixture, ok, renderApp, renderWithApp, staffIdOf } from '..';

function Who() {
  const me = useMe();
  const canApprove = useCan('exit_pass.approve');
  const status = useSessionStatus();
  return <Text testID="who">{`${me?.user.name ?? 'nobody'}|${canApprove}|${status}`}</Text>;
}

const whoText = () => screen.getByTestId('who').props.children as string;

describe('renderWithApp', () => {
  it('signs the person in through the fake server before the screen shows, by role', async () => {
    const app = await renderWithApp(<Who />, { session: 'hod' });

    expect(whoText()).toBe('Test Hod|true|signedIn');
    // It really went through the API: /me with a token the server issued.
    const me = app.server.requests('GET /me');
    expect(me.length).toBeGreaterThan(0);
    expect(me[0].bearer).toBe(app.token);
    expect(me[0].staffId).toBe(staffIdOf('hod'));
    expect(await stored.token.get()).toBe(app.token);
  });

  it('defaults to the employee, who may not approve', async () => {
    await renderWithApp(<Who />);
    expect(whoText()).toBe('Test Employee|false|signedIn');
  });

  it('caps replaces the capability list of the person', async () => {
    await renderWithApp(<Who />, { session: 'employee', caps: ['exit_pass.approve'] });
    expect(whoText()).toBe('Test Employee|true|signedIn');
  });

  it('takes a Me of your own', async () => {
    const me = meFixture('employee', { user: { name: 'Test Special' }, capabilities: ['feed.access'] });
    await renderWithApp(<Who />, { session: me });
    expect(whoText()).toBe('Test Special|false|signedIn');
  });

  it('keeps what the test set up on the person of the session before the render', async () => {
    const server = createFakeServer();
    server.setForced('new_pin', 'employee');
    const before = server.user('employee');

    await renderWithApp(<Who />, { server, session: 'employee', caps: ['exit_pass.approve'] });

    expect(server.user('employee')).toBe(before);
    expect(server.user('employee').forced).toBe('new_pin');
    // Only the Me was replaced: the capabilities of this render are on the server too.
    expect(server.user('employee').me.capabilities).toEqual(['exit_pass.approve']);
    expect(getSession().me?.forced).toBe('new_pin');
  });

  it('session: null renders the screen for a signed-out phone, and signInAs signs somebody in afterwards', async () => {
    const app = await renderWithApp(<Who />, { session: null });
    expect(whoText()).toBe('nobody|false|signedOut');
    expect(app.token).toBeNull();
    expect(await getSessionToken()).toBeNull();

    await app.signInAs('admin');
    await waitFor(() => expect(whoText()).toBe('Test Admin|true|signedIn'));
    expect(app.token).not.toBeNull();
  });

  it('manifests: the modules of this render are exactly the ones passed', async () => {
    await renderWithApp(<Who />, { session: 'employee', manifests: [fakeManifest('exit_pass'), fakeManifest('feed')] });
    const registry = getRegistry();
    expect(registry.modules.map((module) => module.id).sort()).toEqual(['exit_pass', 'feed']);
    expect(registry.visibleModules(['exit_pass.menu']).map((module) => module.id)).toEqual(['exit_pass']);
  });

  it('shows a screen that loads from a route registered on the server', async () => {
    const server = createFakeServer();
    server.get('/exit-passes', ok([{ id: 1, title: 'Test pass' }]));
    function List() {
      const query = useApiQuery(keys('exit_pass').list(), ({ signal }) => api.get<{ id: number; title: string }[]>('/exit-passes', { signal }));
      return <Text testID="rows">{query.data ? query.data.data.map((row) => row.title).join(',') : 'loading'}</Text>;
    }
    const app = await renderWithApp(<List />, { server, session: 'employee' });

    await waitFor(() => expect(screen.getByTestId('rows').props.children).toBe('Test pass'));
    expect(app.server.requests('GET /exit-passes')).toHaveLength(1);
    expect(app.server.requests('GET /exit-passes')[0].bearer).toBe(app.token);
  });

  it('puts the screen navigation on spies', async () => {
    function Opener() {
      return (
        <Pressable accessibilityRole="button" accessibilityLabel="Open it" onPress={() => router.push('/m/exit_pass/7' as never)}>
          <Text>Open</Text>
        </Pressable>
      );
    }
    const app = await renderWithApp(<Opener />);
    await fireEvent.press(screen.getByRole('button', { name: 'Open it' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/exit_pass/7');
  });

  it('offline: true starts without a connection, and setOnline brings it back for the app and the server together', async () => {
    const app = await renderWithApp(<Who />, { session: null, offline: true });
    expect(app.net.isOnline()).toBe(false);
    await expect(api.get('/settings/app')).rejects.toMatchObject({ status: 0 });
    await app.setOnline(true);
    expect(app.net.isOnline()).toBe(true);
    await expect(api.get('/settings/app')).resolves.toBeDefined();
  });

  it('shared: true starts the phone in shared-device mode', async () => {
    await renderWithApp(<Who />, { session: 'security', shared: true });
    expect(getSession().shared).toBe(true);
  });

  it('the AppState the app sees is active, and appState.set tells the listeners of the app', async () => {
    const seen: string[] = [];
    function Watcher() {
      useEffect(() => {
        const subscription = AppState.addEventListener('change', (state) => seen.push(state));
        return () => subscription.remove();
      }, []);
      return <Text>watching</Text>;
    }
    const app = await renderWithApp(<Watcher />);
    expect(AppState.currentState).toBe('active');
    await app.appState.set('background');
    await app.appState.set('active');
    expect(seen).toEqual(['background', 'active']);
    expect(app.appState.current).toBe('active');
  });

  it('noJitter makes Math.random answer 0 for the test', async () => {
    await renderWithApp(<Who />, { noJitter: true });
    expect(Math.random()).toBe(0);
  });
});

describe('between tests', () => {
  it('the first test signs somebody in and leaves things behind...', async () => {
    await renderWithApp(<Who />, { session: 'admin', noJitter: true });
    await stored.deviceSecret.set(staffIdOf('admin'), 'left-behind');
    expect(getSession().status).toBe('signedIn');
  });

  it('...and the next one starts from a clean phone: no token, no secret, a real Math.random, no session', async () => {
    expect(Math.random()).not.toBe(0);
    expect(await stored.token.get()).toBeNull();
    expect(await stored.deviceSecret.get(staffIdOf('admin'))).toBeNull();
    expect(getSession().status).toBe('booting');
  });
});

describe('renderApp', () => {
  it('starts the real app: a cold start with nobody signed in lands on the sign-in screen', async () => {
    const app = await renderApp({ manifests: [] });
    expect(await screen.findByTestId('signin-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/sign-in');
    expect(app.segments()).toEqual(['(auth)', 'sign-in']);
  });

  it('session: a role starts signed in on the Home tab', async () => {
    const app = await renderApp({ session: 'employee', manifests: [] });
    expect(await screen.findByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).toBe('/home');
    expect(getSession().user?.staff_id).toBe(staffIdOf('employee'));
  });
});

describe('fixtures', () => {
  it('has one made-up person for each of the six roles, with TEST ids and unique ids', () => {
    expect([...ROLE_NAMES].sort()).toEqual(['admin', 'employee', 'hod', 'hrHod', 'security', 'sysadmin']);
    const people = ROLE_NAMES.map((role) => meFixture(role).user);
    for (const person of people) {
      expect(person.staff_id).toMatch(/^TEST\d{4}$/);
      expect(person.name).toMatch(/^Test /);
      expect(person.email).toBeNull();
    }
    expect(new Set(people.map((person) => person.id)).size).toBe(6);
    expect(new Set(people.map((person) => person.staff_id)).size).toBe(6);
  });

  it('follows the roles of the portal: Admin, HOD, HR HOD (a HOD of Human Resources), Employee, Security; two shared accounts', () => {
    expect(fixtures.admin.user.role).toBe('Admin');
    expect(fixtures.hod.user.role).toBe('HOD');
    expect(fixtures.hrHod.user).toMatchObject({ role: 'HOD', department: 'Human Resources' });
    expect(fixtures.employee.user.role).toBe('Employee');
    expect(fixtures.security.user.role).toBe('Security');
    expect(ROLE_NAMES.filter((role) => meFixture(role).shared_device).sort()).toEqual(['security', 'sysadmin']);
    expect(fixtures.security.signin.pin).toBe('unavailable');
    expect(fixtures.employee.signin.pin).toBe('none');
  });

  it('gives a fresh copy on every read, so a test can change it freely', () => {
    const first = fixtures.hod;
    first.capabilities.push('x.y');
    first.user.name = 'Changed';
    expect(fixtures.hod.capabilities).not.toContain('x.y');
    expect(fixtures.hod.user.name).toBe('Test Hod');
    expect(fixtures.hod).not.toBe(fixtures.hod);
  });

  it('capabilities are sorted, unique "<module>.<action>" keys; the HOD holds what the employee holds and more', () => {
    for (const role of ROLE_NAMES) {
      const caps = meFixture(role).capabilities;
      expect(caps).toEqual([...new Set(caps)].sort());
      for (const cap of caps) expect(cap).toMatch(/^[a-z_]+\.[a-z_]+$/);
    }
    const hod = new Set(fixtures.hod.capabilities);
    expect(fixtures.employee.capabilities.every((cap) => hod.has(cap))).toBe(true);
    expect(hod.has('exit_pass.approve')).toBe(true);
    expect(fixtures.employee.capabilities).not.toContain('exit_pass.approve');
  });

  it('overrides: capabilities, forced, shared and user fields', () => {
    const me = meFixture('employee', { capabilities: ['a.b'], forced: 'new_pin', shared_device: true, user: { department: 'Test Lab' } });
    expect(me).toMatchObject({ capabilities: ['a.b'], forced: 'new_pin', shared_device: true, user: { department: 'Test Lab', name: 'Test Employee' } });
  });
});
