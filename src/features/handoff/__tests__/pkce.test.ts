import { createHash } from 'node:crypto';

import { challengeFromVerifier, createPkce, createVerifier } from '../pkce';

describe('createVerifier', () => {
  it('makes 43 characters from the base64url alphabet', async () => {
    const verifier = await createVerifier();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('makes a different one every time', async () => {
    const seen = new Set(await Promise.all(Array.from({ length: 20 }, () => createVerifier())));
    expect(seen.size).toBe(20);
  });
});

describe('challengeFromVerifier', () => {
  it('matches the example of RFC 7636 appendix B', async () => {
    const challenge = await challengeFromVerifier('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('is the unpadded base64url of the SHA-256, always 43 characters', async () => {
    for (let i = 0; i < 10; i += 1) {
      const verifier = await createVerifier();
      const expected = createHash('sha256').update(verifier, 'utf8').digest('base64url');
      const challenge = await challengeFromVerifier(verifier);
      expect(challenge).toBe(expected);
      expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    }
  });
});

describe('createPkce', () => {
  it('returns a verifier and the challenge that belongs to it', async () => {
    const pair = await createPkce();
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pair.challenge).toBe(await challengeFromVerifier(pair.verifier));
  });
});
