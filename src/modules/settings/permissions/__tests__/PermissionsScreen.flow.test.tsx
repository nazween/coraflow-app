/**
 * The Permissions list through the harness: a fake portal that keeps the people in memory, the real screen, sheets, toasts and
 * confirmations. Stats header, filters that reach the query, page-by-page loading, the row, select mode with the glass bar,
 * the bulk change with its count, the 200 limit, and the states of a list screen.
 */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, ok, paged, renderWithApp, validationFailed, type FakeServer } from '@/testing';

import { SEARCH_DEBOUNCE_MS, PermissionsScreen } from '../screens/PermissionsScreen';
import { pickedIds, resetPermissionSelection, usePermissionSelection } from '../selection';
import { ADMIN_CAPS, flagsOf, installPermissionRoutes, item, people, person } from '../testing/fixtures';

const LIST = 'GET /admin/permissions/users';
const STATS = 'GET /admin/permissions/stats';
const BULK = 'POST /admin/permissions/bulk';

beforeEach(() => {
  resetNetMonitor();
  resetPermissionSelection();
});

interface OpenOptions {
  people?: ReturnType<typeof people>;
  caps?: string[];
  startSelecting?: boolean;
  offline?: boolean;
}

async function open(options: OpenOptions = {}) {
  const server = createFakeServer();
  const portal = installPermissionRoutes(server, { people: options.people ?? seed() });
  const app = await renderWithApp(<PermissionsScreen startSelecting={options.startSelecting} />, {
    session: 'admin',
    caps: options.caps ?? ADMIN_CAPS,
    server,
    offline: options.offline,
  });
  return { app, server, portal };
}

/** Five people: 01 and 03 can post to the feed, 02 can approve gate passes, 05 is a HOD. */
function seed() {
  return [
    person(1, { flags: flagsOf(['can_post_feed']) }),
    person(2, { flags: flagsOf(['gatepass_approval']) }),
    person(3, { flags: flagsOf(['can_post_feed', 'executive_office']) }),
    person(4),
    person(5, { role: 'HOD' }),
  ];
}

const lastList = (server: FakeServer) => server.requests(LIST).at(-1)?.query;
const picked = () => pickedIds(usePermissionSelection.getState().picked);
const rowState = (id: number) => screen.getByTestId(`person-row-${id}`).props.accessibilityState;

