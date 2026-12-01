import * as Crypto from 'expo-crypto';

import { VERIFIER_LENGTH, challengeFor, createVerifier, toBase64Url } from '../../methods/pkce';

/** RFC 7636 appendix B: the one published verifier and challenge pair. */
const RFC_VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const RFC_CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new Uint8Array([...text].map((char) => char.charCodeAt(0)));

describe('toBase64Url', () => {
  it.each([
    ['', ''],
    ['f', 'Zg'],
    ['fo', 'Zm8'],
    ['foo', 'Zm9v'],
    ['foob', 'Zm9vYg'],
    ['fooba', 'Zm9vYmE'],
    ['foobar', 'Zm9vYmFy'],
  ])('encodes the RFC 4648 vector %j without padding', (input, expected) => {
    expect(toBase64Url(ascii(input))).toBe(expected);
  });

  it('uses - and _ instead of + and /', () => {
    // 0xfb 0xff 0xbf is "+/+/" in the standard alphabet.
    expect(toBase64Url(bytes(0xfb, 0xff, 0xbf))).toBe('-_-_');
    expect(toBase64Url(bytes(0xfb, 0xff))).toBe('-_8');
  });
});

describe('challengeFor', () => {
  it('gives the RFC 7636 challenge for the RFC 7636 verifier (known vector)', async () => {
    await expect(challengeFor(RFC_VERIFIER)).resolves.toBe(RFC_CHALLENGE);
  });

  it('is base64url(sha256(verifier)): exactly 43 url-safe characters, no padding', async () => {
    const challenge = await challengeFor('a'.repeat(64));
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('is 43 characters for every verifier the app makes', async () => {
    for (let i = 0; i < 25; i += 1) {
      const challenge = await challengeFor(createVerifier());
      expect(challenge).toHaveLength(43);
      expect(challenge).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });

  it('hashes the verifier text with SHA-256 through expo-crypto', async () => {
    await challengeFor(RFC_VERIFIER);
    expect(Crypto.digestStringAsync).toHaveBeenCalledWith(Crypto.CryptoDigestAlgorithm.SHA256, RFC_VERIFIER, {
      encoding: Crypto.CryptoEncoding.BASE64,
    });
  });

  it('refuses a digest that is not 32 bytes long', async () => {
    (Crypto.digestStringAsync as jest.Mock).mockResolvedValueOnce('c2hvcnQ=');
    await expect(challengeFor(RFC_VERIFIER)).rejects.toThrow();
  });
});

describe('createVerifier', () => {
  it('is 64 url-safe characters (the server accepts 43 to 128)', () => {
    const verifier = createVerifier();
    expect(VERIFIER_LENGTH).toBe(64);
    expect(verifier).toHaveLength(64);
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
  });

  it('is made from 48 random bytes of expo-crypto, so it carries 384 bits', () => {
    (Crypto.getRandomBytes as jest.Mock).mockReturnValueOnce(new Uint8Array(48).fill(0xfb));
    const verifier = createVerifier();
    expect(Crypto.getRandomBytes).toHaveBeenCalledWith(48);
    expect(verifier).toBe('-_v7'.repeat(16));
  });

  it('is different every time', () => {
    const seen = new Set(Array.from({ length: 50 }, () => createVerifier()));
    expect(seen.size).toBe(50);
  });
});
