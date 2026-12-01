import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { EmployeeForm } from '../components/EmployeeForm';
import { DateField } from '../components/DateField';
import { parseEmployeeOptions, type EmployeeFormValues } from '../schemas';
import { EditEmployeeScreen } from '../screens/EditEmployeeScreen';
import { NewEmployeeScreen } from '../screens/NewEmployeeScreen';
import { ADMIN_CAPS, HR_CAPS, OPTIONS_BODY, installEmployeeRoutes, person } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
});

const options = parseEmployeeOptions(OPTIONS_BODY);

async function fill(label: string, text: string) {
  await fireEvent.changeText(screen.getByLabelText(label), text);
}

async function fillPersonalFields(overrides: Partial<Record<string, string>> = {}) {
  const v = { name: 'Test New Person', email: 'new.person@example.test', phone: '7000123', birth: '05041990', join: '02012024', ...overrides };
  await fill('Name', v.name);
  await fill('Email', v.email);
  await fill('Phone number', v.phone);
  await fireEvent.press(screen.getByRole('radio', { name: 'Female' }));
  await fill('Birth date', v.birth);
  await fill('Join date', v.join);
}

async function choose(rowName: string, option: string) {
  await fireEvent.press(screen.getByRole('button', { name: rowName }));
  await fireEvent.press(await screen.findByRole('radio', { name: option }));
}

function posts(server: FakeServer) {
  return server.requests('POST /hr/employees');
}

describe('DateField', () => {
  it('takes digits, shows DD-MM-YYYY and gives the form an ISO date', async () => {
    const seen: string[] = [];
    function Harness() {
      const [value, setValue] = React.useState('');
      return (
        <DateField
          label="Birth date"
          value={value}
          onChange={(next) => {
            seen.push(next);
            setValue(next);
          }}
        />
      );
    }
    await renderWithApp(<Harness />, { session: 'hrHod', caps: HR_CAPS });
    const input = screen.getByLabelText('Birth date');
    expect(input.props.keyboardType).toBe('number-pad');
    expect(input.props.placeholder).toBe('DD-MM-YYYY');

    await fireEvent.changeText(input, '0504');
    expect(screen.getByLabelText('Birth date').props.value).toBe('05-04');
    expect(seen.at(-1)).toBe('05-04');
    await fireEvent.changeText(screen.getByLabelText('Birth date'), '05041990');
    expect(screen.getByLabelText('Birth date').props.value).toBe('05-04-1990');
    expect(seen.at(-1)).toBe('1990-04-05');
    // An impossible date is passed on as typed, for the form's rules to name.
    await fireEvent.changeText(screen.getByLabelText('Birth date'), '31021990');
    expect(seen.at(-1)).toBe('31-02-1990');
  });

  it('shows an ISO value from the server as DD-MM-YYYY and shows its error', async () => {
    await renderWithApp(<DateField label="Join date" value="2024-01-02" onChange={() => undefined} error="Enter a real date as DD-MM-YYYY." />, {
      session: 'hrHod',
      caps: HR_CAPS,
    });
    expect(screen.getByLabelText('Join date').props.value).toBe('02-01-2024');
    expect(screen.getByText('Enter a real date as DD-MM-YYYY.')).toBeTruthy();
  });
});

