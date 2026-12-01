/**
 * WCAG 2 contrast helpers. Pure functions with no React Native imports, used by the contrast test and by anything
 * that wants to check a colour pair at run time. Colours are written the way the tokens are: "#RRGGBB", "#RGB",
 * "rgb(r,g,b)" or "rgba(r,g,b,a)".
 */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0 (transparent) to 1 (opaque). */
  a: number;
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const FUNCTIONAL = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i;

/** Reads a colour string. Throws on anything else, so a typo in a token cannot pass a test by being ignored. */
export function parseColor(input: string): Rgba {
  const text = input.trim();
  const hex = HEX.exec(text);
  if (hex) {
    const digits = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: 1,
    };
  }
  const fn = FUNCTIONAL.exec(text);
  if (fn) {
    const [r, g, b] = [fn[1], fn[2], fn[3]].map(Number);
    const a = fn[4] === undefined ? 1 : Number(fn[4]);
    if ([r, g, b].every((v) => v >= 0 && v <= 255) && a >= 0 && a <= 1) return { r, g, b, a };
  }
  throw new Error(`Unreadable colour: "${input}"`);
}

/** Draws `top` over an opaque `bottom` the way a compositor does, and returns an opaque colour. */
export function compositeOver(top: Rgba, bottom: Rgba): Rgba {
  const mix = (t: number, b: number) => Math.round(t * top.a + b * (1 - top.a));
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};

/** WCAG relative luminance of an opaque colour, 0 (black) to 1 (white). */
export function relativeLuminance(color: Pick<Rgba, 'r' | 'g' | 'b'>): number {
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b);
}

/** Resolves a colour to opaque by drawing it over `under` when it is translucent. */
function flatten(color: string, under: string | undefined, role: string): Rgba {
  const parsed = parseColor(color);
  if (parsed.a === 1) return parsed;
  if (under === undefined) {
    throw new Error(`The ${role} "${color}" is translucent: say which surface it sits on.`);
  }
  const base = parseColor(under);
  if (base.a !== 1) throw new Error(`The surface "${under}" behind the ${role} must be opaque.`);
  return compositeOver(parsed, base);
}

/**
 * Contrast ratio between a foreground and a background, 1 to 21. A translucent background is first drawn over
 * `under` (an opaque surface); a translucent foreground is drawn over the flattened background.
 */
export function contrastRatio(foreground: string, background: string, under?: string): number {
  const bg = flatten(background, under, 'background');
  const fg = flatten(foreground, toHex(bg), 'foreground');
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** Writes an opaque colour as "#RRGGBB" (upper case, alpha dropped). */
export function toHex(color: Pick<Rgba, 'r' | 'g' | 'b'>): string {
  const part = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return `#${part(color.r)}${part(color.g)}${part(color.b)}`.toUpperCase();
}
