/**
 * Fonts. Two faces, used with a clear split:
 *
 *   - Quiche Sans (the Cora Cora brand serif) is the display face. Only the large screen title (the large NavBar
 *     title) and the Home greeting use it, through the `largeTitle` role. It is a signature, not a text face.
 *   - Roboto is the text face for everything else: body, labels, buttons, list rows, card titles, amounts and counts,
 *     the tab bar, forms and chips. It comes in three weights, each its own file: Regular 400 (reading text), Medium
 *     500 (labels and buttons) and SemiBold 600 (titles and emphasis). A weight is a slot, never a synthesised bold.
 *
 * USE_BRAND_FONTS is the one switch. When it is false, when a font file is not in the build, or before loadFonts()
 * has finished, every slot resolves to the system font (the weight set on it instead; on Android the system font is
 * Roboto already). The root layout calls loadFonts() once and holds the splash screen until it settles.
 *
 * The family names are the font file names without the extension, which is also how the expo-font config plugin
 * names them when it embeds the files in the native projects (see app.config.ts and the README). Each file's
 * PostScript name matches, so iOS resolves the same name.
 */
import { useSyncExternalStore } from 'react';
import * as Font from 'expo-font';
import type { FontSource } from 'expo-font';
import { Platform } from 'react-native';

import { fontAssets } from './fontAssets';

/** The one constant that switches the bundled fonts off for the whole app. */
export const USE_BRAND_FONTS = true;

export const FONT_SLOTS = ['display', 'regular', 'medium', 'semibold'] as const;
export type FontSlot = (typeof FONT_SLOTS)[number];

/** The three Roboto weights, by the slot that carries each. */
export type TextWeight = Exclude<FontSlot, 'display'>;

/** Family names under which the bundled fonts are registered. */
export const BRAND_FAMILIES: Readonly<Record<FontSlot, string>> = {
  display: 'QuicheSans-Medium',
  regular: 'Roboto-Regular',
  medium: 'Roboto-Medium',
  semibold: 'Roboto-SemiBold',
};

/** What a text style needs from a font: a family, and a weight only when the system font stands in. */
export interface FontFace {
  fontFamily: string;
  fontWeight?: '400' | '500' | '600';
}

export type FontFaces = Readonly<Record<FontSlot, FontFace>>;

/** Font files by slot; null when the file is not in the build. */
export type FontAssets = Readonly<Record<FontSlot, FontSource | null>>;

/** The system font in the four slots: weight 500 for display (as Quiche Sans Medium), 400, 500 and 600 for text. */
export function systemFaces(os: string): FontFaces {
  const fontFamily = os === 'ios' ? 'System' : 'sans-serif';
  return {
    display: { fontFamily, fontWeight: '500' },
    regular: { fontFamily, fontWeight: '400' },
    medium: { fontFamily, fontWeight: '500' },
    semibold: { fontFamily, fontWeight: '600' },
  };
}

export interface FontLoaderOptions {
  enabled: boolean;
  assets: FontAssets;
  loadAsync: (fonts: Record<string, FontSource>) => Promise<void>;
  /** Platform name, or a function that reads it when needed. Defaults to React Native's Platform.OS. */
  os?: string | (() => string);
}

export interface FontLoader {
  /** Loads every font that is available. Resolves true when all four loaded; never rejects; loads once. */
  load(): Promise<boolean>;
  /** The face to use in each slot right now: bundled where loaded, system otherwise. Stable between changes. */
  faces(): FontFaces;
  /** Increases whenever faces() changes. */
  version(): number;
  subscribe(listener: () => void): () => void;
  /** Forgets everything that was loaded (tests). */
  reset(): void;
}

export function createFontLoader(options: FontLoaderOptions): FontLoader {
  const { enabled, assets, loadAsync } = options;
  const osOption = options.os;
  const readOs: () => string = typeof osOption === 'function' ? osOption : () => osOption ?? Platform.OS;
  const loaded = new Set<FontSlot>();
  const listeners = new Set<() => void>();
  let pending: Promise<boolean> | null = null;
  let version = 0;
  let cache: { version: number; os: string; value: FontFaces } | null = null;

  const emit = () => {
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  const faces = (): FontFaces => {
    const os = readOs();
    if (cache && cache.version === version && cache.os === os) return cache.value;
    const system = systemFaces(os);
    const value = Object.fromEntries(
      FONT_SLOTS.map((slot) => [slot, loaded.has(slot) ? { fontFamily: BRAND_FAMILIES[slot] } : system[slot]]),
    ) as unknown as FontFaces;
    cache = { version, os, value };
    return value;
  };

  const load = (): Promise<boolean> => {
    if (!enabled) return Promise.resolve(false);
    if (pending) return pending;
    pending = (async () => {
      await Promise.all(
        FONT_SLOTS.map(async (slot) => {
          const source = assets[slot];
          if (source == null) return;
          try {
            await loadAsync({ [BRAND_FAMILIES[slot]]: source });
            loaded.add(slot);
          } catch {
            // This slot stays on the system font. A missing font must never stop the app starting.
          }
        }),
      );
      if (loaded.size > 0) emit();
      return loaded.size === FONT_SLOTS.length;
    })();
    return pending;
  };

  return {
    load,
    faces,
    version: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    reset() {
      loaded.clear();
      pending = null;
      emit();
    },
  };
}

const defaultLoader = createFontLoader({
  enabled: USE_BRAND_FONTS,
  assets: fontAssets,
  loadAsync: (fonts) => Font.loadAsync(fonts),
});

/** Loads the bundled fonts once. Call it from the root layout and wait for it before hiding the splash screen. */
export const loadFonts = (): Promise<boolean> => defaultLoader.load();

/** The faces in use right now. */
export const getFontFaces = (): FontFaces => defaultLoader.faces();

/** React hook: the faces in use, re-rendering when the bundled fonts finish loading. */
export function useFontFaces(): FontFaces {
  return useSyncExternalStore(defaultLoader.subscribe, defaultLoader.faces, defaultLoader.faces);
}
