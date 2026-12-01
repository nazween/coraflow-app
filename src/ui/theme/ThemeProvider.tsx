import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { resolveScheme, useAppearance } from './appearance';
import type { ColorSchemeName } from './color';
import { getFontFaces, useFontFaces } from './fonts';
import { buildTheme, type Theme } from './theme';

/** Used by a component rendered outside a provider (unit tests): the light theme with the system font. */
const fallbackTheme: Theme = buildTheme({
  scheme: 'light',
  faces: getFontFaces(),
  reduceMotion: false,
  reduceTransparency: false,
});

const ThemeContext = createContext<Theme>(fallbackTheme);

type AccessibilityEvent = 'reduceMotionChanged' | 'reduceTransparencyChanged';

/** One AccessibilityInfo setting, read at start and kept up to date. False while unknown or when not available. */
function useAccessibilitySetting(read: () => Promise<boolean>, event: AccessibilityEvent, available: boolean): boolean {
  const [value, setValue] = useState(false);

  useEffect(() => {
    if (!available) return undefined;
    let alive = true;
    read().then(
      (current) => {
        if (alive) setValue(current);
      },
      () => {
        // An unreadable setting counts as off.
      },
    );
    const subscription = AccessibilityInfo.addEventListener(event, (next) => {
      if (alive) setValue(next);
    });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, [read, event, available]);

  return value;
}

const readReduceMotion = () => AccessibilityInfo.isReduceMotionEnabled();
const readReduceTransparency = () => AccessibilityInfo.isReduceTransparencyEnabled();

export interface ThemeProviderProps {
  children: React.ReactNode;
  /**
   * Forces a colour scheme. For previews and tests only: it beats the person's Appearance choice (see appearance.ts),
   * which is what the app itself follows.
   */
  scheme?: ColorSchemeName;
  /** Forces the Reduce Motion flag (tests). */
  reduceMotion?: boolean;
  /** Forces the Reduce Transparency flag (tests). */
  reduceTransparency?: boolean;
}

/**
 * Provides the theme: the colour scheme (light or dark), the brand fonts once loaded, and the Reduce Motion and
 * Reduce Transparency settings. Mount it once, above the navigation.
 *
 * The scheme is the person's Appearance choice (Me > Appearance). "Light" and "Dark" are used as they are; "System"
 * (the default, and what is in force when nothing is stored) follows the phone, which also reports an override that
 * the choice itself made through `Appearance.setColorScheme`.
 */
export function ThemeProvider({ children, scheme: schemeOverride, reduceMotion: motionOverride, reduceTransparency: transparencyOverride }: ThemeProviderProps) {
  const system = useColorScheme();
  const appearance = useAppearance();
  const faces = useFontFaces();
  const systemReduceMotion = useAccessibilitySetting(readReduceMotion, 'reduceMotionChanged', true);
  const reanimatedReduceMotion = useReducedMotion();
  const systemReduceTransparency = useAccessibilitySetting(readReduceTransparency, 'reduceTransparencyChanged', Platform.OS === 'ios');

  const scheme: ColorSchemeName = schemeOverride ?? resolveScheme(appearance, system);
  const reduceMotion = motionOverride ?? (systemReduceMotion || reanimatedReduceMotion);
  const reduceTransparency = transparencyOverride ?? systemReduceTransparency;

  const theme = useMemo(
    () => buildTheme({ scheme, faces, reduceMotion, reduceTransparency }),
    [scheme, faces, reduceMotion, reduceTransparency],
  );

  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

/** The current theme. Outside a ThemeProvider it is the light theme, so isolated component tests still render. */
export function useTheme(): Theme {
  return useContext(ThemeContext);
}

/** 'light' or 'dark', as the provider resolved it. */
export function useColorSchemeName(): ColorSchemeName {
  return useContext(ThemeContext).scheme;
}
