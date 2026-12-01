import { Stack } from 'expo-router';

import { useTheme } from '@/ui';

/** The Calendar stack: no native header (every screen draws its own bar), on the page colour. */
export default function CalendarLayout() {
  const { color } = useTheme();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }} />;
}