describe('the list', () => {
  it('shows a row per person: name, "role · department" and how many permissions are on', async () => {
    const { app, server } = await open();

    const first = await screen.findByTestId('person-row-601');
    expect(within(first).getByText('Test Person 01')).toBeTruthy();
    expect(within(first).getByText('Employee · Test Kitchen')).toBeTruthy();
    expect(within(first).getByText('1 on')).toBeTruthy();
    expect(within(screen.getByTestId('person-row-602')).getByText('Employee · Test Rooms')).toBeTruthy();
    expect(within(screen.getByTestId('person-row-603')).getByText('2 on')).toBeTruthy();
    expect(within(screen.getByTestId('person-row-604')).getByText('0 on')).toBeTruthy();
    expect(within(screen.getByTestId('person-row-605')).getByText('HOD · Test Kitchen')).toBeTruthy();

    expect(server.requests(LIST)[0].bearer).toBe(app.token);
    expect(server.requests(LIST)[0].query).toEqual({ page: '1' });
    expect(usePreventScreenCapture).toHaveBeenCalled();
    expect(app.client.getQueryCache().find({ queryKey: ['settings', 'permissions', 'list'], exact: false })?.meta).toEqual({ persist: false });
  });

  it('shows the stats header: the total as a count-up numeral and the three most-granted permissions', async () => {
    await open();

    expect(await screen.findByLabelText('5 people')).toBeTruthy();
    expect(screen.getByTestId('permissions-stats-total')).toBeTruthy();
    expect(screen.getByText('Feed posting 2')).toBeTruthy();
    expect(screen.getByText('Executive Office 1')).toBeTruthy();
    expect(screen.getByText('Gate pass approval 1')).toBeTruthy();
    // Only three, and none for a permission nobody holds.
    expect(screen.queryByTestId('permissions-stats-flag-guestid_access')).toBeNull();
    expect(screen.getByText('Most granted')).toBeTruthy();
  });

  it('opens a person on a tap, by route string', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByTestId('person-row-602'));

    expect(app.router?.push).toHaveBeenCalledWith('/m/settings/permissions/user/602');
  });

  it('shows a skeleton while it loads', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/admin/permissions/users', async () => {
      await held;
      return ok([]);
    });
    await renderWithApp(<PermissionsScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-list-skeleton')).toBeTruthy();
    release();
    expect(await screen.findByTestId('permissions-list-empty')).toBeTruthy();
    expect(screen.getByText('No people yet')).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the list when it is pressed', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { people: seed() });
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: LIST });
    await renderWithApp(<PermissionsScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-list-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load people")).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('person-row-601')).toBeTruthy();
  });

  it('says so, with "Try again", when the phone is offline and nothing was saved', async () => {
    const { app } = await open();
    await screen.findByTestId('person-row-601');

    await app.setOnline(false);
    // Nothing saved any more: the list query now waits for a connection.
    await act(async () => {
      await app.client.resetQueries({ queryKey: ['settings', 'permissions', 'list'] });
    });

    expect(await screen.findByTestId('permissions-list-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load people")).toBeTruthy();
    expect(screen.queryByTestId('permissions-list-skeleton')).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();

    // Back online, the waiting query goes out by itself and the list appears.
    await app.setOnline(true);
    expect(await screen.findByTestId('person-row-601')).toBeTruthy();
  });

  it('shows "no access" and asks for nothing without settings.access', async () => {
    const { server } = await open({ caps: [] });

    expect(await screen.findByTestId('permissions-forbidden')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('permissions-list')).toBeNull();
    expect(server.requests(LIST)).toHaveLength(0);
    expect(server.requests(STATS)).toHaveLength(0);
  });

  it('shows "no access" when the server refuses the person', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server);
    server.get('/admin/permissions/users', forbidden());
    await renderWithApp(<PermissionsScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('permissions-forbidden-list')).toBeTruthy();
    expect(screen.queryByTestId('permissions-list-error')).toBeNull();
  });

  it('keeps the stats from blocking the list: a failed stats call says so and offers "Try again"', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { people: seed() });
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: STATS });
    await renderWithApp(<PermissionsScreen />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByTestId('person-row-601')).toBeTruthy();
    expect(await screen.findByText("Couldn't load the numbers.")).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Try again' })[0]);
    expect(await screen.findByLabelText('5 people')).toBeTruthy();
  });
});

