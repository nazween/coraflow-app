/**
 * WCAG contrast for every text-on-surface pair in both colour schemes. This test drives the dark palette: a dark
 * value that lands below 4.5:1 (text) or 3:1 (non-text boundaries) fails here and gets adjusted in color.ts.
 */
import { colorsFor, SOLID_FILLS, SOLID_INK, TOAST_INK, type ColorToken } from '../color';
import { compositeOver, contrastRatio, parseColor, relativeLuminance } from '../contrast';
import {
  BASE_SURFACES,
  FORBIDDEN_TEXT_PAIRS,
  TEXT_TOKENS,
  TINT_SURFACES,
  boundaryPairs,
  pairRatio,
  textPairs,
  type ContrastPair,
} from '../pairs';
import { skyPalettes } from '../sky';

const SCHEMES = ['light', 'dark'] as const;
const label = (pair: ContrastPair) => `${pair.fg} on ${pair.bg}${pair.under ? ` over ${pair.under.join('/')}` : ''}`;

describe('contrast helpers', () => {
  it('reads hex, short hex, rgb() and rgba() colours', () => {
    expect(parseColor('#F3955F')).toEqual({ r: 243, g: 149, b: 95, a: 1 });
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('rgb(0, 0, 0)')).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(parseColor('rgba(11,59,74,0.12)')).toEqual({ r: 11, g: 59, b: 74, a: 0.12 });
    expect(parseColor('rgba(11, 59, 74, .6)').a).toBeCloseTo(0.6, 5);
  });

  it('rejects anything it cannot read instead of guessing', () => {
    for (const bad of ['', 'red', '#12', '#GGGGGG', 'rgba(1,2)', 'hsl(0,0%,0%)']) {
      expect(() => parseColor(bad)).toThrow();
    }
  });

  it('computes relative luminance and the WCAG ratio', () => {
    expect(relativeLuminance(parseColor('#000000'))).toBe(0);
    expect(relativeLuminance(parseColor('#FFFFFF'))).toBeCloseTo(1, 6);
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 6);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  it('composites a translucent colour over what is behind it', () => {
    expect(compositeOver(parseColor('rgba(0,0,0,0.5)'), parseColor('#FFFFFF'))).toEqual({ r: 128, g: 128, b: 128, a: 1 });
    // Text on a translucent background is judged over the surface that sits behind it.
    expect(contrastRatio('#000000', 'rgba(255,255,255,0.5)', '#000000')).toBeCloseTo(contrastRatio('#000000', '#808080'), 5);
    expect(() => contrastRatio('#000000', 'rgba(255,255,255,0.5)')).toThrow(/translucent/);
  });

  it('reproduces the figures printed in the mockup token strip', () => {
    const c = colorsFor('light');
    expect(contrastRatio(c.coral, c.card)).toBeCloseTo(2.26, 2); // why coral is never text
    expect(contrastRatio(c.onCoral, c.coral)).toBeCloseTo(9.28, 2);
    expect(contrastRatio(c.onCoral, c.pink)).toBeCloseTo(10.53, 2);
    expect(contrastRatio(c.muted, c.card)).toBeCloseTo(6.04, 2);
    expect(contrastRatio(c.muted, c.bg)).toBeCloseTo(5.64, 2);
    expect(contrastRatio(c.coralInk, c.card)).toBeCloseTo(5.27, 2);
    expect(contrastRatio(c.skyInk, c.card)).toBeCloseTo(5.64, 2);
    expect(contrastRatio(c.tealInk, c.card)).toBeCloseTo(5.58, 2);
    expect(contrastRatio(c.lagoon, c.card)).toBeCloseTo(12.08, 2);
    expect(contrastRatio(c.danger, c.card)).toBeCloseTo(4.83, 2);
    expect(contrastRatio(c.lineStrong, c.card, c.card)).toBeCloseTo(3.72, 2);
  });
});

