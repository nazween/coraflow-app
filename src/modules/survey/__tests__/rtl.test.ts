import { containsThaana, directionOf } from '../rtl';

/** "dhivehi" written in Thaana letters (U+078B U+07A8 U+0788 U+07AC U+0780 U+07A8). */
const DHIVEHI = 'ދިވެހި';

describe('containsThaana', () => {
  it('is true for Dhivehi text', () => {
    expect(containsThaana(DHIVEHI)).toBe(true);
  });

  it('is true when one Thaana letter is mixed into Latin text', () => {
    expect(containsThaana('More hot water ހ please')).toBe(true);
  });

  it('includes both ends of the block, U+0780 and U+07BF', () => {
    expect(containsThaana('ހ')).toBe(true);
    expect(containsThaana('޿')).toBe(true);
  });

  it('is false just outside the block, U+077F and U+07C0', () => {
    expect(containsThaana('ݿ')).toBe(false);
    expect(containsThaana('߀')).toBe(false);
  });

  it('is false for English, Bangla, Arabic, digits and nothing', () => {
    expect(containsThaana('More hot water in the block.')).toBe(false);
    expect(containsThaana('আমি')).toBe(false);
    expect(containsThaana('مرحبا')).toBe(false);
    expect(containsThaana('12345')).toBe(false);
    expect(containsThaana('')).toBe(false);
    expect(containsThaana(null)).toBe(false);
    expect(containsThaana(undefined)).toBe(false);
  });
});

describe('directionOf', () => {
  it('is rtl for Thaana and ltr for everything else', () => {
    expect(directionOf(DHIVEHI)).toBe('rtl');
    expect(directionOf('Hello')).toBe('ltr');
    expect(directionOf(null)).toBe('ltr');
  });
});
