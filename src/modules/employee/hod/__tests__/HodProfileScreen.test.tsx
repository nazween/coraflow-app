import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { pickImage } from '@/lib/files';
import { resetNetMonitor } from '@/lib/net';
import { apiError, conflict, createFakeServer, forbidden, ok, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { addDays, maldivesToday } from '../../dates';
import employeeManifest from '../../module';
import { ALREADY_SENT_MESSAGE, requestStatusChange, resetStatusStateForTests } from '../../status';
import { hodStatusPath } from '../api';
import { HodListScreen } from '../screens/HodListScreen';
import { HodProfileScreen } from '../screens/HodProfileScreen';
import { HOD_CAPS, NEW_PHOTO_URL, installHodRoutes, person, type PersonRecord } from '../testing/fixtures';

jest.mock('@/lib/files', () => ({
  ...jest.requireActual('@/lib/files'),
  pickImage: jest.fn(),
  discardPicked: jest.fn(),
}));

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetStatusStateForTests();
  (pickImage as jest.Mock).mockReset();
});

const manifests = [employeeManifest];
const statusPosts = (server: FakeServer) => server.requests('POST /hod/employees/:id/status');

async function open(server: FakeServer, id = '501', caps: string[] = HOD_CAPS) {
  return renderWithApp(<HodProfileScreen id={id} />, { session: 'hod', caps, server, manifests });
}

function serverWith(...records: PersonRecord[]) {
  const server = createFakeServer();
  const state = installHodRoutes(server, records);
  return { server, state };
}

async function openMenu() {
  await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
}

async function deactivate() {
  await openMenu();
  await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
  // The confirmation: a red action in its own sheet.
  await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
}

describe('HodProfileScreen: what it shows', () => {
  it('shows the header, contact, personal, work and documents, from the head-of-department route', async () => {
    const { server } = serverWith(person(1, { passport_no: 'P0001' }));
    await open(server);
    expect(await screen.findByTestId('profile-name')).toHaveTextContent('Test Person 01');
    expect(screen.getByTestId('profile-staff-id')).toHaveTextContent('TP9001');
    expect(within(screen.getByTestId('profile-status')).getByText('Active')).toBeTruthy();
    expect(within(screen.getByTestId('profile-role')).getByText('Employee')).toBeTruthy();
    expect(screen.getByText('person01@example.test')).toBeTruthy();
    expect(screen.getByText('7000001')).toBeTruthy();
    expect(screen.getByText('5 Apr 1990')).toBeTruthy();
    expect(screen.getByText('Test Kitchen')).toBeTruthy();
    expect(screen.getByText('Test Cook')).toBeTruthy();
    expect(screen.getByText('P0001')).toBeTruthy();
    expect(usePreventScreenCapture).toHaveBeenCalled();
    expect(server.requests('GET /hod/employees/:id')).toHaveLength(1);
    expect(server.requests('GET /hr/employees/:id')).toHaveLength(0);
  });

  it('puts a coral-ink pill on a passport that expires within 30 days', async () => {
    const { server } = serverWith(person(1, { passport_exp_date: addDays(maldivesToday(), 12) }));
    await open(server);
    expect(await screen.findByText('Expires in 12 days')).toBeTruthy();
  });

  it('shows a person who is Inactive as Inactive: the head reaches them by id', async () => {
    const { server } = serverWith(person(1, { status: 'Inactive' }));
    await open(server);
    expect(await within(await screen.findByTestId('profile-status')).findByText('Inactive')).toBeTruthy();
  });

  it('has no Access group: the HR and Admin screens are not the head of department\'s', async () => {
    const { server } = serverWith(person(1, { sections: { signin_methods: true, permissions: true, wifi: true, city_ledger: true } }));
    await open(server);
    await screen.findByTestId('profile-name');
    expect(screen.queryByTestId('access-group')).toBeNull();
    expect(screen.queryByText('Sign-in methods')).toBeNull();
  });
});

