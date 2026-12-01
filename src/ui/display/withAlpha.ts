import { parseColor } from '@/ui/theme';

/** A theme colour at a given opacity, as "rgba(r,g,b,a)". For the thin rings and fades the mockup draws at 12 to 18 %. */
export function withAlpha(color: string, alpha: number): string {
  const { r, g, b } = parseColor(color);
  return `rgba(${r},${g},${b},${alpha})`;
}
