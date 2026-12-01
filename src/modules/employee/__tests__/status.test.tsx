import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { conflict, createFakeServer, renderWithApp, type FakeServer } from '@/testing';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import employeeManifest from '../module';
import { HrListScreen } from '../screens/HrListScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { ALREADY_SENT_MESSAGE, requestStatusChange, resetStatusStateForTests } from '../status';
import { HR_CAPS, installEmployeeRoutes, person } from '../testing/fixtures';

beforeEach(() => {
  resetNetMonitor();
  resetToasts();
  resetStatusStateForTests();
});

const manifests = [employeeManifest];
const statusPosts = (server: FakeServer) => server.requests('POST /hr/employees/:id/status');

async function deactivateFromProfile() {
  await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
  await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
  // The confirmation: a red action in its own sheet.
  await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
}

describe('deactivate with Undo', () => {
  it('asks first, then changes the profile at once and offers Undo for five seconds', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<ProfileScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
    // Nothing has changed yet: the confirmation is on screen.
    expect(await screen.findByText('Deactivate Test Person 01?')).toBeTruthy();
    // (The sheet hides the screen behind it from the accessibility tree, so the query has to ask for hidden elements.)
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
    expect(entries[0]).toMatchObject({ kind: 'employee.status', method: 'POST', path: '/hr/employees/501/status', body: { status: 'Inactive' } });
    expect(entries[0].notBefore).toBeGreaterThan(Date.now() + 3000);
    // The server has heard nothing.
    expect(statusPosts(server)).toHaveLength(0);
  });

  it('Undo cancels the outbox entry, so the server never hears of it, and puts the status back', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<ProfileScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await deactivateFromProfile();
    await within(await screen.findByTestId('profile-status')).findByText('Inactive');

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(within(screen.getByTestId('profile-status')).getByText('Active')).toBeTruthy());
    expect(await app.outbox().list({ module: 'employee' })).toHaveLength(0);
    expect(await app.outbox().pendingCount()).toBe(0);
    expect(statusPosts(server)).toHaveLength(0);
  });

  it('says so when Undo comes too late, and keeps the change', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<ProfileScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await deactivateFromProfile();
    await within(await screen.findByTestId('profile-status')).findByText('Inactive');
    jest.spyOn(app.outbox(), 'cancel').mockResolvedValue(false);

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(toastStore.get().current?.message).toBe(ALREADY_SENT_MESSAGE));
    expect(within(screen.getByTestId('profile-status')).getByText('Inactive')).toBeTruthy();
  });

  it('does not change anything when the confirmation is cancelled', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1)]);
    const app = await renderWithApp(<ProfileScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Deactivate' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(within(screen.getByTestId('profile-status')).getByText('Active')).toBeTruthy());
    expect(await app.outbox().list({ module: 'employee' })).toHaveLength(0);
    expect(toastStore.get().current).toBeNull();
  });

  it('activates without asking, with the same Undo', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1, { status: 'Inactive' })]);
    const app = await renderWithApp(<ProfileScreen id="501" />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await fireEvent.press(await screen.findByRole('button', { name: 'More actions' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Activate' }));
    expect(await within(await screen.findByTestId('profile-status')).findByText('Active')).toBeTruthy();
    expect(toastStore.get().current?.message).toBe('Activated');
    expect((await app.outbox().list({ module: 'employee' }))[0].body).toEqual({ status: 'Active' });
  });
});

describe('the row in the list', () => {
  it('leaves the Active list at once and comes back on Undo', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1), person(2)]);
    const app = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await screen.findByText('Test Person 01');
    expect(await screen.findByText('2 active people')).toBeTruthy();

    await act(async () => {
      await requestStatusChange({ client: app.client, id: 501, target: 'Inactive' });
    });
    await waitFor(() => expect(screen.queryByText('Test Person 01')).toBeNull());
    expect(screen.getByText('Test Person 02')).toBeTruthy();
    expect(screen.getByText('1 active person')).toBeTruthy();

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    expect(screen.getByText('2 active people')).toBeTruthy();
    expect(statusPosts(server)).toHaveLength(0);
  });
});

describe('what the server says', () => {
  it('sends the write after the Undo window with the entry id as its key, and refreshes the lists', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1), person(2)]);
    const app = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await screen.findByText('Test Person 01');
    let id: string | null = null;
    await act(async () => {
      id = await requestStatusChange({ client: app.client, id: 501, target: 'Inactive' });
    });
    expect(statusPosts(server)).toHaveLength(0);

    await waitFor(() => expect(statusPosts(server)).toHaveLength(1), { timeout: 10_000 });
    const [sent] = statusPosts(server);
    expect(sent.body).toEqual({ status: 'Inactive' });
    expect(sent.idempotencyKey).toBe(id);
    // The list asked again (the outbox handler made it stale) and the server's own answer is what shows.
    await waitFor(() => expect(server.requests('GET /hr/employees').length).toBeGreaterThan(1));
    expect(screen.queryByText('Test Person 01')).toBeNull();
  }, 20_000);

  it('puts the row back and shows the server\'s sentence when the change is refused', async () => {
    const server = createFakeServer();
    installEmployeeRoutes(server, [person(1), person(2)]);
    server.post('/hr/employees/:id/status', conflict('own_account', "You can't deactivate your own account."), {
      idempotency: 'required',
    });
    const app = await renderWithApp(<HrListScreen />, { session: 'hrHod', caps: HR_CAPS, server, manifests });
    await screen.findByText('Test Person 01');
    await act(async () => {
      await requestStatusChange({ client: app.client, id: 501, target: 'Inactive' });
    });
    await waitFor(() => expect(screen.queryByText('Test Person 01')).toBeNull());

    await waitFor(() => expect(toastStore.get().current?.message).toBe("You can't deactivate your own account."), { timeout: 10_000 });
    expect(await screen.findByText('Test Person 01')).toBeTruthy();
    expect(screen.getByText('2 active people')).toBeTruthy();
  }, 20_000);
});
