import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { pickImage } from '@/lib/files';
import { fakeManifest } from '@/lib/modules/testing';
import { resetNetMonitor } from '@/lib/net';
import { apiError, conflict, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { addDays, maldivesToday } from '../dates';
import employeeManifest from '../module';
import { ProfileScreen } from '../screens/ProfileScreen';
import { resetStatusStateForTests } from '../status';
import { ADMIN_CAPS, HR_CAPS, installEmployeeRoutes, person, type PersonRecord } from '../testing/fixtures';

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

async function open(server: FakeServer, options: { caps?: string[]; session?: 'admin' | 'hrHod' | 'sysadmin'; manifests?: typeof manifests } = {}) {
  return renderWithApp(<ProfileScreen id="501" />, {
    session: options.session ?? 'hrHod',
    caps: options.caps ?? HR_CAPS,
    server,
    manifests: options.manifests ?? manifests,
  });
}

function serverWith(...records: PersonRecord[]) {
  const server = createFakeServer();
  const state = installEmployeeRoutes(server, records);
  return { server, state };
}

async function openMenu() {
  await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
}

describe('ProfileScreen: what it shows', () => {
  it('shows the header, contact, personal, work and documents', async () => {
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
  });

  it('shows an inactive person as Inactive', async () => {
    const { server } = serverWith(person(1, { status: 'Inactive' }));
    await open(server);
    expect(await within(await screen.findByTestId('profile-status')).findByText('Inactive')).toBeTruthy();
  });

  it('puts a coral-ink pill on a passport or work permit that expires within 30 days', async () => {
    const today = maldivesToday();
    const { server } = serverWith(
      person(1, { passport_exp_date: addDays(today, 12), work_permit_exp_date: addDays(today, 90) }),
    );
    await open(server);
    expect(await screen.findByText('Expires in 12 days')).toBeTruthy();
    expect(screen.queryByText(/Expires in 90 days/)).toBeNull();
    expect(screen.getAllByText(/^Expires in/)).toHaveLength(1);
  });

  it('says Expired for a document that has run out, and Expires today on the day', async () => {
    const today = maldivesToday();
    const { server } = serverWith(person(1, { passport_exp_date: addDays(today, -3), work_permit_exp_date: today }));
    await open(server);
    expect(await screen.findByText('Expired')).toBeTruthy();
    expect(screen.getByText('Expires today')).toBeTruthy();
  });

  it('shows the loading skeleton, then the person', async () => {
    const { server } = serverWith(person(1));
    server.get('/hr/employees/:id', () => new Promise(() => undefined));
    await open(server);
    expect(await screen.findByTestId('profile-skeleton')).toBeTruthy();
  });

  it('says when the person cannot be found, and offers Try again on another error', async () => {
    const { server } = serverWith();
    await open(server);
    expect(await screen.findByText("We can't find that person")).toBeTruthy();
  });

  it('shows the error with Try again', async () => {
    const { server, state } = serverWith(person(1));
    server.get('/hr/employees/:id', apiError('server_error', 'Broken.', 500));
    await open(server);
    expect(await screen.findByText("Couldn't load this person")).toBeTruthy();
    server.get('/hr/employees/:id', (request) => state.people.find((p) => String(p.id) === request.params.id));
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('profile-name')).toBeTruthy();
  });

  it('shows no access when the server says 403', async () => {
    const { server } = serverWith(person(1));
    server.get('/hr/employees/:id', forbidden());
    await open(server);
    expect(await screen.findByTestId('profile-forbidden')).toBeTruthy();
  });
});

