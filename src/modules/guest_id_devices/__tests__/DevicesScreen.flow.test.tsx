/**
 * The Admin list of Guest ID devices through the harness (acceptance 8): the sections, the row texts, Approve with its reason
 * for an unverified phone, Reject and Revoke behind a confirmation, and the 409 answers that refresh the list and show the
 * portal's own sentence. It also proves that nothing here carries the device header, and that the capability gates the screen.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { resetNetMonitor } from '@/lib/net';
import { apiError, createFakeServer, forbidden, renderWithApp } from '@/testing';

import { DevicesScreen } from '../screens/DevicesScreen';
import { device, installDeviceRoutes, type RawDevice } from '../testing/portal';

const CAPS = ['guest_id_devices.access', 'guest_id_devices.menu'];

// A toast rises above an open sheet; the sheet is the modal view, so the test library counts the toast as hidden.
const HIDDEN_TOO = { includeHiddenElements: true } as const;

const SEED: RawDevice[] = [
  device(1, { status: 'pending', email_verified: true }),
  device(2, { status: 'pending', email_verified: false }),
  device(3, { status: 'approved', approved_at: '2026-11-21T10:00:00+05:00', approved_by: { id: 9001, name: 'Test Admin' } }),
  device(4, { status: 'rejected' }),
  device(5, { status: 'revoked' }),
];

async function open(rows: RawDevice[] = SEED, options: { caps?: string[] } = {}) {
  const server = createFakeServer();
  const portal = installDeviceRoutes(server, rows);
  const app = await renderWithApp(<DevicesScreen />, { session: 'admin', caps: options.caps ?? CAPS, server });
  return { app, server, portal };
}

const rowOf = (id: number) => screen.findByTestId(`guest-device-${id}`);

async function openSheet(id: number) {
  await fireEvent.press(await rowOf(id));
  return screen.findByTestId('guest-device-sheet');
}

// The list is behind the open sheet in some tests, which hides it from the test library: look at it all the same.
const rowsIn = (section: string) =>
  within(screen.getByTestId(`guest-devices-section-${section}`, HIDDEN_TOO))
    .getAllByTestId(/^guest-device-\d+$/, HIDDEN_TOO)
    .map((node) => node.props.testID);

beforeEach(() => resetNetMonitor());

describe('the list', () => {
  it('has the sections Pending, Approved, and Rejected and revoked, with the devices in each', async () => {
    const { server } = await open();
    await rowOf(1);

    // Newest first inside a status, as the portal sends them.
    expect(rowsIn('pending')).toEqual(['guest-device-2', 'guest-device-1']);
    expect(within(screen.getByTestId('guest-devices-section-pending')).getByText('Pending')).toBeTruthy();
    expect(within(screen.getByTestId('guest-devices-section-approved')).getByText('Approved')).toBeTruthy();
    expect(within(screen.getByTestId('guest-devices-section-closed')).getByText('Rejected and revoked')).toBeTruthy();
    expect(rowsIn('approved')).toEqual(['guest-device-3']);
    expect(rowsIn('closed')).toEqual(['guest-device-4', 'guest-device-5']);

    const [sent] = server.requests('GET /admin/guest-id/devices');
    expect(sent.headers['x-guestid-device']).toBeUndefined();
  });

  it('shows the device name, "owner · department" and an e-mail pill on each row', async () => {
    await open();

    const verified = await rowOf(1);
    expect(within(verified).getByText('Test Phone 1')).toBeTruthy();
    expect(within(verified).getByText('Test Owner 01 · Test Kitchen')).toBeTruthy();
    expect(within(verified).getByText('Email verified')).toBeTruthy();

    const unverified = await rowOf(2);
    expect(within(unverified).getByText('Not verified')).toBeTruthy();
    // A closed device says which kind of closed it is.
    expect(within(await rowOf(4)).getByText('Rejected')).toBeTruthy();
    expect(within(await rowOf(5)).getByText('Revoked')).toBeTruthy();
  });

  it('shows "—" for a missing owner, and says so when there are no phones', async () => {
    await open([device(1, { user: null })]);
    expect(within(await rowOf(1)).getByText('— · —')).toBeTruthy();
  });

  it('says that there are no phones yet', async () => {
    await open([]);
    expect(await screen.findByTestId('guest-devices-empty')).toBeTruthy();
  });

  it('says so, with Try again, when the list cannot be loaded', async () => {
    const server = createFakeServer();
    installDeviceRoutes(server, SEED);
    server.failNext(apiError('server_error', 'Something went wrong on our side.', 500), { match: 'GET /admin/guest-id/devices' });
    await renderWithApp(<DevicesScreen />, { session: 'admin', caps: CAPS, server });

    expect(await screen.findByTestId('guest-devices-error')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await rowOf(1)).toBeTruthy();
  });

  it('blocks screenshots', async () => {
    await open();
    await rowOf(1);
    const keys = (usePreventScreenCapture as jest.Mock).mock.calls.map(([key]) => key as string);
    expect(keys.length).toBeGreaterThanOrEqual(1);
    expect(keys.every((key) => key.startsWith('guest_id_devices:'))).toBe(true);
  });
});

describe('who may open it', () => {
  it('shows the no-access card and asks for nothing without guest_id_devices.access', async () => {
    const { server } = await open(SEED, { caps: ['guest_id.access'] });

    expect(await screen.findByTestId('guest-devices-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('guest-device-1')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(server.requests('GET /admin/guest-id/devices')).toHaveLength(0);
  });

  it('shows the no-access card when the portal itself says 403', async () => {
    const server = createFakeServer();
    installDeviceRoutes(server, SEED);
    server.failNext(forbidden(), { match: 'GET /admin/guest-id/devices' });
    await renderWithApp(<DevicesScreen />, { session: 'admin', caps: CAPS, server });

    expect(await screen.findByTestId('guest-devices-forbidden')).toBeTruthy();
  });
});

describe('Approve', () => {
  it('approves a verified phone, once, with the Admin\'s own token and a key', async () => {
    const { app, server, portal } = await open();
    await openSheet(1);
    expect(screen.getByTestId('guest-device-sheet-email')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(server.applied('POST /admin/guest-id/devices/:id/approve')).toHaveLength(1));
    const [sent] = server.requests('POST /admin/guest-id/devices/:id/approve');
    expect(sent.path).toBe('/admin/guest-id/devices/1/approve');
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.headers['x-guestid-device']).toBeUndefined();
    expect(portal.rows.find((row) => row.id === 1)?.status).toBe('approved');

    // The sheet closes, the toast says what happened, and the row is in the Approved section now.
    expect(await screen.findByText('Approved Test Phone 1', HIDDEN_TOO)).toBeTruthy();
    await waitFor(() => expect(rowsIn('approved')).toContain('guest-device-1'));
    // The sheet leaves with a short exit animation.
    await waitFor(() => expect(screen.queryByTestId('guest-device-sheet')).toBeNull(), { timeout: 3000 });
  });

  it('is disabled with the reason for a phone whose owner never entered the code', async () => {
    const { server } = await open();
    await openSheet(2);

    expect(screen.getByRole('button', { name: 'Approve' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('guest-device-approve-reason')).toHaveTextContent(/has not entered the emailed code/);
    expect(within(screen.getByTestId('guest-device-sheet')).getByText('Not verified')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    expect(server.requests('POST /admin/guest-id/devices/:id/approve')).toHaveLength(0);
  });

  it('refreshes the list and shows the portal\'s sentence for a 409 email_not_verified', async () => {
    const { server, portal } = await open();
    await openSheet(1);
    // Between loading the list and pressing Approve the owner's state changed on the portal.
    portal.rows.find((row) => row.id === 1)!.email_verified = false;

    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));

    expect(await screen.findByText('The owner has not verified the e-mail code yet.', HIDDEN_TOO)).toBeTruthy();
    // The list was asked for again, and the sheet now shows the device as it is: Approve is off, with its reason.
    await waitFor(() => expect(server.requests('GET /admin/guest-id/devices').length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' }).props.accessibilityState).toMatchObject({ disabled: true }));
    expect(screen.getByTestId('guest-device-approve-reason')).toBeTruthy();
  });

  it('refreshes the list and shows the sentence for a 409 not_pending, when another Admin acted first', async () => {
    const { server, portal } = await open();
    await openSheet(1);
    portal.racing.add(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));

    expect(await screen.findByText('This device is not waiting for approval.', HIDDEN_TOO)).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /admin/guest-id/devices').length).toBeGreaterThanOrEqual(2));
    // It is a rejected phone in the list now, so the sheet has no Approve any more.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull());
    expect(screen.getByTestId('guest-device-closed-note')).toBeTruthy();
  });
});

describe('Reject and Revoke', () => {
  it('ask first, and send nothing when the Admin cancels', async () => {
    const { server } = await open();
    await openSheet(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Reject Test Phone 1?')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(server.requests('POST /admin/guest-id/devices/:id/reject')).toHaveLength(0);
    // The sheet is still open.
    expect(screen.getByTestId('guest-device-sheet')).toBeTruthy();
  });

  it('rejects after the Admin confirms, and the phone moves to Rejected and revoked', async () => {
    const { server, portal } = await open();
    await openSheet(1);

    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    await screen.findByText('Reject Test Phone 1?');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(server.applied('POST /admin/guest-id/devices/:id/reject')).toHaveLength(1));
    expect(server.requests('POST /admin/guest-id/devices/:id/reject')[0].idempotencyKey).toBeTruthy();
    expect(portal.rows.find((row) => row.id === 1)?.status).toBe('rejected');
    expect(await screen.findByText('Rejected Test Phone 1', HIDDEN_TOO)).toBeTruthy();
    await waitFor(() => expect(rowsIn('closed')).toContain('guest-device-1'));
  });

  it('revokes an approved phone after the Admin confirms, and offers no Approve or Reject for it', async () => {
    const { server, portal } = await open();
    await openSheet(3);
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Revoke' }));
    await screen.findByText('Revoke Test Phone 3?');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    await waitFor(() => expect(server.applied('POST /admin/guest-id/devices/:id/revoke')).toHaveLength(1));
    expect(portal.rows.find((row) => row.id === 3)?.status).toBe('revoked');
    expect(await screen.findByText('Revoked Test Phone 3', HIDDEN_TOO)).toBeTruthy();
    await waitFor(() => expect(rowsIn('closed')).toContain('guest-device-3'));
  });

  it('shows the sentence of a 409 not_approved when the phone was revoked already, and refreshes the list', async () => {
    const { server, portal } = await open();
    await openSheet(3);
    portal.racing.add(3);

    await fireEvent.press(screen.getByRole('button', { name: 'Revoke' }));
    await screen.findByText('Revoke Test Phone 3?');
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('Only an approved device can be revoked.', HIDDEN_TOO)).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /admin/guest-id/devices').length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(rowsIn('closed')).toContain('guest-device-3'));
  });

  it('has no actions for a rejected or revoked phone', async () => {
    await open();
    await openSheet(4);

    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reject' })).toBeNull();
    expect(screen.getByTestId('guest-device-closed-note')).toBeTruthy();
  });
});

describe('without a connection', () => {
  it('keeps the saved list readable, says that devices cannot be changed, and greys every action', async () => {
    const { app, server } = await open();
    await rowOf(1);
    await app.setOnline(false);

    expect(await screen.findByTestId('guest-devices-offline')).toBeTruthy();
    expect(screen.getByText("Offline · devices can't be changed")).toBeTruthy();
    expect(screen.getByTestId('guest-device-1')).toBeTruthy();

    await openSheet(1);
    expect(screen.getByRole('button', { name: 'Approve' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Reject' }).props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    expect(server.requests('POST /admin/guest-id/devices/:id/approve')).toHaveLength(0);
  });
});

describe('the Admin list never carries a guest secret', () => {
  it('has no device header on any request of the screen', async () => {
    const { server } = await open();
    await openSheet(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('Approved Test Phone 1', HIDDEN_TOO);

    for (const entry of server.requests()) expect(entry.headers['x-guestid-device']).toBeUndefined();
  });
});
