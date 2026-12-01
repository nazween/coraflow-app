/**
 * The colour pairs the design allows, as data. contrast.test.ts computes the WCAG ratio of every pair in both
 * schemes; a component that wants a text colour on a surface picks a pair from here. Pure data and one helper,
 * no React Native imports.
 *
 * Text pairs need 4.5:1. Non-text boundaries (field outlines) need 3:1.
 */
import { colorsFor, SOLID_FILLS, SOLID_INK, TOAST_INK, type ColorSchemeName, type ColorToken } from './color';
import { contrastRatio } from './contrast';

/** Colours that are used as text, icons and links. Coral is deliberately not one of them. */
export const TEXT_TOKENS = ['text', 'muted', 'lagoon', 'skyInk', 'tealInk', 'coralInk', 'danger'] as const;
export type TextToken = (typeof TEXT_TOKENS)[number];

/** The four solid surfaces of a grouped screen. */
export const BASE_SURFACES = ['bg', 'card', 'fill', 'fill2'] as const;

export const TINT_SURFACES = ['tealTint', 'skyTint', 'coralTint', 'pinkTint', 'dangerTint', 'lagoonTint'] as const;

/** A foreground is a colour token, the fixed white of toast text, or the per-scheme ink on solid fills (SOLID_INK). */
export type Foreground = ColorToken | 'toastInk' | 'solidInk';

export interface ContrastPair {
  fg: Foreground;
  bg: ColorToken;
  /**
   * Opaque surfaces a translucent `bg` can sit on, worst case wins. Defaults to bg and card, the two surfaces the
   * floating layer and the tints are drawn over.
   */
  under?: readonly ColorToken[];
}

const pair = (fg: Foreground, bg: ColorToken, under?: readonly ColorToken[]): ContrastPair =>
  under ? { fg, bg, under } : { fg, bg };

/**
 * Text pairs the mockup's exact light values cannot meet. The design never puts these on screen: danger text sits
 * on card, bg and dangerTint, and coralInk is a warning glyph on sand or coralTint. A destructive row (sign out, the
 * red button of an action sheet) presses to pressedCard, never to pressed, because danger on pressed is 4.31:1.
 * Dark has no exceptions. The test checks that each entry really is below 4.5:1, so this list cannot go stale.
 */
export const FORBIDDEN_TEXT_PAIRS: Readonly<Record<ColorSchemeName, readonly ContrastPair[]>> = {
  light: [pair('danger', 'fill'), pair('danger', 'fill2'), pair('coralInk', 'fill2'), pair('danger', 'pressed')],
  dark: [],
};

const isForbidden = (scheme: ColorSchemeName, candidate: ContrastPair): boolean =>
  FORBIDDEN_TEXT_PAIRS[scheme].some((p) => p.fg === candidate.fg && p.bg === candidate.bg);

/** Own-hue ink on its tint. */
const OWN_TINT: readonly (readonly [TextToken, ColorToken])[] = [
  ['tealInk', 'tealTint'],
  ['skyInk', 'skyTint'],
  ['coralInk', 'coralTint'],
  ['danger', 'dangerTint'],
  ['lagoon', 'lagoonTint'],
];

/** Every text pair that must hold 4.5:1 in the given scheme. */
export function textPairs(scheme: ColorSchemeName): ContrastPair[] {
  const all: ContrastPair[] = [];

  // Every text colour on the four solid surfaces.
  for (const fg of TEXT_TOKENS) for (const bg of BASE_SURFACES) all.push(pair(fg, bg));

  // Warm banners.
  for (const fg of ['text', 'muted', 'lagoon', 'coralInk', 'danger'] as const) all.push(pair(fg, 'sand'));

  // Tints: running text and titles on all of them, and each hue's own ink on its own tint.
  for (const bg of TINT_SURFACES) for (const fg of ['text', 'muted', 'lagoon'] as const) all.push(pair(fg, bg));
  for (const [fg, bg] of OWN_TINT) if (!all.some((p) => p.fg === fg && p.bg === bg)) all.push(pair(fg, bg));

  // Ink on the two fills that carry black text.
  all.push(pair('onCoral', 'coral'), pair('onCoral', 'pink'));

  // The floating layer: tab bar, toolbars, sheets.
  for (const fg of ['text', 'muted', 'lagoon', 'skyInk'] as const) {
    all.push(pair(fg, 'glass'), pair(fg, 'glassSoft'), pair(fg, 'sheetBg'));
  }

  // Pressed states. A destructive row keeps its red label while pressed.
  for (const bg of ['pressed', 'pressedCard'] as const) for (const fg of ['text', 'muted', 'lagoon', 'danger'] as const) all.push(pair(fg, bg));
  all.push(pair('text', 'keyPressed'), pair('lagoon', 'keyPressed'));

  // Toast: white text, and the "Undo" label (sky) on its tinted button.
  all.push(pair('toastInk', 'toastBg'), pair('sky', 'toastAction', ['toastBg']));

  // Solid fills: buttons, badges, icon circles and timeline dots carry SOLID_INK.
  for (const bg of SOLID_FILLS) all.push(pair('solidInk', bg));

  return all.filter((candidate) => !isForbidden(scheme, candidate));
}

/**
 * Non-text boundaries that must hold 3:1: the outline of a field, text area or outlined button (lineStrong) on the
 * four solid surfaces it can sit on. The mockup only claims white, where it is 3.72:1; the others pass too.
 *
 * In dark, the red outline of a destructive button (dangerLine) is held to 3:1 on card as well. In light it is the
 * mockup's 40 % red and stays exempt: that button's label names it, so the outline is not what identifies it.
 * chevron, switchOff and disabledIcon are decorative or disabled and exempt in both schemes.
 */
export function boundaryPairs(scheme: ColorSchemeName): ContrastPair[] {
  const pairs = BASE_SURFACES.map((bg) => pair('lineStrong', bg));
  if (scheme === 'dark') pairs.push(pair('dangerLine', 'card'));
  return pairs;
}

/**
 * The ratio of a pair in a scheme. A translucent foreground or background is drawn over each surface in `under`
 * and the lowest result is returned.
 */
export function pairRatio(scheme: ColorSchemeName, candidate: ContrastPair): number {
  const colors = colorsFor(scheme);
  const fg =
    candidate.fg === 'toastInk' ? TOAST_INK : candidate.fg === 'solidInk' ? SOLID_INK[scheme] : colors[candidate.fg];
  const bg = colors[candidate.bg];
  const unders = candidate.under ?? (['bg', 'card'] as const);
  return Math.min(...unders.map((surface) => contrastRatio(fg, bg, colors[surface])));
}
