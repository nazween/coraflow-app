/**
 * A stand-in for the portal's security endpoints (wave A plan 3.4), for the tests of the sign-in and security screen. Tests only.
 * It keeps what the real routes keep (the PIN, the passkeys, the two connections, whether the last full sign-in is fresh) and keeps
 * to what they answer: the same shapes, the same 403 `recent_auth_required` before anything else on a write, the same 422, 429 and
 * 409 sentences. Nobody here is real: the password is the fixture password and the secret is a made-up 64 characters.
 */
import { FIXTURE_PASSWORD, apiError, created, forbidden, noContent, notFound, ok, rateLimited, validationFailed } from '@/testing';
import type { FakeReply, FakeRequest, FakeServer } from '@/testing';

import type { PinStateName } from '../schemas';

export interface PortalPasskey {
  id: number;
  label: string;
  created_at: string | null;
  last_used_at: string | null;
}

export interface SecurityPortal {
  pin: PinStateName;
  pinSetAt: string | null;
  passkeysAvailable: boolean;
  passkeys: PortalPasskey[];
  google: { available: boolean; connected: boolean; email: string | null; connect_in_app: boolean };
  apple: { available: boolean; connected: boolean; email: string | null };
  /** The last full sign-in is within 15 minutes: no writes ask for the password. */
  fresh: boolean;
  /** The password the writes accept when they ask. */
  password: string;
  /** Wrong passwords so far; five of them lock the person out. */
  wrongTries: number;
  /** The secret the next `PUT /me/pin` hands out, or null. */
  secret: string | null;
  /** The bodies that reached each write, in order, `current_password` included, for the tests to look at. */
  bodies: { route: string; body: Record<string, unknown> }[];
  /** `POST /me/passkeys` refuses the next one as a duplicate. */
  passkeyDuplicate: boolean;
  /** `POST /me/social/apple` answers 409 taken. */
  appleTaken: boolean;
  /** What the options call answers. */
  options: unknown;
  /** Called by the PUT before it answers (a test uses it to change what a later read says). */
  onPin?: (body: Record<string, unknown>) => void;
  nextPasskeyId: number;
}

export const SECRET = 'ab'.repeat(32);
export const NEW_SECRET = 'cd'.repeat(32);
export const GOOGLE_URL = 'https://portal.example.test/auth/app/google/connect?ticket=TICKET';

