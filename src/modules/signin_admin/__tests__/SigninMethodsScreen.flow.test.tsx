/**
 * The Sign-in methods screen through the harness: a fake portal that keeps one person's sign-in methods and answers as
 * the real one does (wave D section 5.9, D-BE-12), the real screen, the real confirmations and toasts. One group per
 * behaviour of the plan: the three cards, each action with its confirmation, the controls that cannot apply, the 409
 * refusals, a lost answer, and the states of a detail screen.
 */
import { usePreventScreenCapture } from 'expo-screen-capture';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { resetNetMonitor } from '@/lib/net';
import {
  apiError,
  conflict,
  createFakeServer,
  forbidden,
  notFound,
  ok,
  renderWithApp,
  type FakeServer,
} from '@/testing';

import { SigninMethodsScreen } from '../screens/SigninMethodsScreen';

const ACCESS = ['signin_admin.access'];
const BASE = '/admin/signin-methods';
const PERSON = 12;

interface Passkey {
  id: number;
  label: string;
  added_at: string;
  last_used_at: string | null;
}

interface Person {
  pin: { status: 'off' | 'on' | 'locked' | 'reset'; set_at: string | null; devices: number };
  canPin: boolean;
  canPasskey: boolean;
  passkeys: Passkey[];
  google: { connected: boolean; email: string | null };
  apple: { connected: boolean; email: string | null };
}

function seed(): Person {
  return {
    pin: { status: 'on', set_at: '2026-11-20T15:00:00+05:00', devices: 2 },
    canPin: true,
    canPasskey: true,
    passkeys: [
      { id: 21, label: 'Test work phone', added_at: '2026-10-01T13:00:00+05:00', last_used_at: '2026-11-12T09:30:00+05:00' },
      { id: 22, label: 'Test tablet', added_at: '2026-10-05T08:00:00+05:00', last_used_at: null },
    ],
    google: { connected: true, email: 'test.person@example.test' },
    apple: { connected: false, email: null },
  };
}

/** A portal that keeps `person` in memory. Change `person` between taps to play another admin working at the same time. */
function portal(overrides: Partial<Person> = {}): { server: FakeServer; person: Person } {
  const server = createFakeServer();
  const person: Person = { ...seed(), ...overrides };

  const state = () => ({
    pin: { ...person.pin },
    can_use_pin: person.canPin,
    can_use_passkey: person.canPasskey,
    passkeys: person.passkeys.map((passkey) => ({ ...passkey })),
    google: { ...person.google },
    apple: { ...person.apple },
  });
  const known = (id: string) => Number(id) === PERSON;
  const refusePin = () =>
    !person.canPin
      ? conflict('cannot_use_pin', 'This account cannot use a PIN.')
      : person.pin.status === 'off'
        ? conflict('no_pin', 'This person has no PIN.')
        : null;
  const refusePasskey = () => (person.canPasskey ? null : conflict('cannot_use_passkey', 'This account cannot use a passkey.'));

  server.get(`${BASE}/:id`, (req) => (known(req.params.id) ? ok(state()) : notFound()));
  server.post(
    `${BASE}/:id/pin/reset`,
    (req) => {
      if (!known(req.params.id)) return notFound();
      const refusal = refusePin();
      if (refusal) return refusal;
      person.pin = { status: 'reset', set_at: null, devices: 0 };
      return ok(state());
    },
    { idempotency: 'required' },
  );
  server.delete(
    `${BASE}/:id/pin`,
    (req) => {
      if (!known(req.params.id)) return notFound();
      const refusal = refusePin();
      if (refusal) return refusal;
      person.pin = { status: 'off', set_at: null, devices: 0 };
      return ok(state());
    },
    { idempotency: 'required' },
  );
  server.delete(
    `${BASE}/:id/passkeys`,
    (req) => {
      if (!known(req.params.id)) return notFound();
      const refusal = refusePasskey();
      if (refusal) return refusal;
      person.passkeys = [];
      return ok(state());
    },
    { idempotency: 'required' },
  );
  server.delete(
    `${BASE}/:id/passkeys/:passkeyId`,
    (req) => {
      if (!known(req.params.id)) return notFound();
      const refusal = refusePasskey();
      if (refusal) return refusal;
      const index = person.passkeys.findIndex((passkey) => passkey.id === Number(req.params.passkeyId));
      if (index < 0) return notFound("We couldn't find that passkey.");
      person.passkeys.splice(index, 1);
      return ok(state());
    },
    { idempotency: 'required' },
  );
  server.delete(
    `${BASE}/:id/social/:provider`,
    (req) => {
      if (!known(req.params.id)) return notFound();
      if (req.params.provider !== 'google' && req.params.provider !== 'apple') return notFound('Not found.');
      const name = req.params.provider === 'google' ? 'Google' : 'Apple';
      if (!person[req.params.provider].connected) {
        return conflict('not_connected', `This person has not connected ${name}.`);
      }
      person[req.params.provider] = { connected: false, email: null };
      return ok(state());
    },
    { idempotency: 'required' },
  );
  return { server, person };
}