describe('EmployeeForm in mode hod', () => {
  it('asks for the position and has no department, role, status or permission controls', async () => {
    await renderWithApp(<EmployeeForm mode="hod" options={options} onSubmit={jest.fn()} />, { session: 'hod', caps: ['employee.hod'] });
    expect(screen.getByLabelText('Position')).toBeTruthy();
    expect(screen.getByLabelText('Name')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Department/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Role/ })).toBeNull();
    expect(screen.queryByTestId('employee-status')).toBeNull();
    expect(screen.queryByText('Permissions')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('requires the position, and the submitted value contains it', async () => {
    const onSubmit = jest.fn();
    await renderWithApp(<EmployeeForm mode="hod" options={options} onSubmit={onSubmit} />, { session: 'hod', caps: ['employee.hod'] });
    await fillPersonalFields();
    await fill('Staff ID', 'TP9050');

    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(await screen.findByText('Enter the position.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    await fill('Position', 'Test Waiter');
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const submitted = onSubmit.mock.calls[0][0] as EmployeeFormValues;
    expect(submitted).toHaveProperty('position', 'Test Waiter');
    expect(submitted).toMatchObject({ name: 'Test New Person', staff_id: 'TP9050', birth_date: '1990-04-05', join_date: '2024-01-02' });
  });

  it('shows the position, not the admin fields, when editing as a head of department', async () => {
    const initial = { ...person(1), flags: {} };
    await renderWithApp(
      <EmployeeForm
        mode="hod"
        intent="edit"
        options={options}
        initialValues={{
          name: initial.name,
          staff_id: initial.staff_id,
          email: initial.email ?? '',
          phone_number: initial.phone_number ?? '',
          gender: 'Male',
          birth_date: '1990-04-05',
          join_date: '2020-01-02',
          department: 'Test Kitchen',
          position: 'Test Cook',
          role: 'Employee',
          status: 'Active',
          flags: {},
          id_no: '',
          passport_no: '',
          passport_exp_date: '',
          work_permit_exp_date: '',
        }}
        onSubmit={jest.fn()}
      />,
      { session: 'hod', caps: ['employee.hod'] },
    );
    expect(screen.getByLabelText('Position').props.value).toBe('Test Cook');
    expect(screen.getByLabelText('Staff ID').props.value).toBe('TP9001');
    expect(screen.getByLabelText('Staff ID').props.editable).toBe(false);
    expect(screen.queryByRole('button', { name: /^Department/ })).toBeNull();
  });
});

describe('EmployeeForm in mode hod: the duplicate check', () => {
  it('makes no call to the HR check route, which a head of department may not use', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    await renderWithApp(<EmployeeForm mode="hod" options={options} onSubmit={jest.fn()} />, { session: 'hod', caps: ['employee.hod'], server });
    await fill('Staff ID', 'TP9001');
    await fireEvent(screen.getByLabelText('Staff ID'), 'blur');
    await fill('Email', 'person01@example.test');
    await fireEvent(screen.getByLabelText('Email'), 'blur');
    expect(server.requests('POST /hr/employees/check')).toHaveLength(0);
  });

  it('uses the check it is given', async () => {
    const check = jest.fn().mockResolvedValue({ staff_id_exists: true, email_exists: false, phone_exists: false });
    await renderWithApp(<EmployeeForm mode="hod" options={options} onSubmit={jest.fn()} checkDuplicates={check} />, {
      session: 'hod',
      caps: ['employee.hod'],
    });
    await fill('Staff ID', 'TP9001');
    await fireEvent(screen.getByLabelText('Staff ID'), 'blur');
    expect(await screen.findByText('That staff ID is already in use.')).toBeTruthy();
    expect(check).toHaveBeenCalledWith({ staff_id: 'TP9001' });
  });
});

describe('EmployeeForm in mode hr', () => {
  it('shows department, role, status, position and the permission switches', async () => {
    await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={jest.fn()} />, { session: 'hrHod', caps: HR_CAPS });
    expect(screen.getByRole('button', { name: 'Department, Choose' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Role, Employee' })).toBeTruthy();
    expect(screen.getByLabelText('Position')).toBeTruthy();
    expect(screen.getByTestId('employee-status')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Gate pass approval' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Can post to the feed' })).toBeTruthy();
  });

  it('offers the Admin and Super Admin roles only to an Admin', async () => {
    await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={jest.fn()} />, { session: 'hrHod', caps: HR_CAPS });
    await fireEvent.press(screen.getByRole('button', { name: 'Role, Employee' }));
    expect(await screen.findByRole('radio', { name: 'HOD' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Admin' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Super Admin' })).toBeNull();
  });

  it('offers them to a person who holds employee.admin_fields', async () => {
    await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={jest.fn()} />, { session: 'admin', caps: ADMIN_CAPS });
    await fireEvent.press(screen.getByRole('button', { name: 'Role, Employee' }));
    expect(await screen.findByRole('radio', { name: 'Admin' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Super Admin' })).toBeTruthy();
  });

  it('refuses a birth date under 13 years and a staff ID that does not fit the pattern', async () => {
    const onSubmit = jest.fn();
    await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={onSubmit} />, { session: 'hrHod', caps: HR_CAPS });
    await fillPersonalFields({ birth: '01012030' });
    await fill('Staff ID', 'TEST0001');
    await choose('Department, Choose', 'Test Rooms');
    await fill('Position', 'Test Clerk');
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(await screen.findByText('The person must be at least 13 years old.')).toBeTruthy();
    expect(screen.getByText("That staff ID doesn't look right. Check the letters and numbers.")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('checks the staff ID, email and phone number on blur and blocks a duplicate', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const onSubmit = jest.fn();
    await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={onSubmit} />, { session: 'hrHod', caps: HR_CAPS, server });

    await fill('Staff ID', 'tp9001');
    await fireEvent(screen.getByLabelText('Staff ID'), 'blur');
    expect(await screen.findByText('That staff ID is already in use.')).toBeTruthy();
    expect(server.requests('POST /hr/employees/check')[0].body).toEqual({ staff_id: 'TP9001' });

    await fill('Email', 'person01@example.test');
    await fireEvent(screen.getByLabelText('Email'), 'blur');
    expect(await screen.findByText('That email is already in use.')).toBeTruthy();

    await fill('Phone number', '7000001');
    await fireEvent(screen.getByLabelText('Phone number'), 'blur');
    expect(await screen.findByText('That phone number is already in use.')).toBeTruthy();

    // A free staff ID shows nothing and the message goes away when the field changes.
    await fill('Staff ID', 'TP9099');
    expect(screen.queryByText('That staff ID is already in use.')).toBeNull();
    await fireEvent(screen.getByLabelText('Staff ID'), 'blur');
    await waitFor(() => expect(server.requests('POST /hr/employees/check')).toHaveLength(4));
    expect(screen.queryByText('That staff ID is already in use.')).toBeNull();
  });

  it('does not ask the server about a staff ID that cannot be right, or about an empty field', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, []);
    await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={jest.fn()} />, { session: 'hrHod', caps: HR_CAPS, server });
    await fill('Staff ID', 'TEST0001');
    await fireEvent(screen.getByLabelText('Staff ID'), 'blur');
    await fireEvent(screen.getByLabelText('Email'), 'blur');
    expect(server.requests('POST /hr/employees/check')).toHaveLength(0);
  });

  it('does not submit while a staff ID is known to be taken', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const onSubmit = jest.fn();
    await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={onSubmit} />, { session: 'hrHod', caps: HR_CAPS, server });
    await fillPersonalFields();
    await choose('Department, Choose', 'Test Rooms');
    await fill('Position', 'Test Clerk');
    await fill('Staff ID', 'TP9001');
    await fireEvent(screen.getByLabelText('Staff ID'), 'blur');
    await screen.findByText('That staff ID is already in use.');
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('disables the button and says so while the phone is offline', async () => {
    const app = await renderWithApp(<EmployeeForm mode="hr" options={options} onSubmit={jest.fn()} disabled />, { session: 'hrHod', caps: HR_CAPS });
    expect(screen.getByRole('button', { name: 'Add employee' }).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText("You're offline. Connect to save changes.")).toBeTruthy();
    expect(app).toBeTruthy();
  });
});

