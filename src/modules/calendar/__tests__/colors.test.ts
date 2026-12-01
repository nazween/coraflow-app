import { contrastRatio, darkColors, lightColors } from '@/ui/theme';
import { checkInkFor } from '../components/ColorChips';

import { DEFAULT_COLOR, SWATCHES, colorName, isHexColor, normalizeColor, swatchFor } from '../colors';

describe('the eight swatches', () => {
  it('are eight, each with its own name and its own colour, and the portal blue first', () => {
    expect(SWATCHES).toHaveLength(8);
    expect(new Set(SWATCHES.map((swatch) => swatch.name)).size).toBe(8);
    expect(new Set(SWATCHES.map((swatch) => swatch.hex)).size).toBe(8);
    expect(SWATCHES[0]).toEqual({ name: 'Blue', hex: '#3788d8' });
    expect(DEFAULT_COLOR).toBe('#3788d8');
    for (const swatch of SWATCHES) expect(swatch.hex).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('hold 3:1 as a dot or a bar on the card and the page in light and dark, because they are never the background of text', () => {
    for (const scheme of [lightColors, darkColors]) {
      for (const surface of [scheme.card, scheme.bg]) {
        for (const swatch of SWATCHES) {
          expect({ swatch: swatch.name, surface, ratio: contrastRatio(swatch.hex, surface) >= 3 }).toEqual({ swatch: swatch.name, surface, ratio: true });
        }
      }
    }
  });

  it('hold 3:1 against the white check mark that marks the chosen one', () => {
    for (const swatch of SWATCHES) expect(contrastRatio('#FFFFFF', swatch.hex)).toBeGreaterThanOrEqual(3);
  });
});

describe('colour text from the server', () => {
  it('is read as #RRGGBB, in lower case', () => {
    expect(isHexColor('#3788D8')).toBe(true);
    expect(isHexColor('#37D')).toBe(false);
    expect(isHexColor('blue')).toBe(false);
    expect(isHexColor(null)).toBe(false);
    expect(normalizeColor('#D1403F')).toBe('#d1403f');
    expect(normalizeColor('  #D1403F ')).toBe('#d1403f');
  });

  it('is the default blue when it is not a colour (the website stores whatever it is sent)', () => {
    for (const bad of ['', 'red', null, undefined, 12, '#12345']) expect(normalizeColor(bad)).toBe(DEFAULT_COLOR);
  });

  it('is named by its swatch, or "Custom colour"', () => {
    expect(swatchFor('#D1403F')?.name).toBe('Red');
    expect(colorName('#8754c4')).toBe('Purple');
    expect(swatchFor('#123456')).toBeUndefined();
    expect(colorName('#123456')).toBe('Custom colour');
  });
});

describe('the check mark on a chosen swatch', () => {
  it('is white on each of the eight, and black on a light colour the website stored', () => {
    for (const swatch of SWATCHES) expect(checkInkFor(swatch.hex)).toBe('#FFFFFF');
    expect(checkInkFor('#f5e663')).toBe('#000000');
    expect(contrastRatio(checkInkFor('#f5e663'), '#f5e663')).toBeGreaterThanOrEqual(3);
  });
});
