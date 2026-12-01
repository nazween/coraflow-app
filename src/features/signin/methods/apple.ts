/**
 * Sign in with Apple, on the phone itself (parity AUTH-05). iOS only.
 *
 *   1. rawNonce = 32 random bytes in hex. The request carries SHA-256(rawNonce) in hex as its nonce; Apple puts that
 *      hash into the identity token.
 *   2. AppleAuthentication.signInAsync shows the system sheet and gives back an identity token.
 *   3. POST /auth/apple {identity_token, nonce: rawNonce, device, device_secret?}. The portal checks Apple's signature
 *      and that the token's nonce is the SHA-256 of the raw nonce it was just given, so a token captured elsewhere or
 *      earlier cannot be replayed.
 *
 * Only the e-mail scope is asked for: the portal matches a staff account by the (verified) address, and needs no name.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';

import { MESSAGES, SigninCancelled, SigninFailure, deviceFields, finishSignin, replayFirst, runSignin, type SigninOutcome } from './request';

/** Random bytes in the raw nonce: 64 hex characters, the portal accepts 16 to 128. */
const NONCE_BYTES = 32;

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** A new raw nonce: 64 random hex characters. It goes to the portal; only its hash goes to Apple. */
export function createNonce(): string {
  return toHex(Crypto.getRandomBytes(NONCE_BYTES));
}

/** The nonce Apple is given: the lowercase hex SHA-256 of the raw nonce, which is what the identity token will carry. */
export function hashNonce(rawNonce: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
}

/** True when the person closed the Apple sheet. expo-apple-authentication rejects with the code ERR_REQUEST_CANCELED. */
export function isAppleCancel(error: unknown): boolean {
  const record = (error ?? {}) as Record<string, unknown>;
  const text = [record.code, record.name, record.message].filter((part): part is string => typeof part === 'string').join(' ');
  return /ERR_REQUEST_CANCELED|cancel/i.test(text);
}

/**
 * The whole Apple sign-in. Resolves with an outcome and never throws: closing the sheet is `cancelled` (nothing to
 * show), every other problem is `failed` with one sentence (the portal's own for a refusal, such as no staff account).
 */
export function signInWithApple(): Promise<SigninOutcome> {
  return runSignin(MESSAGES.apple, async () => {
    const rawNonce = createNonce();
    const nonce = await hashNonce(rawNonce);
    await replayFirst();

    let credential: AppleAuthentication.AppleAuthenticationCredential;
    try {
      credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
        nonce,
      });
    } catch (error) {
      if (isAppleCancel(error)) throw new SigninCancelled();
      throw error;
    }

    if (typeof credential.identityToken !== 'string' || credential.identityToken === '') {
      throw new SigninFailure(MESSAGES.apple);
    }

    return finishSignin(
      '/auth/apple',
      { identity_token: credential.identityToken, nonce: rawNonce, ...(await deviceFields()) },
      'apple',
    );
  });
}
