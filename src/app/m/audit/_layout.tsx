import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/**
 * The CoraAudit stack: no native header (every screen draws its own bar) on the page colour. Every screen is a screen of this stack, so
 * the app's confirm sheets, toasts and pickers show over them.
 *
 * The inspection runner (`run/[id]`) is a full screen that cannot be swiped away: nobody loses a checklist to a stray swipe. It is
 * deliberately NOT a native `fullScreenModal`. On iOS a UIKit modal sits above the app's root view, where the app's sheets and toasts are
 * drawn (SheetHost, ToastHost), so the runner's section list, its signature sheet, its toasts and the report pushed after Complete would
 * open behind it. As a screen of the stack they show over it. The stack sits outside `(tabs)`, so the runner is full screen with no tab
 * bar, as a modal would be; it fades in, as the exit pass and buggy detail screens do (PASS_DETAIL_SCREEN_OPTIONS). The Android back
 * button leaves it as it leaves any screen.
 *
 * The runner is told apart by its route name, so this file needs no change whether the runner is one file or a folder with its own layout.
 */
export default function AuditLayout() {
  const { color } = useTheme();
  return (
    <Stack
      screenOptions={({ route }) => ({
        headerShown: false,
        contentStyle: { backgroundColor: color.bg },
        ...(route.name === 'run' || route.name.startsWith('run/') ? { gestureEnabled: false, animation: 'fade' as const } : null),
      })}
    />
  );
}
