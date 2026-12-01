import { ApiError, api } from '@/lib/api';

import {
  disconnectSocial,
  fetchSigninState,
  isStateConflict,
  refusalReason,
  removeAllPasskeys,
  removePasskey,
  removePin,
  resetPin,
} from '../api';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { get: jest.fn(), post: jest.fn(), delete: jest.fn() } };
});

const mocked = api as unknown as Record<'get' | 'post' | 'delete', jest.Mock>;

const STATE = {
  pin: { status: 'reset', set_at: null, devices: 0 },
  can_use_pin: true,
  can_use_passkey: true,
  passkeys: [],
  google: { connected: false, email: null },
  apple: { connected: false, email: null },
};

beforeEach(() => {
  for (const verb of Object.values(mocked)) verb.mockReset();
});

describe('the read', () => {
  it('asks for one person by users.id and checks the answer', async () => {
    mocked.get.mockResolvedValue({ data: STATE, meta: {} });
    const signal = new AbortController().signal;

    const result = await fetchSigninState(12, signal);

    expect(mocked.get).toHaveBeenCalledWith('/admin/signin-methods/12', { signal });
    expect(result.data).toEqual(STATE);
  });

  it('refuses an answer that is not the contract, so a screen never sees it', async () => {
    mocked.get.mockResolvedValue({ data: { pin: null }, meta: {} });
    await expect(fetchSigninState(12)).rejects.toThrow();
    mocked.get.mockResolvedValue({ data: null, meta: {} });
    await expect(fetchSigninState(12)).rejects.toThrow();
  });

  it('encodes the id it was given, so a route parameter cannot add a path', async () => {
    mocked.get.mockResolvedValue({ data: STATE, meta: {} });
    await fetchSigninState('12/../x');
    expect(mocked.get).toHaveBeenCalledWith('/admin/signin-methods/12%2F..%2Fx', { signal: undefined });
  });
});

describe('the writes', () => {
  beforeEach(() => {
    mocked.post.mockResolvedValue({ data: STATE, meta: {} });
    mocked.delete.mockResolvedValue({ data: STATE, meta: {} });
  });

  it('resets the PIN with a POST and no body', async () => {
    await expect(resetPin(12)).resolves.toEqual(STATE);
    expect(mocked.post).toHaveBeenCalledWith('/admin/signin-methods/12/pin/reset');
  });

  it('removes the PIN with a DELETE', async () => {
    await expect(removePin(12)).resolves.toEqual(STATE);
    expect(mocked.delete).toHaveBeenCalledWith('/admin/signin-methods/12/pin');
  });

  it('removes all passkeys, or one by its own number', async () => {
    await removeAllPasskeys(12);
    expect(mocked.delete).toHaveBeenLastCalledWith('/admin/signin-methods/12/passkeys');

    await removePasskey(12, 34);
    expect(mocked.delete).toHaveBeenLastCalledWith('/admin/signin-methods/12/passkeys/34');
  });

  it('disconnects Google or Apple', async () => {
    await disconnectSocial(12, 'google');
    expect(mocked.delete).toHaveBeenLastCalledWith('/admin/signin-methods/12/social/google');

    await disconnectSocial(12, 'apple');
    expect(mocked.delete).toHaveBeenLastCalledWith('/admin/signin-methods/12/social/apple');
  });

  it('never sends an idempotency key of its own (the client makes a new one for every call)', async () => {
    await resetPin(12);
    await removePin(12);
    await removePasskey(12, 3);
    expect(JSON.stringify([...mocked.post.mock.calls, ...mocked.delete.mock.calls])).not.toContain('idempotencyKey');
  });

  it('answers null when the replay says "read it again" (the state holds a pin key, so a replay has no data)', async () => {
    mocked.post.mockResolvedValue({ data: null, meta: { replayed: true, refetch: true } });
    mocked.delete.mockResolvedValue({ data: null, meta: { replayed: true, refetch: true } });

    await expect(resetPin(12)).resolves.toBeNull();
    await expect(removePin(12)).resolves.toBeNull();
    await expect(disconnectSocial(12, 'google')).resolves.toBeNull();
  });

  it('answers null for a success it cannot read, because the change was made all the same', async () => {
    mocked.delete.mockResolvedValue({ data: { unexpected: true }, meta: {} });
    await expect(removeAllPasskeys(12)).resolves.toBeNull();
  });

  it('lets the error of a refused write through', async () => {
    const refused = new ApiError({ status: 409, code: 'conflict', message: 'This person has no PIN.', reason: 'no_pin' });
    mocked.post.mockRejectedValue(refused);
    await expect(resetPin(12)).rejects.toBe(refused);
  });
});

describe('what an error means', () => {
  const conflict = (reason: string | null) => new ApiError({ status: 409, code: 'conflict', message: 'No.', reason });

  it('names the four refusals of a 409', () => {
    expect(refusalReason(conflict('no_pin'))).toBe('no_pin');
    expect(refusalReason(conflict('cannot_use_pin'))).toBe('cannot_use_pin');
    expect(refusalReason(conflict('cannot_use_passkey'))).toBe('cannot_use_passkey');
    expect(refusalReason(conflict('not_connected'))).toBe('not_connected');
  });

  it('knows no reason for anything else', () => {
    expect(refusalReason(conflict('something_else'))).toBeNull();
    expect(refusalReason(conflict(null))).toBeNull();
    expect(refusalReason(new ApiError({ status: 422, code: 'validation_failed', message: 'x', reason: 'no_pin' }))).toBeNull();
    expect(refusalReason(new Error('no_pin'))).toBeNull();
    expect(refusalReason(null)).toBeNull();
  });

  it('treats a 409 that is not a forced sign-in step as a state conflict', () => {
    expect(isStateConflict(conflict('no_pin'))).toBe(true);
    expect(isStateConflict(conflict(null))).toBe(true);
    expect(isStateConflict(new ApiError({ status: 409, code: 'new_pin', message: 'Choose a PIN.' }))).toBe(false);
    expect(isStateConflict(new ApiError({ status: 404, code: 'not_found', message: 'No.' }))).toBe(false);
    expect(isStateConflict(new Error('409'))).toBe(false);
  });
});
