import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { HodEditScreen } from '../screens/HodEditScreen';
import { HOD_CAPS, installHodRoutes, person, type PersonRecord } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

async function fill(label: string, text: string) {
  await fireEvent.changeText(screen.getByLabelText(label), text);
}

function patches(server: FakeServer) {
  return server.requests('PATCH /hod/employees/:id');
}

async function open(server: FakeServer, id = '501', caps: string[] = HOD_CAPS) {
  return renderWithApp(<HodEditScreen id={id} />, { session: 'hod', caps, server });
}

function serverWith(...records: PersonRecord[]) {
  const server = createFakeServer();
  const state = installHodRoutes(server, records);
  return { server, state };
}

describe('HodEditScreen: the form', () => {
  it('has the personal fields, the documents and the position, and no department, role, status or switches', async () => {
    const { server } = serverWith(person(1));
    await open(server);

    expect(await screen.findByLabelText('Name')).toBeTruthy();
    expect(screen.getByLabelText('Name').props.value).toBe('Test Person 01');
    expect(screen.getByLabelText('Position').props.value).toBe('Test Cook');
    expect(screen.getByLabelText('Email').props.value).toBe('person01@example.test');
    expect(screen.getByLabelText('Phone number').props.value).toBe('7000001');
    expect(screen.getByLabelText('Passport number')).toBeTruthy();
    // The staff ID shows, read only.
    expect(screen.getByLabelText('Staff ID').props.value).toBe('TP9001');
    expect(screen.getByLabelText('Staff ID').props.editable).toBe(false);
    // Nothing the server would refuse.
    expect(screen.queryByRole('button', { name: /^Department/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Role/ })).toBeNull();
    expect(screen.queryByTestId('employee-status')).toBeNull();
    expect(screen.queryByText('Permissions')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(usePreventScreenCapture).toHaveBeenCalled();
    // It read the person from the head-of-department route, never the HR one.
    expect(server.requests('GET /hod/employees/:id')).toHaveLength(1);
    expect(server.requests('GET /hr/employees/:id')).toHaveLength(0);
    expect(server.requests('GET /hr/employees/options')).toHaveLength(0);
  });

  it('shows the no access state to a person without employee.hod', async () => {
    const { server } = serverWith(person(1));
    await open(server, '501', ['employee.access']);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(server.requests('GET /hod/employees/:id')).toHaveLength(0);
  });
});

describe('HodEditScreen: saving', () => {
  it('saves a change to the name with the phone number left as it is, and without an error', async () => {
    // Another row holds the same phone number (an old duplicate). The phone is unchanged, so it is not sent and not checked.
    const { server } = serverWith(person(1), person(2, { phone_number: '7000001' }));
    const app = await open(server);
    await screen.findByLabelText('Name');
    expect(screen.getByLabelText('Phone number').props.value).toBe('7000001');

    await fill('Name', 'Test Renamed');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(patches(server)).toHaveLength(1));
    const [sent] = patches(server);
    expect(sent.path).toBe('/hod/employees/501');
    // The unchanged phone and email stay out; the position goes with the change (the server needs it).
    expect(sent.body).toEqual({ name: 'Test Renamed', position: 'Test Cook' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.status).toBe(200);
    // No message under the phone number, none above the button.
    expect(screen.queryByText(/phone number/i)).toBeNull();
    expect(screen.queryByTestId('employee-form-banner')).toBeNull();
    expect(toastStore.get().current?.message).toBe('Changes saved');
    expect(app.router?.replace).toHaveBeenCalledWith('/m/employee/hod');
  });

  it('treats a phone number typed again with blanks around it as unchanged', async () => {
    const { server } = serverWith(person(1));
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Phone number', ' 7000001 ');
    await fill('Name', 'Test Renamed');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(patches(server)[0].body).toEqual({ name: 'Test Renamed', position: 'Test Cook' });
    expect(toastStore.get().current?.message).toBe('Changes saved');
  });

  it('sends a changed position in the body, alone when nothing else changed', async () => {
    const { server, state } = serverWith(person(1));
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Position', 'Test Chef');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(patches(server)[0].body).toEqual({ position: 'Test Chef' });
    expect(state.people[0].position).toBe('Test Chef');
  });

  it('sends a changed phone number with the position', async () => {
    const { server } = serverWith(person(1));
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Phone number', '7009999');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    expect(patches(server)[0].body).toEqual({ phone_number: '7009999', position: 'Test Cook' });
  });

  it('never sends a department, role, status, switch or staff ID', async () => {
    const { server } = serverWith(person(1));
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Name', 'Test Renamed');
    await fill('Position', 'Test Chef');
    await fill('Email', 'renamed@example.test');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches(server)).toHaveLength(1));
    const body = patches(server)[0].body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['email', 'name', 'position']);
  });

  it('asks for the position and sends nothing while it is empty', async () => {
    const { server } = serverWith(person(1));
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Position', '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Enter the position.')).toBeTruthy();
    expect(patches(server)).toHaveLength(0);
  });

  it('sends nothing, and says so, when nothing changed', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByLabelText('Name');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Nothing to save. No changes were made.'));
    expect(patches(server)).toHaveLength(0);
    expect(app.router?.replace).toHaveBeenCalledWith('/m/employee/hod');
  });

  it("shows a 422 on the position under the Position field, and the person can fix it and send again", async () => {
    const { server } = serverWith(person(1));
    server.patch('/hod/employees/:id', validationFailed({ position: ['The position may not be greater than 255 characters.'] }), {
      idempotency: 'required',
    });
    const app = await open(server);
    await screen.findByLabelText('Name');
    await fill('Position', 'Test Chef');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('The position may not be greater than 255 characters.')).toBeTruthy();
    expect(app.router?.replace).not.toHaveBeenCalled();
    expect(toastStore.get().current).toBeNull();
    // Another press sends again (the button is not stuck).
    expect(screen.getByRole('button', { name: 'Save changes' }).props.accessibilityState.busy).toBeFalsy();
  });

  it('shows a 422 on the phone number under its field', async () => {
    const { server } = serverWith(person(1), person(2));
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Phone number', '7000002');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('The phone number has already been taken.')).toBeTruthy();
  });

  it('sends the same Idempotency-Key when the answer was lost, so the change is made once', async () => {
    const { server, state } = serverWith(person(1), person(2));
    await open(server);
    await screen.findByLabelText('Name');
    await fill('Position', 'Test Chef');
    server.dropResponse({ match: 'PATCH /hod/employees/:id', times: 1 });
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByTestId('employee-form-banner')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Changes saved'));
    const sent = patches(server);
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(state.people[0].position).toBe('Test Chef');
  });

  it('puts the new details into the cache of the profile, so it shows them at once', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByLabelText('Name');
    await fill('Position', 'Test Chef');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Changes saved'));
    const cached = app.client.getQueryData<{ data: { position: string } }>(['employee', 'hod', 'detail', 501]);
    expect(cached?.data.position).toBe('Test Chef');
  });
});