describe('search, chips and paging', () => {
  it('waits 300 ms after the last key before it searches, and sends the text as search', async () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    const { server } = await open();
    await screen.findByTestId('person-row-601');
    const before = server.requests(LIST).length;

    const field = screen.getByLabelText('Search people');
    await fireEvent.changeText(field, 'T');
    await fireEvent.changeText(field, 'Te');
    await fireEvent.changeText(field, 'Test Person 02');
    expect(server.requests(LIST)).toHaveLength(before);

    await waitFor(() => expect(server.requests(LIST).length).toBeGreaterThan(before));
    expect(lastList(server)).toMatchObject({ search: 'Test Person 02', page: '1' });
    expect(await screen.findByTestId('person-row-602')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('person-row-601')).toBeNull());
    expect(await screen.findByText('1 person matches')).toBeTruthy();
  });

  it('filters by department from the chip, and clears it again with "All departments"', async () => {
    const { server } = await open();
    await screen.findByTestId('person-row-601');

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Department' }));
    await fireEvent.press(await screen.findByTestId('permissions-department-sheet-Test Rooms'));

    await waitFor(() => expect(lastList(server)).toMatchObject({ department: 'Test Rooms' }));
    expect(await screen.findByRole('checkbox', { name: 'Test Rooms' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('person-row-601')).toBeNull());
    expect(screen.getByTestId('person-row-602')).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Test Rooms' }));
    await fireEvent.press(await screen.findByTestId('permissions-department-sheet-none'));
    // The unfiltered list is still in the cache (30 s), so it comes back at once without another request.
    expect(await screen.findByTestId('person-row-601')).toBeTruthy();
    expect(await screen.findByRole('checkbox', { name: 'Department' })).toBeTruthy();
  });

  it('filters by role and by "has permission", with the web form names', async () => {
    const { server } = await open();
    await screen.findByTestId('person-row-601');

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Role' }));
    await fireEvent.press(await screen.findByTestId('permissions-role-sheet-HOD'));
    await waitFor(() => expect(lastList(server)).toMatchObject({ role: 'HOD' }));
    await waitFor(() => expect(screen.queryByTestId('person-row-601')).toBeNull());
    expect(screen.getByTestId('person-row-605')).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'HOD' }));
    await fireEvent.press(await screen.findByTestId('permissions-role-sheet-none'));
    expect(await screen.findByTestId('person-row-601')).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Has permission' }));
    await fireEvent.press(await screen.findByTestId('permissions-permission-sheet-can_post_feed'));
    await waitFor(() => expect(lastList(server)).toMatchObject({ has_permission: 'can_post_feed' }));
    expect(await screen.findByTestId('person-row-601')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('person-row-602')).toBeNull());
    expect(await screen.findByRole('checkbox', { name: 'Feed posting' })).toBeTruthy();
  });

  it('says "No one matches" for a filter that finds nobody', async () => {
    await open();
    await screen.findByTestId('person-row-601');
    await fireEvent.changeText(screen.getByLabelText('Search people'), 'nobody at all');

    expect(await screen.findByTestId('permissions-list-empty')).toBeTruthy();
    expect(screen.getByText('No one matches')).toBeTruthy();
  });

  it('loads the next page of 24 when the list reaches its end, and stops after the last', async () => {
    const { server, app } = await open({ people: people(30) });
    await screen.findByTestId('person-row-601');
    expect(server.requests(LIST)).toHaveLength(1);
    expect(await screen.findByLabelText('30 people')).toBeTruthy();

    await act(async () => {
      fireEvent(screen.getByTestId('permissions-list'), 'endReached');
    });
    await waitFor(() => expect(server.requests(LIST)).toHaveLength(2));
    expect(server.requests(LIST)[1].query).toMatchObject({ page: '2' });
    await waitFor(() => {
      const data = app.client.getQueryData<{ pages: unknown[] }>(['settings', 'permissions', 'list', { search: '', department: '', role: '', hasPermission: '' }]);
      expect(data?.pages).toHaveLength(2);
    });

    await act(async () => {
      fireEvent(screen.getByTestId('permissions-list'), 'endReached');
    });
    expect(server.requests(LIST)).toHaveLength(2);
  });
});

