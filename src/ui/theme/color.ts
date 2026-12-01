/**
 * Colour tokens for Direction A "Lagoon Glass", light and dark, with identical keys.
 *
 * LIGHT is the approved mockup, character for character (design/mockups/a-lagoon-glass/index.html, the :root
 * block plus the literals its CSS repeats). Nothing in the light object may change without the owner re-approving
 * the mockup; color.test.ts compares it with the mockup file.
 *
 * DARK is new (the mockup is light only). It starts from the values of plan section 10 and was then run through
 * contrast.test.ts, which checks every text-on-surface pair at 4.5:1 and every non-text boundary at 3:1.
 *
 * Dark values changed by the contrast test: none of the plan's. Every value plan section 10 lists passed unchanged
 * (bg, card, fill, fill2, text, muted, lagoon, skyInk, tealInk, coralInk, danger, sep, glass). The lowest text pair
 * in dark is the toast's "Undo" label at 4.76:1, then danger on fill2 at 5.09:1. One value this file chose itself
 * was rejected and changed: toastBg was first #34505C, but the "Undo" label (sky on its 14 % sky wash) measured
 * 4.28:1, so toastBg is now #2E4752.
 *
 * Dark values chosen here (the plan gives none), each kept to the same role as its light twin:
 *  - Tints (tealTint, skyTint, coralTint, pinkTint, dangerTint, lagoonTint): the hue at 10-16 % alpha over card.
 *    Text on them is judged over card, the lighter of the two surfaces they sit on.
 *  - sand: a warm near-black (#2B2119), used by warm banners.
 *  - lineStrong: sky blue at 50 % alpha, 3.38:1 or better on every base surface (needs 3:1).
 *  - glassSoft, glassLine, sheetBg, scrim: the plan's glass colour at other alphas, and a white hairline.
 *  - switchOff, chevron, pressed, pressedCard, keyPressed, disabledIcon: lighter than card, because a pressed
 *    state in dark mode lightens a surface where light mode darkens it.
 *  - dangerLine: danger at 60 % alpha, 3.11:1 on card (the light one is the mockup's 40 % and is exempt).
 *  - toastBg: a lifted blue-grey (#2E4752), white toast text 9.8:1; in light the toast is lagoon. toastAction is
 *    the same sky wash in both schemes.
 *
 * Light pairs that miss 4.5:1 with the mockup's exact values (the design never uses them): danger text on fill,
 * fill2 and pressed (4.31:1), and coralInk text on fill2. They are listed in pairs.ts (FORBIDDEN_TEXT_PAIRS) and
 * the test checks that each one really is below the limit. Dark has no exceptions.
 *
 * Brand rules baked in: coral #F3955F is a fill. Ink on it is black (onCoral, #000000 in both schemes). Coral is
 * never text on a light surface (2.26:1) and never carries white text.
 *
 * Ink on solid fills of lagoon, tealInk, skyInk and danger (primary dark button, destructive button, badges, icon
 * circles, timeline dots): SOLID_INK, not a token. The mockup puts white on them, which is right in light, but in
 * dark those four tokens are light colours and white on them drops to 1.1-2.5:1. In dark the ink is the dark bg
 * (#0B1418): 16.9:1 on lagoon, 10.5:1 on tealInk, 11.1:1 on skyInk, 7.3:1 on danger. pairs.ts checks all eight.
 */

export type ColorSchemeName = 'light' | 'dark';

const light = {
  // Brand (shared)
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
  // Surfaces and lines
  bg: '#F6F7F9',
  card: '#FFFFFF',
  fill: '#EEF0F3',
  fill2: '#E9ECF0',
  sep: 'rgba(11,59,74,0.12)',
  lineStrong: 'rgba(11,59,74,0.6)',
  // Tints
  tealTint: '#E3F6F3',
  skyTint: '#E9F6FD',
  coralTint: '#FDEDE3',
  pinkTint: '#FCEEF4',
  dangerTint: '#FFF5F4',
  lagoonTint: '#E8ECF4',
  // Floating layer
  glass: 'rgba(255,255,255,0.85)',
  glassSoft: 'rgba(255,255,255,0.72)',
  glassLine: 'rgba(255,255,255,0.75)',
  // States and small parts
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
  // Ink on a coral fill: always black.
  onCoral: '#000000',
} as const;

/** Every colour token name; light and dark must both define each one. */
export type ColorToken = keyof typeof light;

/** One scheme's colours. */
export type Colors = { readonly [K in ColorToken]: string };

export const lightColors: Colors = light;

export const darkColors: Colors = {
  coral: '#F3955F',
  coralInk: '#F7B48A',
  pink: '#F1A0C0',
  teal: '#04BFAE',
  tealInk: '#4FD6C8',
  sky: '#A0DBF8',
  skyInk: '#8FD0F2',
  lagoon: '#EAF6FB',
  sand: '#2B2119',
  text: '#FFFFFF',
  muted: '#A4B0BC',
  danger: '#FF7A6E',
  bg: '#0B1418',
  card: '#142127',
  fill: '#1C2B32',
  fill2: '#22343C',
  sep: 'rgba(160,219,248,0.16)',
  lineStrong: 'rgba(160,219,248,0.5)',
  tealTint: 'rgba(4,191,174,0.16)',
  skyTint: 'rgba(160,219,248,0.14)',
  coralTint: 'rgba(243,149,95,0.16)',
  pinkTint: 'rgba(241,160,192,0.14)',
  dangerTint: 'rgba(255,122,110,0.14)',
  lagoonTint: 'rgba(234,246,251,0.1)',
  glass: 'rgba(20,33,39,0.78)',
  glassSoft: 'rgba(20,33,39,0.62)',
  glassLine: 'rgba(255,255,255,0.12)',
  switchOff: '#3A4B54',
  chevron: '#7C8A96',
  pressed: '#1B2B32',
  pressedCard: '#182830',
  keyPressed: '#2C424D',
  disabledIcon: '#5A6A75',
  scrim: 'rgba(0,0,0,0.55)',
  sheetBg: 'rgba(20,33,39,0.92)',
  dangerLine: 'rgba(255,122,110,0.6)',
  toastBg: '#2E4752',
  toastAction: 'rgba(160,219,248,0.14)',
  onCoral: '#000000',
};