async function open(server: FakeServer, options: { caps?: string[]; offline?: boolean; id?: string } = {}) {
  return renderWithApp(<SigninMethodsScreen id={options.id ?? String(PERSON)} />, {
    session: 'sysadmin',
    caps: options.caps ?? ACCESS,
    server,
    offline: options.offline,
  });
}

/** The pill of a card says its state in a word. */
const pillText = (testID: string) => within(screen.getByTestId(testID)).getByText;

/** Presses a card's button and then the confirm button of the sheet that asks. */
async function pressAndConfirm(buttonTestID: string) {
  await fireEvent.press(await screen.findByTestId(buttonTestID));
  await fireEvent.press(await screen.findByTestId('action-sheet-action-0'));
}

/** Every string the screen holds: its text, and the labels and ids screen readers and tests use. */
function textOnScreen(): string {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node === 'string') out.push(node);
    else if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      const { props, children } = node as { props?: Record<string, unknown>; children?: unknown };
      for (const value of Object.values(props ?? {})) if (typeof value === 'string') out.push(value);
      walk(children);
    }
  };
  walk(screen.toJSON());
  return out.join(' | ');
}

const isDisabled = (testID: string) => Boolean(screen.getByTestId(testID).props.accessibilityState?.disabled);

beforeEach(() => resetNetMonitor());