describe('HodProfileScreen: the menu', () => {
  it('has Edit, Change photo and Deactivate, and neither Reset password nor Delete', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await openMenu();
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Deactivate' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reset password' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/hod/501/edit');
  });

  it('has no menu for a person this account cannot change', async () => {
    const { server } = serverWith(person(1, { role: 'Admin', manageable: false }));
    await open(server);
    await screen.findByTestId('profile-name');
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('has no Deactivate on the head\'s own account, which the server refuses', async () => {
    const { server } = serverWith(person(1, { id: 9002, staff_id: 'TP9099', name: 'Test Hod Self' }));
    await open(server, '9002');
    await openMenu();
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change photo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Activate' })).toBeNull();
  });
});

describe('HodProfileScreen: deactivate with Undo', () => {
  it('asks first, then changes the profile at once and queues the write for five seconds on the head-of-department path', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
    // Nothing has changed yet: the confirmation is on screen.
    expect(await screen.findByText('Deactivate Test Person 01?')).toBeTruthy();
    const behind = screen.getByTestId('profile-status', { includeHiddenElements: true });
    expect(within(behind).getByText('Active', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));

    expect(await within(await screen.findByTestId('profile-status')).findByText('Inactive')).toBeTruthy();
    const toast = toastStore.get().current;
    expect(toast?.message).toBe('Deactivated');
    expect(toast?.action?.label).toBe('Undo');
    expect(toast?.duration).toBe(5000);

    const entries = await app.outbox().list({ module: 'employee' });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'employee.status', method: 'POST', path: '/hod/employees/501/status', body: { status: 'Inactive' } });
    expect(entries[0].notBefore).toBeGreaterThan(Date.now() + 3000);
    // The server has heard nothing, and the HR route is never used.
    expect(statusPosts(server)).toHaveLength(0);
    expect(server.requests('POST /hr/employees/:id/status')).toHaveLength(0);
  });

  it('Undo cancels the outbox entry, so the server never hears of it, and puts the status back', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await deactivate();
    await within(await screen.findByTestId('profile-status')).findByText('Inactive');

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(screen.getByTestId('profile-status')).getByText('Active')).toBeTruthy());
    expect(await app.outbox().list({ module: 'employee' })).toHaveLength(0);
    expect(await app.outbox().pendingCount()).toBe(0);
    expect(statusPosts(server)).toHaveLength(0);
  });

  it('says so when Undo comes too late, and keeps the change', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await deactivate();
    await within(await screen.findByTestId('profile-status')).findByText('Inactive');
    jest.spyOn(app.outbox(), 'cancel').mockResolvedValue(false);

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(ALREADY_SENT_MESSAGE));
    expect(within(screen.getByTestId('profile-status')).getByText('Inactive')).toBeTruthy();
  });

  it('changes nothing when the confirmation is cancelled', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(within(screen.getByTestId('profile-status')).getByText('Active')).toBeTruthy());
    expect(await app.outbox().list({ module: 'employee' })).toHaveLength(0);
    expect(toastStore.get().current).toBeNull();
  });

  it('activates a person who is Inactive without asking, with the same Undo and the same path', async () => {
    const { server } = serverWith(person(1, { status: 'Inactive' }));
    const app = await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Activate' }));
    expect(await within(await screen.findByTestId('profile-status')).findByText('Active')).toBeTruthy();
    expect(toastStore.get().current?.message).toBe('Activated');
    const [entry] = await app.outbox().list({ module: 'employee' });
    expect(entry).toMatchObject({ kind: 'employee.status', path: '/hod/employees/501/status', body: { status: 'Active' } });
  });

  it('sends the write after the Undo window with the entry id as its key', async () => {
    const { server } = serverWith(person(1), person(2));
    await open(server);
    await deactivate();
    await within(await screen.findByTestId('profile-status')).findByText('Inactive');
    expect(statusPosts(server)).toHaveLength(0);

    await waitFor(() => expect(statusPosts(server)).toHaveLength(1), { timeout: 10_000 });
    const [sent] = statusPosts(server);
    expect(sent.path).toBe('/hod/employees/501/status');
    expect(sent.body).toEqual({ status: 'Inactive' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.status).toBe(200);
  }, 20_000);

  it("puts the status back and shows the server's sentence when the change is refused", async () => {
    const { server } = serverWith(person(1));
    server.post('/hod/employees/:id/status', conflict('own_account', "You can't deactivate your own account."), { idempotency: 'required' });
    await open(server);
    await deactivate();
    await within(await screen.findByTestId('profile-status')).findByText('Inactive');

    await waitFor(() => expect(toastStore.get().current?.message).toBe("You can't deactivate your own account."), { timeout: 10_000 });
    await waitFor(() => expect(within(screen.getByTestId('profile-status')).getByText('Active')).toBeTruthy());
  }, 20_000);
});