describe('select mode', () => {
  it('starts from "Select", shows a checkbox on each row, and a tap picks and un-picks', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Select people' }));

    expect(await screen.findByText('Select people')).toBeTruthy();
    expect(rowState(601)).toMatchObject({ checked: false });
    expect(screen.getByRole('button', { name: 'Done selecting' })).toBeTruthy();

    await fireEvent.press(screen.getByTestId('person-row-601'));
    await fireEvent.press(screen.getByTestId('person-row-603'));
    expect(await screen.findByText('2 selected')).toBeTruthy();
    expect(rowState(601)).toMatchObject({ checked: true });
    expect(rowState(602)).toMatchObject({ checked: false });
    expect(picked()).toEqual([601, 603]);

    await fireEvent.press(screen.getByTestId('person-row-601'));
    expect(await screen.findByText('1 selected')).toBeTruthy();
    expect(picked()).toEqual([603]);
  });

  it('does not open a person while selecting', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Select people' }));
    await fireEvent.press(screen.getByTestId('person-row-601'));

    expect(app.router?.push).not.toHaveBeenCalled();
  });

  it('starts with a long press, with that person picked', async () => {
    await open();
    await fireEvent(await screen.findByTestId('person-row-602'), 'longPress');

    expect(await screen.findByText('1 selected')).toBeTruthy();
    expect(rowState(602)).toMatchObject({ checked: true });
    expect(screen.getByTestId('permissions-bar')).toBeTruthy();
  });

  it('opens in select mode when asked to', async () => {
    await open({ startSelecting: true });
    expect(await screen.findByText('Select people')).toBeTruthy();
    expect(screen.getByTestId('permissions-bar')).toBeTruthy();
  });

  it('picks everyone loaded with "Select all" and clears with "Clear"', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Select people' }));
    await fireEvent.press(await screen.findByTestId('permissions-select-all'));

    expect(await screen.findByText('5 selected')).toBeTruthy();
    expect(picked()).toEqual([601, 602, 603, 604, 605]);
    await fireEvent.press(screen.getByTestId('permissions-clear'));
    expect(await screen.findByText('Select people')).toBeTruthy();
    expect(picked()).toEqual([]);
  });

  it('keeps "Select all" grey, and hides the match count, while the old rows wait for a new filter', async () => {
    const server = createFakeServer();
    installPermissionRoutes(server, { people: seed() });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The first page comes at once; the Test Rooms page waits until the test lets it through.
    server.get('/admin/permissions/users', async (req) => {
      if (req.query.department === 'Test Rooms') {
        await held;
        return paged([item(seed()[1])], { page: 1, per_page: 24, total: 1 });
      }
      return paged(seed().map(item), { page: 1, per_page: 24, total: 5 });
    });
    await renderWithApp(<PermissionsScreen startSelecting />, { session: 'admin', caps: ADMIN_CAPS, server });
    await screen.findByTestId('person-row-601');
    await waitFor(() => expect(screen.getByTestId('permissions-select-all').props.accessibilityState).toMatchObject({ disabled: false }));

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Department' }));
    await fireEvent.press(await screen.findByTestId('permissions-department-sheet-Test Rooms'));
    await waitFor(() => expect(lastList(server)).toMatchObject({ department: 'Test Rooms' }));

    // The previous filter's five rows are still shown: they cannot be picked all at once, and their total is not shown.
    expect(screen.getByTestId('person-row-601')).toBeTruthy();
    expect(screen.getByTestId('permissions-select-all').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('permissions-select-all'));
    expect(picked()).toEqual([]);
    expect(screen.queryByTestId('permissions-match-count')).toBeNull();

    release();
    await waitFor(() => expect(screen.queryByTestId('person-row-601')).toBeNull());
    expect(await screen.findByText('1 person matches')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('permissions-select-all').props.accessibilityState).toMatchObject({ disabled: false }));
    await fireEvent.press(screen.getByTestId('permissions-select-all'));
    expect(picked()).toEqual([602]);
  });

  it('refreshes the stats with the list on pull to refresh', async () => {
    const { server } = await open();
    await screen.findByTestId('person-row-601');
    await waitFor(() => expect(server.requests(STATS)).toHaveLength(1));
    const lists = server.requests(LIST).length;

    await act(async () => {
      screen.getByTestId('permissions-list').props.refreshControl.props.onRefresh();
    });

    await waitFor(() => expect(server.requests(STATS)).toHaveLength(2));
    expect(server.requests(LIST).length).toBeGreaterThan(lists);
  });

  it('shows the glass bar with the two actions, both grey until someone is picked', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Select people' }));

    expect(screen.getByRole('button', { name: 'Set permissions' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Apply template' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('person-row-601'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Set permissions' }).props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it('leaves select mode with "Done" and forgets the picks', async () => {
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Select people' }));
    await fireEvent.press(screen.getByTestId('person-row-601'));
    await fireEvent.press(screen.getByRole('button', { name: 'Done selecting' }));

    await waitFor(() => expect(screen.queryByTestId('permissions-bar')).toBeNull());
    expect(picked()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Select people' })).toBeTruthy();
  });

  it('forgets the picks when the screen closes', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Select people' }));
    await fireEvent.press(screen.getByTestId('person-row-601'));
    expect(picked()).toEqual([601]);

    await app.unmount();
    expect(picked()).toEqual([]);
    expect(usePermissionSelection.getState().selecting).toBe(false);
  });
});

