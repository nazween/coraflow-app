import { ApiError, api } from '@/lib/api';
import { acceptLogin, currentDeviceSecret, isPhoneSharedMode, replayPendingLogouts } from '@/lib/auth';
import { getDeviceInfo } from '@/lib/device';

import {
  MESSAGES,
  SigninCancelled,
  SigninFailure,
  deviceFields,
  failureMessage,
  finishSignin,
  postSignin,
  replayFirst,
  runSignin,
} from '../../methods/request';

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
const mockAccept = acceptLogin as jest.Mock;
const mockSecret = currentDeviceSecret as jest.Mock;
const mockShared = isPhoneSharedMode as jest.Mock;
const mockReplay = replayPendingLogouts as jest.Mock;
const mockDevice = getDeviceInfo as jest.Mock;

const SECRET = 'a'.repeat(64);

const DEVICE = { id: 'device-test-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' };

const LOGIN = {
  token: 'token-test-1',
  token_type: 'Bearer',
  forced: null,
  device_secret: null,
  shared_device: false,
  user: { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' },
};

beforeEach(() => {
  mockDevice.mockResolvedValue(DEVICE);
  mockSecret.mockResolvedValue(null);
  mockShared.mockReturnValue(false);
  mockReplay.mockResolvedValue(undefined);
});

describe('deviceFields', () => {
  it('sends the device block with the phone shared flag', async () => {
    await expect(deviceFields()).resolves.toEqual({ device: { ...DEVICE, shared: false } });
  });

  it('adds the device secret this phone holds, so the server replaces its trust row', async () => {
    mockSecret.mockResolvedValue(SECRET);
    await expect(deviceFields()).resolves.toEqual({ device: { ...DEVICE, shared: false }, device_secret: SECRET });
  });

  it('asks for the secret of whoever signed in last, with no staff id', async () => {
    await deviceFields();
    expect(mockSecret).toHaveBeenCalledWith();
  });

  it('leaves out a secret of the wrong length, which the server would refuse the whole sign-in for', async () => {
    mockSecret.mockResolvedValue('short');
    expect(await deviceFields()).not.toHaveProperty('device_secret');
  });

  it('reports a phone switched to shared mode', async () => {
    mockShared.mockReturnValue(true);
    expect((await deviceFields()).device.shared).toBe(true);
  });
});

describe('replayFirst', () => {
  it('sends the parked logouts first', async () => {
    await replayFirst();
    expect(mockReplay).toHaveBeenCalledTimes(1);
  });

  it('never fails the sign-in', async () => {
    mockReplay.mockRejectedValue(new Error('offline'));
    await expect(replayFirst()).resolves.toBeUndefined();
  });

  it('waits at most four seconds', async () => {
    jest.useFakeTimers();
    try {
      mockReplay.mockReturnValue(new Promise(() => undefined));
      let done = false;
      void replayFirst().then(() => {
        done = true;
      });
      await jest.advanceTimersByTimeAsync(3_900);
      expect(done).toBe(false);
      await jest.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('postSignin and finishSignin', () => {
  it('posts the body and reads the login payload', async () => {
    mockPost.mockResolvedValue({ data: LOGIN, meta: {} });
    const payload = await postSignin('/auth/apple', { a: 1 });
    expect(mockPost).toHaveBeenCalledWith('/auth/apple', { a: 1 });
    expect(payload.token).toBe('token-test-1');
  });

  it('turns an answer without a token into an error', async () => {
    mockPost.mockResolvedValue({ data: { user: LOGIN.user }, meta: {} });
    await expect(postSignin('/auth/apple', {})).rejects.toBeInstanceOf(ApiError);
  });

  it('hands the payload to the auth core with the method', async () => {
    mockPost.mockResolvedValue({ data: LOGIN, meta: {} });
    mockAccept.mockResolvedValue({ user: LOGIN.user, forced: null, sharedDevice: false, method: 'google' });
    await finishSignin('/auth/social/redeem', {}, 'google');
    expect(mockAccept).toHaveBeenCalledWith(expect.objectContaining({ token: 'token-test-1' }), 'google');
  });
});

describe('failureMessage', () => {
  const apiError = (status: number, code: string, message: string) => new ApiError({ status, code, message });

  it('shows the server sentence of a 422 and a 400', () => {
    expect(failureMessage(apiError(422, 'validation_failed', 'No staff account is linked to this email.'), 'fallback')).toBe(
      'No staff account is linked to this email.',
    );
    expect(failureMessage(apiError(400, 'bad_request', 'Something went wrong. You can try again.'), 'fallback')).toBe(
      'Something went wrong. You can try again.',
    );
  });

  it('shows the client sentence when there is no connection', () => {
    expect(failureMessage(apiError(0, 'network', "Can't reach CoraFlow. Check your connection and try again."), 'fallback')).toBe(
      "Can't reach CoraFlow. Check your connection and try again.",
    );
    expect(failureMessage(apiError(0, 'timeout', 'This is taking too long.'), 'fallback')).toBe('This is taking too long.');
  });

  it('says "not available" for the 404 of a switched-off method and "too many tries" for a 429', () => {
    expect(failureMessage(apiError(404, 'not_found', 'Passkeys are not available.'), 'fallback')).toBe(MESSAGES.unavailable);
    expect(failureMessage(apiError(429, 'rate_limited', 'x'), 'fallback')).toBe(MESSAGES.tooMany);
  });

  it('uses the method fallback for a server error and for anything that is not an ApiError', () => {
    expect(failureMessage(apiError(500, 'server_error', 'Internal details'), 'fallback')).toBe('fallback');
    expect(failureMessage(new Error('boom with a secret'), 'fallback')).toBe('fallback');
    expect(failureMessage('text', 'fallback')).toBe('fallback');
  });

  it('uses the message of a SigninFailure as it is', () => {
    expect(failureMessage(new SigninFailure('No passkey was found.'), 'fallback')).toBe('No passkey was found.');
  });
});

describe('runSignin', () => {
  it('answers signed_in with the result', async () => {
    const result = { user: LOGIN.user, forced: null, sharedDevice: false, method: 'passkey' as const };
    await expect(runSignin('fallback', async () => result)).resolves.toEqual({ status: 'signed_in', result });
  });

  it('answers cancelled for a cancel, and for a sign-in a newer one replaced', async () => {
    await expect(
      runSignin('fallback', async () => {
        throw new SigninCancelled();
      }),
    ).resolves.toEqual({ status: 'cancelled' });
    await expect(
      runSignin('fallback', async () => {
        throw new ApiError({ status: 0, code: 'aborted', message: 'The sign-in was replaced by a newer one.' });
      }),
    ).resolves.toEqual({ status: 'cancelled' });
  });

  it('answers failed with one sentence, and never lets an error escape', async () => {
    await expect(
      runSignin('fallback', async () => {
        throw new Error('anything');
      }),
    ).resolves.toEqual({ status: 'failed', message: 'fallback' });
  });
});