describe('the department list under a status change', () => {
  it('drops a deactivated person from the Active list and from the birthdays at once, and brings them back on Undo', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1), person(2)], [
      { id: 501, name: 'Test Person 01', staff_id: 'TP9001', position: 'Test Cook', avatar_url: null, day: 12, month: 12, in_days: 5, turning_age: 31 },
    ]);
    const app = await renderWithApp(<HodListScreen />, { session: 'hod', caps: HOD_CAPS, server, manifests });
    await screen.findByText('2 active people');
    expect(await within(await screen.findByTestId('hod-birthdays-card')).findByText('12 December · in 5 days')).toBeTruthy();

    await act(async () => {
      await requestStatusChange({ client: app.client, id: 501, target: 'Inactive', path: hodStatusPath(501) });
    });
    await waitFor(() => expect(screen.queryByTestId('employee-row-501')).toBeNull());
    expect(screen.getByTestId('employee-row-502')).toBeTruthy();
    expect(screen.getByText('1 active person')).toBeTruthy();
    expect(within(screen.getByTestId('hod-birthdays-card')).queryByText('12 December · in 5 days')).toBeNull();

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByTestId('employee-row-501')).toBeTruthy();
    expect(screen.getByText('2 active people')).toBeTruthy();
    expect(within(screen.getByTestId('hod-birthdays-card')).getByText('12 December · in 5 days')).toBeTruthy();
    expect(statusPosts(server)).toHaveLength(0);
  });
});

describe('HodProfileScreen: change photo', () => {
  it('uploads the picked picture to the head-of-department route and shows it', async () => {
    const { server, state } = serverWith(person(1));
    let form: FormData | null = null;
    server.post(
      '/hod/employees/:id/avatar',
      (request) => {
        form = request.form;
        state.people[0].avatar_url = NEW_PHOTO_URL;
        return ok({ avatar_url: NEW_PHOTO_URL });
      },
      { idempotency: 'required' },
    );
    (pickImage as jest.Mock).mockResolvedValue({ uri: 'file:///cache/photo.jpg', name: 'photo.jpg', type: 'image/jpeg', width: 800, height: 800, size: 1000 });
    const app = await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));

    await waitFor(() => expect(server.requests('POST /hod/employees/:id/avatar')).toHaveLength(1));
    expect(server.requests('POST /hod/employees/:id/avatar')[0].path).toBe('/hod/employees/501/avatar');
    expect(server.requests('POST /hr/employees/:id/avatar')).toHaveLength(0);
    expect([...form!.keys()]).toEqual(['image']);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Photo updated'));
    const cached = app.client.getQueryData<{ data: { avatar_url: string } }>(['employee', 'hod', 'detail', 501]);
    expect(cached?.data.avatar_url).toBe(NEW_PHOTO_URL);
  });

  it('sends nothing when the picker is closed', async () => {
    const { server } = serverWith(person(1));
    (pickImage as jest.Mock).mockResolvedValueOnce({ canceled: true });
    await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(server.requests('POST /hod/employees/:id/avatar')).toHaveLength(0);
  });

  it("shows the server's sentence when the upload is refused", async () => {
    const { server } = serverWith(person(1));
    server.post('/hod/employees/:id/avatar', apiError('validation_failed', 'The image must be a JPG, PNG or WebP.', 422), { idempotency: 'required' });
    (pickImage as jest.Mock).mockResolvedValue({ uri: 'file:///cache/photo.jpg', name: 'photo.jpg', type: 'image/jpeg', width: 800, height: 800, size: 1000 });
    await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('The image must be a JPG, PNG or WebP.'));
  });
});

