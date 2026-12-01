/**
 * The person screen through the harness: a fake portal that keeps the people in memory, the real screen, the real sheets and
 * toasts. It loads `GET users/{id}` (never the list), flips the 18 switches with a boolean, rolls a switch back with the server
 * sentence for a 403 or 422, picks the two roles (each with "None") and lists the history.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, busy, createFakeServer, renderWithApp, validationFailed } from '@/testing';

import { PersonScreen } from '../screens/PersonScreen';
import { ADMIN_CAPS, flagsOf, installPermissionRoutes, people, person, type Portal } from '../testing/fixtures';

const PATCH = 'PATCH /admin/permissions/users/:id';
const ONE = 'GET /admin/permissions/users/:id';
const LIST = 'GET /admin/permissions/users';

beforeEach(() => resetNetMonitor());

async function open(id: string | undefined = '601', options: { caps?: string[]; portal?: Portal } = {}) {
  const server = createFakeServer();
  const portal = installPermissionRoutes(server, {
    people: options.portal?.people ?? [person(1, { flags: flagsOf(['can_post_feed']) }), ...people(4).slice(1)],
  });
  const app = await renderWithApp(<PersonScreen id={id} />, { session: 'admin', caps: options.caps ?? ADMIN_CAPS, server });
  return { app, server, portal };
}

const flip = async (name: string) => fireEvent.press(await screen.findByRole('switch', { name }));
const state = (name: string) => screen.getByRole('switch', { name }).props.accessibilityState;

describe('loading one person', () => {
  it('asks for GET users/{id}, never the list, and keeps the person under the person key with no disk copy', async () => {
    const { app, server } = await open('601');

    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    expect(screen.getByText('Employee · Test Kitchen')).toBeTruthy();
    expect(server.requests(ONE)).toHaveLength(1);
    expect(server.requests(LIST)).toHaveLength(0);
    expect(server.requests(ONE)[0].bearer).toBe(app.token);

    const cached = app.client.getQueryData(['settings', 'permissions', 'user', 601]);
    expect(cached).toMatchObject({ data: { id: 601, name: 'Test Person 01' } });
    expect(app.client.getQueryCache().find({ queryKey: ['settings', 'permissions', 'user', 601] })?.meta).toEqual({ persist: false });
    expect(app.client.getQueryCache().find({ queryKey: ['settings', 'permissions', 'catalog'] })?.meta).toEqual({ persist: false });
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('shows the 18 permissions as switch rows with their words, on where the person has them', async () => {
    await open('601');
    const flags = await screen.findByTestId('permissions-flags');

    expect(within(flags).getAllByRole('switch')).toHaveLength(18);
    expect(state('Feed posting')).toMatchObject({ checked: true });
    expect(state('Gate pass approval')).toMatchObject({ checked: false });
    expect(screen.getByText('Test description of Feed posting')).toBeTruthy();
    expect(screen.getByText('1 on')).toBeTruthy();
  });

  it('shows the not-found state for an unknown person, and for an id that is not a number without asking', async () => {
    const first = await open('999');
    expect(await screen.findByTestId('permissions-person-not-found')).toBeTruthy();
    expect(screen.getByText("We can't find that person")).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(first.server.requests(ONE)).toHaveLength(1);
  });

  it('does not even ask for an id that is not a number', async () => {
    const { server } = await open('abc');
    expect(await screen.findByTestId('permissions-person-not-found')).toBeTruthy();
    expect(server.requests(ONE)).toHaveLength(0);
  });

  it('shows an error with "Try again" when the person cannot be loaded, and loads it when pressed', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { people: people(2) });
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: ONE });
    await renderWithApp(<PersonScreen id="601" />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-person-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load this person")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
  });

  it('shows a skeleton while it loads', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { people: people(2) });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/admin/permissions/users/:id', async () => {
      await held;
      return { id: 601, name: 'Test Person 01', flags: {} };
    });
    await renderWithApp(<PersonScreen id="601" />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-person-loading')).toBeTruthy();
    release();
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
  });

  it('shows "no access" and asks for nothing without settings.access', async () => {
    const { server } = await open('601', { caps: [] });

    expect(await screen.findByTestId('permissions-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(server.requests(ONE)).toHaveLength(0);
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('shows "no access" when the server refuses the person', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server);
    server.failNext(apiError('forbidden', 'No.', 403), { match: ONE });
    await renderWithApp(<PersonScreen id="601" />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('a switch saves as it is flipped', () => {
  it('sends {permission, value} with a real boolean, shows "Saved", and the cached person keeps the new value', async () => {
    const { app, server, portal } = await open('601');
    await screen.findByTestId('permissions-flags');

    await flip('Gate pass approval');

    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1));
    const [sent] = server.requests(PATCH);
    expect(sent.body).toEqual({ permission: 'gatepass_approval', value: true });
    expect(typeof (sent.body as { value: unknown }).value).toBe('boolean');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Saved', {}, { timeout: 3000 })).toBeTruthy();
    expect(state('Gate pass approval')).toMatchObject({ checked: true });
    expect(portal.people[0].flags.gatepass_approval).toBe(true);
    expect(app.client.getQueryData(['settings', 'permissions', 'user', 601])).toMatchObject({ data: { flags: { gatepass_approval: true, can_post_feed: true } } });
    expect(screen.getByText('2 on')).toBeTruthy();
  });

  it('turns a switch that is on off, with false', async () => {
    const { server } = await open('601');
    await flip('Feed posting');

    await waitFor(() => expect(server.applied(PATCH)).toHaveLength(1));
    expect(server.requests(PATCH)[0].body).toEqual({ permission: 'can_post_feed', value: false });
    await waitFor(() => expect(state('Feed posting')).toMatchObject({ checked: false }));
  });

  it('makes the list, the stats and the history stale after a save, so their rows and numbers refresh', async () => {
    const { app } = await open('601');
    await screen.findByTestId('permissions-flags');
    app.client.setQueryData(['settings', 'permissions', 'stats'], { data: { total: 1, by_flag: {} }, meta: {} });
    app.client.setQueryData(['settings', 'permissions', 'list', { search: '', department: '', role: '', hasPermission: '' }], { pages: [], pageParams: [] });

    await flip('Gate pass approval');
    await screen.findByText('Saved', {}, { timeout: 3000 });

    await waitFor(() => expect(app.client.getQueryState(['settings', 'permissions', 'stats'])?.isInvalidated).toBe(true));
    expect(app.client.getQueryState(['settings', 'permissions', 'list', { search: '', department: '', role: '', hasPermission: '' }])?.isInvalidated).toBe(true);
  });

  it('springs back with an error haptic and the connection sentence when the save does not reach the server', async () => {
    const { server, portal } = await open('601');
    await screen.findByTestId('permissions-flags');
    server.failNext(busy(), { match: PATCH, times: 1 });

    await flip('Gate pass approval');

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    await waitFor(() => expect(state('Gate pass approval')).toMatchObject({ checked: false, busy: false }));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
    expect(portal.people[0].flags.gatepass_approval).toBe(false);
  });

  it('shows the server sentence for a 422 and rolls the switch back', async () => {
    const { server } = await open('601');
    await screen.findByTestId('permissions-flags');
    server.failNext(validationFailed({ value: ['The value field must be true or false.'] }, 'That permission cannot be changed.'), { match: PATCH, times: 1 });

    await flip('Gate pass approval');

    expect(await screen.findByText('That permission cannot be changed.')).toBeTruthy();
    await waitFor(() => expect(state('Gate pass approval')).toMatchObject({ checked: false, busy: false }));
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
  });

  it('shows the server sentence for a 403 and rolls the switch back', async () => {
    const { server } = await open('601');
    await screen.findByTestId('permissions-flags');
    server.failNext(apiError('forbidden', 'Only an Admin can change permissions.', 403), { match: PATCH, times: 1 });

    await flip('Feed posting');

    expect(await screen.findByText('Only an Admin can change permissions.')).toBeTruthy();
    await waitFor(() => expect(state('Feed posting')).toMatchObject({ checked: true, busy: false }));
  });

  it('says so, with "Try again", when the person is loaded but the permissions list waits for a connection', async () => {
    const { app } = await open('601');
    await screen.findByTestId('permissions-flags');

    await app.setOnline(false);
    await act(async () => {
      await app.client.resetQueries({ queryKey: ['settings', 'permissions', 'catalog'] });
    });

    expect(await screen.findByTestId('permissions-flags-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the permissions")).toBeTruthy();
    expect(screen.queryByTestId('permissions-flags-loading')).toBeNull();
    // The person is still shown.
    expect(screen.getByText('Test Person 01')).toBeTruthy();
  });

  it('says so, with "Try again", when the history waits for a connection', async () => {
    const { app } = await open('601');
    await screen.findByTestId('permissions-flags');

    await app.setOnline(false);
    await act(async () => {
      await app.client.resetQueries({ queryKey: ['settings', 'permissions', 'log'] });
    });

    expect(await screen.findByTestId('permissions-history-error')).toBeTruthy();
    expect(screen.queryByTestId('permissions-history-loading')).toBeNull();
  });

  it('is disabled while offline, with the offline note, and sends nothing', async () => {
    const { app, server } = await open('601');
    await screen.findByTestId('permissions-flags');

    await app.setOnline(false);

    expect(await screen.findByTestId('permissions-offline')).toBeTruthy();
    expect(screen.getByText("Offline · settings can't be changed")).toBeTruthy();
    expect(state('Gate pass approval')).toMatchObject({ disabled: true });
    await flip('Gate pass approval');
    expect(server.requests(PATCH)).toHaveLength(0);
  });
});

describe('the audit role and the housekeeping role', () => {
  it('shows the current role, and "None" when there is none', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { people: [person(1, { audit_role: 'viewer' }), person(2)] });
    await renderWithApp(<PersonScreen id="601" />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByLabelText('Audit role, Viewer')).toBeTruthy();
    expect(screen.getByLabelText('Housekeeping role, None')).toBeTruthy();
  });

  it('picks a role from a sheet that lists None first, and saves it at once', async () => {
    const { server, portal } = await open('601');
    await fireEvent.press(await screen.findByLabelText('Audit role, None'));

    const sheet = await screen.findByTestId('permissions-audit-role-sheet');
    const rows = within(sheet).getAllByRole('radio');
    expect(rows).toHaveLength(5);
    for (const word of ['None', 'Admin', 'Manager', 'Inspector', 'Viewer']) expect(within(sheet).getByText(word)).toBeTruthy();
    expect(screen.getByTestId('permissions-audit-role-sheet-none').props.accessibilityState).toMatchObject({ checked: true });

    await fireEvent.press(screen.getByTestId('permissions-audit-role-sheet-viewer'));

    await waitFor(() => expect(server.applied('PUT /admin/permissions/users/:id/audit-role')).toHaveLength(1));
    expect(server.requests('PUT /admin/permissions/users/:id/audit-role')[0].body).toEqual({ audit_role: 'viewer' });
    expect(await screen.findByLabelText('Audit role, Viewer')).toBeTruthy();
    expect(portal.people[0].audit_role).toBe('viewer');
    expect(await screen.findByText('Saved', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('clears a role with None, sending null', async () => {
    const server = createFakeServer();
    const portal = installPermissionRoutes(server, { people: [person(1, { housekeeping_role: 'minibar' })] });
    await renderWithApp(<PersonScreen id="601" />, { session: 'admin', caps: ADMIN_CAPS, server });
    await fireEvent.press(await screen.findByLabelText('Housekeeping role, Minibar'));
    await screen.findByTestId('permissions-housekeeping-role-sheet');

    await fireEvent.press(screen.getByTestId('permissions-housekeeping-role-sheet-none'));

    await waitFor(() => expect(server.applied('PUT /admin/permissions/users/:id/housekeeping-role')).toHaveLength(1));
    expect(server.requests('PUT /admin/permissions/users/:id/housekeeping-role')[0].body).toEqual({ housekeeping_role: null });
    expect(await screen.findByLabelText('Housekeeping role, None')).toBeTruthy();
    expect(portal.people[0].housekeeping_role).toBeNull();
  });

  it('keeps the old role and says why when the server refuses the pick', async () => {
    const { server } = await open('601');
    server.failNext(apiError('forbidden', 'Only an Admin can change roles.', 403), { match: 'PUT /admin/permissions/users/:id/audit-role' });
    await fireEvent.press(await screen.findByLabelText('Audit role, None'));
    await fireEvent.press(await screen.findByTestId('permissions-audit-role-sheet-manager'));

    expect(await screen.findByText('Only an Admin can change roles.', { includeHiddenElements: true })).toBeTruthy();
    expect(await screen.findByLabelText('Audit role, None')).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledWith(Haptics.NotificationFeedbackType.Error);
  });

  it('is disabled while offline', async () => {
    const { app } = await open('601');
    await screen.findByLabelText('Audit role, None');
    await app.setOnline(false);

    await waitFor(() => expect(screen.getByLabelText('Audit role, None').props.accessibilityState).toMatchObject({ disabled: true }));
  });
});

describe('history', () => {
  it('lists who changed what, from what to what, where it came from and when', async () => {
    const server = createFakeServer();
    const portal = installPermissionRoutes(server, { people: [person(1)] });
    portal.history.set(601, [
      {
        id: 3,
        changed_by: { id: 1, name: 'Test Admin' },
        permission: 'can_post_feed',
        permission_label: 'Feed posting',
        old_value: false,
        new_value: true,
        source: 'bulk',
        source_detail: null,
        created_at: '2026-11-20T09:30:00+05:00',
      },
      {
        id: 2,
        changed_by: { id: 1, name: 'Test Admin' },
        permission: 'gatepass_approval',
        permission_label: 'Gate pass approval',
        old_value: true,
        new_value: false,
        source: 'filter',
        source_detail: 'department: Test Kitchen',
        created_at: '2026-11-19T10:00:00+05:00',
      },
      {
        id: 1,
        changed_by: { id: 2, name: 'Test Hr' },
        permission: 'audit_role',
        permission_label: 'Audit role',
        old_value: false,
        new_value: true,
        source: 'single',
        source_detail: 'none → viewer',
        created_at: '2026-11-18T08:15:00+05:00',
      },
    ]);
    await renderWithApp(<PersonScreen id="601" />, { session: 'admin', caps: ADMIN_CAPS, server });

    const feed = await screen.findByTestId('history-row-3');
    expect(within(feed).getByText('Feed posting')).toBeTruthy();
    expect(within(feed).getByText('Off → On')).toBeTruthy();
    expect(within(feed).getByText(/Test Admin · Several people · 20 Nov.*09:30/)).toBeTruthy();

    const filter = screen.getByTestId('history-row-2');
    expect(within(filter).getByText('On → Off')).toBeTruthy();
    expect(within(filter).getByText(/Test Admin · By filter · department: Test Kitchen · 19 Nov/)).toBeTruthy();

    const role = screen.getByTestId('history-row-1');
    expect(within(role).getByText('Audit role')).toBeTruthy();
    expect(within(role).getByText('None → Viewer')).toBeTruthy();
    expect(within(role).getByText(/Test Hr · One person · 18 Nov/)).toBeTruthy();
  });

  it('says there are no changes yet, and shows the new change after a flip', async () => {
    await open('602');
    expect(await screen.findByTestId('permissions-history-empty')).toBeTruthy();

    await flip('Feed posting');
    expect(await screen.findByTestId('history-row-1')).toBeTruthy();
    expect(screen.queryByTestId('permissions-history-empty')).toBeNull();
  });

  it('shows an error with "Try again" when the history cannot be loaded', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server);
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /admin/permissions/users/:id/log' });
    await renderWithApp(<PersonScreen id="601" />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-history-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load the history")).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Try again' })[0]);
    expect(await screen.findByTestId('permissions-history-empty')).toBeTruthy();
  });
});

describe('server and phone agree on the key', () => {
  it('uses the same person key whether the id is a number or a route text', async () => {
    const { app } = await open('601');
    await screen.findByText('Test Person 01');
    expect(app.client.getQueryData(['settings', 'permissions', 'user', 601])).toBeDefined();
    expect(app.client.getQueryData(['settings', 'permissions', 'user', '601'])).toBeUndefined();
  });
});
