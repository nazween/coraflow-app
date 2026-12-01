/**
 * The PIN on the sign-in and security screen (PROF-08, PROF-09): set it, change it, refuse a PIN that does not match or that the
 * server refuses, remove it, and keep the phone's device secret in step with the server: stored when the server hands one out,
 * deleted when the PIN is removed.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import { stored } from '@/lib/storage';
import { apiError, ok } from '@/testing';

import { NEW_SECRET, SECRET } from '../testing/portal';
import { openSecurity } from '../testing/open';

const PUT_PIN = 'PUT /me/pin';
const DELETE_PIN = 'DELETE /me/pin';
const ME = 'GET /me';

beforeEach(() => {
  resetNetMonitor();
});

const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));

async function type(digits: string) {
  for (const digit of digits) await fireEvent.press(screen.getByTestId(`pin-key-${digit}`));
}

/** Opens the sheet and enters the same PIN twice, up to (not including) the last press. */
async function enterTwice(first: string, second: string = first) {
  await press('security-pin-set');
  await screen.findByTestId('security-pin-sheet');
  await type(first);
  await press('security-pin-primary');
  await screen.findByText('Enter it again to confirm');
  await type(second);
}

describe('set a PIN', () => {
  it('opens a sheet with the pad and the dots, shows the rule under the pad, and takes the PIN twice', async () => {
    const { server, portal } = await openSecurity();

    await press('security-pin-set');

    expect(await screen.findByTestId('security-pin-sheet')).toBeTruthy();
    expect(screen.getByText('Choose a PIN for this phone')).toBeTruthy();
    expect(screen.getByText('6 to 8 digits')).toBeTruthy();
    expect(screen.getByTestId('pin-dots')).toBeTruthy();
    expect(screen.getByTestId('pin-key-5')).toBeTruthy();
    // Nothing goes out before the second entry.
    await type('246810');
    expect(screen.getByLabelText('PIN, 6 of 6 digits entered')).toBeTruthy();
    await press('security-pin-primary');
    expect(await screen.findByText('Enter it again to confirm')).toBeTruthy();
    expect(server.requests(PUT_PIN)).toHaveLength(0);
    expect(portal.pin).toBe('none');
  });

  it('sends PUT /me/pin once with both entries and a key, stores the secret for this staff id, closes the sheet and reads again', async () => {
    const { app, server, portal } = await openSecurity();
    await screen.findByTestId('security-pin');
    const meReads = server.requests(ME).length;

    await enterTwice('246810');
    await press('security-pin-primary');

    await waitFor(() => expect(server.applied(PUT_PIN)).toHaveLength(1));
    const [sent] = server.requests(PUT_PIN);
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.bodies.find((entry) => entry.route === PUT_PIN)?.body).toEqual({ pin: '246810', pin_confirmation: '246810' });

    // The secret of this phone, under the person's own staff id.
    const staffId = app.me?.user.staff_id ?? '';
    await waitFor(async () => expect(await stored.deviceSecret.get(staffId)).toBe(NEW_SECRET));

    expect(await screen.findByText('PIN saved')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('security-pin-sheet')).toBeNull());
    // The screen and /me are read again: the row now says the PIN is on.
    expect(await screen.findByText(/On this phone · set 23 Nov/)).toBeTruthy();
    await waitFor(() => expect(server.requests(ME).length).toBeGreaterThan(meReads));
    expect(screen.getByText('Change PIN')).toBeTruthy();
  });

  it('sends the secret the phone already holds when the PIN is changed, and replaces it with the new one', async () => {
    const { app, portal } = await openSecurity({ portal: { pin: 'active', pinSetAt: '2026-10-01T09:00:00+05:00' } });
    const staffId = app.me?.user.staff_id ?? '';
    await stored.deviceSecret.set(staffId, SECRET);
    await screen.findByText('Change PIN');

    await enterTwice('135792');
    await press('security-pin-primary');

    await waitFor(() => expect(portal.bodies.find((entry) => entry.route === PUT_PIN)).toBeTruthy());
    expect(portal.bodies.find((entry) => entry.route === PUT_PIN)?.body).toEqual({
      pin: '135792',
      pin_confirmation: '135792',
      device_secret: SECRET,
    });
    await waitFor(async () => expect(await stored.deviceSecret.get(staffId)).toBe(NEW_SECRET));
  });

  it('drops the old secret when the new one cannot be stored, so the phone falls back to the password', async () => {
    const { app } = await openSecurity({ portal: { pin: 'active', pinSetAt: '2026-10-01T09:00:00+05:00' } });
    const staffId = app.me?.user.staff_id ?? '';
    await stored.deviceSecret.set(staffId, SECRET);
    await screen.findByText('Change PIN');
    const set = jest.spyOn(stored.deviceSecret, 'set').mockRejectedValueOnce(new Error('keychain unavailable'));

    try {
      await enterTwice('135792');
      await press('security-pin-primary');

      // The PIN is saved all the same; the secret the server no longer accepts is gone.
      expect(await screen.findByText('PIN saved')).toBeTruthy();
      await waitFor(async () => expect(await stored.deviceSecret.get(staffId)).toBeNull());
    } finally {
      set.mockRestore();
    }
  });

  it('treats an answer without a secret (a replay) as a success and stores nothing', async () => {
    const { app, server } = await openSecurity({
      customize: (fake) => fake.put('/me/pin', ok(null, { replayed: true, refetch: true }), { idempotency: 'nostore' }),
    });
    const staffId = app.me?.user.staff_id ?? '';

    await enterTwice('246810');
    await press('security-pin-primary');

    expect(await screen.findByText('PIN saved')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('security-pin-sheet')).toBeNull());
    expect(await stored.deviceSecret.get(staffId)).toBeNull();
    expect(server.applied(PUT_PIN)).toHaveLength(1);
  });

  it('keeps the Continue button grey until there are six digits, takes at most eight, and the delete key works', async () => {
    await openSecurity();
    await press('security-pin-set');
    await screen.findByTestId('security-pin-sheet');

    await type('12345');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
    await type('6');
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    await type('789');
    expect(screen.getByLabelText('PIN, 8 of 8 digits entered')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pin-key-delete'));
    expect(screen.getByLabelText('PIN, 7 of 7 digits entered')).toBeTruthy();
  });

  it('closes without sending anything, and the next opening starts empty', async () => {
    const { server } = await openSecurity();

    await press('security-pin-set');
    await screen.findByTestId('security-pin-sheet');
    await type('2468');
    await fireEvent.press(screen.getByLabelText('Close'));
    await waitFor(() => expect(screen.queryByTestId('security-pin-sheet')).toBeNull());
    expect(server.requests(PUT_PIN)).toHaveLength(0);

    await press('security-pin-set');
    expect(await screen.findByTestId('security-pin-sheet')).toBeTruthy();
    expect(screen.getByText('Choose a PIN for this phone')).toBeTruthy();
    expect(screen.getByLabelText('PIN, 0 of 6 digits entered')).toBeTruthy();
  });

  it('says the two PINs differ, sends nothing, and lets the person type the second one again', async () => {
    const { server } = await openSecurity();

    await enterTwice('246810', '246811');
    await press('security-pin-primary');

    expect(await screen.findByText('The two PINs do not match.')).toBeTruthy();
    expect(server.requests(PUT_PIN)).toHaveLength(0);

    // The second entry is empty again, the first is kept: typing it right now goes through.
    await waitFor(() => expect(screen.getByLabelText('PIN, 0 of 6 digits entered')).toBeTruthy());
    await type('246810');
    await press('security-pin-primary');
    await waitFor(() => expect(server.applied(PUT_PIN)).toHaveLength(1));
  });

  it('starts over from the first entry with "Start again"', async () => {
    const { server } = await openSecurity();

    await enterTwice('246810', '2');
    await press('security-pin-again');

    expect(await screen.findByText('Choose a PIN for this phone')).toBeTruthy();
    expect(screen.getByLabelText('PIN, 0 of 6 digits entered')).toBeTruthy();
    expect(server.requests(PUT_PIN)).toHaveLength(0);
  });

  it("shows the server's sentence for a PIN it refuses under the dots, then asks for the first entry again", async () => {
    const { app, server, portal } = await openSecurity();

    await enterTwice('123456');
    await press('security-pin-primary');

    expect(await screen.findByText('That PIN is too easy to guess.')).toBeTruthy();
    // The server answered 422 and kept nothing.
    expect(server.requests(PUT_PIN).map((entry) => entry.status)).toEqual([422]);
    expect(portal.pin).toBe('none');
    // The dots shake and empty, and the sheet is back at its first step so that a new PIN can be chosen.
    await waitFor(() => expect(screen.getByText('Choose a PIN for this phone')).toBeTruthy(), { timeout: 4000 });
    expect(screen.getByLabelText('PIN, 0 of 6 digits entered')).toBeTruthy();
    // Nothing was stored for a PIN that was refused.
    expect(await stored.deviceSecret.get(app.me?.user.staff_id ?? '')).toBeNull();
  });

  it('says "Needs a connection" and sends nothing when the phone is offline', async () => {
    const { app, server } = await openSecurity();
    await screen.findByTestId('security-pin');

    await enterTwice('246810');
    await app.setOnline(false);
    await press('security-pin-primary');

    // A toast is drawn above the open sheet; the sheet hides the screen under it from screen readers, not the toast.
    expect(await screen.findByText('Needs a connection', { includeHiddenElements: true })).toBeTruthy();
    expect(server.requests(PUT_PIN)).toHaveLength(0);
    // The sheet stays, with what was typed.
    expect(screen.getByTestId('security-pin-sheet')).toBeTruthy();
  });

  it('does not close while the call is out, and sends one call for two presses', async () => {
    let release: (() => void) | undefined;
    const { server } = await openSecurity({
      customize: (fake) =>
        fake.put(
          '/me/pin',
          () =>
            new Promise((resolve) => {
              release = () => resolve(ok({ pin: 'active', device_secret: NEW_SECRET }));
            }),
          { idempotency: 'nostore' },
        ),
    });

    await enterTwice('246810');
    await press('security-pin-primary');
    await press('security-pin-primary');
    await waitFor(() => expect(server.requests(PUT_PIN)).toHaveLength(1));

    await act(async () => release?.());
    await waitFor(() => expect(screen.queryByTestId('security-pin-sheet')).toBeNull());
    expect(server.requests(PUT_PIN)).toHaveLength(1);
  });
});

