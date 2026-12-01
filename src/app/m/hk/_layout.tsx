import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/**
 * The housekeeping stack: no native header (every screen draws its own bar) on the page colour. The Minibar (`/m/hk/minibar`) and the
 * admin board (`/m/hk/admin/...`) are routes of later tasks and sit in the same stack with these defaults.
 */
export default function HousekeepingLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
