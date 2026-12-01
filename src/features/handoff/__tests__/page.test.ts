import { isMigrateAnswer, isMigratePage, isSameOrigin, migrateUrl, originOf, parseMigrateBody } from '../page';

const CODE = 'a1'.repeat(32); // 64 hex characters, like the portal's codes

describe('parseMigrateBody', () => {
  it('reads the code of the portal answer', () => {
    expect(parseMigrateBody(JSON.stringify({ code: CODE }))).toBe(CODE);
  });

  it('copes with the white space innerText may add', () => {
    expect(parseMigrateBody(`\n  {"code": "${CODE}"}\n`)).toBe(CODE);
  });

  it('answers null for {"code": null}', () => {
    expect(parseMigrateBody('{"code":null}')).toBeNull();
  });

  it.each([
    ['nothing', null],
    ['an empty page', ''],
    ['a login page', 'Sign in\nStaff ID\nPassword\nForgot password?'],
    ['an HTML document', '<!DOCTYPE html><html><body>Login</body></html>'],
    ['a JSON array', '[1,2]'],
    ['a JSON string', '"abc"'],
    ['an object without a code', '{"other":1}'],
    ['a number as code', '{"code":123}'],
    ['an empty code', '{"code":""}'],
    ['a short code', '{"code":"abc"}'],
    ['a code with spaces', `{"code":"${CODE} extra"}`],
    ['a code that is too long', `{"code":"${'a'.repeat(201)}"}`],
    ['a huge page', 'x'.repeat(10_000)],
  ])('answers null for %s', (_label, text) => {
    expect(parseMigrateBody(text)).toBeNull();
  });
});

describe('migrateUrl', () => {
  const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

  it('puts the challenge on the migrate route of the portal', () => {
    expect(migrateUrl('https://portal.example.test', challenge)).toBe(
      `https://portal.example.test/auth/app/migrate?challenge=${challenge}`,
    );
  });

  it('ignores a trailing slash of the base', () => {
    expect(migrateUrl('https://portal.example.test/', challenge)).toBe(
      `https://portal.example.test/auth/app/migrate?challenge=${challenge}`,
    );
  });
});

describe('originOf and isSameOrigin', () => {
  it('reads scheme and host without the URL class', () => {
    expect(originOf('https://Portal.Example.test/auth/app/migrate?x=1#y')).toBe('https://portal.example.test');
    expect(originOf('http://localhost:8000/x')).toBe('http://localhost:8000');
  });

  it('answers null for anything that is not an http(s) URL', () => {
    expect(originOf(undefined)).toBeNull();
    expect(originOf('')).toBeNull();
    expect(originOf('about:blank')).toBeNull();
    expect(originOf('javascript:alert(1)')).toBeNull();
    expect(originOf('portal.example.test/x')).toBeNull();
  });

  it('accepts the portal and refuses every other origin', () => {
    const base = 'https://portal.example.test';
    expect(isSameOrigin('https://portal.example.test/login', base)).toBe(true);
    expect(isSameOrigin('https://PORTAL.example.test', base)).toBe(true);
    expect(isSameOrigin('http://portal.example.test/login', base)).toBe(false);
    expect(isSameOrigin('https://portal.example.test.evil.test/', base)).toBe(false);
    expect(isSameOrigin('https://portal.example.test@evil.test/', base)).toBe(false);
    expect(isSameOrigin('https://evil.test/portal.example.test', base)).toBe(false);
    expect(isSameOrigin('https://portal.example.test:8443/', base)).toBe(false);
    expect(isSameOrigin(undefined, base)).toBe(false);
  });
});

describe('isMigrateAnswer', () => {
  it('is true for the portal answer, with a code or with null', () => {
    expect(isMigrateAnswer(JSON.stringify({ code: CODE }))).toBe(true);
    expect(isMigrateAnswer('{"code":null}')).toBe(true);
    expect(isMigrateAnswer(' {"code": "short"} ')).toBe(true);
  });

  it('is false for every other page', () => {
    for (const text of [null, undefined, '', 'Sign in\nStaff ID', '<html></html>', '[]', 'null', '{}', '{"code":7}', `{"code":"${'x'.repeat(5000)}"}`]) {
      expect(isMigrateAnswer(text)).toBe(false);
    }
  });
});

describe('isMigratePage', () => {
  const BASE = 'https://portal.example.test';

  it('is true for the migrate page with any query or fragment', () => {
    expect(isMigratePage(`${BASE}/auth/app/migrate`, BASE)).toBe(true);
    expect(isMigratePage(`${BASE}/auth/app/migrate?challenge=abc&__cf_chl_rt_tk=x`, BASE)).toBe(true);
    expect(isMigratePage(`${BASE}/auth/app/migrate/#top`, BASE)).toBe(true);
  });

  it('is false for another page of the portal and for another origin', () => {
    expect(isMigratePage(`${BASE}/login`, BASE)).toBe(false);
    expect(isMigratePage(`${BASE}/auth/app/migrate-other`, BASE)).toBe(false);
    expect(isMigratePage('https://evil.test/auth/app/migrate', BASE)).toBe(false);
    expect(isMigratePage(undefined, BASE)).toBe(false);
  });
});
