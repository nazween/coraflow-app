/** The Theme object that useTheme() returns, and the pure function that builds it. */
import type { ViewStyle } from 'react-native';

import { colorsFor, SOLID_INK, type ColorSchemeName, type Colors } from './color';
import type { FontFaces } from './fonts';
import { motion } from './motion';
import { radius } from './radius';
import { shadowsFor, type ShadowToken } from './shadow';
import { skyPalettes, type SkyName, type SkyPalette } from './sky';
import { space } from './space';
import { buildTypeStyles, type TypeRole, type TypeStyle } from './type';

export interface Theme {
  scheme: ColorSchemeName;
  isDark: boolean;
  color: Colors;
  /** Ink for text and icons on a solid lagoon, tealInk, skyInk or danger fill (white in light, dark bg in dark). */
  solidInk: string;
  /** Ten text roles. Spread into a style, and pass maxFontSizeMultiplier as a Text prop. */
  type: Record<TypeRole, TypeStyle>;
  /** The fonts behind the roles (display, regular, medium, semibold), for the rare component that needs another weight: see typeStyleWithWeight. */
  fonts: FontFaces;
  space: typeof space;
  radius: typeof radius;
  shadow: Record<ShadowToken, ViewStyle>;
  motion: typeof motion;
  /** The three skies, with the sea band faded into this scheme's background and the sign-in wash in its colours. */
  sky: Readonly<Record<SkyName, SkyPalette>>;
  /** The user asked for less motion (system setting). Components drop travel and scale and keep fades. */
  reduceMotion: boolean;
  /** The user asked for less transparency (iOS). Glass becomes an opaque fill. */
  reduceTransparency: boolean;
}

export interface ThemeInputs {
  scheme: ColorSchemeName;
  faces: FontFaces;
  reduceMotion: boolean;
  reduceTransparency: boolean;
  /** Platform name for the shadow style; defaults to the running platform. */
  os?: string;
}

export function buildTheme({ scheme, faces, reduceMotion, reduceTransparency, os }: ThemeInputs): Theme {
  const color = colorsFor(scheme);
  return {
    scheme,
    isDark: scheme === 'dark',
    color,
    solidInk: SOLID_INK[scheme],
    type: buildTypeStyles(faces),
    fonts: faces,
    space,
    radius,
    shadow: shadowsFor(scheme, os),
    motion,
    sky: skyPalettes(color, scheme),
    reduceMotion,
    reduceTransparency,
  };
}
