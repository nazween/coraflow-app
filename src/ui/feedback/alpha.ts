import { parseColor } from '@/ui/theme';

/**
 * A theme colour at a fraction of its own opacity, as an rgba() string. The mockup's rings are the ink colour at
 * 12 to 22 percent ("rgba(166,86,40,.2)" is coralInk at 20 percent), so they follow the scheme when written this way.
 */
export function withAlpha(color: string, alpha: number): string {
  const { r, g, b, a } = parseColor(color);
  return `rgba(${r},${g},${b},${Math.round(a * alpha * 1000) / 1000})`;
}