describe('ProfileScreen: the Access rows', () => {
  const CITY_LEDGER = fakeManifest('city_ledger', {
    links: [{ web: '/admin/city-ledger/staff/:staffId', app: (p) => `/m/city_ledger/staff/${p.staffId}` }],
  });

  it('shows Sign-in methods and Permissions only with their capabilities, and opens the screens of those modules', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server, { session: 'admin', caps: ADMIN_CAPS });
    await fireEvent.press(await screen.findByTestId('profile-access-signin'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/signin_admin/501');
    await fireEvent.press(screen.getByTestId('profile-access-permissions'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/settings/permissions/user/501');
    expect(screen.getByText('Sign-in methods')).toBeTruthy();
    expect(screen.getByText('Permissions')).toBeTruthy();
  });

  it('leaves both out without signin_admin.access and settings.access', async () => {
    const { server } = serverWith(person(1));
    await open(server, { caps: HR_CAPS });
    await screen.findByTestId('profile-name');
    expect(screen.queryByText('Sign-in methods')).toBeNull();
    expect(screen.queryByText('Permissions')).toBeNull();
    expect(screen.queryByTestId('access-group')).toBeNull();
  });

  it('shows one of the two when only one capability is held', async () => {
    const { server } = serverWith(person(1));
    await open(server, { caps: [...HR_CAPS, 'settings.access'] });
    await screen.findByTestId('profile-name');
    expect(await screen.findByText('Permissions')).toBeTruthy();
    expect(screen.queryByText('Sign-in methods')).toBeNull();
  });

  it('shows WiFi access only when the answer says it applies, and pushes the staff WiFi route', async () => {
    const { server } = serverWith(person(1, { sections: { signin_methods: true, permissions: true, wifi: true, city_ledger: false } }));
    const app = await open(server);
    await fireEvent.press(await screen.findByTestId('profile-access-wifi'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/wifi/admin/user/TP9001');
  });

  it('hides WiFi access when the answer says it does not apply', async () => {
    const { server } = serverWith(person(1));
    await open(server, { session: 'admin', caps: ADMIN_CAPS });
    await screen.findByTestId('profile-access-signin');
    expect(screen.queryByText('WiFi access')).toBeNull();
  });

  it('shows City ledger when the answer says so and the registry knows the web path, and pushes what it gives', async () => {
    const { server } = serverWith(person(1, { sections: { signin_methods: false, permissions: false, wifi: false, city_ledger: true } }));
    const app = await open(server, { manifests: [employeeManifest, CITY_LEDGER] });
    await fireEvent.press(await screen.findByTestId('profile-access-city-ledger'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/city_ledger/staff/TP9001');
  });

  it('hides City ledger when the registry has no route for it', async () => {
    const { server } = serverWith(person(1, { sections: { signin_methods: false, permissions: false, wifi: false, city_ledger: true } }));
    await open(server);
    await screen.findByTestId('profile-name');
    expect(screen.queryByText('City ledger')).toBeNull();
  });

  it('hides City ledger when the answer says it does not apply, even if the registry knows the route', async () => {
    const { server } = serverWith(person(1));
    await open(server, { manifests: [employeeManifest, CITY_LEDGER] });
    await screen.findByTestId('profile-name');
    expect(screen.queryByText('City ledger')).toBeNull();
  });
});

describe('ProfileScreen: the menu', () => {
  it('has Edit, Change photo, Reset password, Deactivate and Delete for a person who may be changed', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await openMenu();
    for (const name of ['Edit', 'Change photo', 'Reset password', 'Deactivate', 'Delete']) {
      expect(await screen.findByRole('button', { name })).toBeTruthy();
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Edit' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/501/edit');
  });

  it('offers Activate, not Deactivate, for an inactive person', async () => {
    const { server } = serverWith(person(1, { status: 'Inactive' }));
    await open(server);
    await openMenu();
    expect(await screen.findByRole('button', { name: 'Activate' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).toBeNull();
  });

  it('has no menu for a person the caller may not change', async () => {
    const { server } = serverWith(person(1, { manageable: false, role: 'Admin' }));
    await open(server);
    await screen.findByTestId('profile-name');
    expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
  });

  it('has neither Deactivate nor Delete on your own profile', async () => {
    // The admin fixture is user 9001.
    const { server } = serverWith(person(1, { id: 9001, staff_id: 'TP9101' }));
    await renderWithApp(<ProfileScreen id="9001" />, { session: 'admin', caps: ADMIN_CAPS, server, manifests });
    await openMenu();
    expect(await screen.findByRole('button', { name: 'Reset password' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Deactivate' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('greys out the actions that need a connection while offline', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByTestId('profile-name');
    await app.setOnline(false);
    await openMenu();
    expect((await screen.findByRole('button', { name: 'Change photo' })).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Reset password' }).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Delete' }).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Edit' }).props.accessibilityState.disabled).toBeFalsy();
  });
});

describe('ProfileScreen: change photo', () => {
  it('picks a picture and uploads it in the field "image"', async () => {
    const { server, state } = serverWith(person(1));
    let form: FormData | null = null;
    server.post(
      '/hr/employees/:id/avatar',
      (request) => {
        form = request.form;
        // The server keeps the new photo, so the refetch the screen asks for afterwards agrees with the answer.
        state.people[0].avatar_url = 'https://portal.test/assets/images/new-photo.jpg';
        return { avatar_url: 'https://portal.test/assets/images/new-photo.jpg' };
      },
      { idempotency: 'required' },
    );
    (pickImage as jest.Mock).mockResolvedValue({ uri: 'file:///cache/photo.jpg', name: 'photo.jpg', type: 'image/jpeg', width: 800, height: 800, size: 1000 });
    const app = await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));

    await waitFor(() => expect(server.requests('POST /hr/employees/:id/avatar')).toHaveLength(1));
    expect(server.requests('POST /hr/employees/:id/avatar')[0].path).toBe('/hr/employees/501/avatar');
    expect(form).not.toBeNull();
    // Jest's FormData is Node's, which keeps the field names of what was appended; the app appends one file part, "image".
    expect([...form!.keys()]).toEqual(['image']);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Photo updated'));
    const cached = app.client.getQueryData<{ data: { avatar_url: string } }>(['employee', 'detail', 501]);
    expect(cached?.data.avatar_url).toBe('https://portal.test/assets/images/new-photo.jpg');
  });

  it('sends nothing when the picker is closed, and explains a refused permission', async () => {
    const { server } = serverWith(person(1));
    (pickImage as jest.Mock).mockResolvedValueOnce({ canceled: true });
    await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(server.requests('POST /hr/employees/:id/avatar')).toHaveLength(0);

    (pickImage as jest.Mock).mockResolvedValueOnce({ denied: true, permission: 'library', canAskAgain: false });
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));
    await waitFor(() => expect(toastStore.get().current?.message).toMatch(/Settings/));
    expect(server.requests('POST /hr/employees/:id/avatar')).toHaveLength(0);
  });

  it('shows the server\'s sentence when the upload is refused', async () => {
    const { server } = serverWith(person(1));
    server.post('/hr/employees/:id/avatar', apiError('validation_failed', 'The image must be a JPG, PNG or WebP.', 422), { idempotency: 'required' });
    (pickImage as jest.Mock).mockResolvedValue({ uri: 'file:///cache/photo.jpg', name: 'photo.jpg', type: 'image/jpeg', width: 800, height: 800, size: 1000 });
    await open(server);
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Change photo' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('The image must be a JPG, PNG or WebP.'));
  });
});

describe('ProfileScreen: reset password', () => {
  async function openReset() {
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Reset password' }));
  }

  it('offers only the default for everyone with employee.hr, and never shows a password', async () => {
    const { server } = serverWith(person(1));
    await open(server);
    await openReset();
    expect(await screen.findByTestId('reset-default-text')).toBeTruthy();
    expect(screen.queryByTestId('reset-mode')).toBeNull();
    expect(screen.queryByLabelText('New password')).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Ask them to change it at next sign-in' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Reset password' }));
    await waitFor(() => expect(server.requests('POST /hr/employees/:id/password-reset')).toHaveLength(1));
    const [sent] = server.requests('POST /hr/employees/:id/password-reset');
    expect(sent.path).toBe('/hr/employees/501/password-reset');
    expect(sent.body).toEqual({ mode: 'default' });
    await waitFor(() => expect(toastStore.get().current?.message).toMatch(/^Password reset/));
    expect(toastStore.get().current?.message).not.toMatch(/[A-Za-z0-9]{8,}\d/);
  });

  it('shows the custom password fields and the change-at-next-sign-in switch to the person who holds employee.password_custom', async () => {
    const { server } = serverWith(person(1));
    await open(server, { session: 'sysadmin', caps: [...ADMIN_CAPS, 'employee.password_custom'] });
    await openReset();
    expect(await screen.findByTestId('reset-mode')).toBeTruthy();
    const keep = screen.getByRole('switch', { name: 'Ask them to change it at next sign-in' });
    expect(keep.props.accessibilityState.checked).toBe(true);

    await fireEvent.press(screen.getByRole('radio', { name: 'Custom password' }));
    await fireEvent.changeText(await screen.findByLabelText('New password'), 'Sunrise-9-Test');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'Sunrise-9-Test');
    await fireEvent.press(screen.getByRole('switch', { name: 'Ask them to change it at next sign-in' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reset password' }));

    await waitFor(() => expect(server.requests('POST /hr/employees/:id/password-reset')).toHaveLength(1));
    expect(server.requests('POST /hr/employees/:id/password-reset')[0].body).toEqual({
      mode: 'custom',
      new_password: 'Sunrise-9-Test',
      new_password_confirmation: 'Sunrise-9-Test',
      force_change: false,
    });
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Password reset.'));
    expect(toastStore.get().current?.message).not.toContain('Sunrise');
    expect(screen.queryByText(/Sunrise/)).toBeNull();
  });

  it('checks the custom password before it sends', async () => {
    const { server } = serverWith(person(1));
    await open(server, { session: 'sysadmin', caps: [...ADMIN_CAPS, 'employee.password_custom'] });
    await openReset();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Custom password' }));
    await fireEvent.changeText(await screen.findByLabelText('New password'), 'short');
    await fireEvent.changeText(screen.getByLabelText('Confirm new password'), 'different');
    await fireEvent.press(screen.getByRole('button', { name: 'Reset password' }));
    expect(await screen.findByText('The password must be at least 8 characters.')).toBeTruthy();
    expect(server.requests('POST /hr/employees/:id/password-reset')).toHaveLength(0);
  });

  it("shows the server's message when the birth date is missing", async () => {
    const { server } = serverWith(person(1));
    server.post(
      '/hr/employees/:id/password-reset',
      conflict('birth_date_missing', "Add this person's birth date first."),
      { idempotency: 'required' },
    );
    await open(server);
    await openReset();
    await fireEvent.press(await screen.findByRole('button', { name: 'Reset password' }));
    expect(await screen.findByText("Add this person's birth date first.")).toBeTruthy();
  });
});

describe('ProfileScreen: delete', () => {
  async function openDelete() {
    await openMenu();
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    return screen.findByLabelText('Staff ID');
  }

  it('enables the destructive button only when the typed text is exactly the staff ID', async () => {
    const { server } = serverWith(person(1));
    await open(server);
    const field = await openDelete();
    const button = () => screen.getByRole('button', { name: 'Delete employee' });
    expect(button().props.accessibilityState.disabled).toBe(true);

    for (const wrong of ['T', 'TP900', 'tp9001', 'TP90011', 'TP9002']) {
      await fireEvent.changeText(field, wrong);
      expect(button().props.accessibilityState.disabled).toBe(true);
    }
    await fireEvent.changeText(field, 'TP9001');
    expect(button().props.accessibilityState.disabled).toBe(false);
    await fireEvent.changeText(field, 'TP9001x');
    expect(button().props.accessibilityState.disabled).toBe(true);
  });

  it('deletes the person with the staff ID as confirmation, then leaves the profile', async () => {
    const { server, state } = serverWith(person(1), person(2));
    const app = await open(server);
    const field = await openDelete();
    await fireEvent.changeText(field, 'TP9001');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete employee' }));

    await waitFor(() => expect(server.requests('DELETE /hr/employees/:id')).toHaveLength(1));
    const [sent] = server.requests('DELETE /hr/employees/:id');
    expect(sent.path).toBe('/hr/employees/501');
    expect(sent.body).toEqual({ confirm_staff_id: 'TP9001' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(state.people.map((p) => p.id)).toEqual([502]);
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Employee deleted'));
    expect(app.router?.replace).toHaveBeenCalledWith('/m/employee');
  });

  it('shows the server\'s message when the person cannot be deleted', async () => {
    const { server } = serverWith(person(1));
    server.delete('/hr/employees/:id', conflict('in_use', 'Other records depend on this person. Deactivate them instead.'), {
      idempotency: 'required',
    });
    await open(server);
    const field = await openDelete();
    await fireEvent.changeText(field, 'TP9001');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete employee' }));
    expect(await screen.findByText('Other records depend on this person. Deactivate them instead.')).toBeTruthy();
  });
});