describe('HodEditScreen: the states', () => {
  it('says "This person is not in your department" when the server answers 404', async () => {
    const { server } = serverWith(person(1));
    await open(server, '999');
    expect(await screen.findByText('This person is not in your department')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('replaces an open form with "not in your department" when a refetch answers 404', async () => {
    const { server, state } = serverWith(person(1));
    const app = await open(server);
    await screen.findByLabelText('Name');

    state.people.splice(0, state.people.length);
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['employee', 'hod'] });
    });

    expect(await screen.findByText('This person is not in your department')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('replaces an open form with no access when a refetch answers 403', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByLabelText('Name');
    server.get('/hod/employees/:id', forbidden());
    await act(async () => {
      await app.client.invalidateQueries({ queryKey: ['employee', 'hod'] });
    });
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('shows the no access state when the server says 403', async () => {
    const { server } = serverWith(person(1));
    server.get('/hod/employees/:id', forbidden());
    await open(server);
    expect(await screen.findByTestId('hod-forbidden')).toBeTruthy();
  });

  it("does not offer the form for a person this account cannot change", async () => {
    const { server } = serverWith(person(1, { role: 'Admin', manageable: false }));
    await open(server);
    expect(await screen.findByText("Your account can't change this person.")).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('shows a skeleton while the person loads', async () => {
    const { server } = serverWith(person(1));
    server.get('/hod/employees/:id', () => new Promise(() => undefined));
    await open(server);
    expect(await screen.findByTestId('hod-edit-skeleton')).toBeTruthy();
  });

  it('shows the error with Try again, and the form once the server answers', async () => {
    const { server, state } = serverWith(person(1));
    server.get('/hod/employees/:id', apiError('server_error', 'Broken.', 500));
    await open(server);
    expect(await screen.findByText("Couldn't load this person")).toBeTruthy();

    installHodRoutes(server, state.people);
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Name')).toBeTruthy();
  });

  it('shows the offline note and disables Save while the phone is offline', async () => {
    const { server } = serverWith(person(1));
    const app = await open(server);
    await screen.findByLabelText('Name');
    await app.setOnline(false);
    expect(await screen.findByText("You're offline. Connect to save changes.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save changes' }).props.accessibilityState.disabled).toBe(true);
  });
});
