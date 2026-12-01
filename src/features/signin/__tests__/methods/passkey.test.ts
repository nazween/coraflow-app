import * as Passkeys from 'react-native-passkeys';

import { ApiError, api } from '@/lib/api';
import { acceptLogin, currentDeviceSecret, replayPendingLogouts } from '@/lib/auth';
import { getDeviceInfo } from '@/lib/device';

import { PASSKEY_MESSAGES, PASSKEY_RP_ID, classifyPasskeyError, isPasskeyCancel, signInWithPasskey } from '../../methods/passkey';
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
const mockGet = Passkeys.get as jest.Mock;
const mockAccept = acceptLogin as jest.Mock;
const mockSecret = currentDeviceSecret as jest.Mock;
const mockReplay = replayPendingLogouts as jest.Mock;

const DEVICE = { id: 'device-test-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' };
const SECRET = 'b'.repeat(64);

const LOGIN = {
  token: 'token-test-1',
  token_type: 'Bearer',
  forced: null,
  device_secret: null,
  shared_device: false,
  user: { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' },
};
const RESULT = { user: LOGIN.user, forced: null, sharedDevice: false, method: 'passkey' as const };

/** What the portal's options route answers: PasskeyService::requestOptions in PasskeyBridge's envelope. */
const OPTIONS = {
  challenge_id: 'c'.repeat(32),
  options: {
    publicKey: {
      timeout: 300000,
      challenge: 'dGVzdC1jaGFsbGVuZ2UtMDAwMDAwMDAwMDAwMDAwMDAw',
      userVerification: 'required',
      rpId: 'portal.coracoraresorts.com',
    },
  },
};

/** What react-native-passkeys gives back for a sign-in: AuthenticationResponseJSON. */
const ASSERTION = {
  id: 'Y3JlZC1pZC10ZXN0',
  rawId: 'Y3JlZC1pZC10ZXN0',
  type: 'public-key',
  authenticatorAttachment: 'platform',
  clientExtensionResults: {},
  response: {
    clientDataJSON: 'Y2xpZW50LWRhdGEtdGVzdA',
    authenticatorData: 'YXV0aC1kYXRhLXRlc3Q',
    signature: 'c2lnbmF0dXJlLXRlc3Q',
    userHandle: 'Nw',
  },
};

beforeEach(() => {
  (getDeviceInfo as jest.Mock).mockResolvedValue(DEVICE);
  mockSecret.mockResolvedValue(null);
  mockReplay.mockResolvedValue(undefined);
  mockGet.mockResolvedValue(ASSERTION);
  mockAccept.mockResolvedValue(RESULT);
  mockPost.mockImplementation(async (path: string) => {
    if (path === '/auth/passkey/options') return { data: OPTIONS, meta: {} };
    if (path === '/auth/passkey') return { data: LOGIN, meta: {} };
    throw new Error(`unexpected call ${path}`);
  });
});

describe('signInWithPasskey', () => {
  it('asks for options, shows the phone sheet with options.publicKey, and posts the answer back unchanged', async () => {
    const outcome = await signInWithPasskey();

    expect(mockPost).toHaveBeenNthCalledWith(1, '/auth/passkey/options', {});
    expect(mockGet).toHaveBeenCalledWith(OPTIONS.options.publicKey);
    expect(mockPost).toHaveBeenNthCalledWith(2, '/auth/passkey', {
      challenge_id: OPTIONS.challenge_id,
      response: ASSERTION,
      device: { ...DEVICE, shared: false },
    });
    expect(outcome).toEqual({ status: 'signed_in', result: RESULT });
  });

  it('finishes through the auth core with the method "passkey"', async () => {
    await signInWithPasskey();
    expect(mockAccept).toHaveBeenCalledTimes(1);
    expect(mockAccept).toHaveBeenCalledWith(expect.objectContaining({ token: 'token-test-1' }), 'passkey');
  });

  it('sends the device secret the phone holds, when there is one', async () => {
    mockSecret.mockResolvedValue(SECRET);
    await signInWithPasskey();
    expect(mockPost).toHaveBeenLastCalledWith('/auth/passkey', expect.objectContaining({ device_secret: SECRET }));
  });

  it('sends the parked logouts first', async () => {
    await signInWithPasskey();
    expect(mockReplay.mock.invocationCallOrder[0]).toBeLessThan(mockPost.mock.invocationCallOrder[0]);
  });

  it('keeps every field name the portal reads: id, rawId, response.clientDataJSON, authenticatorData, signature, userHandle', async () => {
    await signInWithPasskey();
    const body = mockPost.mock.calls[1][1] as { response: typeof ASSERTION };
    expect(Object.keys(body.response).sort()).toEqual(expect.arrayContaining(['id', 'rawId', 'response', 'type']));
    expect(Object.keys(body.response.response).sort()).toEqual(['authenticatorData', 'clientDataJSON', 'signature', 'userHandle']);
  });

  it('falls back to the portal host when the options carry no rpId (the iOS module requires one)', async () => {
    const withoutRpId: Record<string, unknown> = { ...OPTIONS.options.publicKey };
    delete withoutRpId.rpId;
    mockPost.mockImplementation(async (path: string) =>
      path === '/auth/passkey/options'
        ? { data: { ...OPTIONS, options: { publicKey: withoutRpId } }, meta: {} }
        : { data: LOGIN, meta: {} },
    );
    await signInWithPasskey();
    expect(mockGet).toHaveBeenCalledWith({ ...withoutRpId, rpId: PASSKEY_RP_ID });
    expect(PASSKEY_RP_ID).toBe('portal.coracoraresorts.com');
  });

  it('passes allowCredentials through when the server sends them', async () => {
    const withList = { ...OPTIONS.options.publicKey, allowCredentials: [{ id: 'Y3JlZC1pZC10ZXN0', type: 'public-key', transports: ['internal'] }] };
    mockPost.mockImplementation(async (path: string) =>
      path === '/auth/passkey/options' ? { data: { ...OPTIONS, options: { publicKey: withList } }, meta: {} } : { data: LOGIN, meta: {} },
    );
    await signInWithPasskey();
    expect(mockGet).toHaveBeenCalledWith(withList);
  });

  describe('when the person cancels', () => {
    it.each([
      ['an iOS user cancel', { name: 'Error', code: 'ERR_USER_CANCELLED', message: 'User cancelled the passkey interaction' }],
      ['an Android user cancel', { code: 'Passkey Get', message: 'UserCancelled' }],
      ['a closed prompt on the web', { name: 'NotAllowedError', message: 'The operation was not allowed.' }],
      ['an abort', { name: 'AbortError', message: 'x' }],
    ])('%s is silent: no message and no sign-in call', async (_label, error) => {
      mockGet.mockRejectedValue(Object.assign(new Error(error.message), error));
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'cancelled' });
      expect(mockPost).toHaveBeenCalledTimes(1);
      expect(mockAccept).not.toHaveBeenCalled();
    });

    it('is silent when the library answers null', async () => {
      mockGet.mockResolvedValue(null);
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'cancelled' });
      expect(mockPost).toHaveBeenCalledTimes(1);
    });
  });

  describe('when something else goes wrong it shows one sentence', () => {
    it('says so when the phone holds no passkey for the portal', async () => {
      mockGet.mockRejectedValue(Object.assign(new Error('NoCredentials'), { code: 'Passkey Get' }));
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: PASSKEY_MESSAGES.none });
    });

    it('says so when the phone cannot use passkeys right now', async () => {
      mockGet.mockRejectedValue(Object.assign(new Error('Biometrics must be enabled'), { code: 'ERR_BIOMETRIC' }));
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: PASSKEY_MESSAGES.unavailable });
    });

    it('uses the generic sentence for an unknown native error, and never shows its text', async () => {
      mockGet.mockRejectedValue(new Error('internal detail 12345'));
      const outcome = await signInWithPasskey();
      expect(outcome).toEqual({ status: 'failed', message: MESSAGES.passkey });
      expect(JSON.stringify(outcome)).not.toContain('12345');
    });

    it("shows the server's sentence when it refuses the passkey (422)", async () => {
      mockPost.mockImplementation(async (path: string) => {
        if (path === '/auth/passkey/options') return { data: OPTIONS, meta: {} };
        throw new ApiError({ status: 422, code: 'validation_failed', reason: 'passkey_not_recognised', message: "That passkey isn't recognised." });
      });
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: "That passkey isn't recognised." });
    });

    it('says the method is not available when the server has it switched off (404 on options)', async () => {
      mockPost.mockRejectedValue(new ApiError({ status: 404, code: 'not_found', reason: 'passkey_unavailable', message: 'Passkeys are not available.' }));
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: MESSAGES.unavailable });
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('fails with the sentence when the options cannot be read', async () => {
      mockPost.mockResolvedValue({ data: { challenge_id: 'x' }, meta: {} });
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: MESSAGES.passkey });
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('does not post an answer that lacks what the portal reads', async () => {
      mockGet.mockResolvedValue({ id: 'abc', response: { clientDataJSON: 'x' } });
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: MESSAGES.passkey });
      expect(mockPost).toHaveBeenCalledTimes(1);
    });

    it('does not post an answer whose type is not "public-key" (the portal requires that type)', async () => {
      mockGet.mockResolvedValue({ ...ASSERTION, type: 'password' });
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: MESSAGES.passkey });
      expect(mockPost).toHaveBeenCalledTimes(1);
    });

    it('fills in type "public-key" when the library leaves it out, and sends the rest unchanged', async () => {
      const withoutType: Record<string, unknown> = { ...ASSERTION };
      delete withoutType.type;
      mockGet.mockResolvedValue(withoutType);
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'signed_in', result: RESULT });
      expect(mockPost).toHaveBeenLastCalledWith('/auth/passkey', expect.objectContaining({ response: ASSERTION }));
    });

    it('keeps the typed state: a lost connection says so', async () => {
      mockPost.mockRejectedValue(new ApiError({ status: 0, code: 'network', message: "Can't reach CoraFlow. Check your connection and try again." }));
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: "Can't reach CoraFlow. Check your connection and try again." });
    });

    it('does not throw when the auth core cannot keep the session', async () => {
      mockAccept.mockRejectedValue(new Error('secure store full'));
      await expect(signInWithPasskey()).resolves.toEqual({ status: 'failed', message: MESSAGES.passkey });
    });
  });
});

describe('classifyPasskeyError', () => {
  it.each([
    [{ message: 'UserCancelled' }, 'cancelled'],
    [{ message: 'Interrupted' }, 'cancelled'],
    [{ name: 'NotAllowedError' }, 'cancelled'],
    [{ message: 'NoCredentials' }, 'no_passkey'],
    [{ message: 'NotSupported' }, 'unavailable'],
    [{ message: 'NotConfigured' }, 'unavailable'],
    [{ message: 'Your Apple app site association is not properly configured.' }, 'unavailable'],
    [{ message: 'DomError: SecurityError - rp id mismatch' }, 'failed'],
    [null, 'failed'],
    ['text', 'failed'],
  ])('%j is %s', (error, kind) => {
    const value = error !== null && typeof error === 'object' ? Object.assign(new Error(String((error as { message?: string }).message ?? '')), error) : error;
    expect(classifyPasskeyError(value)).toBe(kind);
  });

  it('isPasskeyCancel is true only for a cancel', () => {
    expect(isPasskeyCancel(new Error('UserCancelled'))).toBe(true);
    expect(isPasskeyCancel(new Error('NoCredentials'))).toBe(false);
  });
});
