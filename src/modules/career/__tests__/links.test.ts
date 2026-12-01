import { mailtoLink, telLink, webLink } from '../links';

describe('mailtoLink', () => {
  it('links a plain address', () => {
    expect(mailtoLink('applicant01@example.test')).toBe('mailto:applicant01@example.test');
    expect(mailtoLink('  applicant01@example.test ')).toBe('mailto:applicant01@example.test');
  });

  it('refuses anything that is more than an address', () => {
    expect(mailtoLink('a@example.test?bcc=other@example.test')).toBeNull();
    expect(mailtoLink('a@example.test&cc=b@example.test')).toBeNull();
    expect(mailtoLink('a@example.test, b@example.test')).toBeNull();
    expect(mailtoLink('a b@example.test')).toBeNull();
    expect(mailtoLink('no address')).toBeNull();
    expect(mailtoLink(null)).toBeNull();
    expect(mailtoLink('')).toBeNull();
  });
});

describe('telLink', () => {
  it('keeps the digits and a leading plus', () => {
    expect(telLink('7000123')).toBe('tel:7000123');
    expect(telLink('+960 700-0123')).toBe('tel:+9607000123');
    expect(telLink('(960) 700 0123')).toBe('tel:9607000123');
  });

  it('refuses text with too few digits or far too many', () => {
    expect(telLink('123')).toBeNull();
    expect(telLink('call me')).toBeNull();
    expect(telLink('1'.repeat(25))).toBeNull();
    expect(telLink(null)).toBeNull();
  });
});

describe('webLink', () => {
  it('opens http and https addresses as they are', () => {
    expect(webLink('https://example.test/in/test-applicant')).toBe('https://example.test/in/test-applicant');
    expect(webLink('HTTP://example.test')).toBe('HTTP://example.test');
  });

  it('adds https to an address typed without a scheme', () => {
    expect(webLink('linkedin.com/in/test-applicant')).toBe('https://linkedin.com/in/test-applicant');
    expect(webLink('www.example.test')).toBe('https://www.example.test');
  });

  it('refuses every other scheme and text that is not an address', () => {
    for (const bad of [
      'javascript:alert(1)',
      'file:///etc/passwd',
      'tel:7000123',
      'mailto:a@example.test',
      'intent://scan/#Intent;scheme=zxing;end',
      'myapp://open',
      'data:text/html;base64,AAAA',
      'https://',
      'not an address',
      'example',
      '',
      '   ',
    ]) {
      expect(webLink(bad)).toBeNull();
    }
    expect(webLink(null)).toBeNull();
    expect(webLink('https://example.test/a b')).toBeNull();
  });
});
