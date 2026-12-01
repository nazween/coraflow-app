import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/**
 * The attendance stack: no native header (every screen draws its own bar) on the page colour. The review task adds its routes
 * (`review/[id]`, `hr`) to this folder; they take these defaults.
 */
export default function AttendanceLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