describe.each(SCHEMES)('%s scheme text contrast', (scheme) => {
  const colors = colorsFor(scheme);
  const pairs = textPairs(scheme);

  it('covers every text token on bg, card, fill and fill2 (minus the documented exceptions) and on its own tints', () => {
    const has = (fg: string, bg: string) => pairs.some((p) => p.fg === fg && p.bg === bg);
    const forbidden = (fg: string, bg: string) => FORBIDDEN_TEXT_PAIRS[scheme].some((p) => p.fg === fg && p.bg === bg);
    for (const fg of TEXT_TOKENS) {
      for (const bg of BASE_SURFACES) {
        expect([fg, bg, has(fg, bg) || forbidden(fg, bg)]).toEqual([fg, bg, true]);
      }
    }
    expect(has('tealInk', 'tealTint')).toBe(true);
    expect(has('skyInk', 'skyTint')).toBe(true);
    expect(has('coralInk', 'coralTint')).toBe(true);
    expect(has('danger', 'dangerTint')).toBe(true);
    expect(has('lagoon', 'lagoonTint')).toBe(true);
    for (const tint of TINT_SURFACES) {
      for (const fg of ['text', 'muted', 'lagoon'] as const) expect([fg, tint, has(fg, tint)]).toEqual([fg, tint, true]);
    }
    expect(has('onCoral', 'coral')).toBe(true);
    expect(has('onCoral', 'pink')).toBe(true);
    expect(has('toastInk', 'toastBg')).toBe(true);
    expect(has('sky', 'toastAction')).toBe(true);
    for (const fill of SOLID_FILLS) expect([fill, has('solidInk', fill)]).toEqual([fill, true]);
  });

  it.each(pairs.map((pair) => [label(pair), pair] as const))('%s is at least 4.5:1', (_name, pair) => {
    expect(pairRatio(scheme, pair)).toBeGreaterThanOrEqual(4.5);
  });

  it('black ink on coral is at least 9:1', () => {
    expect(contrastRatio(colors.onCoral, colors.coral)).toBeGreaterThanOrEqual(9);
  });

  it('toast ink is white on a toast background that holds 4.5:1 for the label and the action', () => {
    expect(TOAST_INK).toBe('#FFFFFF');
    expect(contrastRatio(TOAST_INK, colors.toastBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(colors.sky, colors.toastAction, colors.toastBg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('ink on solid fills', () => {
  it('is white in light (the mockup) and the dark bg in dark', () => {
    expect(SOLID_INK.light).toBe('#FFFFFF');
    expect(SOLID_INK.dark).toBe(colorsFor('dark').bg);
    expect([...SOLID_FILLS]).toEqual(['lagoon', 'tealInk', 'skyInk', 'danger']);
  });

  it('white on those fills would fail in dark, which is why the ink changes', () => {
    const dark = colorsFor('dark');
    for (const fill of SOLID_FILLS) expect([fill, contrastRatio('#FFFFFF', dark[fill]) < 3]).toEqual([fill, true]);
  });
});

describe('documented exceptions', () => {
  it('dark has none: the whole matrix passes', () => {
    expect(FORBIDDEN_TEXT_PAIRS.dark).toEqual([]);
  });

  it('every excepted light pair really is below 4.5:1, so the list cannot go stale', () => {
    expect(FORBIDDEN_TEXT_PAIRS.light.length).toBeGreaterThan(0);
    for (const pair of FORBIDDEN_TEXT_PAIRS.light) {
      expect([label(pair), pairRatio('light', pair) < 4.5]).toEqual([label(pair), true]);
    }
  });

  it('the exceptions are never in the required list', () => {
    for (const scheme of SCHEMES) {
      for (const bad of FORBIDDEN_TEXT_PAIRS[scheme]) {
        expect(textPairs(scheme).some((p) => p.fg === bad.fg && p.bg === bad.bg)).toBe(false);
      }
    }
  });
});

describe.each(SCHEMES)('%s scheme non-text boundaries', (scheme) => {
  it.each(boundaryPairs(scheme).map((pair) => [label(pair), pair] as const))('%s is at least 3:1', (_name, pair) => {
    expect(pairRatio(scheme, pair)).toBeGreaterThanOrEqual(3);
  });

  it('the field outline (lineStrong) is checked on card and bg', () => {
    const pairs = boundaryPairs(scheme);
    for (const bg of ['card', 'bg'] as const) expect(pairs.some((p) => p.fg === 'lineStrong' && p.bg === bg)).toBe(true);
  });
});

describe('brand rules', () => {
  it.each(SCHEMES)('%s: no pair uses coral as text, and no pair puts anything but black ink on coral', (scheme) => {
    for (const pair of [...textPairs(scheme), ...FORBIDDEN_TEXT_PAIRS[scheme]]) {
      expect(pair.fg).not.toBe('coral');
      if (pair.bg === 'coral') expect(pair.fg).toBe('onCoral');
    }
  });

  it('coral text on a light surface and white text on coral would fail, which is why they are banned', () => {
    const c = colorsFor('light');
    for (const surface of [c.bg, c.card, c.fill, c.fill2, c.sand]) expect(contrastRatio(c.coral, surface)).toBeLessThan(3);
    expect(contrastRatio('#FFFFFF', c.coral)).toBeLessThan(3);
    expect(contrastRatio('#FFFFFF', colorsFor('dark').coral)).toBeLessThan(3);
  });

  it('ink on coral is black, never white, in both schemes', () => {
    for (const scheme of SCHEMES) {
      expect(parseColor(colorsFor(scheme).onCoral)).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    }
  });
});

/** The colour of a linear gradient at t (0 top, 1 bottom), as LinearGradient draws it. */
const gradientAt = (stops: readonly string[], locations: readonly number[], t: number): string => {
  for (let i = 1; i < stops.length; i++) {
    if (t <= locations[i]) {
      const span = locations[i] - locations[i - 1];
      const k = span === 0 ? 1 : (t - locations[i - 1]) / span;
      const a = parseColor(stops[i - 1]);
      const b = parseColor(stops[i]);
      const mix = (x: number, y: number) => Math.round(x + (y - x) * k);
      return `rgb(${mix(a.r, b.r)},${mix(a.g, b.g)},${mix(a.b, b.b)})`;
    }
  }
  return stops[stops.length - 1];
};

describe('greeting ink on the sky', () => {
  /** The Home greeting sits 104-205 px down the 262 px sky layer; sample it every 3 px. */
  const SKY_HEIGHT = 262;

  it.each(['morning', 'midday', 'evening'] as const)('%s: ink holds 4.5:1 across the greeting', (phase) => {
    const palette = skyPalettes(colorsFor('light'), 'light')[phase];
    for (let y = 104; y <= 205; y += 3) {
      const behind = gradientAt(palette.sky.colors, palette.sky.locations, y / SKY_HEIGHT);
      const ratio = contrastRatio(palette.ink, behind);
      if (ratio < 4.5) throw new Error(`${phase} sky at ${y}px: ink ${palette.ink} on ${behind} is ${ratio.toFixed(2)}:1`);
    }
  });

  it('the ink does not follow the colour scheme, because the sky does not', () => {
    for (const phase of ['morning', 'midday', 'evening'] as const) {
      expect(skyPalettes(colorsFor('dark'), 'dark')[phase].ink).toBe(skyPalettes(colorsFor('light'), 'light')[phase].ink);
    }
  });
});

describe('title and subtitle on the sign-in wash', () => {
  /**
   * On the PIN pane the 82 pt avatar ring sits at 104-186 pt, the lagoon title at about 202-236 pt and the muted
   * subtitle at about 242-264 pt of the 300 pt wash. Sample 150-270 pt, every 2 pt, in both schemes.
   */
  const WASH = 300;
  it.each(SCHEMES.flatMap((scheme) => (['morning', 'midday', 'evening'] as const).map((phase) => [scheme, phase] as const)))(
    '%s %s: lagoon and muted hold 4.5:1',
    (scheme, phase) => {
      const colors = colorsFor(scheme);
      const wash = skyPalettes(colors, scheme)[phase].signIn;
      for (let y = 150; y <= 270; y += 2) {
        const behind = gradientAt(wash.colors, wash.locations, y / WASH);
        for (const token of ['lagoon', 'muted'] as const) {
          const ratio = contrastRatio(colors[token], behind);
          if (ratio < 4.5) throw new Error(`${scheme} ${phase} wash at ${y}pt: ${token} on ${behind} is ${ratio.toFixed(2)}:1`);
        }
      }
    },
  );

  it('dark: lagoon and muted hold 4.5:1 over the whole wash, not just the text band', () => {
    const colors = colorsFor('dark');
    for (const phase of ['morning', 'midday', 'evening'] as const) {
      const wash = skyPalettes(colors, 'dark')[phase].signIn;
      for (let y = 0; y <= WASH; y += 2) {
        const behind = gradientAt(wash.colors, wash.locations, y / WASH);
        expect(contrastRatio(colors.muted, behind)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(colors.lagoon, behind)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe('type colours on the base surfaces', () => {
  it.each(SCHEMES)('%s: text and muted pass on all four base surfaces', (scheme) => {
    const c = colorsFor(scheme);
    for (const surface of BASE_SURFACES as readonly ColorToken[]) {
      expect(contrastRatio(c.text, c[surface], c.card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(c.muted, c[surface], c.card)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