describe('Set permissions', () => {
  async function selectTwo() {
    const result = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Select people' }));
    await fireEvent.press(await screen.findByTestId('person-row-601'));
    await fireEvent.press(screen.getByTestId('person-row-604'));
    await screen.findByText('2 selected');
    return result;
  }

  async function pick(keys: string[], mode: 'Turn on' | 'Turn off' = 'Turn on') {
    await fireEvent.press(screen.getByRole('button', { name: 'Set permissions' }));
    await screen.findByTestId('permissions-set-sheet');
    if (mode === 'Turn off') await fireEvent.press(screen.getByRole('radio', { name: 'Turn off' }));
    for (const key of keys) await fireEvent.press(screen.getByTestId(`permissions-set-sheet-${key}`));
  }

  it('picks flags and on or off, asks "Change 2 people?" with the count, then sends booleans', async () => {
    const { server, portal } = await selectTwo();
    await pick(['gatepass_approval', 'can_post_feed']);
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-submit'));

    expect(await screen.findByText('Change 2 people?', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText(/Turn on Gate pass approval and Feed posting\./, { includeHiddenElements: true })).toBeTruthy();
    // Nothing has been sent yet: the count came first.
    expect(server.requests(BULK)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Change 2 people', hidden: true }));

    await waitFor(() => expect(server.applied(BULK)).toHaveLength(1));
    const [sent] = server.requests(BULK);
    expect(sent.body).toEqual({ user_ids: [601, 604], permissions: { gatepass_approval: true, can_post_feed: true } });
    for (const value of Object.values((sent.body as { permissions: Record<string, unknown> }).permissions)) expect(typeof value).toBe('boolean');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Updated 2 people.')).toBeTruthy();
    expect(portal.people.find((p) => p.id === 604)?.flags.gatepass_approval).toBe(true);
    expect(portal.people.find((p) => p.id === 604)?.flags.can_post_feed).toBe(true);
  });

  it('sends false for "Turn off"', async () => {
    const { server } = await selectTwo();
    await pick(['can_post_feed'], 'Turn off');
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-submit'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change 2 people', hidden: true }));

    await waitFor(() => expect(server.applied(BULK)).toHaveLength(1));
    expect(server.requests(BULK)[0].body).toEqual({ user_ids: [601, 604], permissions: { can_post_feed: false } });
  });

  it('refreshes the rows and the stats after the change, and leaves select mode', async () => {
    const { server } = await selectTwo();
    expect(await screen.findByLabelText('5 people')).toBeTruthy();
    const statsBefore = server.requests(STATS).length;
    const listBefore = server.requests(LIST).length;
    await pick(['gatepass_approval']);
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-submit'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change 2 people', hidden: true }));

    await waitFor(() => expect(server.applied(BULK)).toHaveLength(1));
    await waitFor(() => expect(server.requests(STATS).length).toBeGreaterThan(statsBefore));
    await waitFor(() => expect(server.requests(LIST).length).toBeGreaterThan(listBefore));
    // Person 04 had none; now one is on. Person 01 had one; now two.
    expect(await screen.findByText('Gate pass approval 3')).toBeTruthy();
    await waitFor(() => expect(within(screen.getByTestId('person-row-604')).getByText('1 on')).toBeTruthy());
    expect(within(screen.getByTestId('person-row-601')).getByText('2 on')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('permissions-bar')).toBeNull());
    expect(picked()).toEqual([]);
  });

  it('sends nothing when the question is cancelled, and keeps the picks', async () => {
    const { server } = await selectTwo();
    await pick(['can_post_feed']);
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-submit'));
    await screen.findByText('Change 2 people?', { includeHiddenElements: true });
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));

    expect(server.requests(BULK)).toHaveLength(0);
    expect(picked()).toEqual([601, 604]);
  });

  it('keeps "Review change" grey until a permission is picked', async () => {
    await selectTwo();
    await fireEvent.press(screen.getByRole('button', { name: 'Set permissions' }));
    await screen.findByTestId('permissions-set-sheet');

    expect(screen.getByTestId('permissions-set-sheet-submit').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByText('Nothing picked yet.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-can_post_feed'));
    expect(await screen.findByText('1 permission to turn on.')).toBeTruthy();
  });

  it('shows the server sentence when the server refuses the change, and keeps the picks', async () => {
    const { server } = await selectTwo();
    server.failNext(validationFailed({ permissions: ['no'] }, 'That change is not allowed.'), { match: BULK });
    await pick(['can_post_feed']);
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-submit'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change 2 people', hidden: true }));

    expect(await screen.findByText('That change is not allowed.', { includeHiddenElements: true })).toBeTruthy();
    expect(picked()).toEqual([601, 604]);
  });

  it('shows the connection sentence when the answer never comes', async () => {
    const { server } = await selectTwo();
    server.failNext(apiError('busy', 'Busy.', 503), { match: BULK });
    await pick(['can_post_feed']);
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-submit'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change 2 people', hidden: true }));

    expect(await screen.findByText("Couldn't save. Check your connection.", { includeHiddenElements: true })).toBeTruthy();
  });

  it('asks about one person with "person", not "people"', async () => {
    await open();
    await fireEvent(await screen.findByTestId('person-row-602'), 'longPress');
    await pick(['can_post_feed']);
    await fireEvent.press(screen.getByTestId('permissions-set-sheet-submit'));

    expect(await screen.findByText('Change 1 person?', { includeHiddenElements: true })).toBeTruthy();
  });

  it('is grey while offline', async () => {
    const { app } = await open();
    await fireEvent(await screen.findByTestId('person-row-602'), 'longPress');
    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Set permissions' }).props.accessibilityState).toMatchObject({ disabled: true }));
    expect(screen.getByRole('button', { name: 'Apply template' }).props.accessibilityState).toMatchObject({ disabled: true });
  });
});

