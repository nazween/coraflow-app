import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { createFakeServer, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { HodNewScreen } from '../screens/HodNewScreen';
import { HOD_CAPS, installHodRoutes, person } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

async function fill(label: string, text: string) {
  await fireEvent.changeText(screen.getByLabelText(label), text);
}

async function fillEverything(overrides: Partial<Record<'staff' | 'position', string>> = {}) {
  await fill('Name', 'Test New Person');
  await fill('Staff ID', overrides.staff ?? 'tp9010');
  await fill('Email', 'new.person@example.test');
  await fill('Phone number', '7000123');
  await fireEvent.press(screen.getByRole('radio', { name: 'Female' }));
  await fill('Birth date', '05041990');
  await fill('Join date', '02012024');
  await fill('Position', overrides.position ?? 'Test Chef');
}

function posts(server: FakeServer) {
  return server.requests('POST /hod/employees');
}

async function open(server: FakeServer, caps: string[] = HOD_CAPS) {
  return renderWithApp(<HodNewScreen />, { session: 'hod', caps, server });
}

describe('HodNewScreen', () => {
  it('has the personal fields and the position, and no department, role, status or permission fields', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    await open(server);

    expect(await screen.findByLabelText('Name')).toBeTruthy();
    for (const label of ['Staff ID', 'Email', 'Phone number', 'Birth date', 'Join date', 'Position']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByRole('radio', { name: 'Male' })).toBeTruthy();
    // Nothing the server would refuse.
    expect(screen.queryByTestId('employee-department')).toBeNull();
    expect(screen.queryByTestId('employee-role')).toBeNull();
    expect(screen.queryByTestId('employee-status')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Department/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Role/ })).toBeNull();
    expect(screen.queryByText('Permissions')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    // The documents belong to the edit form.
    expect(screen.queryByLabelText('Passport number')).toBeNull();
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('adds a person with the personal fields and the position only, and opens their profile', async () => {
    const server = createFakeServer();
    const state = installHodRoutes(server, [person(1)]);
    const app = await open(server);
    await screen.findByLabelText('Name');
    await fillEverything();
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));

    await waitFor(() => expect(posts(server)).toHaveLength(1));
    const [sent] = posts(server);
    expect(sent.path).toBe('/hod/employees');
    expect(sent.body).toEqual({
      name: 'Test New Person',
      staff_id: 'TP9010',
      email: 'new.person@example.test',
      phone_number: '7000123',
      gender: 'Female',
      birth_date: '1990-04-05',
      join_date: '2024-01-02',
      position: 'Test Chef',
    });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(JSON.stringify(sent.body)).not.toMatch(/password|department|role|status|flags/i);

    const added = state.people.at(-1);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith(`/m/employee/hod/${added?.id}`));
    expect(toastStore.get().current?.message).toBe('Employee added');
  });

  it('asks the HR routes for nothing: no pick lists and no duplicate check', async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Staff ID', 'TP9001');
    await fireEvent(screen.getByLabelText('Staff ID'), 'blur');
    await fill('Email', 'person01@example.test');
    await fireEvent(screen.getByLabelText('Email'), 'blur');

    expect(server.requests('GET /hr/employees/options')).toHaveLength(0);
    expect(server.requests('POST /hr/employees/check')).toHaveLength(0);
  });

  it('asks for the position before it sends anything', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    await open(server);
    await screen.findByLabelText('Name');
    await fillEverything({ position: '' });
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(await screen.findByText('Enter the position.')).toBeTruthy();
    expect(posts(server)).toHaveLength(0);
  });

  it("puts the server's 422 for a staff ID that is taken under that field", async () => {
    const server = createFakeServer();
    installHodRoutes(server, [person(1)]);
    const app = await open(server);
    await screen.findByLabelText('Name');
    await fillEverything({ staff: 'TP9001' });
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));

    expect(await screen.findByText('The staff ID has already been taken.')).toBeTruthy();
    expect(app.router?.replace).not.toHaveBeenCalled();
    expect(toastStore.get().current).toBeNull();
  });

  it('puts every named field of a 422 under its input', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    server.post(
      '/hod/employees',
      validationFailed({
        email: ['The email has already been taken.'],
        phone_number: ['The phone number has already been taken.'],
        position: ['The position may not be greater than 255 characters.'],
      }),
      { idempotency: 'required' },
    );
    await open(server);
    await screen.findByLabelText('Name');
    await fillEverything();
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(await screen.findByText('The email has already been taken.')).toBeTruthy();
    expect(screen.getByText('The phone number has already been taken.')).toBeTruthy();
    expect(screen.getByText('The position may not be greater than 255 characters.')).toBeTruthy();
  });

  it('sends the same Idempotency-Key when the answer was lost, so nobody is added twice', async () => {
    const server = createFakeServer();
    const state = installHodRoutes(server, [person(1)]);
    const app = await open(server);
    await screen.findByLabelText('Name');
    await fillEverything({ staff: 'TP9012' });
    server.dropResponse({ match: 'POST /hod/employees', times: 1 });
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(await screen.findByTestId('employee-form-banner')).toBeTruthy();
    expect(app.router?.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalled());
    const sent = posts(server);
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(state.people.filter((p) => p.staff_id === 'TP9012')).toHaveLength(1);
  });

  it('shows the no access state without employee.hod', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    await open(server, ['employee.access']);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('disables the button and says so while the phone is offline', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    const app = await open(server);
    await screen.findByLabelText('Name');
    await app.setOnline(false);
    expect(await screen.findByText("You're offline. Connect to save changes.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add employee' }).props.accessibilityState.disabled).toBe(true);
  });

  it('goes back to the list from the Back button', async () => {
    const server = createFakeServer();
    installHodRoutes(server, []);
    const app = await open(server);
    await fireEvent.press(await screen.findByRole('button', { name: 'Back' }));
    // Nothing to go back to in a test: the list is where it falls back to.
    expect(app.router?.replace).toHaveBeenCalledWith('/m/employee/hod');
  });
});
