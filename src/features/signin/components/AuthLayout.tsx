import React from 'react';
import { StyleSheet, View } from 'react-native';
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';

import { BRAND_GRADIENT } from '../brand';

/**
 * The navigation theme of the sign-in stack. expo-router's native stack paints its container with the theme's `background`
 * (the default is a flat light grey, and a near-black one in the dark scheme). That layer lies above anything drawn behind the
 * stack, which hid the gradient on TestFlight build 209. Each screen now draws the gradient itself (inside the stack, see
 * `BrandFrame`), and the container is the gradient's first colour, so a frame that shows before a screen has drawn is the
 * brand's coral and never grey. Everything else of the theme is the default's.
 */
export const AUTH_NAVIGATION_THEME = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: BRAND_GRADIENT.colors[0] },
};

/**
 * The layout of the (auth) group: a plain stack with no header and no tab bar. Each screen draws its own card and its own
 * gradient (so nothing opaque lies between the gradient and the person), and the screens change with a fade: the gradient is
 * the same in each, so the page does not flicker, and a slide would only show two cards sliding past one another. The two
 * forced screens cannot be dismissed with a swipe.
 */
export function AuthLayout() {
  return (
    <View testID="auth-layout" style={styles.flex}>
      <ThemeProvider value={AUTH_NAVIGATION_THEME}>
        <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: styles.clear }}>
          <Stack.Screen name="forced-password" options={{ gestureEnabled: false }} />
          <Stack.Screen name="forced-pin" options={{ gestureEnabled: false }} />
        </Stack>
      </ThemeProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  // The gradient's first colour, in case a frame shows before the stack has drawn.
  flex: { flex: 1, backgroundColor: BRAND_GRADIENT.colors[0] },
  clear: { backgroundColor: 'transparent' },
});
