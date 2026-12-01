/**
 * The brand accents of the icon tiles (X-APP-10): six hues, light and dark, each a tile tint with the glyph in the stronger
 * shade of the same hue. The brief: the glyph holds 3:1 on its tile and the label 4.5:1 on the page, in both schemes. The
 * glyph is held to 4.5:1 here, which is stricter, on both stops of the tile.
 */
import { ACCENT_NAMES, accentColorsFor, accentSchemes, darkColors, isAccentName, lightColors, type AccentName, type ColorSchemeName } from '../color';
import { contrastRatio, parseColor, relativeLuminance } from '../contrast';

const SCHEMES: readonly ColorSchemeName[] = ['light', 'dark'];
const luminance = (hex: string) => relativeLuminance(parseColor(hex));

describe('the accent palette', () => {
  it('has the six hues, each with a tile gradient and a glyph, as plain hex in both schemes', () => {
    expect([...ACCENT_NAMES]).toEqual(['teal', 'sky', 'coral', 'gold', 'pink', 'lagoon']);
    for (const scheme of SCHEMES) {
      expect(Object.keys(accentSchemes[scheme]).sort()).toEqual([...ACCENT_NAMES].sort());
      for (const name of ACCENT_NAMES) {
        const colors = accentColorsFor(scheme)[name];
        expect(Object.keys(colors).sort()).toEqual(['from', 'ink', 'to']);
        for (const value of Object.values(colors)) expect(value).toMatch(/^#[0-9A-F]{6}$/);
        // A real gradient, not a flat tile.
        expect(colors.to).not.toBe(colors.from);
      }
    }
  });

  it('tells an accent name from any other string', () => {
    expect(isAccentName('teal')).toBe(true);
    expect(isAccentName('gold')).toBe(true);
    expect(isAccentName('purple')).toBe(false);
    expect(isAccentName('toString')).toBe(false);
  });

  it('does not repeat a colour across hues: every tile and glyph is its own', () => {
    for (const scheme of SCHEMES) {
      const all = ACCENT_NAMES.flatMap((name) => Object.values(accentColorsFor(scheme)[name]));
      expect(new Set(all).size).toBe(all.length);
    }
  });
});

describe.each(SCHEMES)('contrast in %s', (scheme) => {
  const colors = scheme === 'light' ? lightColors : darkColors;

  it.each(ACCENT_NAMES)('keeps the %s glyph at 4.5:1 or more on both stops of its tile (the brief asks for 3:1)', (name: AccentName) => {
    const { from, to, ink } = accentColorsFor(scheme)[name];
    expect(contrastRatio(ink, from)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(ink, to)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the label of a tile at 4.5:1 or more on the page and on a card', () => {
    // The label is the theme's text colour (Tile: tone "text"; QuickActionTile: lagoon on its card).
    expect(contrastRatio(colors.text, colors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.text, colors.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.lagoon, colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(ACCENT_NAMES)('keeps the %s tile a soft tint: seen against the page, never a block of colour', (name: AccentName) => {
    const { from, to } = accentColorsFor(scheme)[name];
    // A tile is not text, but it must be seen against the page: its ring and its tint together. Here only that the tint is
    // not the page itself, and not far from it either (a soft tint, not a block of colour).
    for (const stop of [from, to]) {
      const ratio = contrastRatio(stop, colors.bg);
      expect(ratio).toBeGreaterThan(1.02);
      expect(ratio).toBeLessThan(scheme === 'light' ? 1.5 : 3);
    }
  });
});

describe('light and dark', () => {
  it.each(ACCENT_NAMES)('draws the %s glyph darker than its tile in light and lighter than its tile in dark', (name: AccentName) => {
    const light = accentColorsFor('light')[name];
    const dark = accentColorsFor('dark')[name];
    expect(luminance(light.ink)).toBeLessThan(luminance(light.from));
    expect(luminance(dark.ink)).toBeGreaterThan(luminance(dark.to));
  });

  it.each(ACCENT_NAMES)('makes the %s tile deeper in dark than in light', (name: AccentName) => {
    const light = accentColorsFor('light')[name];
    const dark = accentColorsFor('dark')[name];
    expect(luminance(dark.from)).toBeLessThan(luminance(light.from));
    expect(luminance(dark.to)).toBeLessThan(luminance(light.to));
  });

  it('deepens the light tile toward its corner', () => {
    for (const name of ACCENT_NAMES) {
      const { from, to } = accentColorsFor('light')[name];
      expect(luminance(to)).toBeLessThan(luminance(from));
    }
  });
});

describe('the brand', () => {
  it('starts each light tile from the matching tint token, and uses the brand ink where there is one', () => {
    const light = accentColorsFor('light');
    expect(light.teal.from).toBe(lightColors.tealTint);
    expect(light.sky.from).toBe(lightColors.skyTint);
    expect(light.coral.from).toBe(lightColors.coralTint);
    expect(light.pink.from).toBe(lightColors.pinkTint);
    expect(light.lagoon.from).toBe(lightColors.lagoonTint);
    expect(light.teal.ink).toBe(lightColors.tealInk);
    expect(light.sky.ink).toBe(lightColors.skyInk);
    expect(light.lagoon.ink).toBe(lightColors.lagoon);
  });

  it('uses the dark scheme\'s own inks in dark', () => {
    const dark = accentColorsFor('dark');
    expect(dark.teal.ink).toBe(darkColors.tealInk);
    expect(dark.sky.ink).toBe(darkColors.skyInk);
    expect(dark.coral.ink).toBe(darkColors.coralInk);
    expect(dark.lagoon.ink).toBe(darkColors.lagoon);
  });

  it('never draws a glyph in the coral fill, white or black (brand rule: coral is a fill; a glyph is the stronger shade of its hue)', () => {
    for (const scheme of SCHEMES) {
      for (const name of ACCENT_NAMES) {
        const { ink } = accentColorsFor(scheme)[name];
        expect(ink.toUpperCase()).not.toBe(lightColors.coral);
        expect(ink.toUpperCase()).not.toBe('#FFFFFF');
        expect(ink.toUpperCase()).not.toBe('#000000');
      }
    }
  });
});
