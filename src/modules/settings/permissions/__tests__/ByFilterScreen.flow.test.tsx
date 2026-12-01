/**
 * The By filter screen through the harness: pick department or role and a value, see the count from the preview call,
 * choose the permissions, confirm "Change N people?", and only then write. The preview always comes before the write.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, renderWithApp, validationFailed } from '@/testing';

import { ByFilterScreen, permissionsSummary } from '../screens/ByFilterScreen';
import { ADMIN_CAPS, installPermissionRoutes, people, person } from '../testing/fixtures';

const PREVIEW = 'POST /admin/permissions/by-filter/preview';
const WRITE = 'POST /admin/permissions/by-filter';

beforeEach(() => resetNetMonitor());

async function open(options: { caps?: string[]; list?: ReturnType<typeof people> } = {}) {
  const server = createFakeServer();
  // 01, 03 and 05 are in Test Kitchen; 02 and 04 in Test Rooms; 05 is a HOD.
  const portal = installPermissionRoutes(server, { people: options.list ?? [...people(4), person(5, { role: 'HOD' })] });
  const app = await renderWithApp(<ByFilterScreen />, { session: 'admin', caps: options.caps ?? ADMIN_CAPS, server });
  return { app, server, portal };
}

async function chooseValue(testId: string) {
  await fireEvent.press(await screen.findByTestId('by-filter-value'));
  await fireEvent.press(await screen.findByTestId(testId));
}

async function chooseFlags(keys: string[], mode: 'Turn on' | 'Turn off' = 'Turn on') {
  await fireEvent.press(screen.getByTestId('by-filter-flags'));
  await screen.findByTestId('by-filter-flag-sheet');
  if (mode === 'Turn off') await fireEvent.press(screen.getByRole('radio', { name: 'Turn off' }));
  for (const key of keys) await fireEvent.press(screen.getByTestId(`by-filter-flag-sheet-${key}`));
  await fireEvent.press(screen.getByTestId('by-filter-flag-sheet-submit'));
}

describe('permissionsSummary', () => {
  it('says what is chosen, or "Choose"', () => {
    expect(permissionsSummary({})).toBe('Choose');
    expect(permissionsSummary({ a: true, b: true })).toBe('2 permissions on');
    expect(permissionsSummary({ a: false })).toBe('1 permission off');
    expect(permissionsSummary({ a: true, b: false })).toBe('1 permission on · 1 permission off');
  });
});

describe('the steps', () => {
  it('starts with nothing chosen: no preview call, and the review button is grey', async () => {
    const { server } = await open();

    expect(await screen.findByTestId('by-filter-value')).toBeTruthy();
    // Two rows still say "Choose": the department and the permissions.
    expect(screen.getAllByText('Choose')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Review change' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.queryByTestId('by-filter-preview')).toBeNull();
    expect(server.requests(PREVIEW)).toHaveLength(0);
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('shows the count from POST by-filter/preview as soon as a department is chosen', async () => {
    const { server, app } = await open();
    await chooseValue('by-filter-value-sheet-Test Kitchen');

    expect(await screen.findByTestId('by-filter-preview')).toBeTruthy();
    expect(screen.getByTestId('by-filter-count').props.children).toBe('3 people');
    expect(server.requests(PREVIEW)).toHaveLength(1);
    expect(server.requests(PREVIEW)[0].body).toEqual({ filter_type: 'department', filter_value: 'Test Kitchen' });
    expect(server.requests(PREVIEW)[0].bearer).toBe(app.token);
    expect(server.requests(WRITE)).toHaveLength(0);
  });

  it('switches to Role, forgets the department, and previews the role', async () => {
    const { server } = await open();
    await chooseValue('by-filter-value-sheet-Test Kitchen');
    await screen.findByTestId('by-filter-count');

    await fireEvent.press(screen.getByRole('radio', { name: 'Role' }));
    await waitFor(() => expect(screen.queryByTestId('by-filter-preview')).toBeNull());
    await chooseValue('by-filter-value-sheet-HOD');

    expect(await screen.findByText('1 person')).toBeTruthy();
    expect(server.requests(PREVIEW).at(-1)?.body).toEqual({ filter_type: 'role', filter_value: 'HOD' });
  });

  it('says so when no one is reached, and keeps the review button grey', async () => {
    await open({ list: [person(1, { status: 'Inactive' }), person(2)] });
    await chooseValue('by-filter-value-sheet-Test Kitchen');

    expect(await screen.findByText('0 people')).toBeTruthy();
    await chooseFlags(['can_post_feed']);
    expect(screen.getByRole('button', { name: 'Review change' }).props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('shows an error with "Try again" when the count cannot be loaded', async () => {
    const { server } = await open();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: PREVIEW });
    await chooseValue('by-filter-value-sheet-Test Kitchen');

    expect(await screen.findByTestId('by-filter-preview-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('by-filter-count')).toBeTruthy();
  });

  it('shows the chosen permissions in the row', async () => {
    await open();
    await chooseFlags(['can_post_feed', 'gatepass_approval']);
    expect(await screen.findByText('2 permissions on')).toBeTruthy();
  });

  it('keeps the review button grey until a value and a permission are both chosen', async () => {
    await open();
    await chooseValue('by-filter-value-sheet-Test Kitchen');
    await screen.findByTestId('by-filter-count');
    expect(screen.getByRole('button', { name: 'Review change' }).props.accessibilityState).toMatchObject({ disabled: true });

    await chooseFlags(['can_post_feed']);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review change' }).props.accessibilityState).toMatchObject({ disabled: false }));
  });
});

describe('the change', () => {
  async function ready(mode: 'Turn on' | 'Turn off' = 'Turn on', keys = ['can_post_feed', 'executive_office']) {
    const result = await open();
    await chooseValue('by-filter-value-sheet-Test Kitchen');
    await screen.findByTestId('by-filter-count');
    await chooseFlags(keys, mode);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review change' }).props.accessibilityState).toMatchObject({ disabled: false }));
    return result;
  }

  it('asks "Change 3 people?" with the previewed count, and writes only after the confirm', async () => {
    const { server, portal } = await ready();
    await fireEvent.press(screen.getByRole('button', { name: 'Review change' }));

    expect(await screen.findByText('Change 3 people?', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText(/Turn on Executive Office and Feed posting\./, { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText(/everyone in the department "Test Kitchen"/, { includeHiddenElements: true })).toBeTruthy();
    // The preview came first and nothing has been written yet.
    expect(server.requests(PREVIEW)).toHaveLength(1);
    expect(server.requests(WRITE)).toHaveLength(0);

    await fireEvent.press(screen.getByRole('button', { name: 'Change 3 people', hidden: true }));

    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(1));
    const log = server.requests().map((r) => `${r.method} ${r.path}`);
    expect(log.indexOf('POST /admin/permissions/by-filter/preview')).toBeLessThan(log.indexOf('POST /admin/permissions/by-filter'));
    const [sent] = server.requests(WRITE);
    expect(sent.body).toEqual({ filter_type: 'department', filter_value: 'Test Kitchen', permissions: { can_post_feed: true, executive_office: true } });
    for (const value of Object.values((sent.body as { permissions: Record<string, unknown> }).permissions)) expect(typeof value).toBe('boolean');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Updated 3 people.', { includeHiddenElements: true })).toBeTruthy();
    expect(portal.people.filter((p) => p.department === 'Test Kitchen').every((p) => p.flags.can_post_feed)).toBe(true);
    expect(portal.people.filter((p) => p.department === 'Test Rooms').some((p) => p.flags.can_post_feed)).toBe(false);
  });

  it('sends false for "Turn off"', async () => {
    const { server } = await ready('Turn off', ['can_post_feed']);
    await fireEvent.press(screen.getByRole('button', { name: 'Review change' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change 3 people', hidden: true }));

    await waitFor(() => expect(server.applied(WRITE)).toHaveLength(1));
    expect(server.requests(WRITE)[0].body).toEqual({ filter_type: 'department', filter_value: 'Test Kitchen', permissions: { can_post_feed: false } });
  });

  it('sends nothing when the question is cancelled', async () => {
    const { server } = await ready();
    await fireEvent.press(screen.getByRole('button', { name: 'Review change' }));
    await screen.findByText('Change 3 people?', { includeHiddenElements: true });
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));

    expect(server.requests(WRITE)).toHaveLength(0);
  });

  it('leaves the screen after the change, and the people list refreshes', async () => {
    const { app } = await ready();
    app.client.setQueryData(['settings', 'permissions', 'stats'], { data: { total: 1, by_flag: {} }, meta: {} });
    await fireEvent.press(screen.getByRole('button', { name: 'Review change' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change 3 people', hidden: true }));

    await waitFor(() => {
      const left = (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;
      expect(left).toBeGreaterThan(0);
    });
    await waitFor(() => expect(app.client.getQueryState(['settings', 'permissions', 'stats'])?.isInvalidated).toBe(true));
  });

  it('shows the server sentence when the change is refused, and stays on the screen', async () => {
    const { server, app } = await ready();
    server.failNext(validationFailed({ permissions: ['no'] }, 'That change is not allowed.'), { match: WRITE });
    await fireEvent.press(screen.getByRole('button', { name: 'Review change' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Change 3 people', hidden: true }));

    expect(await screen.findByText('That change is not allowed.', { includeHiddenElements: true })).toBeTruthy();
    expect((app.router?.back as jest.Mock).mock.calls.length).toBe(0);
    expect(screen.getByRole('button', { name: 'Review change' })).toBeTruthy();
  });

  it('says so, with "Try again", when a value is chosen offline, instead of a skeleton that never ends', async () => {
    const { app, server } = await open();
    await screen.findByTestId('by-filter-value');
    await app.setOnline(false);
    await chooseValue('by-filter-value-sheet-Test Kitchen');

    expect(await screen.findByTestId('by-filter-preview-error')).toBeTruthy();
    expect(screen.getByText("Couldn't count the people")).toBeTruthy();
    expect(screen.queryByTestId('by-filter-preview-loading')).toBeNull();
    expect(server.requests(PREVIEW)).toHaveLength(0);
  });

  it('is grey while offline', async () => {
    const { app } = await ready();
    await app.setOnline(false);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Review change' }).props.accessibilityState).toMatchObject({ disabled: true }));
    expect(await screen.findByTestId('permissions-offline')).toBeTruthy();
  });
});

describe('access', () => {
  it('shows "no access" and asks for nothing without settings.access', async () => {
    const { server } = await open({ caps: [] });

    expect(await screen.findByTestId('permissions-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('by-filter-value')).toBeNull();
    expect(server.requests().filter((request) => request.path.startsWith('/admin'))).toHaveLength(0);
  });
});