export const colorSchemes: Readonly<Record<ColorSchemeName, Colors>> = { light: lightColors, dark: darkColors };

export function colorsFor(scheme: ColorSchemeName): Colors {
  return colorSchemes[scheme];
}

/** Ink for toast text and icons. Not a token: a toast is lagoon (light) or a lifted blue-grey (dark), so it is white in both. */
export const TOAST_INK = '#FFFFFF';

/** The solid fills that carry SOLID_INK text and icons. */
export const SOLID_FILLS = ['lagoon', 'tealInk', 'skyInk', 'danger'] as const;
export type SolidFill = (typeof SOLID_FILLS)[number];

/**
 * Ink for text and icons on a solid lagoon, tealInk, skyInk or danger fill: white in light (as the mockup), the dark
 * background in dark, where those fills are light colours. Not a token, so the light palette stays the mockup's.
 * Also on the theme as theme.solidInk.
 */
export const SOLID_INK: Readonly<Record<ColorSchemeName, string>> = { light: '#FFFFFF', dark: darkColors.bg };

/**
 * Brand accents for icon tiles (owner feedback on build 209: the Apps screen was grey glyphs on white tiles).
 *
 * An accent is a soft two-stop tint for the tile and the stronger shade of the same hue for the glyph. They are plain
 * opaque colours in both schemes, not tokens of `Colors`, so the light palette above stays the mockup's and a tile
 * does not depend on what sits behind it. Six hues, all from the Cora Cora palette and the website's sidebar:
 *  - teal (passes, access, safety), sky (trips, events, activities), coral (people and HR), gold (money and food),
 *    pink (voices and play) and lagoon (the working core: tasks, housekeeping, settings).
 *
 * Light: `from` is the matching tint token (tealTint, skyTint, coralTint, lagoonTint) or a sibling of it (gold, pink),
 * `to` is the same hue a step deeper, and `ink` is the brand ink (tealInk, skyInk, lagoon; coral is a little deeper than
 * coralInk so it holds 4.5:1 on the deeper stop). Dark: the hue drawn over card at 12-20 % (`from`) and 20-34 % (`to`),
 * which makes a deeper, quieter tile. Coral, gold and pink are tuned by hand (warmer for coral and gold, one steady pink hue
 * for both stops), because a warm tint over the cool card otherwise goes grey and muddy; sky is tuned by hand to a fuller
 * blue so it carries its hue like teal. Every coloured dark tile keeps a clear hue (about 18 % saturation or more; lagoon,
 * the quiet core, stays near-neutral on purpose), with the dark scheme's own ink (tealInk, skyInk, coralInk, lagoon) or a light gold or pink of
 * the same family. accentColors.test.ts holds the glyph at 4.5:1 on both stops in both schemes (the brief asks for 3:1).
 */
export const ACCENT_NAMES = ['teal', 'sky', 'coral', 'gold', 'pink', 'lagoon'] as const;
export type AccentName = (typeof ACCENT_NAMES)[number];

export interface AccentColors {
  /** Top-left stop of the tile. */
  from: string;
  /** Bottom-right stop of the tile, a step deeper. */
  to: string;
  /** The glyph: the stronger shade of the same hue. */
  ink: string;
}

const lightAccents: Readonly<Record<AccentName, AccentColors>> = {
  teal: { from: '#E3F6F3', to: '#CDEFE9', ink: '#05756B' },
  sky: { from: '#E9F6FD', to: '#D2EAF9', ink: '#1D6E96' },
  coral: { from: '#FDEDE3', to: '#FBE0CF', ink: '#9C4F22' },
  gold: { from: '#FCF3DC', to: '#F7E4B6', ink: '#7F5307' },
  pink: { from: '#FCEEF4', to: '#F8DAE8', ink: '#A23A69' },
  lagoon: { from: '#E8ECF4', to: '#D5DCEB', ink: '#0B3B4A' },
};

const darkAccents: Readonly<Record<AccentName, AccentColors>> = {
  teal: { from: '#114142', to: '#0F5755', ink: '#4FD6C8' },
  sky: { from: '#1F3F4E', to: '#2C566B', ink: '#8FD0F2' },
  coral: { from: '#47362B', to: '#6A4530', ink: '#F7B48A' },
  gold: { from: '#453D22', to: '#665328', ink: '#F2CB78' },
  pink: { from: '#45303B', to: '#5C3F4E', ink: '#F6B3CD' },
  lagoon: { from: '#2E3B40', to: '#3F4C51', ink: '#EAF6FB' },
};

export const accentSchemes: Readonly<Record<ColorSchemeName, Readonly<Record<AccentName, AccentColors>>>> = {
  light: lightAccents,
  dark: darkAccents,
};

/** The accent colours of a scheme. */
export function accentColorsFor(scheme: ColorSchemeName): Readonly<Record<AccentName, AccentColors>> {
  return accentSchemes[scheme];
}

/** Narrows a string to an accent name. */
export function isAccentName(value: string): value is AccentName {
  return (ACCENT_NAMES as readonly string[]).includes(value);
}