describe('the three cards', () => {
  it('shows the PIN, the passkeys, and Google and Apple from the server, with the person\'s own token', async () => {
    const { server } = portal();
    const app = await open(server);

    // PIN: status Pill, set date, trusted phones.
    expect(await screen.findByTestId('signin-pin-card')).toBeTruthy();
    expect(within(screen.getByTestId('signin-pin-pill')).getByText('On')).toBeTruthy();
    expect(screen.getByText('Set 20 Nov 2026')).toBeTruthy();
    expect(screen.getByText('2 trusted phones')).toBeTruthy();

    // Passkeys: label, added, last used.
    expect(within(screen.getByTestId('signin-passkeys-pill')).getByText('Added')).toBeTruthy();
    expect(screen.getByText('2 passkeys')).toBeTruthy();
    const work = screen.getByTestId('signin-passkey-21');
    expect(within(work).getByText('Test work phone')).toBeTruthy();
    expect(within(work).getByText('Added 1 Oct 2026 · Last used 12 Nov 2026')).toBeTruthy();
    expect(within(screen.getByTestId('signin-passkey-22')).getByText('Added 5 Oct 2026 · Never used')).toBeTruthy();

    // Google and Apple: the connected address, and the word for each.
    expect(within(screen.getByTestId('signin-google')).getByText('test.person@example.test')).toBeTruthy();
    expect(within(screen.getByTestId('signin-google-pill')).getByText('Connected')).toBeTruthy();
    expect(within(screen.getByTestId('signin-apple')).getByText('Nothing to disconnect')).toBeTruthy();
    expect(within(screen.getByTestId('signin-apple-pill')).getByText('Not connected')).toBeTruthy();

    const reads = server.requests(`GET ${BASE}/:id`);
    expect(reads).toHaveLength(1);
    expect(reads[0].path).toBe(`${BASE}/12`);
    expect(reads[0].bearer).toBe(app.token);
  });

  it('blocks screenshots', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    expect(usePreventScreenCapture).toHaveBeenCalled();
    // Its own key, never the library's shared 'default' that another screen could release.
    const keys = jest.mocked(usePreventScreenCapture).mock.calls.map((call) => call[0]);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).toEqual(expect.stringMatching(/^signin_admin:.+/));
    }
  });

  it.each([
    ['off', 'Off'],
    ['on', 'On'],
    ['locked', 'Locked'],
    ['reset', 'Reset'],
  ] as const)('says "%s" as the word %s on the PIN pill', async (status, word) => {
    const { server } = portal({ pin: { status, set_at: status === 'on' || status === 'locked' ? '2026-11-20T15:00:00+05:00' : null, devices: 1 } });
    await open(server);

    expect(await screen.findByTestId('signin-pin-pill')).toBeTruthy();
    expect(pillText('signin-pin-pill')(word)).toBeTruthy();
  });

  it('says what a reset PIN means and shows no set date for it', async () => {
    const { server } = portal({ pin: { status: 'reset', set_at: null, devices: 0 } });
    await open(server);

    expect(await screen.findByText('Reset. They choose a new PIN at their next password sign-in')).toBeTruthy();
    expect(screen.getByText('0 trusted phones')).toBeTruthy();
  });

  it('says "1 trusted phone" for one phone', async () => {
    const { server } = portal({ pin: { status: 'on', set_at: '2026-11-20T15:00:00+05:00', devices: 1 } });
    await open(server);

    expect(await screen.findByText('1 trusted phone')).toBeTruthy();
  });

  it('shows no PIN, hash, credential or provider id anywhere, even if the server sent one', async () => {
    const { server, person } = portal();
    server.get(`${BASE}/:id`, () =>
      ok({
        pin: { status: 'on', set_at: '2026-11-20T15:00:00+05:00', devices: 2, hash: 'HASH-MARKER', pin: '1234-MARKER' },
        can_use_pin: true,
        can_use_passkey: true,
        passkeys: person.passkeys.map((passkey) => ({ ...passkey, credential_id: 'CRED-MARKER', public_key: 'KEY-MARKER' })),
        google: { ...person.google, provider_id: 'PROVIDER-MARKER' },
        apple: { ...person.apple, provider_id: 'PROVIDER-MARKER' },
      }),
    );
    await open(server);
    await screen.findByTestId('signin-pin-card');

    expect(textOnScreen()).not.toMatch(/MARKER/);
  });
});

