import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp, type FakeServer } from '@/testing';

import { SEARCH_DEBOUNCE_MS, HrListScreen } from '../screens/HrListScreen';
import { ADMIN_CAPS, HOD_CAPS, HR_CAPS, installEmployeeRoutes, person } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
});

function listRequests(server: FakeServer) {
  return server.requests('GET /hr/employees');
}

function seed(count: number, make: (n: number) => ReturnType<typeof person> = person) {
  return Array.from({ length: count }, (_, i) => make(i + 1));
}

describe('HrListScreen', () => {
  it('lists the active people with their work line and a Verified or Unverified pill', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1), person(2), person(3)]);
    await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });

    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    expect(within(screen.getByTestId('employee-row-501')).getByText('Test Cook · Test Kitchen')).toBeTruthy();
    expect(within(screen.getByTestId('employee-row-502')).getByText('Test Clerk · Test Rooms')).toBeTruthy();
    // Person 03 has no verified email or phone.
    const unverified = within(screen.getByTestId('employee-row-503'));
    expect(unverified.getByText('Unverified')).toBeTruthy();
    const verified = within(screen.getByTestId('employee-row-501'));
    expect(verified.getByText('Verified')).toBeTruthy();
    expect(await screen.findByText('3 active people')).toBeTruthy();
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('asks the server for active people first and loads the inactive ones from the Inactive segment', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1), person(2, { status: 'Inactive' })]);
    await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByText('Test Person 01');
    expect(listRequests(server)[0].query).toMatchObject({ status: 'active' });
    expect(screen.queryByText('Test Person 02')).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'Inactive' }));
    expect(await screen.findByText('Test Person 02')).toBeTruthy();
    expect(screen.queryByText('Test Person 01')).toBeNull();
    expect(listRequests(server).at(-1)?.query).toMatchObject({ status: 'inactive' });
  });

  it('waits 300 ms after the last key before it searches, and sends the text as q', async () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1), person(2)]);
    await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByText('Test Person 01');
    const before = listRequests(server).length;

    const field = screen.getByLabelText('Search employees');
    await fireEvent.changeText(field, 'T');
    await fireEvent.changeText(field, 'Te');
    await fireEvent.changeText(field, 'Test Person 02');
    // Nothing yet: the keys came faster than the wait.
    expect(listRequests(server)).toHaveLength(before);

    await waitFor(() => expect(listRequests(server).length).toBeGreaterThan(before));
    const searched = listRequests(server).slice(before);
    expect(searched).toHaveLength(1);
    expect(searched[0].query).toMatchObject({ q: 'Test Person 02' });
    expect(await screen.findByText('Test Person 02')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText('Test Person 01')).toBeNull());
  });

  it('filters by department and by verification, and clears them again', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, seed(6));
    await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByText('Test Person 01');

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Department' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Test Rooms' }));
    await waitFor(() => expect(listRequests(server).at(-1)?.query).toMatchObject({ department: 'Test Rooms' }));
    await waitFor(() => expect(screen.queryByText('Test Person 01')).toBeNull());
    expect(screen.getByText('Test Person 02')).toBeTruthy();

    await fireEvent.press(screen.getByRole('checkbox', { name: 'Verified' }));
    await waitFor(() => expect(listRequests(server).at(-1)?.query).toMatchObject({ department: 'Test Rooms', verification: 'verified' }));
    // Person 06 is the only one of the department without a verified email or phone.
    await waitFor(() => expect(screen.queryByText('Test Person 06')).toBeNull());
    expect(screen.getByText('Test Person 04')).toBeTruthy();

    // Pressing the chip again clears the filter (the answer for "Test Rooms" is still cached, so no new request is needed).
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Verified' }));
    expect(await screen.findByText('Test Person 06')).toBeTruthy();
  });

  it('loads the next page when the list reaches its end, with the cursor the server gave', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, seed(30));
    const app = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByText('Test Person 01');
    expect(listRequests(server)).toHaveLength(1);
    expect(listRequests(server)[0].query.cursor).toBeUndefined();

    await act(async () => {
      fireEvent(screen.getByTestId('employee-list'), 'endReached');
    });
    await waitFor(() => expect(listRequests(server)).toHaveLength(2));
    expect(listRequests(server)[1].query).toMatchObject({ cursor: '25' });
    // The list draws only what is near the screen, so the cache is the place to see that all 30 arrived.
    await waitFor(() => {
      const cached = app.client.getQueryCache().findAll({ queryKey: ['employee', 'list'] })[0];
      const pages = (cached.state.data as { pages: { data: unknown[] }[] }).pages;
      expect(pages.map((p) => p.data.length)).toEqual([25, 5]);
    });

    // The last page has no cursor: reaching the end again asks for nothing.
    await act(async () => {
      fireEvent(screen.getByTestId('employee-list'), 'endReached');
    });
    expect(listRequests(server)).toHaveLength(2);
  });

  it('refreshes when pulled', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByText('Test Person 01');

    const refresh = screen.getByTestId('employee-list').props.refreshControl;
    await act(async () => {
      await refresh.props.onRefresh();
    });
    await waitFor(() => expect(listRequests(server)).toHaveLength(2));
  });

  it('shows the same people as a two-column grid in the Cards layout and remembers the choice', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1), person(2)]);
    const first = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByText('Test Person 01');
    expect(screen.queryByTestId('employee-card-501')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cards layout' }));
    const card = await screen.findByTestId('employee-card-501');
    expect(within(card).getByText('Test Person 01')).toBeTruthy();
    expect(within(card).getByText('Test Cook · Test Kitchen')).toBeTruthy();
    expect(within(card).getByText('Verified')).toBeTruthy();
    expect(screen.getByTestId('employee-list').props.numColumns).toBe(2);
    expect(screen.getByTestId('employee-card-502')).toBeTruthy();

    // The same person opens another time: the grid is there again.
    await first.unmount();
    resetNetMonitor();
    await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    expect(await screen.findByTestId('employee-card-501')).toBeTruthy();
  });

  it('remembers the layout for each person, not for the phone', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const first = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
    await screen.findByText('Test Person 01');
    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cards layout' }));
    await screen.findByTestId('employee-card-501');
    await first.unmount();

    // Another person on the same phone starts with the list.
    resetNetMonitor();
    await renderWithApp(<HrListScreen />, { session: 'admin', caps: ADMIN_CAPS, server });
    expect(await screen.findByTestId('employee-row-501')).toBeTruthy();
    expect(screen.queryByTestId('employee-card-501')).toBeNull();
  });

  it('opens a person, the add form and the departments', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<HrListScreen />, { session: 'admin', caps: ADMIN_CAPS, server });
    await fireEvent.press(await screen.findByTestId('employee-row-501'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/501');

    await fireEvent.press(screen.getByRole('button', { name: 'New employee' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/employee/new');

    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Departments' }));
    expect(app.router?.push).toHaveBeenCalledWith('/m/department');
  });

  it('leaves the Departments action out without department access', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    await renderWithApp(<HrListScreen />, {
      session: 'hrHod',
      caps: HR_CAPS.filter((cap) => cap !== 'department.access'),
      server,
    });
    await screen.findByText('Test Person 01');
    await fireEvent.press(screen.getByRole('button', { name: 'More actions' }));
    expect(await screen.findByRole('button', { name: 'Cards layout' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Departments' })).toBeNull();
  });

  describe('who gets the list', () => {
    it('sends a person who has only employee.hod on to their own department list', async () => {
      const server = createFakeServer();
      const app = await renderWithApp(<HrListScreen />, { session: 'hod', caps: HOD_CAPS, server });
      await waitFor(() => expect(app.router?.replace).toHaveBeenCalledWith('/m/employee/hod'));
      expect(server.requests('/hr/employees')).toHaveLength(0);
      expect(screen.queryByTestId('employee-list')).toBeNull();
    });

    it('shows the no access state to a person with neither', async () => {
      const server = createFakeServer();
      const app = await renderWithApp(<HrListScreen />, { session: 'employee', caps: ['me.access'], server });
      expect(await screen.findByText("You don't have access")).toBeTruthy();
      expect(app.router?.replace).not.toHaveBeenCalled();
      expect(server.requests('/hr/employees')).toHaveLength(0);
    });

    it('shows the no access state when the server says 403', async () => {
      const server = createFakeServer();
      server.get('/hr/employees', forbidden());
      server.get('/hr/employees/options', forbidden());
      await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
      expect(await screen.findByTestId('employee-forbidden')).toBeTruthy();
      expect(screen.queryByText('Try again')).toBeNull();
    });
  });

  describe('states', () => {
    it('shows a skeleton while the first page loads', async () => {
      const server = createFakeServer();
      installEmployeeRoutes(server, [person(1)]);
      server.get('/hr/employees', () => new Promise(() => undefined));
      await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
      expect(await screen.findByTestId('employee-list-skeleton')).toBeTruthy();
    });

    it('says when nobody matches, and when there are no inactive people', async () => {
      const server = createFakeServer();
      installEmployeeRoutes(server, [person(1)]);
      await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
      await screen.findByText('Test Person 01');
      await fireEvent.changeText(screen.getByLabelText('Search employees'), 'zzz');
      expect(await screen.findByText('No one matches')).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('Search employees'), '');
      await fireEvent.press(screen.getByRole('radio', { name: 'Inactive' }));
      expect(await screen.findByText('No inactive employees')).toBeTruthy();
    });

    it('shows the error with Try again, and loads once the server answers', async () => {
      const server = createFakeServer();
      const state = installEmployeeRoutes(server, [person(1)]);
      server.get('/hr/employees', apiError('server_error', 'Something broke.', 500));
      await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
      expect(await screen.findByText("Couldn't load employees")).toBeTruthy();

      installEmployeeRoutes(server, state.people);
      await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('Test Person 01')).toBeTruthy();
    });

    it('shows the offline banner while the phone has no connection and keeps the rows it has', async () => {
      const server = createFakeServer();
      installEmployeeRoutes(server, [person(1)]);
      const app = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server });
      await screen.findByText('Test Person 01');
      expect(screen.queryByTestId('offline-banner')).toBeNull();
      await app.setOnline(false);
      expect(await screen.findByTestId('offline-banner')).toBeTruthy();
      expect(screen.getByText('Test Person 01')).toBeTruthy();
    });
  });
});
