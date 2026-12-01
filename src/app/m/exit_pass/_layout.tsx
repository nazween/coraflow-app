import { Stack } from 'expo-router';

import { PASS_DETAIL_SCREEN_OPTIONS } from '@/modules/exit_pass/hooks';
import { useTheme } from '@/ui';

/**
 * The exit pass stack: no native header (every screen draws its own bar) on the page colour, and a pass's detail as a screen that
 * fades in (`PASS_DETAIL_SCREEN_OPTIONS`: not a native modal, so confirm sheets, toasts and the
 * edit form show over it). Part 2's routes (pending, security-check, departures) sit in the same stack with these defaults.
 */
export default function ExitPassLayout() {
  const { color } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      <Stack.Screen name="[id]/index" options={PASS_DETAIL_SCREEN_OPTIONS} />
    </Stack>
  );
}
