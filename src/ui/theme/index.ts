/**
 * Design tokens for Direction A "Lagoon Glass". Import from "@/ui/theme".
 *
 *   const theme = useTheme();
 *   <View style={{ backgroundColor: theme.color.card, borderRadius: theme.radius.card, ...theme.shadow.card }} />
 */
export { ThemeProvider, useTheme, useColorSchemeName, type ThemeProviderProps } from './ThemeProvider';
export {
  APPEARANCE_CHOICES,
  APPEARANCE_KEY,
  APPEARANCE_LABELS,
  getAppearance,
  isAppearanceChoice,
  isAppearanceReady,
  resetAppearanceForTests,
  resolveScheme,
  restoreAppearance,
  setAppearance,
  useAppearance,
  useAppearanceReady,
} from './appearance';
export type { AppearanceChoice } from './appearance';
export type { Theme } from './theme';
export { buildTheme, type ThemeInputs } from './theme';

export { colorsFor, colorSchemes, darkColors, lightColors, SOLID_FILLS, SOLID_INK, TOAST_INK } from './color';
export type { ColorSchemeName, ColorToken, Colors, SolidFill } from './color';

export { TYPE_ROLES, buildTypeStyles, typeSpecs, typeStyleWithWeight } from './type';
export type { TypeRole, TypeSpec, TypeStyle } from './type';

export { space } from './space';
export type { SpaceToken } from './space';
export { radius } from './radius';
export type { RadiusToken } from './radius';
export { SHADOW_TOKENS, shadowsFor } from './shadow';
export type { ShadowToken } from './shadow';

export { bezier, duration, easing, motion, resolveEasing } from './motion';
export type { DurationName, EasingName } from './motion';

export { DARK_WASH_ALPHAS, SKY_METRICS, SKY_NAMES, SUN_ARC, msUntilNextSkyChange, skyFor, skyPalettes, sunPosition } from './sky';
export type { Gradient, Point, SkyName, SkyPalette } from './sky';
export { useSkyName } from './useSkyName';

export { HAPTIC_KINDS, haptic, isHapticsEnabled, setHapticsEnabled } from './haptics';
export type { HapticKind } from './haptics';

export { BRAND_FAMILIES, FONT_SLOTS, USE_BRAND_FONTS, getFontFaces, loadFonts, systemFaces, useFontFaces } from './fonts';
export type { FontFace, FontFaces, FontSlot, TextWeight } from './fonts';

export { compositeOver, contrastRatio, parseColor, relativeLuminance, toHex } from './contrast';
export { BASE_SURFACES, FORBIDDEN_TEXT_PAIRS, TEXT_TOKENS, TINT_SURFACES, boundaryPairs, pairRatio, textPairs } from './pairs';
export type { ContrastPair, TextToken } from './pairs';