export function defaultPortal(overrides: Partial<SecurityPortal> = {}): SecurityPortal {
  const portal: SecurityPortal = {
    pin: 'none',
    pinSetAt: null,
    passkeysAvailable: true,
    passkeys: [],
    google: { available: true, connected: false, email: null, connect_in_app: true },
    apple: { available: true, connected: false, email: null },
    fresh: true,
    password: FIXTURE_PASSWORD,
    wrongTries: 0,
    secret: NEW_SECRET,
    bodies: [],
    passkeyDuplicate: false,
    appleTaken: false,
    options: {
      publicKey: {
        challenge: 'Y2hhbGxlbmdl',
        rp: { id: 'portal.example.test', name: 'Test portal' },
        user: { id: 'dXNlcg', name: 'TEST0001', displayName: 'Test Person' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      },
    },
    nextPasskeyId: 10,
    ...overrides,
  };
  // The routes change these: a test's own constants must not change with them.
  portal.passkeys = portal.passkeys.map((item) => ({ ...item }));
  portal.google = { ...portal.google };
  portal.apple = { ...portal.apple };
  return portal;
}

/** The answer of `GET /me/security` for the stand-in's state. */
export function securityView(portal: SecurityPortal) {
  return {
    pin: { state: portal.pin, set_at: portal.pinSetAt },
    passkeys: { available: portal.passkeysAvailable, items: portal.passkeys },
    google: portal.google,
    apple: portal.apple,
    recent_auth: { fresh: portal.fresh, had_full_signin: true },
  };
}

/** What `RecentFullAuth::require` does: nothing when the sign-in is fresh, else it asks, counts wrong tries and locks out. */
function gate(portal: SecurityPortal, request: FakeRequest): FakeReply | null {
  portal.bodies.push({ route: `${request.method} ${request.path}`, body: { ...((request.body as Record<string, unknown> | null) ?? {}) } });
  if (portal.fresh) return null;
  const password = (request.body as { current_password?: unknown } | null)?.current_password;
  if (typeof password !== 'string' || password === '') return forbidden('Enter your password to continue.', 'recent_auth_required');
  if (portal.wrongTries >= 5) return rateLimited(900, 'Too many tries. Try again in 15 minutes.');
  if (password !== portal.password) {
    portal.wrongTries += 1;
    return validationFailed({ current_password: ['The password is not right.'] }, 'The password is not right.');
  }
  portal.fresh = true;
  return null;
}

/** The server's own PIN rule: 6 to 8 digits, not one repeated digit, not a run. */
function pinProblem(pin: string): string | null {
  if (!/^[0-9]{6,8}$/.test(pin)) return 'The PIN must be 6 to 8 digits.';
  if (/^(\d)\1+$/.test(pin)) return 'That PIN is too easy to guess.';
  if ('0123456789'.includes(pin) || '9876543210'.includes(pin)) return 'That PIN is too easy to guess.';
  return null;
}

/** Registers the security routes on a fake server and answers the state they work on. */
export function installSecurityRoutes(server: FakeServer, overrides: Partial<SecurityPortal> = {}): SecurityPortal {
  const portal = defaultPortal(overrides);

  server.get('/me/security', () => ok(securityView(portal)));

  server.put(
    '/me/pin',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      const body = request.body as Record<string, unknown>;
      const problem = pinProblem(String(body.pin ?? ''));
      if (problem) return validationFailed({ pin: [problem] }, problem);
      if (body.pin !== body.pin_confirmation) return validationFailed({ pin: ['The two PINs do not match.'] });
      portal.onPin?.(body);
      portal.pin = 'active';
      portal.pinSetAt = '2026-11-23T10:00:00+05:00';
      return ok({ pin: 'active', device_secret: portal.secret });
    },
    { idempotency: 'nostore' },
  );

  server.delete(
    '/me/pin',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      portal.pin = 'none';
      portal.pinSetAt = null;
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/passkeys/options',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      if (!portal.passkeysAvailable) return apiError('not_found', 'Passkeys are not available.', 404, { reason: 'passkey_unavailable' });
      return ok({ challenge_id: 'c'.repeat(32), options: portal.options });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/passkeys',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      if (portal.passkeyDuplicate) {
        return apiError('validation_failed', 'This device already has a passkey for your account.', 422, { reason: 'passkey_duplicate' });
      }
      const item: PortalPasskey = { id: portal.nextPasskeyId++, label: 'iPhone', created_at: '2026-11-23T10:00:00+05:00', last_used_at: null };
      portal.passkeys.push(item);
      return created(item);
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/me/passkeys/:id',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      const index = portal.passkeys.findIndex((item) => String(item.id) === request.params.id);
      if (index < 0) return notFound();
      portal.passkeys.splice(index, 1);
      return noContent();
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/social/apple',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      if (portal.appleTaken) {
        return apiError('conflict', 'That Apple account is already connected to another staff member.', 409, { reason: 'taken' });
      }
      portal.apple = { ...portal.apple, connected: true, email: 'test.person@example.test' };
      return ok({ provider: 'apple', connected: true, email: portal.apple.email });
    },
    { idempotency: 'required' },
  );

  server.post(
    '/me/social/google/connect',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      if (!portal.google.connect_in_app) {
        return apiError('not_found', 'Connecting Google is not available in the app.', 404, { reason: 'google_connect_unavailable' });
      }
      return ok({ url: GOOGLE_URL, expires_in: 300 });
    },
    { idempotency: 'required' },
  );

  server.delete(
    '/me/social/:provider',
    (request) => {
      const blocked = gate(portal, request);
      if (blocked) return blocked;
      if (request.params.provider === 'google') portal.google = { ...portal.google, connected: false, email: null };
      else if (request.params.provider === 'apple') portal.apple = { ...portal.apple, connected: false, email: null };
      else return notFound();
      return noContent();
    },
    { idempotency: 'required' },
  );

  return portal;
}
