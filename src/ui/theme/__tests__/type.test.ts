/** Type roles: sizes, line heights, tracking, weights and the Dynamic Type caps, with the bundled fonts and with the system fallback. */
import { BRAND_FAMILIES, systemFaces, type FontFaces } from '../fonts';
import { TYPE_ROLES, buildTypeStyles, typeSpecs, typeStyleWithWeight, type TypeRole } from '../type';

const SIZES: Record<TypeRole, number> = {
  largeTitle: 34,
  title: 28,
  title2: 24,
  section: 21,
  body: 17,
  callout: 16,
  subhead: 15,
  caption: 13,
  numeralL: 40,
  numeralXL: 52,
};

/** The large roles (four titles and two numerals) cap at 1.3, running text at 1.6. */
const LARGE: TypeRole[] = ['largeTitle', 'title', 'title2', 'section', 'numeralL', 'numeralXL'];
const TEXT: TypeRole[] = ['body', 'callout', 'subhead', 'caption'];
const SEMIBOLD: TypeRole[] = ['title', 'title2', 'section', 'numeralL', 'numeralXL'];
const MEDIUM: TypeRole[] = ['callout', 'subhead', 'caption'];
const NUMERALS: TypeRole[] = ['numeralL', 'numeralXL'];

const brand: FontFaces = {
  display: { fontFamily: BRAND_FAMILIES.display },
  regular: { fontFamily: BRAND_FAMILIES.regular },
  medium: { fontFamily: BRAND_FAMILIES.medium },
  semibold: { fontFamily: BRAND_FAMILIES.semibold },
};