describe('NewEmployeeScreen', () => {
  it('adds a person, sends exactly the keys the server takes, and opens the new profile', async () => {
    const server = createFakeServer();
    const state = installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<NewEmployeeScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    expect(usePreventScreenCapture).toHaveBeenCalled();

    expect(await screen.findByLabelText('Name')).toBeTruthy();
    await fillPersonalFields();
    await fill('Staff ID', 'tp9010');
    await choose('Department, Choose', 'Test Kitchen');
    await fill('Position', 'Test Chef');
    await fireEvent.press(screen.getByRole('switch', { name: 'Gate pass approval' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));

    await waitFor(() => expect(posts(server)).toHaveLength(1));
    const [sent] = posts(server);
    expect(sent.body).toEqual({
      name: 'Test New Person',
      staff_id: 'TP9010',
      email: 'new.person@example.test',
      phone_number: '7000123',
      gender: 'Female',
      birth_date: '1990-04-05',
      join_date: '2024-01-02',
      position: 'Test Chef',
      department: 'Test Kitchen',
      role: 'Employee',
      status: 'Active',
      flags: { gatepass_approval: true, can_post_feed: false },
    });
    expect(sent.idempotencyKey).toBeTruthy();
    const added = state.people.at(-1);
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith(`/m/employee/${added?.id}`));
    expect(toastStore.get().current?.message).toBe('Employee added');
    expect(JSON.stringify(sent.body)).not.toMatch(/password/i);
  });

  it('sends the same Idempotency-Key when the answer was lost and the person presses again, so nobody is added twice', async () => {
    const server = createFakeServer();
    const state = installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<NewEmployeeScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByLabelText('Name');
    await fillPersonalFields();
    await fill('Staff ID', 'TP9012');
    await choose('Department, Choose', 'Test Kitchen');
    await fill('Position', 'Test Chef');
    server.dropResponse({ match: 'POST /hr/employees', times: 1 });
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(await screen.findByTestId('employee-form-banner')).toBeTruthy();
    expect(app.router?.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalled());
    const sent = posts(server);
    expect(sent).toHaveLength(2);
    expect(sent[1].idempotencyKey).toBe(sent[0].idempotencyKey);
    expect(sent[1].replayed).toBe(true);
    expect(state.people.filter((p) => p.staff_id === 'TP9012')).toHaveLength(1);
  });

  it('uses a new Idempotency-Key after a final refusal, so a press after the cause was fixed is not answered with the old 422', async () => {
    const server = createFakeServer();
    const state = installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<NewEmployeeScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByLabelText('Name');
    await fillPersonalFields();
    await fill('Staff ID', 'TP9013');
    await choose('Department, Choose', 'Test Kitchen');
    await fill('Position', 'Test Chef');
    // Someone else holds the staff ID when the form is sent: the server refuses it with a 422 and keeps that answer.
    state.people.push(person(2, { staff_id: 'TP9013' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    expect(await screen.findByText('The staff ID has already been taken.')).toBeTruthy();

    // The clash is cleared elsewhere; the person presses again with the form unchanged.
    state.people.splice(state.people.findIndex((p) => p.staff_id === 'TP9013'), 1);
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));
    await waitFor(() => expect(app.router?.replace).toHaveBeenCalled());
    const sent = posts(server);
    expect(sent).toHaveLength(2);
    expect(sent[0].status).toBe(422);
    expect(sent[1].idempotencyKey).not.toBe(sent[0].idempotencyKey);
    expect(sent[1].replayed).toBeFalsy();
    expect(state.people.filter((p) => p.staff_id === 'TP9013')).toHaveLength(1);
  });

  it('puts the server\'s 422 messages under the fields they name and the rest in a banner', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, []);
    server.post(
      '/hr/employees',
      validationFailed(
        {
          email: ['The email has already been taken.'],
          phone_number: ['The phone number has already been taken.'],
          'flags.can_post_feed': ['The switch is not allowed.'],
          confirm: ['Something the form does not have.'],
        },
        'Please check the form.',
      ),
      { idempotency: 'required' },
    );
    await renderWithApp(<NewEmployeeScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByLabelText('Name');
    await fillPersonalFields();
    await fill('Staff ID', 'TP9011');
    await choose('Department, Choose', 'Test Rooms');
    await fill('Position', 'Test Clerk');
    await fireEvent.press(screen.getByRole('button', { name: 'Add employee' }));

    expect(await screen.findByText('The email has already been taken.')).toBeTruthy();
    expect(screen.getByText('The phone number has already been taken.')).toBeTruthy();
    expect(screen.getByText('The switch is not allowed.')).toBeTruthy();
    expect(await screen.findByText('Please check the form.')).toBeTruthy();
    // The person can fix the field and send again.
    expect(screen.getByRole('button', { name: 'Add employee' }).props.accessibilityState.busy).toBeFalsy();
  });

  it('shows the no access state without employee.hr', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, []);
    await renderWithApp(<NewEmployeeScreen />, { session: 'hod', caps: ['employee.hod'], server });
    expect(await screen.findByTestId('employee-forbidden')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(server.requests('/hr/employees/options')).toHaveLength(0);
  });

  it('shows the form error with Try again when the pick lists cannot load', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, []);
    server.get('/hr/employees/options', apiError('server_error', 'Broken.', 500));
    await renderWithApp(<NewEmployeeScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    expect(await screen.findByText("Couldn't load the form")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('EditEmployeeScreen', () => {
  it('lets an HR head of department change the personal fields only, and sends only what changed', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<EditEmployeeScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server });
    expect(usePreventScreenCapture).toHaveBeenCalled();

    expect(await screen.findByLabelText('Name')).toBeTruthy();
    // The staff ID shows, read only.
    expect(screen.getByLabelText('Staff ID').props.value).toBe('TP9001');
    expect(screen.getByLabelText('Staff ID').props.editable).toBe(false);
    // Admin-only controls are not there.
    expect(screen.queryByRole('button', { name: /^Department/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Role/ })).toBeNull();
    expect(screen.queryByLabelText('Position')).toBeNull();
    expect(screen.queryByTestId('employee-status')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    // The documents are there.
    expect(screen.getByLabelText('Passport number')).toBeTruthy();

    await fill('Phone number', '7009999');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(server.requests('PATCH /hr/employees/:id')).toHaveLength(1));
    const [sent] = server.requests('PATCH /hr/employees/:id');
    expect(sent.path).toBe('/hr/employees/501');
    expect(sent.body).toEqual({ phone_number: '7009999' });
    expect(sent.idempotencyKey).toBeTruthy();
    expect(toastStore.get().current?.message).toBe('Changes saved');
    expect(app.router?.replace).toHaveBeenCalledWith('/m/employee');
  });

  it('sends nothing, and says so, when nothing changed', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    await renderWithApp(<EditEmployeeScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByLabelText('Name');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Nothing to save. No changes were made.'));
    expect(server.requests('PATCH /hr/employees/:id')).toHaveLength(0);
  });

  it('shows department, position, role, status and the switches to a person with employee.admin_fields, and sends them', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    await renderWithApp(<EditEmployeeScreen id="501" />, { session: 'admin', caps: ADMIN_CAPS, server });

    expect(await screen.findByRole('button', { name: 'Department, Test Kitchen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Role, Employee' })).toBeTruthy();
    expect(screen.getByLabelText('Position').props.value).toBe('Test Cook');
    expect(screen.getByTestId('employee-status')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Can post to the feed' }).props.accessibilityState.checked).toBe(true);
    expect(screen.getByLabelText('Staff ID').props.editable).toBe(false);

    await choose('Department, Test Kitchen', 'Test Rooms');
    await fill('Position', 'Test Chef de Partie');
    await fireEvent.press(screen.getByRole('radio', { name: 'Inactive' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'Can post to the feed' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(server.requests('PATCH /hr/employees/:id')).toHaveLength(1));
    expect(server.requests('PATCH /hr/employees/:id')[0].body).toEqual({
      department: 'Test Rooms',
      position: 'Test Chef de Partie',
      status: 'Inactive',
      flags: { can_post_feed: false },
    });
  });

  it("compares with what the form started from, so a refresh while typing does not send back another person's change", async () => {
    const server = createFakeServer();
    const state = installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<EditEmployeeScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByLabelText('Name');

    // Somebody else changes the phone number on the server, and the screen's data is refreshed while the form is open.
    state.people[0].phone_number = '7005555';
    await app.client.invalidateQueries({ queryKey: ['employee', 'detail'] });
    await waitFor(() => expect(server.requests('GET /hr/employees/:id').length).toBeGreaterThan(1));

    await fill('Name', 'Test Person 01 Renamed');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(server.requests('PATCH /hr/employees/:id')).toHaveLength(1));
    expect(server.requests('PATCH /hr/employees/:id')[0].body).toEqual({ name: 'Test Person 01 Renamed' });
  });

  it('shows the 422 messages under the inputs', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    server.patch('/hr/employees/:id', validationFailed({ email: ['The email has already been taken.'] }), { idempotency: 'required' });
    await renderWithApp(<EditEmployeeScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByLabelText('Name');
    await fill('Email', 'taken@example.test');
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('The email has already been taken.')).toBeTruthy();
  });

  it('shows no access for a person the caller may not change', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1, { manageable: false, role: 'Admin' })]);
    await renderWithApp(<EditEmployeeScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server });
    expect(await screen.findByTestId('employee-forbidden')).toBeTruthy();
    expect(screen.queryByLabelText('Name')).toBeNull();
  });

  it('says when the person cannot be found', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, []);
    await renderWithApp(<EditEmployeeScreen id="999" />, { session: 'hrHod', caps: HR_CAPS, server });
    expect(await screen.findByText("We can't find that person")).toBeTruthy();
  });
});
