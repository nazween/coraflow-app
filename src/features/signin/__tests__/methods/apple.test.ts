import { createHash } from 'node:crypto';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import { ApiError, api } from '@/lib/api';
import { acceptLogin, currentDeviceSecret, replayPendingLogouts } from '@/lib/auth';
import { getDeviceInfo } from '@/lib/device';

import { createNonce, hashNonce, isAppleCancel, signInWithApple } from '../../methods/apple';
import { MESSAGES } from '../../methods/request';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual('@/lib/api'),
  api: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth/api'),
  acceptLogin: jest.fn(),
  currentDeviceSecret: jest.fn(async () => null),
  isPhoneSharedMode: jest.fn(() => false),
  replayPendingLogouts: jest.fn(async () => undefined),
}));
jest.mock('@/lib/device', () => ({ getDeviceInfo: jest.fn() }));

const mockPost = api.post as jest.Mock;
const mockSignIn = AppleAuthentication.signInAsync as jest.Mock;
const mockAccept = acceptLogin as jest.Mock;
const mockSecret = currentDeviceSecret as jest.Mock;
const mockReplay = replayPendingLogouts as jest.Mock;

const DEVICE = { id: 'device-test-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' };
const SECRET = 'e'.repeat(64);
const IDENTITY_TOKEN = 'identity.token.test';

const LOGIN = {
  token: 'token-test-1',
  token_type: 'Bearer',
  forced: null,
  device_secret: null,
  shared_device: false,
  user: { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' },
};
const RESULT = { user: LOGIN.user, forced: null, sharedDevice: false, method: 'apple' as const };

const sha256Hex = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

beforeEach(() => {
  (getDeviceInfo as jest.Mock).mockResolvedValue(DEVICE);
  mockSecret.mockResolvedValue(null);
  mockReplay.mockResolvedValue(undefined);
  mockAccept.mockResolvedValue(RESULT);
  mockSignIn.mockResolvedValue({ user: 'apple-user-test', identityToken: IDENTITY_TOKEN, authorizationCode: 'code-test', email: null, fullName: null, realUserStatus: 1, state: null });
  mockPost.mockResolvedValue({ data: LOGIN, meta: {} });
});

describe('createNonce and hashNonce', () => {
  it('makes a raw nonce of 64 lowercase hex characters from 32 random bytes', () => {
    const nonce = createNonce();
    expect(nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(Crypto.getRandomBytes).toHaveBeenCalledWith(32);
  });

  it('is different every time', () => {
    expect(new Set(Array.from({ length: 30 }, () => createNonce())).size).toBe(30);
  });

  it('hashes with SHA-256 into lowercase hex', async () => {
    await expect(hashNonce('abc')).resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('signInWithApple', () => {
  it('asks Apple with the hex SHA-256 of a random raw nonce, and the e-mail scope only', async () => {
    await signInWithApple();

    expect(mockSignIn).toHaveBeenCalledTimes(1);
    const request = mockSignIn.mock.calls[0][0] as { nonce: string; requestedScopes: number[] };
    expect(request.requestedScopes).toEqual([AppleAuthentication.AppleAuthenticationScope.EMAIL]);
    expect(request.nonce).toMatch(/^[0-9a-f]{64}$/);

    const rawNonce = (mockPost.mock.calls[0][1] as { nonce: string }).nonce;
    expect(request.nonce).toBe(sha256Hex(rawNonce));
    expect(request.nonce).not.toBe(rawNonce);
  });

  it('posts {identity_token, nonce: rawNonce, device} to /auth/apple', async () => {
    const outcome = await signInWithApple();

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/auth/apple', {
      identity_token: IDENTITY_TOKEN,
      nonce: expect.stringMatching(/^[0-9a-f]{64}$/),
      device: { ...DEVICE, shared: false },
    });
    expect(outcome).toEqual({ status: 'signed_in', result: RESULT });
  });

  it('finishes through the auth core with the method "apple"', async () => {
    await signInWithApple();
    expect(mockAccept).toHaveBeenCalledWith(expect.objectContaining({ token: 'token-test-1' }), 'apple');
  });

  it('sends the device secret the phone holds, when there is one', async () => {
    mockSecret.mockResolvedValue(SECRET);
    await signInWithApple();
    expect(mockPost).toHaveBeenCalledWith('/auth/apple', expect.objectContaining({ device_secret: SECRET }));
  });

  it('uses a new nonce every time', async () => {
    await signInWithApple();
    await signInWithApple();
    expect((mockPost.mock.calls[0][1] as { nonce: string }).nonce).not.toBe((mockPost.mock.calls[1][1] as { nonce: string }).nonce);
  });

  describe('when the person cancels', () => {
    it('is silent for ERR_REQUEST_CANCELED: no message and no sign-in call', async () => {
      mockSignIn.mockRejectedValue(Object.assign(new Error('The user canceled the authorization attempt'), { code: 'ERR_REQUEST_CANCELED' }));
      await expect(signInWithApple()).resolves.toEqual({ status: 'cancelled' });
      expect(mockPost).not.toHaveBeenCalled();
      expect(mockAccept).not.toHaveBeenCalled();
    });
  });

  describe('when it goes wrong it shows one sentence', () => {
    it('uses the generic sentence when Apple fails, and never shows its text', async () => {
      mockSignIn.mockRejectedValue(Object.assign(new Error('internal detail 98765'), { code: 'ERR_REQUEST_FAILED' }));
      const outcome = await signInWithApple();
      expect(outcome).toEqual({ status: 'failed', message: MESSAGES.apple });
      expect(JSON.stringify(outcome)).not.toContain('98765');
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('fails when Apple gives no identity token', async () => {
      mockSignIn.mockResolvedValue({ user: 'apple-user-test', identityToken: null });
      await expect(signInWithApple()).resolves.toEqual({ status: 'failed', message: MESSAGES.apple });
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('shows the portal sentence when no staff account matches (422)', async () => {
      const sentence = 'No staff account is linked to this email. If you chose Hide My Email, sign in with your password and connect Apple from your profile.';
      mockPost.mockRejectedValue(new ApiError({ status: 422, code: 'validation_failed', reason: 'no_staff_account', message: sentence }));
      await expect(signInWithApple()).resolves.toEqual({ status: 'failed', message: sentence });
    });

    it('says the method is not available when the server has it switched off (404)', async () => {
      mockPost.mockRejectedValue(new ApiError({ status: 404, code: 'not_found', message: 'Not found.' }));
      await expect(signInWithApple()).resolves.toEqual({ status: 'failed', message: MESSAGES.unavailable });
    });

    it('says so when the connection is lost', async () => {
      mockPost.mockRejectedValue(new ApiError({ status: 0, code: 'timeout', message: 'This is taking too long. Check your connection and try again.' }));
      await expect(signInWithApple()).resolves.toEqual({ status: 'failed', message: 'This is taking too long. Check your connection and try again.' });
    });
  });
});

describe('isAppleCancel', () => {
  it.each([
    [{ code: 'ERR_REQUEST_CANCELED', message: 'x' }, true],
    [{ message: 'The user canceled the authorization attempt' }, true],
    [{ code: 'ERR_REQUEST_FAILED', message: 'x' }, false],
    [null, false],
    [undefined, false],
  ])('%j is %s', (error, expected) => {
    const value = error ? Object.assign(new Error(String((error as { message?: string }).message ?? '')), error) : error;
    expect(isAppleCancel(value)).toBe(expected);
  });
});
