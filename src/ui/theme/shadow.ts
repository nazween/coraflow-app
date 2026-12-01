/**
 * Shadows as platform style objects, ready to spread into a View style.
 *
 * The mockup's CSS shadows are stacks (a 0.5 px ring, a soft drop and an inset highlight). React Native's
 * shadow props carry only the soft drop, so each token here is the drop of that stack: iOS gets the shadow
 * props (CSS blur halved for shadowRadius), Android gets an elevation, plus the colour for API 28+. The ring and
 * the highlight are drawn by the component with color.sep and color.glassLine as hairline borders.
 *
 * Dark mode uses black at twice the opacity: a pale shadow does not show on a dark surface.
 */
import { Platform, type ViewStyle } from 'react-native';

import { lightColors, type ColorSchemeName } from './color';

export const SHADOW_TOKENS = ['card', 'glassBar', 'gbtn', 'sheet', 'toast', 'segThumb', 'knob'] as const;
export type ShadowToken = (typeof SHADOW_TOKENS)[number];

interface ShadowSpec {
  color: string;
  opacity: number;
  /** Vertical offset in points; negative lifts the shadow above the view (sheets). */
  offsetY: number;
  /** React Native shadowRadius: half of the CSS blur. */
  radius: number;
  /** Android elevation. */
  elevation: number;
}

const LAGOON = lightColors.lagoon;
const BLACK = '#000000';

/** The light specs, from the mockup (section 1f of research r8). */
const LIGHT: Record<ShadowToken, ShadowSpec> = {
  // 0 1px 0 rgba(11,59,74,.04): a hairline lift; no Android elevation, the card keeps its flat look there.
  card: { color: LAGOON, opacity: 0.04, offsetY: 1, radius: 0, elevation: 0 },
  // 0 10px 30px rgba(11,59,74,.16): tab bar and floating action bars.
  glassBar: { color: LAGOON, opacity: 0.16, offsetY: 10, radius: 15, elevation: 8 },
  // 0 4px 14px rgba(11,59,74,.10): round glass buttons in toolbars.
  gbtn: { color: LAGOON, opacity: 0.1, offsetY: 4, radius: 7, elevation: 3 },
  // 0 -8px 40px rgba(11,59,74,.18): sheets.
  sheet: { color: LAGOON, opacity: 0.18, offsetY: -8, radius: 20, elevation: 16 },
  // 0 12px 30px rgba(11,59,74,.35): toasts.
  toast: { color: LAGOON, opacity: 0.35, offsetY: 12, radius: 15, elevation: 10 },
  // 0 2px 7px rgba(11,59,74,.14): the thumb of a segmented control.
  segThumb: { color: LAGOON, opacity: 0.14, offsetY: 2, radius: 3.5, elevation: 2 },
  // 0 2px 5px rgba(0,0,0,.2): the knob of a switch.
  knob: { color: BLACK, opacity: 0.2, offsetY: 2, radius: 2.5, elevation: 2 },
};

const DARK: Record<ShadowToken, ShadowSpec> = Object.fromEntries(
  SHADOW_TOKENS.map((token) => [
    token,
    { ...LIGHT[token], color: BLACK, opacity: Math.min(1, LIGHT[token].opacity * (token === 'card' ? 5 : 2)) },
  ]),
) as Record<ShadowToken, ShadowSpec>;

function toStyle(spec: ShadowSpec, os: string): ViewStyle {
  if (os === 'android') return { elevation: spec.elevation, shadowColor: spec.color };
  return {
    shadowColor: spec.color,
    shadowOffset: { width: 0, height: spec.offsetY },
    shadowOpacity: spec.opacity,
    shadowRadius: spec.radius,
  };
}

/** The seven shadow styles for a scheme on a platform (default: the running one). */
export function shadowsFor(scheme: ColorSchemeName, os: string = Platform.OS): Record<ShadowToken, ViewStyle> {
  const specs = scheme === 'dark' ? DARK : LIGHT;
  return Object.fromEntries(SHADOW_TOKENS.map((token) => [token, toStyle(specs[token], os)])) as Record<ShadowToken, ViewStyle>;
}
