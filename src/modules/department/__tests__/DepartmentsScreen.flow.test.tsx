/**
 * The Departments screen through the harness: a fake portal that keeps a small list of departments, the real screen, the
 * real sheets, toasts and confirmations. One group per behaviour of the plan (wave D section 5.2): the list with
 * "N people", Add with its duplicate message, Rename with the old-name banner, the two-step Delete, the states of a
 * list screen, and the absence of the designations the website no longer has (decision D7).
 */
import fs from 'node:fs';
import path from 'node:path';

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import {
  apiError,
  conflict,
  created,
  createFakeServer,
  forbidden,
  noContent,
  notFound,
  ok,
  renderWithApp,
  validationFailed,
  type FakeServer,
} from '@/testing';

import { DepartmentsScreen } from '../screens/DepartmentsScreen';

const MANAGE = ['department.access', 'department.manage'];

interface Seed {
  id: number;
  name: string;
  /** Active people who carry the name. */
  people: number;
}

const SEED: Seed[] = [
  { id: 1, name: 'Test Kitchen', people: 12 },
  { id: 2, name: 'Test Spa', people: 1 },
  { id: 3, name: 'Test Stores', people: 0 },
];

const key = (name: string) => name.trim().toLowerCase();
const bodyName = (body: unknown) => String((body as { name?: unknown } | null)?.name ?? '').trim();

/** A portal that keeps the departments in memory and answers as the real one does (wave D 5.2, D-BE-03). */
function portal(seed: Seed[] = SEED): { server: FakeServer; rows: Seed[] } {
  const server = createFakeServer();
  const rows = seed.map((row) => ({ ...row }));
  let nextId = 100;
  const listed = () =>
    [...rows].sort((a, b) => key(a.name).localeCompare(key(b.name))).map((row) => ({ id: row.id, name: row.name, staff_count: row.people }));

  server.get('/hr/departments', () => ok(listed()));
  server.post(
    '/hr/departments',
    (req) => {
      const name = bodyName(req.body);
      if (rows.some((row) => key(row.name) === key(name))) {
        return conflict('duplicate', 'A department with this name already exists.');
      }
      const row = { id: nextId++, name, people: 0 };
      rows.push(row);
      return created({ id: row.id, name: row.name, staff_count: 0 });
    },
    { idempotency: 'required' },
  );
  server.patch(
    '/hr/departments/:id',
    (req) => {
      const row = rows.find((item) => item.id === Number(req.params.id));
      if (!row) return notFound();
      const name = bodyName(req.body);
      if (rows.some((item) => item.id !== row.id && key(item.name) === key(name))) {
        return validationFailed({ name: ['A department with this name already exists.'] }, 'Please check the form.', 'duplicate');
      }
      const onOldName = row.people;
      row.name = name;
      row.people = 0;
      return ok({ id: row.id, name: row.name, staff_count: row.people, staff_on_old_name: onOldName });
    },
    { idempotency: 'required' },
  );
  server.delete(
    '/hr/departments/:id',
    (req) => {
      const index = rows.findIndex((item) => item.id === Number(req.params.id));
      if (index < 0) return notFound();
      const row = rows[index];
      if (row.people > 0 && req.query.force !== 'true') {
        return apiError('conflict', 'People are still in this department.', 409, { reason: 'in_use', staff_count: row.people });
      }
      rows.splice(index, 1);
      return noContent();
    },
    { idempotency: 'required' },
  );
  return { server, rows };
}

async function open(server: FakeServer, options: { caps?: string[]; offline?: boolean } = {}) {
  return renderWithApp(<DepartmentsScreen />, {
    session: 'hrHod',
    caps: options.caps ?? MANAGE,
    server,
    offline: options.offline,
  });
}

/** Taps a row and then one of the choices of its action sheet. */
async function chooseFromRow(id: number, choice: 'Rename' | 'Delete') {
  await fireEvent.press(await screen.findByTestId(`department-row-${id}`));
  await fireEvent.press(await screen.findByRole('button', { name: choice }));
}

const typeName = async (text: string) => fireEvent.changeText(await screen.findByTestId('department-name-field'), text);

beforeEach(() => resetNetMonitor());

