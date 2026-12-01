import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { BRAND_GRADIENT } from '../brand';

/**
 * The page behind a sign-in screen: the website's diagonal gradient, coral at the top through pink to light blue at the
 * bottom, over the whole screen. It is the same in the light and the dark scheme (it is a brand page, not a themed one) and
 * it is decoration (it takes no touches and a screen reader skips it).
 *
 * Every sign-in screen draws its own, as the first and lowest child of its frame (`BrandFrame`), and the front door draws
 * one while the phone answers. It must never sit behind a navigator: expo-router's native stack paints its own container
 * with the navigation theme's background (a flat light grey by default) above anything drawn behind it, which is what hid
 * the gradient on TestFlight build 209. Inside a screen nothing is drawn below it but the first colour as a fallback.
 */
export function BrandBackdrop() {
  return (
    <View
      testID="brand-backdrop"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.fallback]}
    >
      <LinearGradient
        testID="brand-backdrop-gradient"
        colors={BRAND_GRADIENT.colors}
        locations={BRAND_GRADIENT.locations}
        start={BRAND_GRADIENT.start}
        end={BRAND_GRADIENT.end}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // The gradient's first colour, in case a frame shows before the gradient is drawn. It is under the gradient, never over it.
  fallback: { backgroundColor: BRAND_GRADIENT.colors[0] },
});