describe('HodProfileScreen: the states', () => {
  it('says "This person is not in your department" when the server answers 404, and offers the way back', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server, '999');
    expect(await screen.findByText('This person is not in your department')).toBeTruthy();
    expect(screen.queryByTestId('profile-name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Back to employees' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/hod');
  });

  it('replaces a cached profile with "not in your department" when a refetch answers 404', async () => {
    const { server, state } = serverWith(person(1));
    const app = await open(server);
    await screen.findByTestId('profile-name');
    expect(screen.getByRole('button', { name: 'More actions' })).toBeTruthy();

    // The person moves to another department; the module notice refreshes everything under ['employee', 'hod'].
    state.people.splice(0, state.people.length);
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['employee', 'hod'] });
    });

    expect(await screen.findByText('This person is not in your department')).toBeTruthy();
    expect(screen.queryByTestId('profile-name')).toBeNull();
    expect(screen.queryByText('person01@example.test')).toBeNull();
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('replaces a cached profile with no access when a refetch answers 403', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByTestId('profile-name');
    server.get('/hod/employees/:id', forbidden());
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['employee', 'hod'] });
    });
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('profile-name')).toBeNull();
  });

  it('keeps the cached profile when a refetch fails for another reason', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByTestId('profile-name');
    server.get('/hod/employees/:id', apiError('server_error', 'Broken.', 500));
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['employee', 'hod'] });
    });
    const failed = () =>
      app.client.getQueryCache().findAll({ queryKey: ['employee', 'hod', 'detail'] }).some((q) => q.state.status === 'error');
    await waitFor(() => expect(failed()).toBe(true), { timeout: 10_000 });
    expect(screen.getByTestId('profile-name')).toBeTruthy();
    expect(screen.queryByText("Couldn't load this person")).toBeNull();
  });

  it('shows the skeleton while it loads', async () => {
    const { server } = serverWith(person(1));
    server.get('/hod/employees/:id', () => new Promise(() => undefined));
    await open(server);
    expect(await screen.findByTestId('hod-profile-skeleton')).toBeTruthy();
  });

  it('shows the error with Try again', async () => {
    const { server, state } = serverWith(person(1));
    server.get('/hod/employees/:id', apiError('server_error', 'Broken.', 500));
    await open(server);
    expect(await screen.findByText("Couldn't load this person")).toBeTruthy();
    installHodRoutes(server, state.people);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('profile-name')).toBeTruthy();
  });

  it('shows no access when the server says 403, and without employee.hod asks the server for nothing', async () => {
    const denied = serverWith(person(1));
    denied.server.get('/hod/employees/:id', forbidden());
    await open(denied.server);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
  });

  it('shows no access without employee.hod, and asks the server for nothing', async () => {
    const { server } = serverWith(person(1));
    await open(server, '501', ['employee.access']);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(server.requests('GET /hod/employees/:id')).toHaveLength(0);
  });

  it('shows the offline banner and keeps the person on screen', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByTestId('profile-name');
    await app.setOnline(false);
    expect(await screen.findByTestId('offline-banner')).toBeTruthy();
    expect(screen.getByTestId('profile-name')).toBeTruthy();
    await openMenu();
    expect((await screen.findByRole('button', { name: 'Change photo' })).props.accessibilityState.disabled).toBe(true);
  });
});