describe('the list', () => {
  it('shows every department with "N people" as its value, from the server, with the person\'s own token', async () => {
    const { server } = portal();
    const app = await open(server);

    const kitchen = await screen.findByTestId('department-row-1');
    expect(within(kitchen).getByText('Test Kitchen')).toBeTruthy();
    expect(within(kitchen).getByText('12 people')).toBeTruthy();
    expect(within(screen.getByTestId('department-row-2')).getByText('1 person')).toBeTruthy();
    expect(within(screen.getByTestId('department-row-3')).getByText('0 people')).toBeTruthy();
    expect(screen.getByText('Departments')).toBeTruthy();

    const [sent] = server.requests('GET /hr/departments');
    expect(sent.bearer).toBe(app.token);
    expect(screen.getByRole('button', { name: 'Add department' })).toBeTruthy();
  });

  it('shows the forbidden state and asks for nothing without department.manage', async () => {
    const { server } = portal();
    await open(server, { caps: ['department.access'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    // Every control that writes is absent, and the list was never requested.
    expect(screen.queryByTestId('department-add')).toBeNull();
    expect(screen.queryByTestId('department-row-1')).toBeNull();
    expect(server.requests('GET /hr/departments')).toHaveLength(0);
  });

  it('shows the forbidden state when the server refuses the person', async () => {
    const { server } = portal();
    server.get('/hr/departments', forbidden());
    await open(server);

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('department-add')).toBeNull();
    expect(screen.queryByTestId('departments-error')).toBeNull();
  });

  it('shows a skeleton while it loads', async () => {
    const { server } = portal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get('/hr/departments', async () => {
      await held;
      return ok([]);
    });
    await open(server);

    expect(await screen.findByTestId('departments-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    release();
    expect(await screen.findByTestId('departments-empty')).toBeTruthy();
  });

  it('says there are no departments and offers to add one', async () => {
    const { server } = portal([]);
    await open(server);

    expect(await screen.findByTestId('departments-empty')).toBeTruthy();
    expect(screen.getByText('No departments yet')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Add the first department' }));
    expect(await screen.findByTestId('department-name-field')).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the list when it is pressed', async () => {
    const { server } = portal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'GET /hr/departments' });
    await open(server);

    expect(await screen.findByTestId('departments-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load departments")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('department-row-1')).toBeTruthy();
    expect(screen.queryByTestId('departments-error')).toBeNull();
  });

  it('keeps the saved list readable offline, says changes need a connection, and greys every control that writes', async () => {
    const { server } = portal();
    const app = await open(server);
    await screen.findByTestId('department-row-1');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · departments can't be changed")).toBeTruthy();
    expect(screen.getByTestId('department-row-1')).toBeTruthy();
    expect(screen.getByTestId('department-add').props.accessibilityState).toMatchObject({ disabled: true });

    await fireEvent.press(screen.getByTestId('department-add'));
    expect(screen.queryByTestId('department-name-field')).toBeNull();

    // The row still opens its choices, but both are grey.
    await fireEvent.press(screen.getByTestId('department-row-1'));
    expect((await screen.findByRole('button', { name: 'Rename' })).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Delete' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(server.requests('POST /hr/departments')).toHaveLength(0);
  });

  it('says the list could not load, not an endless skeleton, when it is offline with nothing saved', async () => {
    const { server } = portal();
    const app = await open(server);
    await screen.findByTestId('department-row-1');

    await app.setOnline(false);
    // Nothing saved any more: the list query now waits for a connection.
    await act(async () => {
      await app.client.resetQueries({ queryKey: ['department', 'list'] });
    });

    expect(await screen.findByTestId('departments-offline-empty')).toBeTruthy();
    expect(screen.getByText("Couldn't load departments")).toBeTruthy();
    expect(screen.queryByTestId('departments-loading')).toBeNull();
    expect(screen.getByText("Offline · departments can't be changed")).toBeTruthy();
    expect(screen.queryByText('You can still read the saved list.')).toBeNull();
    expect(screen.queryByTestId('department-row-1')).toBeNull();

    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();

    // Back online, the waiting query goes out by itself and the list appears.
    await app.setOnline(true);
    expect(await screen.findByTestId('department-row-1')).toBeTruthy();
    expect(screen.queryByTestId('departments-offline-empty')).toBeNull();
  });
});

describe('add', () => {
  it('opens a sheet with one field, saves the name, closes, says so and shows the new department', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('department-row-1');

    await fireEvent.press(screen.getByTestId('department-add'));
    expect(await screen.findByText('Add a department')).toBeTruthy();
    expect(screen.getAllByTestId('department-name-field')).toHaveLength(1);

    await typeName('  Test Galley  ');
    await fireEvent.press(screen.getByTestId('department-save'));

    expect(await screen.findByText('Added Test Galley')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('department-name-field')).toBeNull());
    expect(await screen.findByText('Test Galley')).toBeTruthy();

    const [sent] = server.requests('POST /hr/departments');
    expect(sent.body).toEqual({ name: 'Test Galley' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(server.applied('POST /hr/departments')).toHaveLength(1);
  });

  it('asks for a name before it sends anything', async () => {
    const { server } = portal();
    await open(server);
    await fireEvent.press(await screen.findByTestId('department-add'));
    await typeName('   ');
    await fireEvent.press(await screen.findByTestId('department-save'));

    expect(await screen.findByText('Enter a department name.')).toBeTruthy();
    expect(server.requests('POST /hr/departments')).toHaveLength(0);
  });

  it('shows "That department already exists" under the field on a 409 duplicate, and lets the person fix it', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('department-row-1');

    await fireEvent.press(screen.getByTestId('department-add'));
    await typeName('test kitchen');
    await fireEvent.press(await screen.findByTestId('department-save'));

    expect(await screen.findByText('That department already exists')).toBeTruthy();
    // The sheet stays open with what was typed, and nothing was added.
    expect(screen.getByTestId('department-name-field').props.value).toBe('test kitchen');
    expect(server.applied('POST /hr/departments')).toHaveLength(1);
    expect(screen.queryByText(/^Added /)).toBeNull();

    await typeName('Test Kitchen Two');
    expect(screen.queryByText('That department already exists')).toBeNull();
    await fireEvent.press(screen.getByTestId('department-save'));
    expect(await screen.findByText('Added Test Kitchen Two')).toBeTruthy();
  });

  it('refreshes the list behind the sheet when the name already exists, so a department added elsewhere shows up', async () => {
    const { server, rows } = portal();
    await open(server);
    await screen.findByTestId('department-row-1');
    const before = server.requests('GET /hr/departments').length;

    // Added since the list was loaded (another phone, or an earlier add whose answer was lost).
    rows.push({ id: 50, name: 'Test Galley', people: 0 });
    await fireEvent.press(screen.getByTestId('department-add'));
    await typeName('Test Galley');
    await fireEvent.press(await screen.findByTestId('department-save'));

    expect(await screen.findByText('That department already exists', { includeHiddenElements: true })).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /hr/departments').length).toBeGreaterThan(before));
    expect(await screen.findByTestId('department-row-50', { includeHiddenElements: true })).toBeTruthy();
  });

  it('sends one request when the button is pressed twice in a row', async () => {
    const { server } = portal();
    await open(server);
    await fireEvent.press(await screen.findByTestId('department-add'));
    await typeName('Test Galley');

    const save = await screen.findByTestId('department-save');
    await fireEvent.press(save);
    await fireEvent.press(save);

    await screen.findByText('Added Test Galley');
    expect(server.requests('POST /hr/departments')).toHaveLength(1);
  });

  it('shows the server sentence in a toast when the add fails for another reason, and keeps the sheet', async () => {
    const { server } = portal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'POST /hr/departments' });
    await open(server);
    await fireEvent.press(await screen.findByTestId('department-add'));
    await typeName('Test Galley');
    await fireEvent.press(await screen.findByTestId('department-save'));

    // The toast rises above the open sheet; the sheet is the modal view, so the test library counts the toast as hidden.
    expect(
      await screen.findByText('Something went wrong on our side. Try again in a moment.', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(screen.getByTestId('department-name-field')).toBeTruthy();
    expect(server.applied('POST /hr/departments')).toHaveLength(0);
  });
});

describe('rename', () => {
  it('opens from the row with the name filled in, saves, closes and shows the new name', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(3, 'Rename');
    expect(await screen.findByText('Rename department')).toBeTruthy();
    expect((await screen.findByTestId('department-name-field')).props.value).toBe('Test Stores');

    await typeName('Test Supplies');
    await fireEvent.press(screen.getByTestId('department-save'));

    expect(await screen.findByText('Renamed to Test Supplies')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('department-name-field')).toBeNull());
    expect(await screen.findByText('Test Supplies')).toBeTruthy();
    expect(screen.queryByText('Test Stores')).toBeNull();

    const [sent] = server.requests('PATCH /hr/departments/:id');
    expect(sent.path).toBe('/hr/departments/3');
    expect(sent.body).toEqual({ name: 'Test Supplies' });
    expect(sent.idempotencyKey).toBeTruthy();
    // Nobody had the old name, so there is nothing to warn about.
    expect(screen.queryByTestId('departments-old-name')).toBeNull();
  });

  it('shows "N people still carry the old name. Update them from their profiles." when staff_on_old_name is above zero', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(1, 'Rename');
    await typeName('Test Galley');
    await fireEvent.press(await screen.findByTestId('department-save'));

    expect(await screen.findByText('12 people still carry the old name. Update them from their profiles.')).toBeTruthy();
    expect(screen.getByTestId('departments-old-name')).toBeTruthy();

    // The banner can be put away.
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByTestId('departments-old-name')).toBeNull());
  });

  it('says "1 person still carries" for one person', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(2, 'Rename');
    await typeName('Test Wellness');
    await fireEvent.press(await screen.findByTestId('department-save'));

    expect(await screen.findByText('1 person still carries the old name. Update them from their profiles.')).toBeTruthy();
  });

  it('shows "That department already exists" under the field when the server answers 422 duplicate', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(3, 'Rename');
    await typeName('TEST SPA');
    await fireEvent.press(await screen.findByTestId('department-save'));

    expect(await screen.findByText('That department already exists')).toBeTruthy();
    expect(screen.getByTestId('department-name-field')).toBeTruthy();
    expect(screen.queryByText(/^Renamed to/)).toBeNull();
  });

  it('keeps the button grey until the name is different', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(3, 'Rename');
    const save = await screen.findByTestId('department-save');
    expect(save.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(save);
    expect(server.requests('PATCH /hr/departments/:id')).toHaveLength(0);

    await typeName('Test Supplies');
    expect(screen.getByTestId('department-save').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('closes the sheet and tells the person when someone else deleted the department meanwhile', async () => {
    const { server, rows } = portal();
    await open(server);
    await screen.findByTestId('department-row-3');

    await chooseFromRow(3, 'Rename');
    rows.splice(
      rows.findIndex((row) => row.id === 3),
      1,
    );
    await typeName('Test Supplies');
    await fireEvent.press(await screen.findByTestId('department-save'));

    expect(await screen.findByText('That department was already removed.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('department-name-field')).toBeNull());
    await waitFor(() => expect(screen.queryByTestId('department-row-3')).toBeNull());
  });

  it('is not offered while offline: the save button is grey', async () => {
    const { server } = portal();
    const app = await open(server);
    await chooseFromRow(3, 'Rename');
    await typeName('Test Supplies');

    await app.setOnline(false);

    await waitFor(() => expect(screen.getByTestId('department-save').props.accessibilityState).toMatchObject({ disabled: true }));
    await fireEvent.press(screen.getByTestId('department-save'));
    expect(server.requests('PATCH /hr/departments/:id')).toHaveLength(0);
  });
});

describe('delete', () => {
  it('asks to confirm, then deletes a department nobody is in, with no force', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(3, 'Delete');
    expect(await screen.findByText('Delete Test Stores?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Deleted Test Stores')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('department-row-3')).toBeNull());

    const [sent] = server.requests('DELETE /hr/departments/:id');
    expect(sent.path).toBe('/hr/departments/3');
    expect(sent.query.force).toBeUndefined();
    expect(sent.idempotencyKey).toBeTruthy();
    expect(server.requests('DELETE /hr/departments/:id')).toHaveLength(1);
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(3, 'Delete');
    await screen.findByText('Delete Test Stores?');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Delete Test Stores?')).toBeNull());
    expect(server.requests('DELETE /hr/departments/:id')).toHaveLength(0);
    expect(screen.getByTestId('department-row-3')).toBeTruthy();
  });

  it('on a 409 in_use opens a second confirmation that names the count, and repeats the request with force=true when accepted', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(1, 'Delete');
    await screen.findByText('Delete Test Kitchen?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    // The first request is refused; the second question says how many people are in the department.
    expect(await screen.findByText('Delete Test Kitchen anyway?')).toBeTruthy();
    expect(screen.getByText(/12 people are still in Test Kitchen\./)).toBeTruthy();
    expect(server.requests('DELETE /hr/departments/:id')).toHaveLength(1);
    expect(server.requests('DELETE /hr/departments/:id')[0].status).toBe(409);
    expect(server.requests('DELETE /hr/departments/:id')[0].query.force).toBeUndefined();

    await fireEvent.press(screen.getByRole('button', { name: 'Delete anyway' }));

    expect(await screen.findByText('Deleted Test Kitchen')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('department-row-1')).toBeNull());

    const calls = server.requests('DELETE /hr/departments/:id');
    expect(calls).toHaveLength(2);
    expect(calls[1].query.force).toBe('true');
    expect(calls[1].status).toBe(204);
    // A new key for the repeat: the 409 of the first call is stored under its own key and would be replayed.
    expect(calls[1].idempotencyKey).toBeTruthy();
    expect(calls[1].idempotencyKey).not.toBe(calls[0].idempotencyKey);
    expect(calls[1].replayed).toBe(false);
  });

  it('says "1 person is still in" for a single person', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(2, 'Delete');
    await screen.findByText('Delete Test Spa?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/1 person is still in Test Spa\./)).toBeTruthy();
  });

  it('sends no force request when the second confirmation is declined, and keeps the department', async () => {
    const { server } = portal();
    await open(server);

    await chooseFromRow(1, 'Delete');
    await screen.findByText('Delete Test Kitchen?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await screen.findByText('Delete Test Kitchen anyway?');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Delete Test Kitchen anyway?')).toBeNull());
    expect(server.requests('DELETE /hr/departments/:id')).toHaveLength(1);
    expect(screen.getByTestId('department-row-1')).toBeTruthy();
  });

  it('uses the count the server sent, not the one on screen, when they differ', async () => {
    const { server, rows } = portal();
    await open(server);
    await screen.findByTestId('department-row-1');
    rows[0].people = 15; // people joined since the list was loaded

    await chooseFromRow(1, 'Delete');
    await screen.findByText('Delete Test Kitchen?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText(/15 people are still in Test Kitchen\./)).toBeTruthy();
  });

  it('tells the person when the department was already removed', async () => {
    const { server, rows } = portal();
    await open(server);
    await screen.findByTestId('department-row-3');

    await chooseFromRow(3, 'Delete');
    rows.splice(
      rows.findIndex((row) => row.id === 3),
      1,
    );
    await screen.findByText('Delete Test Stores?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('That department was already removed.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('department-row-3')).toBeNull());
  });

  it('shows the error in a toast when the delete fails, and keeps the department', async () => {
    const { server } = portal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: 'DELETE /hr/departments/:id' });
    await open(server);

    await chooseFromRow(3, 'Delete');
    await screen.findByText('Delete Test Stores?');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(screen.getByTestId('department-row-3')).toBeTruthy();
  });
});

