import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View, useColorScheme } from 'react-native';

import { HandoffHost } from '@/features/handoff/HandoffWebView';
import { useHandoff } from '@/features/handoff/useHandoff';

/**
 * Thin route of the launch hand-off. It renders the hidden web view (nothing of the portal is ever shown), runs
 * the hand-off once and goes back to "/", where the shell decides between the app and the sign-in screen. The
 * hand-off ends by itself within about 8 seconds (plus the redeem call) whatever happens.
 *
 * The shell may also mount <HandoffHost /> itself and await useHandoff().run() during boot; this route is the
 * stand-alone way to do the same.
 */
export default function HandoffRoute() {
  const router = useRouter();
  const { run } = useHandoff();
  const dark = useColorScheme() === 'dark';

  useEffect(() => {
    let alive = true;
    void run().then(() => {
      if (alive) router.replace('/');
    });
    return () => {
      alive = false;
    };
  }, [run, router]);

  // On purpose the splash colours of app.config.ts (LIGHT_SPLASH, DARK_SPLASH), not the theme's bg token: this
  // screen shows during boot, right after the splash, and must not flash a different shade.
  return (
    <View style={[styles.screen, { backgroundColor: dark ? '#0B1418' : '#FFFFFF' }]}>
      <ActivityIndicator
        accessibilityRole="progressbar"
        accessibilityLabel="Checking for a saved sign-in"
        color={dark ? '#FFFFFF' : '#000000'}
      />
      <HandoffHost />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
