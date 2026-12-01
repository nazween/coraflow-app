import { Stack } from 'expo-router';

import { useTheme } from '@/ui';
import { duration } from '@/ui/theme';

/**
 * The Settings stack: no native header (every screen draws its own NavBar), on the page colour, and a detail pushes in from the
 * right over the theme's standard duration (340 ms, the mockup's "list shifts left, detail slides in"). With Reduce Motion on,
 * the push is instant (ADDITIONS.md 4.5, master plan section 10: Reduce Motion removes travel).
 *
 * No anchor route is set on purpose: a screen of this stack opened from another module (a person's permissions from their
 * profile) must go Back to where it came from, not to the top list. A screen opened by a link with nothing under it falls back
 * to the top list by itself (see `goBack` in the module).
 */
export default function SettingsLayout() {
  const { color, reduceMotion } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: reduceMotion ? 'none' : 'slide_from_right',
        animationDuration: reduceMotion ? 0 : duration.standard,
        contentStyle: { backgroundColor: color.bg },
      }}
    />
  );
}
