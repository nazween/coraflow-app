import { PERSON_ID_PATTERN, SOCIAL_PROVIDERS, signinStateSchema } from '../schemas';

const STATE = {
  pin: { status: 'on', set_at: '2026-11-20T15:00:00+05:00', devices: 2 },
  can_use_pin: true,
  can_use_passkey: true,
  passkeys: [{ id: 12, label: 'Work phone', added_at: '2026-10-01T13:00:00+05:00', last_used_at: null }],
  google: { connected: true, email: 'person@example.test' },
  apple: { connected: false, email: null },
};

describe('the state of a person', () => {
  it('reads the payload of the plan as it is', () => {
    expect(signinStateSchema.parse(STATE)).toEqual(STATE);
  });

  it('knows the four PIN states and nothing else', () => {
    for (const status of ['off', 'on', 'locked', 'reset']) {
      expect(signinStateSchema.parse({ ...STATE, pin: { ...STATE.pin, status } }).pin.status).toBe(status);
    }
    expect(signinStateSchema.safeParse({ ...STATE, pin: { ...STATE.pin, status: 'paused' } }).success).toBe(false);
  });

  it('accepts a missing date or address as null', () => {
    const parsed = signinStateSchema.parse({
      ...STATE,
      pin: { status: 'off', devices: 0 },
      passkeys: [{ id: 3, label: 'Tablet' }],
      google: { connected: false },
    });

    expect(parsed.pin.set_at).toBeNull();
    expect(parsed.passkeys[0]).toEqual({ id: 3, label: 'Tablet', added_at: null, last_used_at: null });
    expect(parsed.google).toEqual({ connected: false, email: null });
  });

  it('takes numbers sent as text', () => {
    const parsed = signinStateSchema.parse({
      ...STATE,
      pin: { ...STATE.pin, devices: '3' },
      passkeys: [{ ...STATE.passkeys[0], id: '9' }],
    });

    expect(parsed.pin.devices).toBe(3);
    expect(parsed.passkeys[0].id).toBe(9);
  });

  it.each([[null], [''], [false], ['2a'], [-1]])('refuses %p as the number of trusted phones', (devices) => {
    expect(signinStateSchema.safeParse({ ...STATE, pin: { ...STATE.pin, devices } }).success).toBe(false);
  });

  it('strips every key it does not name, so a hash, a provider id or a credential key can never reach a screen', () => {
    const parsed = signinStateSchema.parse({
      ...STATE,
      pin_hash: 'HASH-MARKER',
      pin: { ...STATE.pin, hash: 'HASH-MARKER', device_secret: 'SECRET-MARKER' },
      passkeys: [{ ...STATE.passkeys[0], credential_id: 'CRED-MARKER', public_key: 'KEY-MARKER', sign_count: 4 }],
      google: { ...STATE.google, provider_id: 'PROVIDER-MARKER' },
      apple: { ...STATE.apple, provider_id: 'PROVIDER-MARKER' },
    });

    expect(JSON.stringify(parsed)).not.toMatch(/MARKER/);
    expect(Object.keys(parsed).sort()).toEqual(['apple', 'can_use_passkey', 'can_use_pin', 'google', 'passkeys', 'pin']);
    expect(Object.keys(parsed.pin).sort()).toEqual(['devices', 'set_at', 'status']);
    expect(Object.keys(parsed.passkeys[0]).sort()).toEqual(['added_at', 'id', 'label', 'last_used_at']);
    expect(Object.keys(parsed.google).sort()).toEqual(['connected', 'email']);
  });

  it('refuses a payload that is not the contract', () => {
    expect(signinStateSchema.safeParse(null).success).toBe(false);
    expect(signinStateSchema.safeParse({ ...STATE, pin: undefined }).success).toBe(false);
    expect(signinStateSchema.safeParse({ ...STATE, passkeys: 'none' }).success).toBe(false);
    expect(signinStateSchema.safeParse({ ...STATE, can_use_pin: 'yes' }).success).toBe(false);
    expect(signinStateSchema.safeParse({ ...STATE, google: { connected: 'yes' } }).success).toBe(false);
  });
});

describe('the route parameters', () => {
  it('accepts a users.id of digits and nothing else', () => {
    expect(PERSON_ID_PATTERN.test('12')).toBe(true);
    expect(PERSON_ID_PATTERN.test('TEST0001')).toBe(false);
    expect(PERSON_ID_PATTERN.test('')).toBe(false);
    expect(PERSON_ID_PATTERN.test('12/pin')).toBe(false);
    expect(PERSON_ID_PATTERN.test('-1')).toBe(false);
  });

  it('knows the two providers', () => {
    expect([...SOCIAL_PROVIDERS]).toEqual(['google', 'apple']);
  });
});
