/** Helpers for the tests of the primitives: render inside a ThemeProvider, and read styles back as one object. */
import React from 'react';
import { StyleSheet, type StyleProp } from 'react-native';
import { render } from '@testing-library/react-native';

import { ThemeProvider, darkColors, lightColors, type ColorSchemeName } from '@/ui/theme';

export interface ThemedOptions {
  scheme?: ColorSchemeName;
  reduceMotion?: boolean;
  reduceTransparency?: boolean;
}

/** The theme with every setting forced, so no test depends on the system. Defaults: light, motion and glass on. */
export function themed(ui: React.ReactElement, { scheme = 'light', reduceMotion = false, reduceTransparency = false }: ThemedOptions = {}) {
  return (
    <ThemeProvider scheme={scheme} reduceMotion={reduceMotion} reduceTransparency={reduceTransparency}>
      {ui}
    </ThemeProvider>
  );
}

export function renderThemed(ui: React.ReactElement, options?: ThemedOptions) {
  return render(themed(ui, options));
}

/** Both colour schemes with their colours, for describe.each. */
export const SCHEMES = [
  ['light', lightColors],
  ['dark', darkColors],
] as const;

/** A style prop (an array, nested arrays, falsy entries) as one plain object. */
export function flat(style: StyleProp<object> | undefined): Record<string, unknown> {
  return (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
}

interface ReducedMotionModule {
  ReducedMotionManager: { setEnabled(value: boolean): void };
}

/**
 * Turns Reanimated's own copy of the phone's Reduce Motion setting on or off. Animations that keep the default
 * (ReduceMotion.System) jump to their end while it is on, as they do on a real phone. The theme's reduceMotion flag
 * is a separate thing: a test of "the phone has Reduce Motion on" sets both. Turn it off again in afterEach.
 */
export function setSystemReduceMotion(enabled: boolean): void {
  // Not part of Reanimated's public exports: this is the module its animations read under Jest.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const module = require('react-native-reanimated/lib/module/ReducedMotion') as ReducedMotionModule;
  module.ReducedMotionManager.setEnabled(enabled);
}