describe('the 200 limit', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => 1000 + i);

  it('shows a message when more than 200 are picked, and does nothing for "Set permissions" or "Apply template"', async () => {
    const { server, app } = await open();
    await screen.findByTestId('person-row-601');
    await act(async () => {
      usePermissionSelection.getState().start();
      usePermissionSelection.getState().pickAll(ids(201));
    });

    expect(await screen.findByTestId('permissions-limit')).toBeTruthy();
    expect(screen.getAllByText(/201 people/).length).toBeGreaterThan(0);
    expect(screen.getByText('201 selected')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Set permissions' }));
    expect(screen.queryByTestId('permissions-set-sheet')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Apply template' }));
    expect(app.router?.push).not.toHaveBeenCalled();
    expect(server.requests(BULK)).toHaveLength(0);
  });

  it('lets exactly 200 through', async () => {
    const { app } = await open();
    await screen.findByTestId('person-row-601');
    await act(async () => {
      usePermissionSelection.getState().start();
      usePermissionSelection.getState().pickAll(ids(200));
    });

    expect(screen.queryByTestId('permissions-limit')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Apply template' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/settings/permissions/templates');
    await fireEvent.press(screen.getByRole('button', { name: 'Set permissions' }));
    expect(await screen.findByTestId('permissions-set-sheet')).toBeTruthy();
  });
});

describe('the menu and offline', () => {
  it('opens By filter and Templates from the "•••" menu', async () => {
    const { app } = await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change by department or role' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/settings/permissions/by-filter');

    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Templates' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/settings/permissions/templates');
  });

  it('shows the offline banner and keeps the saved list readable', async () => {
    const { app } = await open();
    await screen.findByTestId('person-row-601');
    await app.setOnline(false);

    expect(await screen.findByText(/Offline/)).toBeTruthy();
    expect(screen.getByTestId('person-row-601')).toBeTruthy();
  });
});