describe('the actions', () => {
  it('resets the PIN after a confirmation that says what the person does next, and shows the answer', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    await fireEvent.press(screen.getByTestId('signin-pin-reset'));
    expect(await screen.findByText('Reset this PIN?')).toBeTruthy();
    expect(screen.getByText('They will choose a new PIN at their next password sign-in.')).toBeTruthy();
    expect(server.requests(`POST ${BASE}/:id/pin/reset`)).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('PIN reset')).toBeTruthy();
    await waitFor(() => expect(pillText('signin-pin-pill')('Reset')).toBeTruthy());
    expect(screen.getByText('0 trusted phones')).toBeTruthy();

    const [sent] = server.requests(`POST ${BASE}/:id/pin/reset`);
    expect(sent.path).toBe(`${BASE}/12/pin/reset`);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(server.applied(`POST ${BASE}/:id/pin/reset`)).toHaveLength(1);
    // The answer is the new state: nothing is read again.
    expect(server.requests(`GET ${BASE}/:id`)).toHaveLength(1);
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    await fireEvent.press(screen.getByTestId('signin-pin-reset'));
    await screen.findByText('Reset this PIN?');
    await fireEvent.press(screen.getByTestId('action-sheet-cancel'));

    await waitFor(() => expect(screen.queryByText('Reset this PIN?')).toBeNull());
    expect(server.requests(`POST ${BASE}/:id/pin/reset`)).toHaveLength(0);
    expect(pillText('signin-pin-pill')('On')).toBeTruthy();
  });

  it('removes the PIN, and the PIN controls give way to the reason', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    await fireEvent.press(screen.getByTestId('signin-pin-remove'));
    expect(await screen.findByText('Remove this PIN?')).toBeTruthy();
    expect(screen.getByText('They will sign in with their password until they set a PIN again.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('PIN removed')).toBeTruthy();
    await waitFor(() => expect(pillText('signin-pin-pill')('Off')).toBeTruthy());
    expect(screen.queryByTestId('signin-pin-reset')).toBeNull();
    expect(screen.queryByTestId('signin-pin-remove')).toBeNull();
    expect(screen.getByTestId('signin-pin-reason')).toBeTruthy();

    const [sent] = server.requests(`DELETE ${BASE}/:id/pin`);
    expect(sent.path).toBe(`${BASE}/12/pin`);
    expect(sent.idempotencyKey).toBeTruthy();
  });

  it('removes one passkey by its own number and leaves the other', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-passkey-21');

    await fireEvent.press(screen.getByTestId('signin-passkey-remove-21'));
    expect(await screen.findByText('Remove Test work phone?')).toBeTruthy();
    expect(screen.getByText('They can add a passkey again from their profile.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('Passkey removed')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('signin-passkey-21')).toBeNull());
    expect(screen.getByTestId('signin-passkey-22')).toBeTruthy();
    expect(screen.getByText('1 passkey')).toBeTruthy();
    expect(server.requests(`DELETE ${BASE}/:id/passkeys/:passkeyId`)[0].path).toBe(`${BASE}/12/passkeys/21`);
  });

  it('shows an unnamed passkey as "Passkey" and asks "Remove this passkey?"', async () => {
    const { server } = portal({
      passkeys: [{ id: 23, label: '  ', added_at: '2026-10-01T13:00:00+05:00', last_used_at: null }],
    });
    await open(server);
    await screen.findByTestId('signin-passkey-23');

    expect(within(screen.getByTestId('signin-passkey-23')).getByText('Passkey')).toBeTruthy();
    expect(screen.getByLabelText('Remove passkey Passkey')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('signin-passkey-remove-23'));
    expect(await screen.findByText('Remove this passkey?')).toBeTruthy();
  });

  it('removes all passkeys after asking, and the card says there are none', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-passkeys-card');

    await fireEvent.press(screen.getByTestId('signin-passkeys-remove-all'));
    expect(await screen.findByText('Remove all passkeys?')).toBeTruthy();
    expect(screen.getByText('They will be asked to add a passkey again.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('All passkeys removed')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('No passkeys')).toBeTruthy());
    expect(pillText('signin-passkeys-pill')('None')).toBeTruthy();
    expect(screen.queryByTestId('signin-passkeys-remove-all')).toBeNull();
    expect(server.requests(`DELETE ${BASE}/:id/passkeys`)[0].path).toBe(`${BASE}/12/passkeys`);
  });

  it('disconnects Google and leaves Apple alone', async () => {
    const { server } = portal({ apple: { connected: true, email: 'test.person@apple.example.test' } });
    await open(server);
    await screen.findByTestId('signin-social-card');

    await fireEvent.press(screen.getByTestId('signin-google-disconnect'));
    expect(await screen.findByText('Disconnect Google?')).toBeTruthy();
    expect(screen.getByText('They can connect again from their profile.')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('action-sheet-action-0'));

    expect(await screen.findByText('Google disconnected')).toBeTruthy();
    await waitFor(() => expect(pillText('signin-google-pill')('Not connected')).toBeTruthy());
    expect(screen.queryByTestId('signin-google-disconnect')).toBeNull();
    expect(screen.getByTestId('signin-apple-disconnect')).toBeTruthy();
    expect(within(screen.getByTestId('signin-apple')).getByText('test.person@apple.example.test')).toBeTruthy();
    expect(server.requests(`DELETE ${BASE}/:id/social/:provider`)[0].path).toBe(`${BASE}/12/social/google`);
  });

  it('disconnects Apple', async () => {
    const { server } = portal({ apple: { connected: true, email: null } });
    await open(server);
    await screen.findByTestId('signin-social-card');
    expect(within(screen.getByTestId('signin-apple')).getByText('No address shared')).toBeTruthy();

    await pressAndConfirm('signin-apple-disconnect');

    expect(await screen.findByText('Apple disconnected')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('signin-apple-disconnect')).toBeNull());
    expect(server.requests(`DELETE ${BASE}/:id/social/:provider`)[0].path).toBe(`${BASE}/12/social/apple`);
  });

  it('keeps every control waiting while one action runs, and sends one request', async () => {
    const { server } = portal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.post(
      `${BASE}/:id/pin/reset`,
      async () => {
        await held;
        return ok({
          pin: { status: 'reset', set_at: null, devices: 0 },
          can_use_pin: true,
          can_use_passkey: true,
          passkeys: [],
          google: { connected: false, email: null },
          apple: { connected: false, email: null },
        });
      },
      { idempotency: 'required' },
    );
    await open(server);
    await screen.findByTestId('signin-pin-card');

    await pressAndConfirm('signin-pin-reset');

    await waitFor(() => expect(isDisabled('signin-pin-remove')).toBe(true));
    expect(isDisabled('signin-passkeys-remove-all')).toBe(true);
    expect(isDisabled('signin-google-disconnect')).toBe(true);
    expect(isDisabled('signin-passkey-remove-21')).toBe(true);
    // The button that is working is busy, not grey.
    expect(screen.getByTestId('signin-pin-reset').props.accessibilityState).toMatchObject({ busy: true });
    await fireEvent.press(screen.getByTestId('signin-pin-remove'));
    expect(screen.queryByText('Remove this PIN?')).toBeNull();

    await act(async () => {
      release();
    });
    expect(await screen.findByText('PIN reset')).toBeTruthy();
    await waitFor(() => expect(isDisabled('signin-pin-remove')).toBe(false));
    expect(server.requests(`POST ${BASE}/:id/pin/reset`)).toHaveLength(1);
  });

  it('reads the state again when the answer is only "replayed" (the state holds a pin key, so a replay has no data)', async () => {
    const { server, person } = portal();
    server.delete(
      `${BASE}/:id/pin`,
      () => {
        person.pin = { status: 'off', set_at: null, devices: 0 };
        return ok(null, { replayed: true, refetch: true });
      },
      { idempotency: 'required' },
    );
    await open(server);
    await screen.findByTestId('signin-pin-card');

    await pressAndConfirm('signin-pin-remove');

    expect(await screen.findByText('PIN removed')).toBeTruthy();
    await waitFor(() => expect(pillText('signin-pin-pill')('Off')).toBeTruthy());
    expect(server.requests(`GET ${BASE}/:id`).length).toBeGreaterThanOrEqual(2);
  });
});

