/**
 * The parsing and mapping of the security answers, without a screen: a tolerant read of `GET /me/security` (every doubt goes the
 * safe way: off), the passkey options in both shapes the portal may use, and what a phone's attestation must carry.
 */
import { PASSKEY_RP_ID } from '@/features/signin/methods/passkey';

import { PasskeyAnswerError, isDeviceSecret, mapSecurity, readAttestation, readPasskeyOptions, toPasskeyItem } from '../api';
import { passkeyOptionsSchema, pinAnswerSchema } from '../schemas';

const FULL = {
  pin: { state: 'active', set_at: '2026-11-01T09:00:00+05:00' },
  passkeys: {
    available: true,
    items: [{ id: 7, label: 'Test iPhone', created_at: '2026-11-02T09:00:00+05:00', last_used_at: null }],
  },
  google: { available: true, connected: true, email: 'test.person@example.test', connect_in_app: true },
  apple: { available: true, connected: false, email: null },
  recent_auth: { fresh: false, had_full_signin: true },
};

describe('mapSecurity', () => {
  it('maps a full answer', () => {
    expect(mapSecurity(FULL)).toEqual({
      pin: { state: 'active', setAt: '2026-11-01T09:00:00+05:00' },
      passkeys: { available: true, items: [{ id: '7', label: 'Test iPhone', createdAt: '2026-11-02T09:00:00+05:00', lastUsedAt: null }] },
      google: { available: true, connected: true, email: 'test.person@example.test', connectInApp: true },
      apple: { available: true, connected: false, email: null },
      recentAuth: { fresh: false, hadFullSignin: true },
    });
  });

  it('turns every missing or wrong part into "off", so that nothing is offered the server did not promise', () => {
    const state = mapSecurity({ pin: { state: 'strange' }, passkeys: 'x', google: { available: 'yes', connected: 1 }, apple: null });

    expect(state.pin.state).toBe('unavailable');
    expect(state.passkeys).toEqual({ available: false, items: [] });
    expect(state.google).toEqual({ available: false, connected: false, email: null, connectInApp: false });
    expect(state.apple).toEqual({ available: false, connected: false, email: null });
    expect(state.recentAuth).toEqual({ fresh: false, hadFullSignin: false });
  });

  it('drops a passkey row without a usable number and keeps the others, naming one without a label', () => {
    const state = mapSecurity({
      ...FULL,
      passkeys: {
        available: true,
        items: [{ label: 'No id' }, { id: 'abc', label: 'Bad id' }, { id: '12', label: '  ', created_at: 5 }, null, { id: 0, label: 'Zero' }],
      },
    });

    expect(state.passkeys.items).toEqual([{ id: '12', label: 'Passkey', createdAt: null, lastUsedAt: null }]);
  });

  it('throws for a body that is not an object (the screen then shows its error state)', () => {
    expect(() => mapSecurity(null)).toThrow();
    expect(() => mapSecurity('text')).toThrow();
    expect(() => mapSecurity([])).toThrow();
  });
});

describe('toPasskeyItem', () => {
  it('reads a created passkey (the 201 answer)', () => {
    expect(toPasskeyItem({ id: 9, label: 'iPhone', created_at: '2026-11-23T10:00:00+05:00', last_used_at: null })).toEqual({
      id: '9',
      label: 'iPhone',
      createdAt: '2026-11-23T10:00:00+05:00',
      lastUsedAt: null,
    });
    expect(toPasskeyItem(null)).toBeNull();
  });
});

describe('the PIN answer', () => {
  it('has a secret, or none (a shared phone, or an answer replayed without it)', () => {
    expect(pinAnswerSchema.parse({ pin: 'active', device_secret: 'ab'.repeat(32) })).toEqual({ device_secret: 'ab'.repeat(32) });
    expect(pinAnswerSchema.parse({ pin: 'active', device_secret: null })).toEqual({ device_secret: null });
    expect(pinAnswerSchema.parse(null)).toBeNull();
    expect(pinAnswerSchema.parse({ pin: 'active' })).toEqual({ device_secret: null });
    expect(pinAnswerSchema.parse({ device_secret: '   ' })).toEqual({ device_secret: null });
  });

  it('sends only a well-formed secret back', () => {
    expect(isDeviceSecret('ab'.repeat(32))).toBe(true);
    expect(isDeviceSecret('AB'.repeat(32))).toBe(false);
    expect(isDeviceSecret('ab'.repeat(31))).toBe(false);
    expect(isDeviceSecret(null)).toBe(false);
  });
});

describe('readPasskeyOptions', () => {
  const publicKey = {
    challenge: 'Y2hhbGxlbmdl',
    rp: { id: 'portal.example.test', name: 'Test portal' },
    user: { id: 'dXNlcg', name: 'TEST0001', displayName: 'Test Person' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  };

  it('unwraps options.publicKey, as the browser form has it', () => {
    const challenge = readPasskeyOptions({ challenge_id: 'c1', options: { publicKey } });

    expect(challenge.challengeId).toBe('c1');
    expect(challenge.request).toEqual(publicKey);
  });

  it('takes the options themselves when they are not wrapped', () => {
    expect(readPasskeyOptions({ challenge_id: 'c1', options: publicKey }).request).toEqual(publicKey);
  });

  it("falls back to the portal's host for a relying party without an id", () => {
    const challenge = readPasskeyOptions({ challenge_id: 'c1', options: { publicKey: { ...publicKey, rp: { name: 'Test portal' } } } });

    expect(challenge.request).toMatchObject({ rp: { id: PASSKEY_RP_ID, name: 'Test portal' } });
  });

  it.each([
    ['no challenge id', { options: { publicKey } }],
    ['no options', { challenge_id: 'c1' }],
    ['no challenge in the options', { challenge_id: 'c1', options: { publicKey: { ...publicKey, challenge: '' } } }],
    ['no relying party', { challenge_id: 'c1', options: { publicKey: { ...publicKey, rp: undefined } } }],
    ['no user', { challenge_id: 'c1', options: { publicKey: { ...publicKey, user: undefined } } }],
    ['not an object', 'x'],
  ])('refuses an answer with %s', (_name, data) => {
    expect(() => readPasskeyOptions(data)).toThrow(PasskeyAnswerError);
  });

  it('parses the envelope with the schema the call uses', () => {
    expect(passkeyOptionsSchema.safeParse({ challenge_id: ' c1 ', options: {} }).success).toBe(true);
    expect(passkeyOptionsSchema.safeParse({ challenge_id: '', options: {} }).success).toBe(false);
  });
});

describe('readAttestation', () => {
  const answer = {
    id: 'Y3JlZGVudGlhbA',
    rawId: 'Y3JlZGVudGlhbA',
    type: 'public-key',
    response: { clientDataJSON: 'Y2xpZW50', attestationObject: 'YXR0ZXN0' },
    clientExtensionResults: {},
  };

  it('gives the phone answer back unchanged', () => {
    expect(readAttestation(answer)).toBe(answer);
  });

  it('fills in a missing type, which can only be "public-key"', () => {
    const { type: _type, ...without } = answer;

    expect(readAttestation(without)).toEqual({ ...without, type: 'public-key' });
  });

  it.each([
    ['null', null],
    ['no id', { ...answer, id: '' }],
    ['no client data', { ...answer, response: { attestationObject: 'x' } }],
    ['no attestation', { ...answer, response: { clientDataJSON: 'x' } }],
    ['another type', { ...answer, type: 'password' }],
    ['no response', { id: 'x' }],
  ])('refuses an answer with %s', (_name, value) => {
    expect(() => readAttestation(value)).toThrow(PasskeyAnswerError);
  });
});
