import { Platform } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Passkeys from 'react-native-passkeys';

import { isBiometricAvailable } from '@/lib/auth';

import { isAppleAvailable, isPasskeySupported } from '../../methods/support';

jest.mock('@/lib/auth', () => ({
  isBiometricAvailable: jest.fn(async () => true),
}));

const mockSupported = Passkeys.isSupported as jest.Mock;
const mockBiometric = isBiometricAvailable as jest.Mock;
const mockAppleAvailable = AppleAuthentication.isAvailableAsync as jest.Mock;

let platform: { restore(): void } | null = null;
function useOs(os: 'ios' | 'android') {
  platform = jest.replaceProperty(Platform, 'OS', os);
}

afterEach(() => {
  platform?.restore();
  platform = null;
});

describe('isPasskeySupported', () => {
  it('is false when the passkey library says the phone cannot', async () => {
    mockSupported.mockReturnValue(false);
    useOs('android');
    await expect(isPasskeySupported()).resolves.toBe(false);
  });

  it('is true on an Android phone that supports passkeys', async () => {
    mockSupported.mockReturnValue(true);
    useOs('android');
    await expect(isPasskeySupported()).resolves.toBe(true);
    expect(mockBiometric).not.toHaveBeenCalled();
  });

  it('needs Face ID or Touch ID on an iPhone, because the native module refuses without it', async () => {
    mockSupported.mockReturnValue(true);
    useOs('ios');
    mockBiometric.mockResolvedValueOnce(true);
    await expect(isPasskeySupported()).resolves.toBe(true);
    mockBiometric.mockResolvedValueOnce(false);
    await expect(isPasskeySupported()).resolves.toBe(false);
  });

  it('is false, not an error, when a check throws', async () => {
    mockSupported.mockImplementation(() => {
      throw new Error('native module missing');
    });
    useOs('ios');
    await expect(isPasskeySupported()).resolves.toBe(false);
  });
});

describe('isAppleAvailable', () => {
  it('is false on Android without asking the system', async () => {
    useOs('android');
    await expect(isAppleAvailable()).resolves.toBe(false);
    expect(mockAppleAvailable).not.toHaveBeenCalled();
  });

  it('follows the system on an iPhone', async () => {
    useOs('ios');
    mockAppleAvailable.mockResolvedValueOnce(true);
    await expect(isAppleAvailable()).resolves.toBe(true);
    mockAppleAvailable.mockResolvedValueOnce(false);
    await expect(isAppleAvailable()).resolves.toBe(false);
  });

  it('is false, not an error, when the check rejects', async () => {
    useOs('ios');
    mockAppleAvailable.mockRejectedValueOnce(new Error('unavailable'));
    await expect(isAppleAvailable()).resolves.toBe(false);
  });
});