describe('type roles', () => {
  it('has exactly the ten roles of the design system', () => {
    expect([...TYPE_ROLES].sort()).toEqual(Object.keys(SIZES).sort());
    expect(Object.keys(typeSpecs).sort()).toEqual(Object.keys(SIZES).sort());
  });

  it.each(Object.entries(SIZES))('%s is %d pt', (role, size) => {
    expect(buildTypeStyles(brand)[role as TypeRole].fontSize).toBe(size);
  });

  it('every role carries fontFamily, lineHeight, letterSpacing and maxFontSizeMultiplier', () => {
    const styles = buildTypeStyles(brand);
    for (const role of TYPE_ROLES) {
      const style = styles[role];
      expect(typeof style.fontFamily).toBe('string');
      expect(style.fontFamily.length).toBeGreaterThan(0);
      expect(Number.isFinite(style.lineHeight)).toBe(true);
      expect(Number.isFinite(style.letterSpacing)).toBe(true);
      expect(Number.isFinite(style.maxFontSizeMultiplier)).toBe(true);
    }
  });

  it('caps Dynamic Type at 1.6 for text roles and 1.3 for the titles and numerals', () => {
    const styles = buildTypeStyles(brand);
    for (const role of TEXT) expect([role, styles[role].maxFontSizeMultiplier]).toEqual([role, 1.6]);
    for (const role of LARGE) expect([role, styles[role].maxFontSizeMultiplier]).toEqual([role, 1.3]);
  });

  it('line heights are whole numbers and leave room for Roboto, so no glyph is clipped (the brand serif keeps its mockup ratio)', () => {
    const styles = buildTypeStyles(brand);
    // Measured on Roboto SemiBold: the font keeps its 0.244 em descent in a line and trims the top, so the room above the
    // baseline is lineHeight - 0.244 em. The tallest letter is an accented capital (A with a ring, 0.945 em); the tallest
    // numeral glyph is the dollar sign (0.824 em). The lowest glyph is a bracket at -0.225 em, inside the descent.
    const DESCENT = 0.244;
    for (const role of TYPE_ROLES) {
      const { fontSize, lineHeight } = styles[role];
      expect([role, Number.isInteger(lineHeight)]).toEqual([role, true]);
      if (role === 'largeTitle') {
        expect(lineHeight / fontSize).toBeGreaterThan(1.14);
        continue;
      }
      const tallest = NUMERALS.includes(role) ? 0.824 : 0.945;
      expect([role, lineHeight - DESCENT * fontSize >= tallest * fontSize]).toEqual([role, true]);
    }
    // The sizes that existed before the face changed keep their line heights, so no screen moves.
    expect(styles.largeTitle.lineHeight).toBe(39);
    expect(styles.title.lineHeight).toBe(34);
    expect(styles.title2.lineHeight).toBe(29);
    expect(styles.body.lineHeight).toBe(24);
    expect(styles.callout.lineHeight).toBe(21);
    expect(styles.subhead.lineHeight).toBe(20);
    expect(styles.caption.lineHeight).toBe(17);
    expect(styles.numeralL.lineHeight).toBe(44);
    expect(styles.numeralXL.lineHeight).toBe(57);
    // Section was 1.19 em, just under Roboto's 1.2: one point more.
    expect(styles.section.lineHeight).toBe(26);
  });

  it('tracks the large title and the numerals as the mockup does, the 24 and 28 pt titles a little tighter, and small text a little looser', () => {
    const styles = buildTypeStyles(brand);
    expect(styles.largeTitle.letterSpacing).toBeCloseTo(-0.51, 2);
    expect(styles.numeralXL.letterSpacing).toBeCloseTo(-0.78, 2);
    expect(styles.numeralL.letterSpacing).toBeCloseTo(-0.4, 2);
    expect(styles.title.letterSpacing).toBeCloseTo(-0.28, 2);
    expect(styles.title2.letterSpacing).toBeCloseTo(-0.24, 2);
    expect(styles.section.letterSpacing).toBe(0);
    for (const role of TEXT) {
      expect([role, styles[role].letterSpacing > 0]).toEqual([role, true]);
      expect([role, styles[role].letterSpacing <= 0.02 * styles[role].fontSize]).toEqual([role, true]);
    }
  });

  describe('which face each role uses (owner rule from build 209)', () => {
    it('uses the brand serif for the large title and for nothing else', () => {
      const styles = buildTypeStyles(brand);
      expect(styles.largeTitle.fontFamily).toBe('QuicheSans-Medium');
      expect(TYPE_ROLES.filter((role) => styles[role].fontFamily === 'QuicheSans-Medium')).toEqual(['largeTitle']);
      expect(TYPE_ROLES.filter((role) => typeSpecs[role].font === 'display')).toEqual(['largeTitle']);
    });

    it('uses Roboto SemiBold for titles and numerals, Regular for body, Medium for callout, subhead and caption', () => {
      const styles = buildTypeStyles(brand);
      for (const role of SEMIBOLD) expect([role, styles[role].fontFamily]).toEqual([role, 'Roboto-SemiBold']);
      expect(styles.body.fontFamily).toBe('Roboto-Regular');
      for (const role of MEDIUM) expect([role, styles[role].fontFamily]).toEqual([role, 'Roboto-Medium']);
    });

    it('gives the numerals equal-width digits and no other role', () => {
      const styles = buildTypeStyles(brand);
      for (const role of NUMERALS) expect(styles[role].fontVariant).toEqual(['tabular-nums']);
      for (const role of TYPE_ROLES.filter((r) => !NUMERALS.includes(r))) expect(styles[role].fontVariant).toBeUndefined();
    });
  });

  it('sets no fontWeight with the bundled fonts (each weight is its own file, synthesis stays off)', () => {
    const styles = buildTypeStyles(brand);
    for (const role of TYPE_ROLES) expect(styles[role].fontWeight).toBeUndefined();
  });

  it('falls back to the system font with the same weights when the bundled fonts are off', () => {
    for (const os of ['ios', 'android'] as const) {
      const styles = buildTypeStyles(systemFaces(os));
      for (const role of TYPE_ROLES) {
        expect(styles[role].fontFamily).toBe(os === 'ios' ? 'System' : 'sans-serif');
        const wanted = role === 'largeTitle' ? '500' : SEMIBOLD.includes(role) ? '600' : role === 'body' ? '400' : '500';
        expect([role, styles[role].fontWeight]).toEqual([role, wanted]);
      }
    }
  });

  describe('typeStyleWithWeight', () => {
    it('swaps the Roboto weight and keeps size, line height, tracking and cap', () => {
      const body = buildTypeStyles(brand).body;
      expect(typeStyleWithWeight('body', brand, 'medium')).toEqual({ ...body, fontFamily: 'Roboto-Medium' });
      expect(typeStyleWithWeight('body', brand, 'semibold')).toEqual({ ...body, fontFamily: 'Roboto-SemiBold' });
      const caption = buildTypeStyles(brand).caption;
      expect(typeStyleWithWeight('caption', brand, 'regular')).toEqual({ ...caption, fontFamily: 'Roboto-Regular' });
    });

    it('keeps the numerals tabular in any weight', () => {
      expect(typeStyleWithWeight('numeralL', brand, 'medium')).toMatchObject({ fontFamily: 'Roboto-Medium', fontVariant: ['tabular-nums'] });
    });

    it('sets the system weight when the system font stands in', () => {
      const system = systemFaces('ios');
      expect(typeStyleWithWeight('subhead', system, 'regular')).toEqual({ ...buildTypeStyles(system).subhead, fontWeight: '400' });
      expect(typeStyleWithWeight('subhead', system, 'semibold')).toEqual({ ...buildTypeStyles(system).subhead, fontWeight: '600' });
    });

    it('leaves the large title alone: the brand serif has one weight', () => {
      expect(typeStyleWithWeight('largeTitle', brand, 'semibold')).toEqual(buildTypeStyles(brand).largeTitle);
      expect(typeStyleWithWeight('largeTitle', brand, 'regular').fontFamily).toBe('QuicheSans-Medium');
    });
  });

  it('the smallest role is 13 pt', () => {
    expect(Math.min(...TYPE_ROLES.map((role) => typeSpecs[role].fontSize))).toBe(13);
  });
});
