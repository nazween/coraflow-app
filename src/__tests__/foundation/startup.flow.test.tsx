/**
 * Start-up flows through the real app: the real route files of `src/app`, the shell's boot gate and navigator, the
 * sign-in screens, the tab layout, the auth core, the API client and the query cache. Only the network (the fake
 * server of `src/testing`) and the native modules (jest.setup.ts) are fake. No module is installed (`manifests: []`),
 * so the tabs show the shell's own placeholders and a module added later cannot change what these flows assert.
 *
 *   cold start signed out -> password sign-in -> tabs
 *   forced first login -> forced screen -> tabs                (and a forced flow that starts while browsing)
 *   token revoked (401 password_changed) while browsing -> sign-in screen with the reason, empty cache (review focus 1)
 *   settings mode web -> web screen
 *   version too old -> update screen                           (from the settings, and from a 426)
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { env } from '@/env';
import { api } from '@/lib/api';
import { getSessionToken } from '@/lib/auth';
import { PERSIST_KEY } from '@/lib/query';
import { stored } from '@/lib/storage';
import {
  FIXTURE_PASSWORD,
  createFakeServer,
  ok,
  renderApp,
  signInWithScreen,
  staffIdOf,
  unauthenticated,
  upgradeRequired,
} from '@/testing';

/** Every query that still holds data. (An empty query the shell itself keeps for the Inbox badge is not data.) */
function cachedData(client: QueryClient): unknown[] {
  return client
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.data !== undefined)
    .map((query) => query.queryKey);
}

