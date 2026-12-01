/**
 * Type roles. The ten names and sizes come from the mockup (34, 28, 24, 21, 17, 16, 15, 13, 40, 52) and stay, so a
 * screen changes face but not its layout. Which face a role uses is the owner's rule from build 209:
 *
 *   - largeTitle: Quiche Sans, the brand serif. The only role that uses it (the large NavBar title and the Home
 *     greeting).
 *   - title, title2, section: Roboto SemiBold, for card, sheet and section titles.
 *   - numeralL, numeralXL: Roboto SemiBold with equal-width digits, for amounts and counts.
 *   - body: Roboto Regular, for reading text and field values.
 *   - callout, subhead, caption: Roboto Medium, for row titles, labels, buttons, chips and small print. A `weight`
 *     on <Text> (typeStyleWithWeight here) picks another Roboto weight for one piece of text.
 *
 * Line heights are whole points. Measured on Roboto SemiBold: the font keeps a 0.244 em descent in the line and the
 * top is trimmed, so the room above the baseline is the line height minus 0.244 em. That must hold the tallest letter
 * (an accented capital, 0.945 em) and, for the numerals, the tallest digit glyph (the dollar sign, 0.824 em). Every
 * role clears it; section was 25 pt, 0.947 em of room (no margin), and is now 26 pt. The other lines keep their old
 * heights, so no screen moves. Tracking: the small roles get a little positive tracking
 * (Roboto's own spacing is tight at 13 to 17 pt, and Material adds the same), the 24 and 28 pt SemiBold titles a
 * little negative (-0.01 em), the large title and the numerals keep the mockup's values.
 *
 * Dynamic Type: every role scales with the user's text size (allowFontScaling is React Native's default) up to
 * maxFontSizeMultiplier. Running text caps at 1.6. The large roles (the four titles and the two numerals) cap at 1.3,
 * because a 34 pt title at 1.6 would not fit a phone. Layouts must grow with the text: no fixed heights on text.
 */
import type { TextStyle } from 'react-native';

import type { FontFaces, FontSlot, TextWeight } from './fonts';

export type TypeRole =
  | 'largeTitle'
  | 'title'
  | 'title2'
  | 'section'
  | 'body'
  | 'callout'
  | 'subhead'
  | 'caption'
  | 'numeralL'
  | 'numeralXL';

export const TYPE_ROLES: readonly TypeRole[] = [
  'largeTitle',
  'title',
  'title2',
  'section',
  'body',
  'callout',
  'subhead',
  'caption',
  'numeralL',
  'numeralXL',
];

export interface TypeSpec {
  font: FontSlot;
  fontSize: number;
  lineHeight: number;
  /** Points (React Native has no em). */
  letterSpacing: number;
  maxFontSizeMultiplier: number;
  /** Equal-width digits (amounts and counts), so a number does not jiggle while it changes or line up in a column. */
  tabular?: boolean;
}

/** The large roles: the four titles and the two numerals. */
const LARGE_CAP = 1.3;
const TEXT_CAP = 1.6;

export const typeSpecs: Readonly<Record<TypeRole, TypeSpec>> = {
  largeTitle: { font: 'display', fontSize: 34, lineHeight: 39, letterSpacing: -0.51, maxFontSizeMultiplier: LARGE_CAP },
  title: { font: 'semibold', fontSize: 28, lineHeight: 34, letterSpacing: -0.28, maxFontSizeMultiplier: LARGE_CAP },
  title2: { font: 'semibold', fontSize: 24, lineHeight: 29, letterSpacing: -0.24, maxFontSizeMultiplier: LARGE_CAP },
  section: { font: 'semibold', fontSize: 21, lineHeight: 26, letterSpacing: 0, maxFontSizeMultiplier: LARGE_CAP },
  body: { font: 'regular', fontSize: 17, lineHeight: 24, letterSpacing: 0.1, maxFontSizeMultiplier: TEXT_CAP },
  callout: { font: 'medium', fontSize: 16, lineHeight: 21, letterSpacing: 0.1, maxFontSizeMultiplier: TEXT_CAP },
  subhead: { font: 'medium', fontSize: 15, lineHeight: 20, letterSpacing: 0.1, maxFontSizeMultiplier: TEXT_CAP },
  caption: { font: 'medium', fontSize: 13, lineHeight: 17, letterSpacing: 0.25, maxFontSizeMultiplier: TEXT_CAP },
  numeralL: { font: 'semibold', fontSize: 40, lineHeight: 44, letterSpacing: -0.4, maxFontSizeMultiplier: LARGE_CAP, tabular: true },
  numeralXL: { font: 'semibold', fontSize: 52, lineHeight: 57, letterSpacing: -0.78, maxFontSizeMultiplier: LARGE_CAP, tabular: true },
};

/** A role resolved to something a <Text> style and its props can take. */
export interface TypeStyle {
  fontFamily: string;
  /** Set only when the system font stands in; the bundled fonts carry their weight in the file. */
  fontWeight?: '400' | '500' | '600';
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  /** Set on the numeral roles: equal-width digits. */
  fontVariant?: NonNullable<TextStyle['fontVariant']>;
  /** A Text prop, not a style: pass it as maxFontSizeMultiplier={style.maxFontSizeMultiplier}. */
  maxFontSizeMultiplier: number;
}

function resolve(spec: TypeSpec, faces: FontFaces): TypeStyle {
  const face = faces[spec.font];
  return {
    fontFamily: face.fontFamily,
    ...(face.fontWeight ? { fontWeight: face.fontWeight } : {}),
    fontSize: spec.fontSize,
    lineHeight: spec.lineHeight,
    letterSpacing: spec.letterSpacing,
    ...(spec.tabular ? { fontVariant: ['tabular-nums'] as NonNullable<TextStyle['fontVariant']> } : {}),
    maxFontSizeMultiplier: spec.maxFontSizeMultiplier,
  };
}

/** All ten roles for the given fonts. */
export function buildTypeStyles(faces: FontFaces): Record<TypeRole, TypeStyle> {
  const styles = {} as Record<TypeRole, TypeStyle>;
  for (const role of TYPE_ROLES) styles[role] = resolve(typeSpecs[role], faces);
  return styles;
}

/**
 * A role in another Roboto weight, with its size, line height and tracking unchanged: Regular for long reading text,
 * Medium for a label or a button, SemiBold for emphasis. The large title is the brand serif, which has one weight, so
 * it ignores the request.
 */
export function typeStyleWithWeight(role: TypeRole, faces: FontFaces, weight: TextWeight): TypeStyle {
  const spec = typeSpecs[role];
  return resolve(spec.font === 'display' ? spec : { ...spec, font: weight }, faces);
}
