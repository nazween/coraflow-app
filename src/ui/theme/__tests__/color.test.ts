/** Colour tokens: the light values are the approved mockup's :root block, character for character. */
import fs from 'node:fs';
import path from 'node:path';

import { darkColors, lightColors, colorsFor, type ColorToken } from '../color';
import { parseColor } from '../contrast';

/** The hex list of plan section 10 and the mockup (:root, plus the literals the mockup repeats in its CSS). */
const LIGHT_EXPECTED: Record<ColorToken, string> = {
  coral: '#F3955F',
  coralInk: '#A65628',
  pink: '#F1A0C0',
  teal: '#04BFAE',
  tealInk: '#05756B',
  sky: '#A0DBF8',
  skyInk: '#1D6E96',
  lagoon: '#0B3B4A',
  sand: '#FDF6F0',
  text: '#000000',
  muted: '#5A6375',
  danger: '#D92D20',
  bg: '#F6F7F9',
  card: '#FFFFFF',
  fill: '#EEF0F3',
  fill2: '#E9ECF0',
  sep: 'rgba(11,59,74,0.12)',
  lineStrong: 'rgba(11,59,74,0.6)',
  tealTint: '#E3F6F3',
  skyTint: '#E9F6FD',
  coralTint: '#FDEDE3',
  pinkTint: '#FCEEF4',
  dangerTint: '#FFF5F4',
  lagoonTint: '#E8ECF4',
  glass: 'rgba(255,255,255,0.85)',
  glassSoft: 'rgba(255,255,255,0.72)',
  glassLine: 'rgba(255,255,255,0.75)',
  switchOff: '#D5DAE0',
  chevron: '#8A94A3',
  pressed: '#F0F2F5',
  pressedCard: '#FBFCFD',
  keyPressed: '#DCE1E7',
  disabledIcon: '#A3ABB7',
  scrim: 'rgba(6,24,32,0.34)',
  sheetBg: 'rgba(255,255,255,0.9)',
  dangerLine: 'rgba(217,45,32,0.4)',
  toastBg: '#0B3B4A',
  toastAction: 'rgba(160,219,248,0.14)',
  onCoral: '#000000',
};

/** The dark values plan section 10 fixes. */
const DARK_FROM_PLAN: Partial<Record<ColorToken, string>> = {
  bg: '#0B1418',
  card: '#142127',
  fill: '#1C2B32',
  fill2: '#22343C',
  text: '#FFFFFF',
  muted: '#A4B0BC',
  lagoon: '#EAF6FB',
  skyInk: '#8FD0F2',
  tealInk: '#4FD6C8',
  coralInk: '#F7B48A',
  danger: '#FF7A6E',
  sep: 'rgba(160,219,248,0.16)',
  glass: 'rgba(20,33,39,0.78)',
  coral: '#F3955F',
  onCoral: '#000000',
};

const TOKENS = Object.keys(LIGHT_EXPECTED) as ColorToken[];

describe('colour tokens', () => {
  it('light and dark have identical keys, exactly the 39 tokens of the brief', () => {
    expect(TOKENS).toHaveLength(39);
    expect(Object.keys(lightColors).sort()).toEqual([...TOKENS].sort());
    expect(Object.keys(darkColors).sort()).toEqual([...TOKENS].sort());
  });

  it('light equals the mockup hex list exactly', () => {
    expect({ ...lightColors }).toEqual(LIGHT_EXPECTED);
  });

  it('dark starts from the plan values and keeps the ones the plan fixes', () => {
    for (const [token, value] of Object.entries(DARK_FROM_PLAN)) {
      expect([token, darkColors[token as ColorToken]]).toEqual([token, value]);
    }
  });

  it('coral stays #F3955F with black ink in both schemes', () => {
    for (const scheme of [lightColors, darkColors]) {
      expect(scheme.coral).toBe('#F3955F');
      expect(scheme.onCoral).toBe('#000000');
    }
  });

  it('every value in both schemes is a colour the contrast helpers can read', () => {
    for (const scheme of [lightColors, darkColors]) {
      for (const token of TOKENS) expect(() => parseColor(scheme[token])).not.toThrow();
    }
  });

  it('colorsFor picks the scheme', () => {
    expect(colorsFor('light')).toBe(lightColors);
    expect(colorsFor('dark')).toBe(darkColors);
  });
});

/** The mockup file itself is the source of truth: compare every :root variable that has a token. */
const MOCKUP = path.resolve(__dirname, '../../../../design/mockups/a-lagoon-glass/index.html');
const mockupExists = fs.existsSync(MOCKUP);
const maybe = mockupExists ? it : it.skip;

function mockupRoot(): Record<string, string> {
  const html = fs.readFileSync(MOCKUP, 'utf8');
  const start = html.indexOf(':root{');
  const end = html.indexOf('}', start);
  const block = html.slice(start + ':root{'.length, end).replace(/\/\*[\s\S]*?\*\//g, '');
  const vars: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) vars[match[1]] = match[2].trim();
  return vars;
}

const kebabToToken = (name: string): string => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
/** Normalises ".12" to "0.12" and drops spaces so that CSS and TypeScript spellings compare equal. */
const normalise = (value: string): string => value.replace(/\s+/g, '').replace(/(^|[^0-9])\.(\d)/g, '$10.$2').toLowerCase();

describe('light colours against the mockup file', () => {
  maybe('every :root colour that has a token matches the mockup', () => {
    const vars = mockupRoot();
    const checked: string[] = [];
    for (const [name, value] of Object.entries(vars)) {
      if (!/^(#|rgba?\()/i.test(value)) continue; // fonts, easings and radii are not colours
      const token = kebabToToken(name) as ColorToken;
      if (!(token in lightColors)) continue;
      expect([token, normalise(lightColors[token])]).toEqual([token, normalise(value)]);
      checked.push(token);
    }
    // The block holds 12 brand colours, 5 surface values, 6 tints and 3 glass values.
    expect(checked.length).toBeGreaterThanOrEqual(26);
    for (const token of ['coral', 'coralInk', 'tealInk', 'skyInk', 'lagoon', 'muted', 'danger', 'bg', 'fill2', 'lineStrong', 'glassLine']) {
      expect(checked).toContain(token);
    }
  });
});