describe('controls that cannot apply', () => {
  it('hides the PIN controls for a shared account, with the reason, and keeps the passkey controls for sysadmin', async () => {
    const { server } = portal({ canPin: false, pin: { status: 'off', set_at: null, devices: 0 } });
    await open(server);

    expect(await screen.findByText('This shared account cannot use a PIN')).toBeTruthy();
    expect(screen.queryByTestId('signin-pin-reset')).toBeNull();
    expect(screen.queryByTestId('signin-pin-remove')).toBeNull();
    expect(screen.queryByTestId('signin-pin-devices')).toBeNull();
    // The sysadmin account may hold a passkey.
    expect(screen.getByTestId('signin-passkeys-remove-all')).toBeTruthy();
  });

  it('hides the passkey controls for the security account, with the reason, and shows no PIN controls either', async () => {
    const { server } = portal({
      canPin: false,
      canPasskey: false,
      passkeys: [],
      pin: { status: 'off', set_at: null, devices: 0 },
      google: { connected: false, email: null },
    });
    await open(server);

    expect(await screen.findByText('This shared account cannot use a passkey')).toBeTruthy();
    expect(screen.getByText('This shared account cannot use a PIN')).toBeTruthy();
    expect(screen.queryByTestId('signin-passkeys-remove-all')).toBeNull();
    expect(screen.queryByTestId('signin-pin-reset')).toBeNull();
    expect(screen.queryByTestId('signin-google-disconnect')).toBeNull();
  });

  it('shows no Remove on a passkey row when the account cannot use a passkey', async () => {
    const { server } = portal({ canPasskey: false });
    await open(server);

    expect(await screen.findByTestId('signin-passkey-21')).toBeTruthy();
    expect(screen.queryByTestId('signin-passkey-remove-21')).toBeNull();
    expect(screen.queryByTestId('signin-passkeys-remove-all')).toBeNull();
    expect(screen.getByText('This shared account cannot use a passkey')).toBeTruthy();
  });

  it('hides the PIN controls while the PIN is off, with a one-line reason', async () => {
    const { server } = portal({ pin: { status: 'off', set_at: null, devices: 0 } });
    await open(server);

    expect(await screen.findByText('This person has no PIN to reset or remove')).toBeTruthy();
    expect(screen.queryByTestId('signin-pin-reset')).toBeNull();
    expect(screen.queryByTestId('signin-pin-remove')).toBeNull();
    expect(pillText('signin-pin-pill')('Off')).toBeTruthy();
  });

  it('keeps the PIN controls while the PIN is locked or reset', async () => {
    const locked = portal({ pin: { status: 'locked', set_at: '2026-11-20T15:00:00+05:00', devices: 1 } });
    const { unmount } = await open(locked.server);
    expect(await screen.findByTestId('signin-pin-reset')).toBeTruthy();
    expect(screen.getByTestId('signin-pin-remove')).toBeTruthy();
    expect(screen.getByText('Locked after too many wrong tries. Set 20 Nov 2026')).toBeTruthy();
    unmount();

    const reset = portal({ pin: { status: 'reset', set_at: null, devices: 0 } });
    await open(reset.server);
    expect(await screen.findByTestId('signin-pin-remove')).toBeTruthy();
  });

  it('offers Disconnect only for a provider that is connected', async () => {
    const { server } = portal({ google: { connected: false, email: null }, apple: { connected: true, email: 'a@example.test' } });
    await open(server);
    await screen.findByTestId('signin-social-card');

    expect(screen.queryByTestId('signin-google-disconnect')).toBeNull();
    expect(screen.getByTestId('signin-apple-disconnect')).toBeTruthy();
  });

  it('says there are no passkeys and offers nothing to remove', async () => {
    const { server } = portal({ passkeys: [] });
    await open(server);

    expect(await screen.findByText('No passkeys')).toBeTruthy();
    expect(screen.queryByTestId('signin-passkeys-remove-all')).toBeNull();
  });
});

