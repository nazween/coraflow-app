/**
 * The eight colours an entry can have (CAL-03). A colour is drawn as a dot under a day, a bar beside a row and a swatch in the
 * form; it is never the background of text, so no text has to hold 4.5:1 on it. Each one holds 3:1 (the rule for a shape that
 * carries meaning) on the card and the page of both colour schemes, which a test checks. The meaning is never the colour
 * alone: every swatch has a name that a screen reader says, and the chosen one has a check mark.
 */
export interface Swatch {
  /** What a screen reader says and what the swatch is called on screen. */
  name: string;
  /** `#rrggbb`, lower case. */
  hex: string;
}

/** The portal's own blue: what the website gives an entry that has no colour. */
export const DEFAULT_COLOR = '#3788d8';

export const SWATCHES: readonly Swatch[] = [
  { name: 'Blue', hex: DEFAULT_COLOR },
  { name: 'Teal', hex: '#0f8f84' },
  { name: 'Green', hex: '#2f8f4e' },
  { name: 'Amber', hex: '#b97400' },
  { name: 'Orange', hex: '#d9622b' },
  { name: 'Red', hex: '#d1403f' },
  { name: 'Purple', hex: '#8754c4' },
  { name: 'Slate', hex: '#5f6f82' },
];

const HEX = /^#[0-9a-f]{6}$/i;

/** True for `#RRGGBB`. */
export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX.test(value.trim());
}

/** A colour as `#rrggbb` in lower case; the default blue for anything that is not one (the server does the same). */
export function normalizeColor(value: unknown): string {
  return isHexColor(value) ? value.trim().toLowerCase() : DEFAULT_COLOR;
}

/** The swatch with this colour, or undefined for a colour the website stored that is not one of the eight. */
export function swatchFor(value: unknown): Swatch | undefined {
  const hex = normalizeColor(value);
  return SWATCHES.find((swatch) => swatch.hex === hex);
}

/** The name of a colour for a screen reader: its swatch's name, or "Custom colour". */
export function colorName(value: unknown): string {
  return swatchFor(value)?.name ?? 'Custom colour';
}
