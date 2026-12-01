/**
 * The password check of the sensitive writes (wave A plan 3.4): when the last full sign-in is older than 15 minutes the server
 * answers 403 `recent_auth_required`; the screen opens the password sheet ONCE and repeats the SAME call with `current_password`.
 * One route of each kind is proven: PUT (set the PIN), DELETE (remove a passkey, the password goes in the body) and POST (connect
 * Apple, add a passkey). Also: a wrong password, a lockout, closing the sheet, and that the password is not kept.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Passkeys from 'react-native-passkeys';

import { resetNetMonitor } from '@/lib/net';
import { stored } from '@/lib/storage';
import { FIXTURE_PASSWORD } from '@/testing';

import { openSecurity } from '../testing/open';
import { NEW_SECRET } from '../testing/portal';

const PUT_PIN = 'PUT /me/pin';
const APPLE = 'POST /me/social/apple';
const OPTIONS = 'POST /me/passkeys/options';
const STORE = 'POST /me/passkeys';

const signInAsync = AppleAuthentication.signInAsync as jest.Mock;
const create = Passkeys.create as jest.Mock;

beforeEach(() => {
  resetNetMonitor();
  signInAsync.mockReset();
  signInAsync.mockResolvedValue({ identityToken: 'test-identity-token' });
  create.mockReset();
  create.mockResolvedValue({
    id: 'Y3JlZGVudGlhbA',
    rawId: 'Y3JlZGVudGlhbA',
    type: 'public-key',
    response: { clientDataJSON: 'Y2xpZW50RGF0YQ', attestationObject: 'YXR0ZXN0YXRpb24' },
  });
  (Passkeys.isSupported as jest.Mock).mockReturnValue(true);
});

const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));

async function type(digits: string) {
  for (const digit of digits) await fireEvent.press(screen.getByTestId(`pin-key-${digit}`));
}

const hidden = { includeHiddenElements: true } as const;

/** Types into the password sheet and presses Confirm. */
async function confirmWith(password: string) {
  await fireEvent.changeText(await screen.findByTestId('security-password'), password);
  await press('security-password-confirm');
}

async function startPin(pin = '246810') {
  await press('security-pin-set');
  await screen.findByTestId('security-pin-sheet');
  await type(pin);
  await press('security-pin-primary');
  await screen.findByText('Enter it again to confirm');
  await type(pin);
  await press('security-pin-primary');
}

