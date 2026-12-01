/**
 * The passkeys on the sign-in and security screen (PROF-10, PROF-11): the list, adding one through the phone's own passkey step
 * (the native module is mocked), the silent cancel, the server's sentence for a duplicate, and removing one.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as Passkeys from 'react-native-passkeys';

import { resetNetMonitor } from '@/lib/net';
import { apiError } from '@/testing';

import { openSecurity } from '../testing/open';

const OPTIONS = 'POST /me/passkeys/options';
const STORE = 'POST /me/passkeys';
const DESTROY = 'DELETE /me/passkeys/:id';

const create = Passkeys.create as jest.Mock;

const CREDENTIAL = {
  id: 'Y3JlZGVudGlhbA',
  rawId: 'Y3JlZGVudGlhbA',
  type: 'public-key',
  response: { clientDataJSON: 'Y2xpZW50RGF0YQ', attestationObject: 'YXR0ZXN0YXRpb24', transports: ['internal'] },
  authenticatorAttachment: 'platform',
  clientExtensionResults: {},
};

const EXISTING = [
  { id: 3, label: 'Test iPhone', created_at: '2026-11-12T09:00:00+05:00', last_used_at: '2026-12-03T08:00:00+05:00' },
  { id: 4, label: 'Test Tablet', created_at: '2026-11-13T09:00:00+05:00', last_used_at: null },
];

beforeEach(() => {
  resetNetMonitor();
  (Passkeys.isSupported as jest.Mock).mockReturnValue(true);
  create.mockReset();
  create.mockResolvedValue(CREDENTIAL);
});

const press = async (testID: string) => fireEvent.press(await screen.findByTestId(testID));

describe('the list', () => {
  it('shows each passkey with its label, the day it was added and the day it was last used, or "Never used"', async () => {
    await openSecurity({ portal: { passkeys: EXISTING } });

    const first = await screen.findByTestId('security-passkey-3');
    expect(within(first).getByText('Test iPhone')).toBeTruthy();
    expect(within(first).getByText('Added 12 Nov · Last used 3 Dec')).toBeTruthy();
    const second = screen.getByTestId('security-passkey-4');
    expect(within(second).getByText('Added 13 Nov · Never used')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove passkey Test iPhone' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove passkey Test Tablet' })).toBeTruthy();
  });

  it('offers the first passkey in a card, as the mockup does, when there is none', async () => {
    await openSecurity();

    expect(await screen.findByText('Sign in faster with a passkey')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a passkey' })).toBeTruthy();
  });
});

describe('add a passkey', () => {
  it('asks the server for a challenge, hands its options to the phone, sends the answer back unchanged and shows the new passkey', async () => {
    const { app, server, portal } = await openSecurity();

    await press('security-passkey-add');
    expect(await screen.findByTestId('security-passkey-sheet')).toBeTruthy();
    // Nothing goes out before the person says Continue.
    expect(server.requests(OPTIONS)).toHaveLength(0);

    await press('security-passkey-continue');

    await waitFor(() => expect(server.applied(STORE)).toHaveLength(1));
    expect(create).toHaveBeenCalledTimes(1);
    // The options are the unwrapped `publicKey`, with the relying party the server named.
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ challenge: 'Y2hhbGxlbmdl', rp: { id: 'portal.example.test', name: 'Test portal' } }),
    );
    const [asked] = server.requests(OPTIONS);
    expect(asked.bearer).toBe(app.token);
    expect(asked.idempotencyKey).toBeTruthy();
    // The phone's answer goes back as it is, with the challenge id of the options.
    const sent = portal.bodies.find((entry) => entry.route === STORE)?.body;
    expect(sent).toEqual({ challenge_id: 'c'.repeat(32), response: CREDENTIAL });

    expect(await screen.findByText('Passkey added')).toBeTruthy();
    await press('security-passkey-done');
    await waitFor(() => expect(screen.queryByTestId('security-passkey-sheet')).toBeNull());
    // The list is read again and shows the new one.
    expect(await screen.findByTestId('security-passkey-10')).toBeTruthy();
    expect(screen.getByText('iPhone')).toBeTruthy();
  });

  it("is silent when the person closes the phone's own sheet, and goes back to the introduction", async () => {
    create.mockRejectedValue(Object.assign(new Error('User cancelled the passkey interaction'), { code: 'ERR_CANCELED' }));
    const { server } = await openSecurity();

    await press('security-passkey-add');
    await press('security-passkey-continue');

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('security-passkey-continue')).toBeTruthy();
    expect(screen.queryByTestId('security-passkey-message')).toBeNull();
    expect(server.requests(STORE)).toHaveLength(0);
    // Nothing is shown, and the person can try again.
    await press('security-passkey-continue');
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
  });

  it('treats a library answer of null (backed out without an error) as a cancel', async () => {
    create.mockResolvedValue(null);
    const { server } = await openSecurity();

    await press('security-passkey-add');
    await press('security-passkey-continue');

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('security-passkey-continue')).toBeTruthy();
    expect(server.requests(STORE)).toHaveLength(0);
  });

  it("shows the server's sentence for a passkey this device already has", async () => {
    const { server } = await openSecurity({ portal: { passkeyDuplicate: true, passkeys: EXISTING } });
    await screen.findByTestId('security-passkey-3');

    await press('security-passkey-add');
    await press('security-passkey-continue');

    expect(await screen.findByText('This device already has a passkey for your account.')).toBeTruthy();
    expect(server.requests(STORE)).toHaveLength(1);
    // Still on the introduction, and the list has not changed.
    expect(screen.getByTestId('security-passkey-continue')).toBeTruthy();
    expect(screen.queryByTestId('security-passkey-10')).toBeNull();
  });

  it("says the passkey wasn't added when the phone fails, and when its answer cannot be used", async () => {
    create.mockRejectedValueOnce(new Error('Something broke'));
    const { server } = await openSecurity();

    await press('security-passkey-add');
    await press('security-passkey-continue');
    expect(await screen.findByText("The passkey wasn't added. You can try again.")).toBeTruthy();

    // A second try: the phone answers, but without the attestation the server needs. It is not sent.
    create.mockResolvedValueOnce({ ...CREDENTIAL, response: { clientDataJSON: 'x' } });
    await press('security-passkey-continue');
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("The passkey wasn't added. You can try again.")).toBeTruthy();
    expect(server.requests(STORE)).toHaveLength(0);
  });

  it('says so when the phone cannot do it right now', async () => {
    create.mockRejectedValue(Object.assign(new Error('NotSupported'), { code: 'NotSupported' }));
    await openSecurity();

    await press('security-passkey-add');
    await press('security-passkey-continue');

    expect(await screen.findByText("This phone can't create a passkey right now.")).toBeTruthy();
  });

  it("shows the server's sentence when it refuses the challenge, and does not open the phone's sheet", async () => {
    const { server } = await openSecurity({
      customize: (fake) =>
        fake.post('/me/passkeys/options', apiError('not_found', 'Passkeys are not available.', 404, { reason: 'passkey_unavailable' }), {
          idempotency: 'required',
        }),
    });

    await press('security-passkey-add');
    await press('security-passkey-continue');

    expect(await screen.findByText('Passkeys are not available.')).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
    expect(server.requests(STORE)).toHaveLength(0);
  });

  it('needs a connection', async () => {
    const { app, server } = await openSecurity();
    await screen.findByTestId('security-pin');
    await press('security-passkey-add');
    await screen.findByTestId('security-passkey-sheet');

    await app.setOnline(false);
    await press('security-passkey-continue');

    expect(await screen.findByText('Needs a connection', { includeHiddenElements: true })).toBeTruthy();
    expect(server.requests(OPTIONS)).toHaveLength(0);
    expect(create).not.toHaveBeenCalled();
  });

  it('closes with "Not now" and sends nothing', async () => {
    const { server } = await openSecurity();

    await press('security-passkey-add');
    await press('security-passkey-not-now');

    await waitFor(() => expect(screen.queryByTestId('security-passkey-sheet')).toBeNull());
    expect(server.requests(OPTIONS)).toHaveLength(0);
  });
});

describe('remove a passkey', () => {
  it('asks first, then sends DELETE /me/passkeys/{id} once, and the row goes', async () => {
    const { app, server } = await openSecurity({ portal: { passkeys: EXISTING } });
    await screen.findByTestId('security-passkey-3');

    await fireEvent.press(screen.getByRole('button', { name: 'Remove passkey Test iPhone' }));

    expect(await screen.findByText('Remove Test iPhone?')).toBeTruthy();
    expect(server.requests(DESTROY)).toHaveLength(0);
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove passkey' }));

    await waitFor(() => expect(server.applied(DESTROY)).toHaveLength(1));
    const [sent] = server.requests(DESTROY);
    expect(sent.path).toBe('/me/passkeys/3');
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(await screen.findByText('Passkey removed')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('security-passkey-3')).toBeNull());
    expect(screen.getByTestId('security-passkey-4')).toBeTruthy();
  });

  it('sends nothing when the person says no', async () => {
    const { server } = await openSecurity({ portal: { passkeys: EXISTING } });
    await screen.findByTestId('security-passkey-3');

    await fireEvent.press(screen.getByRole('button', { name: 'Remove passkey Test iPhone' }));
    await screen.findByText('Remove Test iPhone?');
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByText('Remove Test iPhone?')).toBeNull());
    expect(server.requests(DESTROY)).toHaveLength(0);
    expect(screen.getByTestId('security-passkey-3')).toBeTruthy();
  });

  it('says so and reads the list again when the server no longer has it', async () => {
    const { server, portal } = await openSecurity({ portal: { passkeys: EXISTING } });
    await screen.findByTestId('security-passkey-3');
    // It was removed on the website meanwhile.
    portal.passkeys.splice(0, 1);
    const reads = server.requests('GET /me/security').length;

    await fireEvent.press(screen.getByRole('button', { name: 'Remove passkey Test iPhone' }));
    await screen.findByText('Remove Test iPhone?');
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove passkey' }));

    expect(await screen.findByText("We can't find that. It may have been removed.")).toBeTruthy();
    await waitFor(() => expect(server.requests('GET /me/security').length).toBeGreaterThan(reads));
    await waitFor(() => expect(screen.queryByTestId('security-passkey-3')).toBeNull());
  });
});
