import { Stack } from 'expo-router';

import { REQUEST_DETAIL_SCREEN_OPTIONS } from '@/modules/buggy/hooks';
import { useTheme } from '@/ui';

/**
 * The buggy stack: no native header (every screen draws its own bar) on the page colour, and a request's detail as a screen that
 * fades in (`REQUEST_DETAIL_SCREEN_OPTIONS`: not a native modal, so the confirm question, toasts and the manager's sheet show over it).
 */
export default function BuggyLayout() {
  const { color } = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
      <Stack.Screen name="[id]" options={REQUEST_DETAIL_SCREEN_OPTIONS} />
    </Stack>
  );
}