describe('designations (decision D7)', () => {
  it('has no designations screen, row or action', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('department-row-1');

    expect(screen.queryByText(/designation/i)).toBeNull();
    await fireEvent.press(screen.getByTestId('department-row-1'));
    await screen.findByRole('button', { name: 'Rename' });
    expect(screen.queryByText(/designation/i)).toBeNull();
    // The only choices of a row are Rename and Delete (and Cancel).
    expect(screen.getAllByRole('button', { name: /^(Rename|Delete|Cancel)$/ })).toHaveLength(3);
  });

  it('has exactly one route, and no file for designations in the module', () => {
    const root = path.resolve(__dirname, '..', '..', '..');
    expect(fs.readdirSync(path.join(root, 'app', 'm', 'department'))).toEqual(['index.tsx']);
    const files = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(path.join(dir, entry.name)) : [entry.name]));
    expect(files(path.join(root, 'modules', 'department')).filter((name) => /designation/i.test(name))).toEqual([]);
  });
});

describe('leaving the screen', () => {
  it('sends the person to the Home tab from Back when nothing is under the screen (a link or a push opened it)', async () => {
    const { server } = portal();
    const app = await open(server);
    await screen.findByTestId('department-row-1');

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(app.router?.back).not.toHaveBeenCalled();
    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
  });

  it('offers the same way out on the forbidden card', async () => {
    const { server } = portal();
    const app = await open(server, { caps: ['department.access'] });

    await fireEvent.press(await screen.findByRole('button', { name: 'Go back' }));

    expect(app.router?.replace).toHaveBeenCalledWith('/(tabs)/home');
  });
});