describe('a PUT: set the PIN', () => {
  it('asks once, then repeats the same call with the password, with a new key, and stores the secret', async () => {
    const { app, server, portal } = await openSecurity({ portal: { fresh: false } });

    await startPin();

    // The first call went out without a password and was refused.
    expect(await screen.findByText('Enter your password', hidden)).toBeTruthy();
    expect(server.requests(PUT_PIN).map((entry) => entry.status)).toEqual([403]);
    expect(portal.bodies.find((entry) => entry.route === PUT_PIN)?.body).toEqual({ pin: '246810', pin_confirmation: '246810' });

    await confirmWith(FIXTURE_PASSWORD);

    await waitFor(() => expect(server.requests(PUT_PIN)).toHaveLength(2));
    const [first, second] = server.requests(PUT_PIN);
    expect(second.status).toBe(200);
    // The SAME call: the same PIN twice, now with the password; and a new key (the first answer was a final 403).
    const retried = portal.bodies.filter((entry) => entry.route === PUT_PIN)[1].body;
    expect(retried).toEqual({ pin: '246810', pin_confirmation: '246810', current_password: FIXTURE_PASSWORD });
    expect(second.idempotencyKey).toBeTruthy();
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(second.bearer).toBe(app.token);

    expect(await screen.findByText('PIN saved')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('security-password')).toBeNull());
    await waitFor(() => expect(screen.queryByTestId('security-pin-sheet')).toBeNull());
    await waitFor(async () => expect(await stored.deviceSecret.get(app.me?.user.staff_id ?? '')).toBe(NEW_SECRET));
    // Asked once: a fresh sign-in now, so nothing else asked.
    expect(portal.fresh).toBe(true);
  });

  it('keeps what was typed in the PIN sheet and shows it again when the sheet is closed without confirming', async () => {
    const { server } = await openSecurity({ portal: { fresh: false } });

    await startPin();
    expect(await screen.findByTestId('security-password')).toBeTruthy();
    // Closing the sheet is not a failure and says nothing.
    await fireEvent.press(await screen.findByLabelText('Close', hidden));

    await waitFor(() => expect(screen.queryByTestId('security-password')).toBeNull());
    expect(screen.queryByText("We couldn't")).toBeNull();
    expect(server.requests(PUT_PIN)).toHaveLength(1);
    // The PIN sheet is back, on the confirmation step, with the six digits as they were: Save PIN is ready.
    expect(await screen.findByTestId('security-pin-sheet')).toBeTruthy();
    expect(screen.getByLabelText('PIN, 6 of 6 digits entered')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save PIN' })).toBeEnabled();
  });

  it("brings the PIN sheet back with the server's sentence when the PIN is refused after the password is right", async () => {
    const { server } = await openSecurity({ portal: { fresh: false } });

    await startPin('123456');
    await confirmWith(FIXTURE_PASSWORD);

    // The retry was refused (an easy PIN): the password sheet is gone and the sentence is under the dots.
    expect(await screen.findByText('That PIN is too easy to guess.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('security-password')).toBeNull());
    expect(server.requests(PUT_PIN).map((entry) => entry.status)).toEqual([403, 422]);
  });
});

describe('the password sheet', () => {
  it('shows the words of the mockup: a label, a hint, and Confirm, which stays grey until something is typed', async () => {
    await openSecurity({ portal: { fresh: false } });
    await startPin();

    expect(await screen.findByText('Enter your password', hidden)).toBeTruthy();
    expect(screen.getByText("For your security, confirm it's you before you change how you sign in.", hidden)).toBeTruthy();
    expect(screen.getByText('The one you use to sign in.', hidden)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm', ...hidden })).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('security-password'), 'x');
    expect(screen.getByRole('button', { name: 'Confirm', ...hidden })).toBeEnabled();
  });

  it("shows the server's sentence for a wrong password in the sheet, empties the field, and accepts the right one next", async () => {
    const { server, portal } = await openSecurity({ portal: { fresh: false } });
    await startPin();
    await screen.findByTestId('security-password');

    await confirmWith('not-the-password');

    expect(await screen.findByText('The password is not right.', hidden)).toBeTruthy();
    expect(screen.getByTestId('security-password').props.value).toBe('');
    expect(portal.wrongTries).toBe(1);
    expect(server.requests(PUT_PIN).map((entry) => entry.status)).toEqual([403, 422]);

    await confirmWith(FIXTURE_PASSWORD);

    expect(await screen.findByText('PIN saved')).toBeTruthy();
    expect(server.requests(PUT_PIN).map((entry) => entry.status)).toEqual([403, 422, 200]);
  });

  it('shows the wait after too many wrong passwords, and stays open', async () => {
    await openSecurity({ portal: { fresh: false, wrongTries: 5 } });
    await startPin();

    await confirmWith(FIXTURE_PASSWORD);

    expect(await screen.findByText('Too many tries. Try again in 15 minutes.', hidden)).toBeTruthy();
    expect(screen.getByTestId('security-password')).toBeTruthy();
  });

  it('does not keep the password: it is in the retry only, not in later calls, and the field starts empty the next time', async () => {
    const { server, portal } = await openSecurity({ portal: { fresh: false } });
    await startPin();
    await confirmWith(FIXTURE_PASSWORD);
    await screen.findByText('PIN saved');
    await waitFor(() => expect(screen.queryByTestId('security-password')).toBeNull());

    // Every call after the retry (the reads that follow) is free of it.
    await waitFor(() => expect(server.requests('GET /me/security').length).toBeGreaterThanOrEqual(2));
    const withPassword = server.requests().filter((entry) => JSON.stringify(entry.body ?? '').includes(FIXTURE_PASSWORD));
    expect(withPassword.map((entry) => `${entry.method} ${entry.path}`)).toEqual([PUT_PIN]);
    expect(JSON.stringify(withPassword[0].query)).not.toContain(FIXTURE_PASSWORD);

    // Another write that needs the password again: the field is empty, nothing was remembered.
    portal.fresh = false;
    await press('security-pin-remove');
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove PIN' }));
    expect(await screen.findByTestId('security-password')).toBeTruthy();
    expect(screen.getByTestId('security-password').props.value).toBe('');
  });
});

describe('a DELETE: remove a passkey (the password goes in the body)', () => {
  it('repeats the same DELETE with current_password in the body', async () => {
    const { server, portal } = await openSecurity({
      portal: { fresh: false, passkeys: [{ id: 3, label: 'Test iPhone', created_at: '2026-11-12T09:00:00+05:00', last_used_at: null }] },
    });
    await screen.findByTestId('security-passkey-3');

    await fireEvent.press(screen.getByRole('button', { name: 'Remove passkey Test iPhone' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove passkey' }));
    await confirmWith(FIXTURE_PASSWORD);

    expect(await screen.findByText('Passkey removed')).toBeTruthy();
    const calls = server.requests('DELETE /me/passkeys/:id');
    expect(calls.map((entry) => entry.status)).toEqual([403, 204]);
    expect(calls[0].path).toBe('/me/passkeys/3');
    expect(calls[1].path).toBe('/me/passkeys/3');
    expect(calls[1].idempotencyKey).not.toBe(calls[0].idempotencyKey);
    const bodies = portal.bodies.filter((entry) => entry.route === 'DELETE /me/passkeys/3').map((entry) => entry.body);
    expect(bodies).toEqual([{}, { current_password: FIXTURE_PASSWORD }]);
    await waitFor(() => expect(screen.queryByTestId('security-passkey-3')).toBeNull());
  });

  it('does the same for disconnecting an account and for removing the PIN', async () => {
    const { server, portal } = await openSecurity({
      portal: { fresh: false, pin: 'active', apple: { available: true, connected: true, email: null } },
    });

    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect Apple' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Disconnect' }));
    await confirmWith(FIXTURE_PASSWORD);
    expect(await screen.findByText('Apple disconnected')).toBeTruthy();
    expect(server.requests('DELETE /me/social/:provider').map((entry) => entry.status)).toEqual([403, 204]);

    portal.fresh = false;
    await press('security-pin-remove');
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove PIN' }));
    await confirmWith(FIXTURE_PASSWORD);
    expect(await screen.findByText('PIN removed')).toBeTruthy();
    expect(server.requests('DELETE /me/pin').map((entry) => entry.status)).toEqual([403, 204]);
  });
});

describe('a POST: connect Apple and add a passkey', () => {
  it("repeats the Apple call with the same token and nonce, and does not open Apple's sheet a second time", async () => {
    const { server, portal } = await openSecurity({ portal: { fresh: false } });

    await fireEvent.press(await screen.findByRole('button', { name: 'Connect Apple' }));
    await confirmWith(FIXTURE_PASSWORD);

    expect(await screen.findByText('Apple connected')).toBeTruthy();
    expect(signInAsync).toHaveBeenCalledTimes(1);
    const bodies = portal.bodies.filter((entry) => entry.route === APPLE).map((entry) => entry.body);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toHaveProperty('current_password');
    expect(bodies[1]).toEqual({ ...bodies[0], current_password: FIXTURE_PASSWORD });
    expect(server.requests(APPLE).map((entry) => entry.status)).toEqual([403, 200]);
  });

  it('asks before the phone is bothered when the challenge is refused, then goes on to the phone and the second call without asking again', async () => {
    const { server, portal } = await openSecurity({ portal: { fresh: false } });

    await press('security-passkey-add');
    await press('security-passkey-continue');
    await confirmWith(FIXTURE_PASSWORD);

    expect(await screen.findByText('Passkey added', hidden)).toBeTruthy();
    expect(server.requests(OPTIONS).map((entry) => entry.status)).toEqual([403, 200]);
    // The sign-in is fresh now: the second call of the flow carries no password and is not refused.
    expect(server.requests(STORE).map((entry) => entry.status)).toEqual([201]);
    expect(portal.bodies.find((entry) => entry.route === STORE)?.body).not.toHaveProperty('current_password');
    expect(create).toHaveBeenCalledTimes(1);
    // Asked once for the whole flow.
    await act(async () => {});
    expect(screen.queryByTestId('security-password')).toBeNull();
  });

  it('shows the passkey sheet again, on the introduction, when the password sheet is closed', async () => {
    const { server } = await openSecurity({ portal: { fresh: false } });

    await press('security-passkey-add');
    await press('security-passkey-continue');
    await screen.findByTestId('security-password');
    await fireEvent.press(await screen.findByLabelText('Close', hidden));

    expect(await screen.findByTestId('security-passkey-continue')).toBeTruthy();
    expect(screen.queryByTestId('security-passkey-message')).toBeNull();
    expect(create).not.toHaveBeenCalled();
    expect(server.requests(STORE)).toHaveLength(0);
  });

  it('asks nothing when the sign-in is still fresh', async () => {
    const { server } = await openSecurity({ portal: { fresh: true } });

    await fireEvent.press(await screen.findByRole('button', { name: 'Connect Apple' }));

    expect(await screen.findByText('Apple connected')).toBeTruthy();
    expect(screen.queryByTestId('security-password')).toBeNull();
    expect(server.requests(APPLE).map((entry) => entry.status)).toEqual([200]);
  });
});
