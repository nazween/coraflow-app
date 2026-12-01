import { createHash } from 'node:crypto';
import { Linking, Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';

import { ApiError, api } from '@/lib/api';
import { acceptLogin, currentDeviceSecret, replayPendingLogouts } from '@/lib/auth';
import { getDeviceInfo } from '@/lib/device';

import { GOOGLE_RETURN_URL, LATE_LINK_MS, codeFromReturnUrl, googleStartUrl, signInWithGoogle } from '../../methods/google';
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
const mockOpen = WebBrowser.openAuthSessionAsync as jest.Mock;
const mockAccept = acceptLogin as jest.Mock;
const mockSecret = currentDeviceSecret as jest.Mock;
const mockReplay = replayPendingLogouts as jest.Mock;

const DEVICE = { id: 'device-test-1', name: 'Test Phone', platform: 'ios', app_version: '3.0.0', os_version: '18.0' };
const SECRET = 'd'.repeat(64);
const CODE = 'one-time-code-test-0001';

const LOGIN = {
  token: 'token-test-1',
  token_type: 'Bearer',
  forced: null,
  device_secret: null,
  shared_device: false,
  user: { id: 7, staff_id: 'TEST0001', name: 'Test Person', role: 'Employee', department: 'Front Office', position: 'Agent', avatar_url: '' },
};
const RESULT = { user: LOGIN.user, forced: null, sharedDevice: false, method: 'google' as const };

/** 48 fixed bytes, so that the verifier of a test is known. */
const FIXED_BYTES = new Uint8Array(48).map((_, i) => (i * 5 + 1) % 256);

const expectedChallenge = (verifier: string) => createHash('sha256').update(verifier, 'utf8').digest('base64url');

beforeEach(() => {
  (getDeviceInfo as jest.Mock).mockResolvedValue(DEVICE);
  mockSecret.mockResolvedValue(null);
  mockReplay.mockResolvedValue(undefined);
  mockAccept.mockResolvedValue(RESULT);
  mockOpen.mockResolvedValue({ type: 'success', url: `${GOOGLE_RETURN_URL}?code=${CODE}` });
  mockPost.mockResolvedValue({ data: LOGIN, meta: {} });
});

describe('signInWithGoogle', () => {
  it('opens the portal start page with the challenge, and the return link coraflow://signin', async () => {
    await signInWithGoogle();

    expect(mockOpen).toHaveBeenCalledTimes(1);
    const [url, returnUrl] = mockOpen.mock.calls[0] as [string, string];
    expect(returnUrl).toBe('coraflow://signin');
    expect(url).toMatch(/^https:\/\/portal\.coracoraresorts\.com\/auth\/app\/google\/start\?challenge=[A-Za-z0-9_-]{43}$/);
  });

  it('makes a 64-character verifier, and the challenge in the URL is base64url(sha256(verifier)), 43 characters', async () => {
    (Crypto.getRandomBytes as jest.Mock).mockReturnValueOnce(FIXED_BYTES);
    await signInWithGoogle();

    const body = mockPost.mock.calls[0][1] as { verifier: string };
    expect(body.verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
    const url = mockOpen.mock.calls[0][0] as string;
    const challenge = (/challenge=([^&]+)$/.exec(url) as RegExpExecArray)[1];
    expect(challenge).toHaveLength(43);
    expect(challenge).toBe(expectedChallenge(body.verifier));
  });

  it('keeps the verifier in the app until the redeem call: it is not in the opened URL or the return link', async () => {
    (Crypto.getRandomBytes as jest.Mock).mockReturnValueOnce(FIXED_BYTES);
    const verifier = Buffer.from(FIXED_BYTES).toString('base64url');
    expect(verifier).toHaveLength(64);

    // When the browser opens, nothing has been sent yet and the verifier is not in what the browser gets.
    mockOpen.mockImplementationOnce(async (url: string, returnUrl: string) => {
      expect(mockPost).not.toHaveBeenCalled();
      expect(url).not.toContain(verifier);
      expect(returnUrl).not.toContain(verifier);
      return { type: 'success', url: `${GOOGLE_RETURN_URL}?code=${CODE}` };
    });
    await signInWithGoogle();

    // Exactly one call carries it: the redeem.
    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/auth/social/redeem', expect.objectContaining({ verifier }));
  });

  it('on return calls POST /auth/social/redeem with {code, verifier, device}', async () => {
    const outcome = await signInWithGoogle();

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith('/auth/social/redeem', {
      code: CODE,
      verifier: expect.stringMatching(/^[A-Za-z0-9_-]{64}$/),
      device: { ...DEVICE, shared: false },
    });
    expect(outcome).toEqual({ status: 'signed_in', result: RESULT });
  });

  it('finishes through the auth core with the method "google"', async () => {
    await signInWithGoogle();
    expect(mockAccept).toHaveBeenCalledWith(expect.objectContaining({ token: 'token-test-1' }), 'google');
  });

  it('sends the device secret the phone holds, when there is one', async () => {
    mockSecret.mockResolvedValue(SECRET);
    await signInWithGoogle();
    expect(mockPost).toHaveBeenCalledWith('/auth/social/redeem', expect.objectContaining({ device_secret: SECRET }));
  });

  it('uses a new verifier every time', async () => {
    await signInWithGoogle();
    await signInWithGoogle();
    const first = (mockPost.mock.calls[0][1] as { verifier: string }).verifier;
    const second = (mockPost.mock.calls[1][1] as { verifier: string }).verifier;
    expect(first).not.toBe(second);
  });

  describe('when the person closes the browser', () => {
    it.each(['cancel', 'dismiss', 'locked', 'opened'])('a "%s" result is silent and makes no sign-in call', async (type) => {
      mockOpen.mockResolvedValue({ type });
      await expect(signInWithGoogle()).resolves.toEqual({ status: 'cancelled' });
      expect(mockPost).not.toHaveBeenCalled();
      expect(mockAccept).not.toHaveBeenCalled();
    });
  });

  describe('when it goes wrong it shows one sentence', () => {
    it('shows the portal sentence of a 422 banner as the error', async () => {
      mockPost.mockRejectedValue(
        new ApiError({
          status: 422,
          code: 'validation_failed',
          reason: 'no_staff_account',
          message: 'No staff account is linked to this Google address. Sign in with your password.',
        }),
      );
      await expect(signInWithGoogle()).resolves.toEqual({
        status: 'failed',
        message: 'No staff account is linked to this Google address. Sign in with your password.',
      });
    });

    it('shows the expired-link sentence of the portal', async () => {
      mockPost.mockRejectedValue(
        new ApiError({ status: 422, code: 'validation_failed', message: 'This sign-in link has expired. Try again.', fields: { code: ['This sign-in link has expired. Try again.'] } }),
      );
      await expect(signInWithGoogle()).resolves.toEqual({ status: 'failed', message: 'This sign-in link has expired. Try again.' });
    });

    it('fails when the return link carries no code', async () => {
      mockOpen.mockResolvedValue({ type: 'success', url: GOOGLE_RETURN_URL });
      await expect(signInWithGoogle()).resolves.toEqual({ status: 'failed', message: MESSAGES.google });
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('fails when the browser cannot be opened', async () => {
      mockOpen.mockRejectedValue(new Error('ERR_WEB_BROWSER_BLOCKED internal detail'));
      const outcome = await signInWithGoogle();
      expect(outcome).toEqual({ status: 'failed', message: MESSAGES.google });
      expect(mockPost).not.toHaveBeenCalled();
    });

    it('uses the generic sentence for a server error', async () => {
      mockPost.mockRejectedValue(new ApiError({ status: 500, code: 'server_error', message: 'Something broke.' }));
      await expect(signInWithGoogle()).resolves.toEqual({ status: 'failed', message: MESSAGES.google });
    });

    it('says so when the connection is lost at redeem', async () => {
      mockPost.mockRejectedValue(new ApiError({ status: 0, code: 'network', message: "Can't reach CoraFlow. Check your connection and try again." }));
      await expect(signInWithGoogle()).resolves.toEqual({ status: 'failed', message: "Can't reach CoraFlow. Check your connection and try again." });
    });
  });
});

describe('the return link on Android', () => {
  type UrlHandler = (event: { url: string }) => void;
  let handler: UrlHandler | null;
  let remove: jest.Mock;
  let platform: { restore(): void } | null = null;

  beforeEach(() => {
    handler = null;
    remove = jest.fn();
    (Linking.addEventListener as jest.Mock).mockImplementation((_name: string, listener: UrlHandler) => {
      handler = listener;
      return { remove };
    });
    platform = jest.replaceProperty(Platform, 'OS', 'android');
  });

  afterEach(() => {
    platform?.restore();
    platform = null;
    (Linking.addEventListener as jest.Mock).mockImplementation(() => ({ remove: jest.fn() }));
  });

  const link = `${GOOGLE_RETURN_URL}?code=${CODE}`;

  it('uses the link when the browser says "closed" a moment before the link arrives', async () => {
    mockOpen.mockImplementationOnce(async () => {
      setTimeout(() => handler?.({ url: link }), 20);
      return { type: 'dismiss' };
    });
    const outcome = await signInWithGoogle();

    expect(outcome).toEqual({ status: 'signed_in', result: RESULT });
    expect(mockPost).toHaveBeenCalledWith('/auth/social/redeem', expect.objectContaining({ code: CODE }));
  });

  it('uses the link when it arrived while the browser was still open and the result says "dismiss"', async () => {
    mockOpen.mockImplementationOnce(async () => {
      handler?.({ url: link });
      return { type: 'dismiss' };
    });
    await expect(signInWithGoogle()).resolves.toEqual({ status: 'signed_in', result: RESULT });
  });

  it('ignores a link that is not ours', async () => {
    jest.useFakeTimers();
    try {
      mockOpen.mockImplementationOnce(async () => {
        handler?.({ url: 'coraflow://other?code=zzz' });
        return { type: 'dismiss' };
      });
      const pending = signInWithGoogle();
      await jest.advanceTimersByTimeAsync(LATE_LINK_MS + 100);
      await expect(pending).resolves.toEqual({ status: 'cancelled' });
      expect(mockPost).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('is a silent cancel when no link comes within a moment, and stops listening', async () => {
    jest.useFakeTimers();
    try {
      mockOpen.mockResolvedValueOnce({ type: 'dismiss' });
      const pending = signInWithGoogle();
      await jest.advanceTimersByTimeAsync(LATE_LINK_MS - 100);
      expect(remove).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(200);
      await expect(pending).resolves.toEqual({ status: 'cancelled' });
      expect(mockPost).not.toHaveBeenCalled();
      expect(remove).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('takes a normal success result at once, without waiting', async () => {
    await expect(signInWithGoogle()).resolves.toEqual({ status: 'signed_in', result: RESULT });
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('the return link on iOS', () => {
  it('does not wait after the person closes the browser: the result is final', async () => {
    jest.useFakeTimers();
    try {
      mockOpen.mockResolvedValueOnce({ type: 'cancel' });
      const outcome = await signInWithGoogle();
      expect(outcome).toEqual({ status: 'cancelled' });
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('googleStartUrl', () => {
  it('is the portal start page with the challenge only', () => {
    expect(googleStartUrl('abc_DEF-123')).toBe('https://portal.coracoraresorts.com/auth/app/google/start?challenge=abc_DEF-123');
  });
});

describe('codeFromReturnUrl', () => {
  it.each([
    ['coraflow://signin?code=abc123', 'abc123'],
    ['coraflow://signin?code=abc123&extra=1', 'abc123'],
    ['coraflow://signin?extra=1&code=abc123', 'abc123'],
    ['coraflow://signin/?code=abc123', 'abc123'],
    ['CORAFLOW://signin?code=abc123', 'abc123'],
    ['coraflow://signin?code=a%2Fb', 'a/b'],
    ['coraflow://signin?code=abc123#fragment', 'abc123'],
  ])('reads the code of %s', (url, code) => {
    expect(codeFromReturnUrl(url)).toBe(code);
  });

  it.each([
    ['no query', 'coraflow://signin'],
    ['no code', 'coraflow://signin?state=1'],
    ['an empty code', 'coraflow://signin?code='],
    ['another host of the app', 'coraflow://other?code=abc'],
    ['another scheme', 'https://evil.test/signin?code=abc'],
    ['a malformed escape', 'coraflow://signin?code=%E0%A4%A'],
    ['a code over 200 characters', `coraflow://signin?code=${'a'.repeat(201)}`],
    ['no text at all', undefined],
  ])('is null for %s', (_label, url) => {
    expect(codeFromReturnUrl(url)).toBeNull();
  });
});