describe('cold start, signed out, password sign-in', () => {
  it('lands on the sign-in screen, signs in through the server and ends on the Home tab', async () => {
    const app = await renderApp({ manifests: [] });

    // Nobody is signed in: the gate shows the password form and the app has asked only for the public settings.
    expect(await screen.findByTestId('signin-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/sign-in');
    // (The settings are read by the shell and by the sign-in screen's buttons; both are public calls.)
    expect(app.server.requests().every((r) => r.method === 'GET' && r.path === '/settings/app' && r.bearer === null)).toBe(true);

    // The id is typed in lower case and goes out upper case and trimmed (plan 5.8: matched without regard to case).
    await signInWithScreen(' test0004 ', FIXTURE_PASSWORD);

    expect(await screen.findByTestId('tab-placeholder-home')).toBeTruthy();
    expect(screen.getByTestId('tabs-layout')).toBeTruthy();
    expect(app.pathname()).toBe('/home');
    expect(screen.queryByTestId('signin-screen')).toBeNull();

    const login = app.server.requests('POST /auth/login');
    expect(login).toHaveLength(1);
    expect(login[0].bearer).toBeNull();
    expect(login[0].body).toMatchObject({ user_id: staffIdOf('employee'), password: FIXTURE_PASSWORD });
    expect((login[0].body as { device: { platform: string } }).device.platform).toBe('ios');

    // The token the server issued is the one the app keeps and sends from now on.
    const token = await getSessionToken();
    expect(token).toMatch(/^fake-token-/);
    expect(await stored.token.get()).toBe(token);
    const me = app.server.requests('GET /me');
    expect(me.length).toBeGreaterThan(0);
    expect(me.every((r) => r.bearer === token)).toBe(true);
    // Every write carries an Idempotency-Key and every request names the build (plan 5.3).
    expect(login[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(login[0].headers['x-app-version']).toBe(env.appVersion);
    expect(login[0].headers['user-agent']).toBe(`CoraFlow/${env.appVersion} (ios; build ${env.buildNumber}) CoraFlowSignin/3`);
    // Push registered this phone for this person (plan 8).
    await waitFor(() => expect(app.server.requests('PUT /devices/:id')).toHaveLength(1));
    expect(app.server.requests('PUT /devices/:id')[0].bearer).toBe(token);
  });

  it('shows the server message for wrong credentials and stays on the sign-in screen', async () => {
    const app = await renderApp({ manifests: [] });
    await signInWithScreen('TEST0004', 'not-the-password');

    expect(await screen.findByText('The provided credentials are incorrect.')).toBeTruthy();
    expect(app.pathname()).toBe('/sign-in');
    expect(await stored.token.get()).toBeNull();
    expect(app.server.tokens.size).toBe(0);
  });
});

describe('forced first login', () => {
  it('routes to the forced screen, lets only the allow-list through, and ends on the Home tab', async () => {
    const server = createFakeServer();
    server.setForced('first_login', 'employee');
    const app = await renderApp({ manifests: [], server });

    await signInWithScreen('TEST0004', FIXTURE_PASSWORD);

    expect(await screen.findByTestId('forced-password-screen')).toBeTruthy();
    expect(app.segments()).toEqual(['(auth)', 'forced-password']);
    expect(screen.queryByTestId('tab-placeholder-home')).toBeNull();

    // While the step is pending, any other call answers 409 `first_login` (plan 5.7)...
    server.get('/feed', ok([]));
    await expect(api.get('/feed')).rejects.toMatchObject({ status: 409, code: 'first_login' });
    // ...but /me, the devices and the password call itself are reachable.
    await expect(api.get('/me')).resolves.toBeDefined();

    await fireEvent.changeText(screen.getByLabelText('Current password'), FIXTURE_PASSWORD);
    await fireEvent.changeText(screen.getByLabelText('New password'), 'A-better-one-9');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'A-better-one-9');
    await fireEvent.press(screen.getByRole('button', { name: 'Save new password' }));

    expect(await screen.findByTestId('tab-placeholder-home')).toBeTruthy();
    expect(app.pathname()).toBe('/home');
    const change = server.requests('POST /auth/first-login/password');
    expect(change).toHaveLength(1);
    expect(change[0].idempotencyKey).toBeTruthy();
    expect(server.user('employee').forced).toBeNull();
    // The call that works now was refused before.
    await expect(api.get('/feed')).resolves.toMatchObject({ data: [] });
  });

  it('moves a signed-in phone to the forced PIN screen when the server starts a forced flow mid-browsing', async () => {
    const app = await renderApp({ manifests: [], session: 'employee' });
    expect(await screen.findByTestId('tab-placeholder-home')).toBeTruthy();

    app.server.get('/feed', ok([]));
    app.server.setForced('new_pin', 'employee');
    await expect(api.get('/feed')).rejects.toMatchObject({ status: 409, code: 'new_pin' });

    expect(await screen.findByTestId('forced-pin-screen')).toBeTruthy();
    expect(app.segments()).toEqual(['(auth)', 'forced-pin']);
  });
});

describe('a token the server no longer accepts', () => {
  it('answers 401 password_changed while browsing: sign-in screen with the reason, no token, an empty cache', async () => {
    const app = await renderApp({ manifests: [], session: 'employee' });
    expect(await screen.findByTestId('tab-placeholder-home')).toBeTruthy();

    // What the person had open: cached lists (in memory), and the saved copy on disk.
    app.client.setQueryData(['feed', 'list'], { data: [{ id: 1 }], meta: {} });
    app.client.setQueryData(['exit_pass', 'detail', 9], { data: { id: 9 }, meta: {} });
    await AsyncStorage.setItem(PERSIST_KEY, JSON.stringify({ clientState: { queries: [] } }));
    expect(app.client.getQueryCache().getAll().length).toBeGreaterThan(0);

    // The password is changed on the website. The next call of the app answers 401 `password_changed`.
    app.server.get('/feed', ok([]));
    app.server.changePassword('employee');
    await expect(api.get('/feed')).rejects.toMatchObject({ status: 401, code: 'password_changed' });

    expect(await screen.findByTestId('signin-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/sign-in');
    expect(await screen.findByText('Your password was changed, so you were signed out. Sign in with the new one.')).toBeTruthy();

    // Nothing of the old session is left: no token, no cache in memory or on disk, no bearer for the next call.
    await waitFor(() => expect(cachedData(app.client)).toEqual([]));
    expect(await stored.token.get()).toBeNull();
    expect(await getSessionToken()).toBeNull();
    expect(await AsyncStorage.getItem(PERSIST_KEY)).toBeNull();
    // A 401 means the token is already dead on the server: the app does not call /auth/logout with it.
    expect(app.server.requests('POST /auth/logout')).toHaveLength(0);
  });

  it.each([
    ['account_inactive', 'Your account is not active. Please contact HR.'],
    ['token_idle', 'You were signed out because the app was not used for a long time.'],
  ])('answers 401 %s: the sign-in screen says why', async (code, sentence) => {
    const app = await renderApp({ manifests: [], session: 'employee' });
    expect(await screen.findByTestId('tab-placeholder-home')).toBeTruthy();
    app.server.get('/feed', ok([]));
    app.server.failNext(unauthenticated(code), { match: 'GET /feed' });
    await expect(api.get('/feed')).rejects.toMatchObject({ status: 401, code });

    expect(await screen.findByTestId('signin-screen')).toBeTruthy();
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(await stored.token.get()).toBeNull();
  });
});

describe('the switches in the settings', () => {
  it('mode "web" puts a cold start on the web screen, not on the sign-in screen', async () => {
    const app = await renderApp({ manifests: [], settings: { mode: 'web' } });

    expect(await screen.findByTestId('web-mode-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/web');
    expect(screen.queryByTestId('signin-screen')).toBeNull();
  });

  it('mode "web" also takes a signed-in phone to the web screen', async () => {
    const app = await renderApp({ manifests: [], session: 'employee', settings: { mode: 'web' } });

    expect(await screen.findByTestId('web-mode-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/web');
    expect(screen.queryByTestId('tab-placeholder-home')).toBeNull();
  });

  it('an installed version below the minimum shows the update screen and no way past it', async () => {
    const app = await renderApp({ manifests: [], settings: { min_supported: { ios: '99.0.0', android: '99.0.0' } } });

    expect(await screen.findByTestId('update-required-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/update-required');
    expect(screen.getByTestId('update-detail').props.children).toContain('Version 99.0.0 or newer is needed.');
    expect(screen.queryByTestId('signin-screen')).toBeNull();
  });

  it('a 426 from any call puts a signed-in phone on the update screen', async () => {
    const app = await renderApp({ manifests: [], session: 'employee' });
    expect(await screen.findByTestId('tab-placeholder-home')).toBeTruthy();

    app.server.get('/feed', ok([]));
    app.server.failNext(upgradeRequired(), { match: 'GET /feed' });
    await expect(api.get('/feed')).rejects.toMatchObject({ status: 426, code: 'upgrade_required' });

    expect(await screen.findByTestId('update-required-screen')).toBeTruthy();
    expect(app.pathname()).toBe('/update-required');
  });
});
