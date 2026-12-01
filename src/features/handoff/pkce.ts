import * as Crypto from 'expo-crypto';

/**
 * The two PKCE helpers of the launch hand-off (RFC 7636, method S256). The portal wants a 43-character
 * base64url challenge (the SHA-256 of the verifier) when it hands out the one-time code, and the verifier itself
 * when the code is redeemed.
 *
 * The sign-in methods task may ship its own copy as src/features/signin/methods/pkce.ts; this one stays local so
 * that the hand-off does not depend on it.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** 43 characters is the shortest verifier RFC 7636 allows: 258 bits when every character is random. */
const VERIFIER_LENGTH = 43;

export interface Pkce {
  /** Stays inside the app until the code is redeemed. */
  verifier: string;
  /** Goes to the portal in the URL. */
  challenge: string;
}

/** A random verifier: 43 characters of the base64url alphabet. 256 is a multiple of 64, so `byte & 63` is unbiased. */
export async function createVerifier(): Promise<string> {
  const bytes = await Crypto.getRandomBytesAsync(VERIFIER_LENGTH);
  let verifier = '';
  for (let i = 0; i < VERIFIER_LENGTH; i += 1) verifier += ALPHABET[bytes[i] & 63];
  return verifier;
}

/** The unpadded base64url SHA-256 of the verifier, always 43 characters. */
export async function challengeFromVerifier(verifier: string): Promise<string> {
  const base64 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function createPkce(): Promise<Pkce> {
  const verifier = await createVerifier();
  return { verifier, challenge: await challengeFromVerifier(verifier) };
}