describe('a 409 refusal', () => {
  it('no_pin: reads the state again and shows the server sentence', async () => {
    const { server, person } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    // Another admin removed the PIN a moment ago.
    person.pin = { status: 'off', set_at: null, devices: 0 };
    await pressAndConfirm('signin-pin-reset');

    expect(await screen.findByText('This person has no PIN.')).toBeTruthy();
    await waitFor(() => expect(pillText('signin-pin-pill')('Off')).toBeTruthy());
    expect(screen.queryByTestId('signin-pin-reset')).toBeNull();
    expect(server.requests(`POST ${BASE}/:id/pin/reset`)[0].status).toBe(409);
    expect(server.requests(`GET ${BASE}/:id`).length).toBeGreaterThanOrEqual(2);
  });

  it('cannot_use_pin: shows the sentence and the reason, and hides the PIN controls', async () => {
    const { server, person } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    person.canPin = false;
    await pressAndConfirm('signin-pin-remove');

    expect(await screen.findByText('This account cannot use a PIN.')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('This shared account cannot use a PIN')).toBeTruthy());
    expect(screen.queryByTestId('signin-pin-remove')).toBeNull();
  });

  it('cannot_use_passkey: shows the sentence and hides the passkey controls', async () => {
    const { server, person } = portal();
    await open(server);
    await screen.findByTestId('signin-passkeys-card');

    person.canPasskey = false;
    await pressAndConfirm('signin-passkeys-remove-all');

    expect(await screen.findByText('This account cannot use a passkey.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('signin-passkeys-remove-all')).toBeNull());
    expect(screen.queryByTestId('signin-passkey-remove-21')).toBeNull();
  });

  it('not_connected: shows the sentence and takes the Disconnect button away', async () => {
    const { server, person } = portal();
    await open(server);
    await screen.findByTestId('signin-social-card');

    person.google = { connected: false, email: null };
    await pressAndConfirm('signin-google-disconnect');

    expect(await screen.findByText('This person has not connected Google.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('signin-google-disconnect')).toBeNull());
    expect(pillText('signin-google-pill')('Not connected')).toBeTruthy();
  });

  it('a passkey that is already gone (404): reads the state again and shows the sentence', async () => {
    const { server, person } = portal();
    await open(server);
    await screen.findByTestId('signin-passkey-21');

    person.passkeys = person.passkeys.filter((passkey) => passkey.id !== 21);
    await pressAndConfirm('signin-passkey-remove-21');

    expect(await screen.findByText("We couldn't find that passkey.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('signin-passkey-21')).toBeNull());
    expect(screen.getByTestId('signin-passkey-22')).toBeTruthy();
  });
});

describe('a write that fails', () => {
  it('says to check the connection when the answer is lost, then shows what the server did', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    server.dropResponse({ match: `DELETE ${BASE}/:id/pin` });
    await pressAndConfirm('signin-pin-remove');

    expect(await screen.findByText("Couldn't save. Check your connection.")).toBeTruthy();
    // The change was made before the answer was lost: the screen reads the state again and shows it.
    await waitFor(() => expect(pillText('signin-pin-pill')('Off')).toBeTruthy());
  });

  it('shows the server sentence for a 500 and keeps the state as it was', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    server.failNext(apiError('server_error', 'Something went wrong on our side. Try again in a moment.', 500), {
      match: `POST ${BASE}/:id/pin/reset`,
    });
    await pressAndConfirm('signin-pin-reset');

    expect(await screen.findByText('Something went wrong on our side. Try again in a moment.')).toBeTruthy();
    expect(pillText('signin-pin-pill')('On')).toBeTruthy();
    // Nothing is stuck: the button is usable again.
    await waitFor(() => expect(isDisabled('signin-pin-reset')).toBe(false));
  });

  it('shows the "no access" card when the server refuses a write with a 403', async () => {
    const { server } = portal();
    await open(server);
    await screen.findByTestId('signin-pin-card');

    server.failNext(forbidden(), { match: `POST ${BASE}/:id/pin/reset` });
    await pressAndConfirm('signin-pin-reset');

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('signin-pin-card')).toBeNull();
  });
});

describe('offline', () => {
  it('keeps what was loaded readable, says changes need a connection and greys every control', async () => {
    const { server } = portal();
    const app = await open(server);
    await screen.findByTestId('signin-pin-card');

    await app.setOnline(false);

    expect(await screen.findByText("Offline · sign-in methods can't be changed")).toBeTruthy();
    expect(screen.getByTestId('signin-pin-card')).toBeTruthy();
    for (const testID of [
      'signin-pin-reset',
      'signin-pin-remove',
      'signin-passkey-remove-21',
      'signin-passkeys-remove-all',
      'signin-google-disconnect',
    ]) {
      expect(isDisabled(testID)).toBe(true);
    }

    await fireEvent.press(screen.getByTestId('signin-pin-reset'));
    expect(screen.queryByText('Reset this PIN?')).toBeNull();
    expect(server.requests(`POST ${BASE}/:id/pin/reset`)).toHaveLength(0);
  });

  it('says the methods could not load, not an endless skeleton, when it is offline with nothing saved', async () => {
    const { server } = portal();
    const app = await open(server);
    await screen.findByTestId('signin-pin-card');

    await app.setOnline(false);
    await act(async () => {
      await app.client.resetQueries({ queryKey: ['signin_admin', 'detail'] });
    });

    expect(await screen.findByTestId('signin-offline-empty')).toBeTruthy();
    expect(screen.queryByTestId('signin-loading')).toBeNull();
    expect(screen.getByText("Offline · sign-in methods can't be changed")).toBeTruthy();

    await app.setOnline(true);
    expect(await screen.findByTestId('signin-pin-card')).toBeTruthy();
  });
});

describe('the states of the screen', () => {
  it('shows the "no access" card and asks the server for nothing without signin_admin.access', async () => {
    const { server } = portal();
    await open(server, { caps: ['signin_admin.menu'] });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.getByText("You don't have access")).toBeTruthy();
    expect(screen.queryByTestId('signin-pin-card')).toBeNull();
    expect(server.requests(`GET ${BASE}/:id`)).toHaveLength(0);
  });

  it('shows the same card for an Admin who is not the sysadmin account (the server says 403)', async () => {
    const { server } = portal();
    server.get(`${BASE}/:id`, forbidden());
    await renderWithApp(<SigninMethodsScreen id="12" />, { session: 'admin', caps: ACCESS, server });

    expect(await screen.findByTestId('forbidden-state')).toBeTruthy();
    expect(screen.queryByTestId('signin-error')).toBeNull();
    expect(screen.queryByTestId('signin-pin-card')).toBeNull();
  });

  it('shows a skeleton while it loads', async () => {
    const { server, person } = portal();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.get(`${BASE}/:id`, async () => {
      await held;
      return ok({
        pin: person.pin,
        can_use_pin: true,
        can_use_passkey: true,
        passkeys: [],
        google: person.google,
        apple: person.apple,
      });
    });
    await open(server);

    expect(await screen.findByTestId('signin-loading')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
    release();
    expect(await screen.findByTestId('signin-pin-card')).toBeTruthy();
  });

  it('shows an error with "Try again" that loads the state when it is pressed', async () => {
    const { server } = portal();
    server.failNext(apiError('server_error', 'Something broke.', 500), { match: `GET ${BASE}/:id` });
    await open(server);

    expect(await screen.findByTestId('signin-error')).toBeTruthy();
    expect(screen.getByText("Couldn't load sign-in methods")).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('signin-pin-card')).toBeTruthy();
    expect(screen.queryByTestId('signin-error')).toBeNull();
  });

  it('says it cannot find the person for a 404', async () => {
    const { server } = portal();
    await open(server, { id: '999' });

    expect(await screen.findByTestId('signin-not-found')).toBeTruthy();
    expect(screen.getByText("We can't find that person")).toBeTruthy();
    expect(screen.queryByTestId('signin-pin-card')).toBeNull();
  });

  it('says the same, without asking the server, for an id that is not a users.id', async () => {
    const { server } = portal();
    await open(server, { id: 'TEST0001' });

    expect(await screen.findByTestId('signin-not-found')).toBeTruthy();
    expect(server.requests(`GET ${BASE}/:id`)).toHaveLength(0);
  });

  it('says that every change is written to the activity log', async () => {
    const { server } = portal();
    await open(server);

    expect(await screen.findByText('Every change here is written to the activity log.')).toBeTruthy();
  });
});
