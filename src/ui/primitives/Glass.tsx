import React, { useMemo } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';

import { useTheme, type Colors, type ShadowToken } from '@/ui/theme';

/**
 * Which floating surface it is. Each has its own fill, blur strength and shadow, from the mockup:
 *  - "bar": the tab bar and floating action bars (".glass": fill glass, blur 24, shadow glassBar).
 *  - "soft": round toolbar buttons (".gbtn": fill glassSoft, blur 16, shadow gbtn).
 *  - "sheet": sheets (".sheet": fill sheetBg, shadow sheet).
 */
export type GlassVariant = 'bar' | 'soft' | 'sheet';

interface VariantSpec {
  fill: keyof Colors;
  /** expo-blur intensity, 0 to 100: the mockup's blur(24px) and blur(16px) saturate(1.8) as a UIKit material. */
  intensity: number;
  shadow: ShadowToken;
}

const VARIANTS: Record<GlassVariant, VariantSpec> = {
  bar: { fill: 'glass', intensity: 70, shadow: 'glassBar' },
  soft: { fill: 'glassSoft', intensity: 50, shadow: 'gbtn' },
  sheet: { fill: 'sheetBg', intensity: 80, shadow: 'sheet' },
};

/** The kind of surface that was chosen. */
type GlassMode = 'liquid' | 'blur' | 'opaque';

/** iOS 26's Liquid Glass, when the app is built with it and this device has the API (some betas do not). */
function liquidGlassAvailable(): boolean {
  if (Platform.OS !== 'ios') return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

export interface GlassProps extends Omit<ViewProps, 'style'> {
  variant?: GlassVariant;
  /** Corner radius in points. Default: the theme's bar radius (36). The tab bar is 33, a round button is half its size. */
  radius?: number;
  /** "top" rounds only the top two corners, as a sheet does. Default "all". */
  corners?: 'all' | 'top';
  /** A different shadow, or false for none. Default: the variant's. */
  shadow?: ShadowToken | false;
  /** Lets the glass react to touch on iOS 26 (Liquid Glass only). */
  interactive?: boolean;
  /** Where the glass sits: size, position, margins. */
  style?: StyleProp<ViewStyle>;
  /** Inside the glass: padding, direction, alignment of the children. */
  contentStyle?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

/**
 * A floating glass surface: the tab bar, toolbar buttons, sheets and action bars. It picks the best material the
 * phone has:
 *  1. iOS 26 with Liquid Glass: expo-glass-effect's GlassView, which draws its own edge light, so nothing is added.
 *  2. Older iOS: expo-blur's BlurView under the theme's glass fill, with an inner top highlight and a hairline
 *     (no hairline on a sheet, as the mockup's .sheet).
 *  3. Android, and any phone with Reduce Transparency on: an opaque card-colour fill with the same highlight and
 *     hairline. Android has no backdrop blur that works here, so it is always opaque.
 * Text on it keeps 4.5:1 on every variant (pairs.ts checks text on glass, glassSoft and sheetBg).
 */
export function Glass({
  variant = 'bar',
  radius,
  corners = 'all',
  shadow,
  interactive = false,
  style,
  contentStyle,
  children,
  ...rest
}: GlassProps) {
  const theme = useTheme();
  const { color } = theme;
  const spec = VARIANTS[variant];
  const liquid = useMemo(() => liquidGlassAvailable(), []);
  const mode: GlassMode = theme.reduceTransparency || Platform.OS !== 'ios' ? 'opaque' : liquid ? 'liquid' : 'blur';

  const r = radius ?? theme.radius.bar;
  const shape: ViewStyle =
    corners === 'top'
      ? { borderTopLeftRadius: r, borderTopRightRadius: r }
      : { borderRadius: r };
  const shadowToken = shadow === undefined ? spec.shadow : shadow;
  // Liquid Glass lights and lifts itself. The others get the mockup's drop shadow; an opaque surface also needs a
  // background on the shadow's own view for Android's elevation to draw.
  const outer: ViewStyle[] = [shape];
  if (mode === 'opaque') outer.push({ backgroundColor: color.card });
  if (mode !== 'liquid' && shadowToken) outer.push(theme.shadow[shadowToken]);

  // flexGrow makes the clipping layer fill a glass that has a fixed size, and wrap the content of one that has not.
  const inner: ViewStyle = { ...shape, overflow: 'hidden', flexGrow: 1 };

  return (
    <View testID="glass" {...rest} style={[outer, style]}>
      {mode === 'liquid' ? (
        <GlassView
          glassEffectStyle="regular"
          colorScheme={theme.scheme}
          isInteractive={interactive}
          style={[inner, contentStyle]}
        >
          {children}
        </GlassView>
      ) : (
        <View style={inner}>
          {mode === 'blur' ? (
            <>
              <BlurView
                intensity={spec.intensity}
                tint={theme.isDark ? 'dark' : 'light'}
                style={StyleSheet.absoluteFill}
              />
              <View
                testID="glass-fill"
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { backgroundColor: color[spec.fill] }]}
              />
            </>
          ) : null}
          {/* The inner top highlight: the mockup's "inset 0 1px 0 var(--glass-line)". */}
          <View
            testID="glass-highlight"
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, shape, { borderTopWidth: 1, borderTopColor: color.glassLine }]}
          />
          {/* The hairline: "0 0 0 .5px rgba(11,59,74,.12)", which is the theme's separator colour. The mockup's
              .sheet has none. */}
          {variant !== 'sheet' ? (
            <View
              testID="glass-hairline"
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, shape, { borderWidth: StyleSheet.hairlineWidth, borderColor: color.sep }]}
            />
          ) : null}
          <View style={[{ flexGrow: 1 }, contentStyle]}>{children}</View>
        </View>
      )}
    </View>
  );
}