describe('remove the PIN', () => {
  it('asks first, then sends DELETE /me/pin, deletes the secret of this phone and says so', async () => {
    const { app, server, portal } = await openSecurity({ portal: { pin: 'active', pinSetAt: '2026-10-01T09:00:00+05:00' } });
    const staffId = app.me?.user.staff_id ?? '';
    await stored.deviceSecret.set(staffId, SECRET);

    await press('security-pin-remove');

    expect(await screen.findByText('Remove your PIN?')).toBeTruthy();
    expect(server.requests(DELETE_PIN)).toHaveLength(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove PIN' }));

    await waitFor(() => expect(server.applied(DELETE_PIN)).toHaveLength(1));
    const [sent] = server.requests(DELETE_PIN);
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.pin).toBe('none');
    await waitFor(async () => expect(await stored.deviceSecret.get(staffId)).toBeNull());
    expect(await screen.findByText('PIN removed')).toBeTruthy();
    expect(await screen.findByText('Sign in faster on this phone')).toBeTruthy();
  });

  it('keeps the PIN and the secret when the person says no', async () => {
    const { app, server } = await openSecurity({ portal: { pin: 'active', pinSetAt: '2026-10-01T09:00:00+05:00' } });
    const staffId = app.me?.user.staff_id ?? '';
    await stored.deviceSecret.set(staffId, SECRET);

    await press('security-pin-remove');
    await screen.findByText('Remove your PIN?');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Remove your PIN?')).toBeNull());
    expect(server.requests(DELETE_PIN)).toHaveLength(0);
    expect(await stored.deviceSecret.get(staffId)).toBe(SECRET);
  });

  it('keeps the secret, and says why, when the server does not remove the PIN', async () => {
    const { app } = await openSecurity({
      portal: { pin: 'active' },
      customize: (fake) => fake.delete('/me/pin', apiError('server_error', 'Something went wrong on our side.', 500), { idempotency: 'required' }),
    });
    const staffId = app.me?.user.staff_id ?? '';
    await stored.deviceSecret.set(staffId, SECRET);

    await press('security-pin-remove');
    await screen.findByText('Remove your PIN?');
    await fireEvent.press(screen.getByRole('button', { name: 'Remove PIN' }));

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(await stored.deviceSecret.get(staffId)).toBe(SECRET);
  });
});
