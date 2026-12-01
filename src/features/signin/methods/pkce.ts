/**
 * The PKCE pair of the Google sign-in (RFC 7636, method S256), which is also what the portal checks in
 * SocialFlow::takeAppCode: the app keeps a random `verifier`, sends only its `challenge` to the browser flow, and
 * shows the verifier to the server once, when it trades the one-time code for a token. A code stolen from the
 * return link is therefore useless without the verifier, which never leaves the phone before that call.
 */
import * as Crypto from 'expo-crypto';

/** Random bytes in a verifier. 48 bytes are exactly 64 base64url characters, with no padding. */
const VERIFIER_BYTES = 48;

/** Characters of a verifier. The portal accepts 43 to 128. */
export const VERIFIER_LENGTH = 64;

/** Characters of a challenge: 32 bytes of SHA-256 in base64url without padding. The portal requires exactly 43. */
export const CHALLENGE_LENGTH = 43;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Bytes as base64url without padding (RFC 4648 section 5). Written out so that it does not depend on btoa. */
export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const rest = bytes.length - i;
    const n = (bytes[i] << 16) | ((rest > 1 ? bytes[i + 1] : 0) << 8) | (rest > 2 ? bytes[i + 2] : 0);
    out += ALPHABET[(n >> 18) & 63] + ALPHABET[(n >> 12) & 63];
    if (rest > 1) out += ALPHABET[(n >> 6) & 63];
    if (rest > 2) out += ALPHABET[n & 63];
  }
  return out;
}

/** A new verifier: 64 random url-safe characters. */
export function createVerifier(): string {
  return toBase64Url(Crypto.getRandomBytes(VERIFIER_BYTES));
}

/** The challenge for a verifier: base64url(SHA-256(verifier)), exactly 43 characters. */
export async function challengeFor(verifier: string): Promise<string> {
  const standard = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  });
  const challenge = standard.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (challenge.length !== CHALLENGE_LENGTH) {
    throw new Error('The challenge is not 43 characters long.');
  }
  return challenge;
}
